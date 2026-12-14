package cn.neocraft.community;

import cn.neocraft.content.ArticleText;
import cn.neocraft.guide.TextCards;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.conflict;
import static cn.neocraft.api.ApiErrors.missing;
import static cn.neocraft.community.PostData.*;

@Service
public class Posts {
    private static final TypeReference<List<String>> TAGS = new TypeReference<>() {};
    private static final TypeReference<List<Picture>> IMAGES = new TypeReference<>() {};
    private static final String COLUMNS = """
            p.seq, p.id, p.title, p.summary, p.author_id, COALESCE(u.nickname, a.username) AS username,
            u.avatar_path, (SELECT official FROM member_group WHERE id=a.group_id) AS official, p.private_at, p.hidden_at, p.tags_json, p.location_json,
            p.published_at, p.updated_at, p.withdrawn_at, p.revision, p.images_json, p.ip_region, c.result_json, c.due_at,
            """;
    private static final String FROM = """
             FROM community_post p JOIN member_account a ON a.id = p.author_id
             LEFT JOIN member_profile u ON u.member_id = a.id
             LEFT JOIN post_text_card c ON c.content_type = 'post' AND c.content_id = p.id
                                        AND c.revision = CAST(p.revision AS CHAR)
            """;
    private final JdbcClient db;
    private final ObjectMapper json;
    private final Clock clock;
    private final PostMedia media;
    private final TextCards cards;

    public Posts(JdbcClient db, ObjectMapper json, Clock clock, PostMedia media, TextCards cards) {
        this.db = db;
        this.json = json;
        this.clock = clock;
        this.media = media;
        this.cards = cards;
    }

    public Feed feed(Long before, int size) {
        return browse(before, size, "");
    }

    public Feed discover(Long before, int size, String query) {
        if (query.length() > 160) throw bad("关键词最多 160 个字符");
        return browse(before, size, query.strip());
    }

    private Feed browse(Long before, int size, String keyword) {
        if (before != null && before <= 0 || size < 1 || size > 30) throw bad("分页参数无效");
        List<Row> rows = db.sql("SELECT " + COLUMNS + " NULL AS markdown" + FROM + """
                WHERE p.withdrawn_at IS NULL AND p.deleted_at IS NULL AND p.private_at IS NULL AND p.hidden_at IS NULL
                    AND (:keyword = '' OR LOCATE(:keyword, p.title) > 0 OR LOCATE(:keyword, p.markdown) > 0)
                    AND p.seq < :before
                ORDER BY p.seq DESC LIMIT :limit
                """).param("keyword", keyword)
                .param("before", before == null ? Long.MAX_VALUE : before).param("limit", size + 1)
                .query(this::row).list();
        String cursor = rows.size() > size ? Long.toString(rows.get(size - 1).seq) : null;
        return new Feed(rows.stream().limit(size).map(Row::post).toList(), cursor);
    }

    public List<Marker> markers() {
        return db.sql("""
                SELECT id, title, location_json FROM community_post
                WHERE location_json IS NOT NULL AND hidden_at IS NULL AND withdrawn_at IS NULL AND deleted_at IS NULL AND private_at IS NULL
                ORDER BY seq DESC
                """).query((rs, index) -> new Marker("post", rs.getString("id"), rs.getString("title"),
                json.readValue(rs.getString("location_json"), Location.class))).list();
    }

    public Feed mine(String author, Long before, int size) {
        if (before != null && before <= 0 || size < 1 || size > 30) throw bad("分页参数无效");
        List<Row> rows = db.sql("SELECT " + COLUMNS + " NULL AS markdown" + FROM + """
                WHERE p.author_id = :author AND p.deleted_at IS NULL AND p.seq < :before ORDER BY p.seq DESC LIMIT :limit
                """).param("author", author).param("before", before == null ? Long.MAX_VALUE : before)
                .param("limit", size + 1).query(this::row).list();
        String cursor = rows.size() > size ? Long.toString(rows.get(size - 1).seq) : null;
        return new Feed(rows.stream().limit(size).map(Row::post).toList(), cursor);
    }

