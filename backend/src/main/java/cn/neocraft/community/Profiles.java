package cn.neocraft.community;

import cn.neocraft.content.ArticleText;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.missing;

@Service
public class Profiles {
    private static final Pattern ID = Pattern.compile("[1-9][0-9]{0,18}");
    private static final String AUTHORS = """
            m.id, COALESCE(p.nickname, m.username) AS nickname, (SELECT official FROM member_group WHERE id=m.group_id) AS official, p.avatar_path
            """;
    private final JdbcClient db;
    private final PostMedia media;

    private final Inbox inbox;

    public Profiles(JdbcClient db, PostMedia media, Inbox inbox) {
        this.inbox = inbox;
        this.db = db;
        this.media = media;
    }

    public Profile view(String id, String viewer) {
        requireId(id);
        return db.sql("""
                SELECT m.id, COALESCE(p.nickname, m.username) AS nickname, (SELECT official FROM member_group WHERE id=m.group_id) AS official, p.avatar_path, p.bio,
                    COALESCE(p.public_likes, TRUE) AS public_likes, COALESCE(p.public_bookmarks, TRUE) AS public_bookmarks,
                    (SELECT COUNT(*) FROM member_follow f WHERE f.follower_id = m.id) AS following_count,
                    (SELECT COUNT(*) FROM member_follow f WHERE f.followed_id = m.id) AS follower_count,
                    EXISTS(SELECT 1 FROM member_follow f WHERE f.follower_id = :viewer AND f.followed_id = m.id) AS following,
                    EXISTS(SELECT 1 FROM member_follow f WHERE f.followed_id = :viewer AND f.follower_id = m.id) AS follows_viewer,
                    (SELECT can_be_followed FROM member_group WHERE id = m.group_id) AS can_be_followed
                FROM member_account m LEFT JOIN member_profile p ON p.member_id = m.id
                WHERE m.id = :id
                """).param("id", id).param("viewer", viewer).query((rs, index) -> new Profile(
                author(rs), rs.getString("bio"), rs.getBoolean("public_likes"), rs.getBoolean("public_bookmarks"),
                rs.getLong("following_count"), rs.getLong("follower_count"), rs.getBoolean("following"),
                rs.getBoolean("follows_viewer"), rs.getBoolean("can_be_followed"))).optional().orElseThrow(() -> missing());
    }

    public Settings settings(String member) {
        return db.sql("""
                SELECT p.nickname, p.bio, p.avatar_path, p.email, p.phone, p.gender, p.country, p.region, p.address, p.birthday,
                    COALESCE(p.public_likes, TRUE) AS public_likes, COALESCE(p.public_bookmarks, TRUE) AS public_bookmarks
                FROM member_account m LEFT JOIN member_profile p ON p.member_id = m.id
                WHERE m.id = :id
                """).param("id", member).query((rs, index) -> new Settings(rs.getString("nickname"),
                rs.getString("bio"), avatar(rs.getString("avatar_path")), rs.getString("email"), rs.getString("phone"),
                rs.getString("gender"), rs.getString("country"), rs.getString("region"), rs.getString("address"), rs.getString("birthday"),
                rs.getBoolean("public_likes"), rs.getBoolean("public_bookmarks"))).optional().orElseThrow(() -> missing());
    }

    @Transactional
    public Settings save(String member, Settings input) {
        ProfileOptions.validate(input);
        String phone = field(input.phone(), 40, "手机号");
        String email = field(input.email(), 254, "邮箱");
        if (phone != null && (!phone.matches("[+0-9() -]{5,40}") || phone.replaceAll("[^0-9]", "").length() < 5))
            throw bad("请输入有效的手机号");
        if (email != null && !email.matches("[^@\\s]+@[^@\\s]+")) throw bad("请输入有效的邮箱");
        String avatarPath = null;
        if (input.avatarUrl() != null && !input.avatarUrl().isBlank()) {
            avatarPath = ArticleText.localAsset(input.avatarUrl());
            if (avatarPath == null || !media.owned(member, avatarPath)) throw bad("请选择已上传的头像");
        }
        if (input.publicLikes() == null || input.publicBookmarks() == null) throw bad("请选择主页展示设置");
        db.sql("""
                INSERT INTO member_profile
                    (member_id, nickname, bio, avatar_path, email, phone, gender, country, region, address, birthday,
                     public_likes, public_bookmarks)
                VALUES (:id, :nickname, :bio, :avatar, :email, :phone, :gender, :country, :region, :address, :birthday,
                        :publicLikes, :publicBookmarks)
                ON DUPLICATE KEY UPDATE nickname = :nickname, bio = :bio, avatar_path = COALESCE(:avatar, avatar_path),
                    email = :email, phone = :phone, gender = :gender, country = :country, region = :region,
                    address = :address, birthday = :birthday, public_likes = :publicLikes, public_bookmarks = :publicBookmarks
                """).param("id", member).param("nickname", field(input.nickname(), 60, "昵称"))
                .param("bio", field(input.bio(), 500, "简介")).param("avatar", avatarPath)
                .param("email", email).param("phone", phone)
                .param("gender", field(input.gender(), 40, "性别")).param("country", field(input.country(), 80, "国家"))
                .param("region", field(input.region(), 100, "地区")).param("address", field(input.address(), 300, "常用地址"))
                .param("birthday", input.birthday()).param("publicLikes", input.publicLikes()).param("publicBookmarks", input.publicBookmarks()).update();
        return settings(member);
    }

