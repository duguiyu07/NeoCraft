package cn.neocraft.community;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.missing;

@Service
class ProfileFeed {
    private static final int PAGE_SIZE = 20;
    private final JdbcClient db;
    private final Profiles profiles;

    ProfileFeed(JdbcClient db, Profiles profiles) {
        this.db = db;
        this.profiles = profiles;
    }

    @Transactional(readOnly = true)
    public Page read(String owner, String viewer, String tab, String before) {
        Profiles.Profile profile = profiles.view(owner, viewer);
        boolean owns = owner.equals(viewer);
        if (!owns && ("liked".equals(tab) && !profile.publicLikes()
                || "bookmarked".equals(tab) && !profile.publicBookmarks())) throw missing();

        String relation = switch (tab) {
            case "published" -> null;
            case "liked" -> "post_like";
            case "bookmarked" -> "post_bookmark";
            default -> throw missing();
        };
        String timestamp = switch (tab) {
            case "liked" -> "COALESCE(r.liked_at, 0)";
            case "bookmarked" -> "r.saved_at";
            default -> null;
        };
        Cursor cursor = Cursor.parse(before);
        String posts = """
                SELECT 'post' AS content_type, p.id AS content_id, p.title, p.summary,
                    NULLIF(JSON_UNQUOTE(JSON_EXTRACT(p.images_json, '$[0].src')), 'null') AS cover_url,
                    NULLIF(JSON_UNQUOTE(JSON_EXTRACT(p.images_json, '$[0].alt')), 'null') AS cover_alt,
                    COALESCE(u.nickname, m.username) AS author, p.author_id, u.avatar_path, g.official, p.published_at, p.private_at,
                """ + (timestamp == null ? " p.published_at" : timestamp) + """
                    AS sort_at
                FROM community_post p JOIN member_account m ON m.id = p.author_id
                JOIN member_group g ON g.id = m.group_id
                LEFT JOIN member_profile u ON u.member_id = m.id
                """ + join(relation, "'post'", "p.id") + """
                WHERE p.id <> 'privacy' AND p.hidden_at IS NULL AND p.withdrawn_at IS NULL AND p.deleted_at IS NULL
                    AND (p.private_at IS NULL OR p.author_id = :viewer)
                """ + (relation == null ? " AND p.author_id = :owner" : "");
        List<Row> rows = db.sql("SELECT * FROM (" + posts + """
                ) cards
                WHERE (sort_at, content_type, content_id) < (:time, :type, :id)
                ORDER BY sort_at DESC, content_type DESC, content_id DESC LIMIT :limit
                """).param("owner", owner).param("viewer", viewer).param("time", cursor.time())
                .param("type", cursor.type()).param("id", cursor.id()).param("limit", PAGE_SIZE + 1)
                .query((rs, index) -> new Row(new Card(rs.getString("content_type"), rs.getString("content_id"),
                        rs.getString("title"), rs.getString("summary"), rs.getString("cover_url"), rs.getString("cover_alt"),
                        rs.getString("author"), new Profiles.Author(rs.getString("author_id"), rs.getString("author"),
                                Profiles.avatar(rs.getString("avatar_path")), rs.getBoolean("official")), rs.getLong("published_at"), rs.getObject("private_at", Long.class)),
                        rs.getLong("sort_at"))).list();
        String next = null;
        if (rows.size() > PAGE_SIZE) {
            Row tail = rows.get(PAGE_SIZE - 1);
            next = tail.time() + ":" + tail.card().type() + ":" + tail.card().id();
        }
        return new Page(rows.stream().limit(PAGE_SIZE).map(Row::card).toList(), next);
    }

    private static String join(String relation, String type, String id) {
        if (relation == null) return "";
        return " JOIN " + relation + " r ON r.content_type = " + type
                + " AND r.content_id = " + id + " AND r.member_id = :owner ";
    }

    public record Card(String type, String id, String title, String summary, String coverUrl, String coverAlt,
                       String author, Profiles.Author authorProfile, long publishedAt, Long privateAt) {}
    public record Page(List<Card> items, String nextCursor) {}
    private record Row(Card card, long time) {}

    private record Cursor(long time, String type, String id) {
        static Cursor parse(String before) {
            if (before == null) return new Cursor(Long.MAX_VALUE, "", "");
            String[] parts = before.split(":", -1);
            if (parts.length != 3 || !"post".equals(parts[1])
                    || !parts[2].matches("[a-z0-9][a-z0-9-]{0,95}")) throw bad("分页参数无效");
            try {
                long time = Long.parseLong(parts[0]);
                if (time >= 0) return new Cursor(time, parts[1], parts[2]);
            } catch (NumberFormatException invalid) {
                throw bad("分页参数无效");
            }
            throw bad("分页参数无效");
        }
    }
}