    public Post published(String id, String viewer) {
        return db.sql("SELECT " + COLUMNS + " p.markdown" + FROM + """
                        WHERE p.id = :id AND p.withdrawn_at IS NULL AND p.deleted_at IS NULL
                            AND ((p.hidden_at IS NULL AND p.private_at IS NULL) OR p.author_id = :viewer)
                        """).param("id", id).param("viewer", viewer).query(this::row).optional()
                .map(Row::post).orElseThrow(() -> missing());
    }

    public Post own(String id, String author) {
        return authored(id, author).orElseThrow(() -> missing());
    }

    @Transactional
    public Post publish(String author, Input input, String ipRegion) {
        String id = validId(input.requestId());
        if (!id.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")) throw bad("请求编号无效");
        Draft draft = validate(input, media.validate(author, input.images()));
        try {
            db.sql("""
                    INSERT INTO community_post (id, author_id, title, summary, markdown, tags_json,
                                                location_json, published_at, updated_at, images_json, ip_region)
                    VALUES (:id, :author, :title, :summary, :markdown, :tags, :location, :time, :time, :images, :region)
                    """).params(values(id, author, draft)).param("location", serialize(draft.location))
                    .param("region", ipRegion).update();
        } catch (DuplicateKeyException duplicate) {
            return authored(id, author).orElseThrow(() -> conflict("请求已使用，请重新打开发布页"));
        }
        saveAttachments(id, 1, draft);
        return own(id, author);
    }

    @Transactional
    public Post edit(String id, String author, Input input) {
        validId(id);
        int revision = input.revision() == null ? 0 : input.revision();
        if (revision < 1) throw bad("请重新打开贴文后再编辑");
        List<Picture> images = input.images() == null ? own(id, author).images() : media.validate(author, input.images());
        Draft draft = validate(input, images);
        int updated = db.sql("""
                UPDATE community_post
                SET title = :title, summary = :summary, markdown = :markdown,
                    tags_json = IF(:preserveTags, tags_json, :tags),
                    location_json = :location, images_json = :images, updated_at = :time, revision = revision + 1
                WHERE id = :id AND author_id = :author AND withdrawn_at IS NULL AND deleted_at IS NULL AND revision = :revision
                """).params(values(id, author, draft)).param("location", serialize(draft.location))
                .param("preserveTags", input.tags() == null).param("revision", revision).update();
        if (updated != 1) throw conflict(own(id, author).withdrawnAt() == null
                ? "贴文已在另一窗口修改，请重新打开后编辑" : "这篇贴文已经撤回");
        // A direct edit supersedes the published snapshot, never its revision history.
        db.sql("UPDATE content_item SET published_revision=NULL WHERE slug=?").param(id).update();
        db.sql("DELETE FROM content_index WHERE slug=?").param(id).update();
        saveAttachments(id, revision + 1, draft);
        return own(id, author);
    }

    @Transactional
    public Post withdraw(String id, String author) {
        long now = clock.millis();
        int updated = db.sql("""
                UPDATE community_post SET withdrawn_at = :now, updated_at = :now, revision = revision + 1
                WHERE id = :id AND author_id = :author AND withdrawn_at IS NULL AND deleted_at IS NULL
                """).param("now", now).param("id", id).param("author", author).update();
        if (updated != 0) cards.remove("post", id);
        return own(id, author);
    }

    @Transactional
    public Post visibility(String id, String author, boolean privatePost) {
        validId(id);
        db.sql("""
                UPDATE community_post SET private_at = IF(:privatePost, COALESCE(private_at, :now), NULL)
                WHERE id = :id AND author_id = :author AND withdrawn_at IS NULL AND deleted_at IS NULL
                """).param("privatePost", privatePost).param("now", clock.millis()).param("id", id)
                .param("author", author).update();
        Post post = own(id, author);
        if (post.withdrawnAt() != null) throw missing();
        return post;
    }

    @Transactional
    public void delete(String id, String author) {
        validId(id);
        boolean owns = db.sql("SELECT EXISTS(SELECT 1 FROM community_post WHERE id = :id AND author_id = :author)")
                .param("id", id).param("author", author).query(Boolean.class).single();
        if (!owns) throw missing();
        int deleted = db.sql("""
                UPDATE community_post SET deleted_at = :now, updated_at = :now
                WHERE id = :id AND author_id = :author AND deleted_at IS NULL
                """).param("now", clock.millis()).param("id", id).param("author", author).update();
        if (deleted != 0) cards.remove("post", id);
    }

    private void saveAttachments(String id, int revision, Draft draft) {
        media.replace(id, draft.images());
        cards.schedule("post", id, Integer.toString(revision), draft.title(), draft.markdown(), draft.images().isEmpty());
    }

    private Optional<Post> authored(String id, String author) {
        return db.sql("SELECT " + COLUMNS + " p.markdown" + FROM + "WHERE p.id = :id AND p.author_id = :author AND p.deleted_at IS NULL")
                .param("id", id).param("author", author).query(this::row).optional().map(Row::post);
    }

    private Map<String, ?> values(String id, String author, Draft draft) {
        return Map.of("id", id, "author", author, "title", draft.title, "summary", draft.summary,
                "markdown", draft.markdown, "tags", json.writeValueAsString(draft.tags), "time", clock.millis(),
                "images", json.writeValueAsString(draft.images));
    }

    private String serialize(Location location) {
        return location == null ? null : json.writeValueAsString(location);
    }

    private Row row(ResultSet rs, int index) throws SQLException {
        String savedLocation = rs.getString("location_json");
        String images = rs.getString("images_json");
        String card = rs.getString("result_json");
        return new Row(rs.getLong("seq"), new Post(rs.getString("id"), rs.getString("title"),
                rs.getString("summary"), rs.getString("markdown"), rs.getString("username"),
                json.readValue(rs.getString("tags_json"), TAGS),
                savedLocation == null ? null : json.readValue(savedLocation, Location.class),
                rs.getLong("published_at"), rs.getLong("updated_at"), rs.getObject("withdrawn_at", Long.class),
                rs.getInt("revision"), images == null ? List.of() : json.readValue(images, IMAGES),
                rs.getString("ip_region"), card == null ? null : json.readValue(card, TextCards.Card.class),
                rs.getObject("due_at") != null,
                new Profiles.Author(rs.getString("author_id"), rs.getString("username"),
                        Profiles.avatar(rs.getString("avatar_path")), rs.getBoolean("official")), rs.getObject("private_at", Long.class),
                rs.getObject("hidden_at", Long.class)));
    }

    private static Draft validate(Input input, List<Picture> images) {
        String title = required(input.title(), 120, "请输入 1 至 120 字的标题");
        String markdown = required(input.markdown(), 60_000, "请输入 Markdown 正文，长度上限为 60000 字符");
        ArticleText.requireText(markdown);
        LinkedHashSet<String> tags = new LinkedHashSet<>();
        if (input.tags() != null) {
            if (input.tags().size() > 5) throw bad("最多可以添加 5 个标签");
            for (String tag : input.tags()) tags.add(required(tag, 24, "标签需为 1 至 24 个字符"));
        }
        return new Draft(title, summary(markdown), markdown, List.copyOf(tags),
                location(input.location()), images);
    }

    private static Location location(Location place) {
        if (place == null) return null;
        Places.checkCoordinates(place.longitude(), place.latitude());
        Region region = place.region();
        return new Location(required(place.name(), 160, "请输入地点名称"), place.longitude(), place.latitude(),
                region == null ? new Region("", "", "", "") : new Region(
                        Places.regionKey(region.country()), Places.regionKey(region.province()),
                        Places.regionKey(region.city()), Places.regionKey(region.district())));
    }

    private static String required(String raw, int maximum, String message) {
        String value = raw == null ? "" : raw.strip();
        if (value.isBlank() || value.length() > maximum) throw bad(message);
        return value;
    }

    private static String summary(String text) {
        String plain = text.replaceAll("!?\\[([^\\]\\n]*)\\]\\([^\\n)]*\\)", "$1")
                .replaceAll("(?m)^\\s{0,3}([#>]+|[-*+] )\\s*", "")
                .replaceAll("[*_~`]", "").replaceAll("\\s+", " ").strip();
        int length = plain.codePointCount(0, plain.length());
        return length <= 160 ? plain : plain.substring(0, plain.offsetByCodePoints(0, 160)) + "…";
    }

    private static String validId(String id) {
        if (id == null || !id.matches("[a-z0-9][a-z0-9-]{0,95}")) throw bad("贴文编号无效");
        return id;
    }

    private record Draft(String title, String summary, String markdown, List<String> tags,
                         Location location, List<Picture> images) {}
    private record Row(long seq, Post post) {}
}