    @Transactional
    public Profile follow(String id, String viewer, boolean following) {
        requireId(id);
        if (id.equals(viewer)) throw bad("请选择其他用户");
        if (following) {
            if (!db.sql("SELECT g.can_be_followed FROM member_group g JOIN member_account m ON m.group_id = g.id WHERE m.id = ? FOR SHARE")
                    .param(id).query(Boolean.class).optional().orElseThrow(() -> missing()))
                throw new org.springframework.web.server.ResponseStatusException(
                        org.springframework.http.HttpStatus.FORBIDDEN, "该用户暂不接受关注");
            if (db.sql("INSERT IGNORE INTO member_follow(follower_id,followed_id) VALUES(?,?)")
                    .params(viewer,id).update() == 1) inbox.send(viewer,id,"follow",null,null);
        } else {
            db.sql("DELETE FROM member_follow WHERE follower_id = :viewer AND followed_id = :id")
                    .param("id", id).param("viewer", viewer).update();
        }
        return view(id, viewer);
    }

    public People people(String id, boolean followers, String after) {
        requireId(id);
        if (after != null) requireId(after);
        view(id, null);
        String side = followers ? "follower_id" : "followed_id";
        String owner = followers ? "followed_id" : "follower_id";
        List<Author> rows = db.sql("SELECT " + AUTHORS + " FROM member_follow f"
                + " JOIN member_account m ON m.id = f." + side
                + " LEFT JOIN member_profile p ON p.member_id = m.id"
                + " WHERE f." + owner + " = :id AND m.id > :after ORDER BY m.id LIMIT 25")
                .param("id", id).param("after", after == null ? "0" : after).query((rs, index) -> author(rs)).list();
        return new People(rows.stream().limit(24).toList(), rows.size() > 24 ? rows.get(23).id() : null);
    }

    public Map<String, Author> articleAuthors() {
        return db.sql("SELECT 'post' AS type, i.id AS slug, " + AUTHORS + """
                FROM community_post i JOIN member_account m ON m.id = i.author_id
                LEFT JOIN member_profile p ON p.member_id = m.id
                WHERE i.private_at IS NULL AND i.deleted_at IS NULL AND i.withdrawn_at IS NULL AND i.hidden_at IS NULL
                """).query((rs, index) -> Map.entry(rs.getString("type") + "/" + rs.getString("slug"), author(rs)))
                .list().stream().collect(java.util.stream.Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    }

    public Optional<Author> articleAuthor(String type, String slug) {
        return db.sql("SELECT " + AUTHORS + """
                FROM content_item i JOIN member_account m ON m.id = i.author_id
                LEFT JOIN member_profile p ON p.member_id = m.id
                WHERE i.type = :type AND i.slug = :slug AND i.published_revision IS NOT NULL
                """).param("type", type).param("slug", slug).query((rs, index) -> author(rs)).optional();
    }

    static void requireId(String id) {
        if (id == null || !ID.matcher(id).matches()) throw missing();
    }

    private static String field(String input, int maximum, String label) {
        if (input == null || input.isBlank()) return null;
        String value = input.strip();
        if (value.length() > maximum) throw bad(label + "最多 " + maximum + " 字");
        return value;
    }

    static Author author(ResultSet rs) throws SQLException {
        return new Author(rs.getString("id"), rs.getString("nickname"), avatar(rs.getString("avatar_path")), rs.getBoolean("official"));
    }

    public static String avatar(String path) {
        return path == null ? null : "/api/media/" + path;
    }

    public record Author(String id, String nickname, String avatarUrl, boolean official) {}
    public record Profile(Author author, String bio, boolean publicLikes, boolean publicBookmarks,
                          long followingCount, long followerCount, boolean following, boolean followsViewer, boolean canBeFollowed) {}
    public record Settings(String nickname, String bio, String avatarUrl, String email, String phone, String gender,
                           String country, String region, String address, String birthday, Boolean publicLikes, Boolean publicBookmarks) {}
    public record People(List<Author> items, String nextCursor) {}
}
