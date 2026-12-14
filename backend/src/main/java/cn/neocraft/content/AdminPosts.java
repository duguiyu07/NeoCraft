package cn.neocraft.content;

import cn.neocraft.security.AdminSession;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.security.SecurityConfig.*;

@RestController
@RequestMapping("/admin/api/posts")
public class AdminPosts {
    // Redact before applying filters so searches cannot reveal private content.
    private static final String MEMBER = """
            SELECT p.id AS slug, 'post' AS type,
                IF(p.private_at IS NULL, g.official, NULL) AS official,
                FALSE AS versioned,
                IF(p.private_at IS NULL, p.title, NULL) AS title,
                IF(p.private_at IS NULL, author.username, NULL) AS username,
                IF(p.private_at IS NULL, (SELECT nickname FROM member_profile WHERE member_id=p.author_id), NULL) AS nickname,
                IF(p.private_at IS NULL, p.tags_json, NULL) AS tags,
                IF(p.private_at IS NULL, p.location_json->>'$.region.province', NULL) AS province,
                IF(p.hidden_at IS NULL, 'published', 'unlisted') AS status,
                COALESCE(p.hidden_at, p.updated_at) AS changed
            """ + ModerationApi.SCOPE;

    private static final String VERSIONS = """
            SELECT i.slug, i.type, (SELECT official FROM member_group WHERE id=a.group_id) AS official,
                TRUE AS versioned, i.draft_title AS title, a.username, u.nickname,
                CAST(i.draft_tags AS CHAR CHARACTER SET utf8mb4) AS tags, v.name AS province,
                CASE WHEN i.published_revision=i.draft_revision THEN 'published'
                    WHEN i.published_revision IS NOT NULL THEN 'updated'
                    WHEN EXISTS (SELECT 1 FROM content_audit t WHERE t.type=i.type AND t.slug=i.slug
                        AND t.operation='unpublish') THEN 'unlisted' ELSE 'draft' END AS status,
                COALESCE((SELECT t.created_at FROM content_audit t WHERE t.type=i.type AND t.slug=i.slug
                    ORDER BY t.id DESC LIMIT 1), r.created_at) AS changed
            FROM content_item i
            JOIN content_revision r ON r.type=i.type AND r.slug=i.slug AND r.revision=i.draft_revision
            LEFT JOIN member_account a ON a.id=i.author_id
            LEFT JOIN member_profile u ON u.member_id=a.id
            LEFT JOIN province v ON v.code=i.draft_province
            LEFT JOIN community_post cp ON cp.id=i.slug WHERE cp.private_at IS NULL AND cp.deleted_at IS NULL
            """;

    record Row(String slug, String type, Boolean official, boolean versioned, String title, String username, String nickname,
               String tags, String province, String status, long changed) {}
    record Page(List<Row> items, long total) {}

    private final JdbcClient db;
    public AdminPosts(JdbcClient db) { this.db = db; }

    @GetMapping
    Page list(Authentication user, 
              @RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "") String author,
              @RequestParam(defaultValue = "") String tag, @RequestParam(defaultValue = "") String province,
              @RequestParam(defaultValue = "") String status,
              @RequestParam(defaultValue = "") String source, @RequestParam(defaultValue = "0") long since,
              @RequestParam(defaultValue = "0") long until, @RequestParam(defaultValue = "0") int page,
              @RequestParam(defaultValue = "false") boolean oldest) {
        if (page < 0 || since < 0 || until < 0 || (until > 0 && since >= until)
                || List.of(q, author, tag, province, status, source).stream().anyMatch(value -> value.length() > 200))
            throw bad("请检查日期范围和筛选条件");
        var sources = new ArrayList<String>();
        var params = new HashMap<String, Object>();
        if (AdminSession.can(user, MODERATE)) {
            sources.add(MEMBER + (AdminSession.can(user, EDIT) || AdminSession.can(user, PUBLISH)
                    ? " AND (p.private_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM content_item i WHERE i.slug=p.id))" : ""));
            params.put("actor", user.getName());
        }
        if (AdminSession.can(user, EDIT) || AdminSession.can(user, PUBLISH)) {
            sources.add(VERSIONS);
        }
        if (sources.isEmpty()) return new Page(List.of(), 0);
        String matched = " FROM (" + String.join(" UNION ALL ", sources) + ") posts WHERE 1=1";
        if (!source.isBlank()) {
            if (!List.of("member", "official").contains(source)) throw bad("发布者筛选条件无效");
            matched += " AND official=:official";
            params.put("official", source.equals("official"));
        }
        if (!q.isBlank()) {
            matched += " AND (LOCATE(LOWER(:q),LOWER(title))>0 OR LOCATE(:q,slug)>0)";
            params.put("q", q.strip());
        }
        if (!author.isBlank()) {
            matched += " AND (LOCATE(LOWER(:author),LOWER(username))>0 OR LOCATE(LOWER(:author),LOWER(nickname))>0)";
            params.put("author", author.strip());
        }
        if (!tag.isBlank()) {
            matched += " AND LOCATE(LOWER(:tag),LOWER(tags))>0";
            params.put("tag", tag.strip());
        }
        if (!province.isBlank()) {
            matched += " AND LOCATE(:province,province)>0";
            params.put("province", province.strip());
        }
        if (!status.isBlank()) {
            matched += " AND status=:status";
            params.put("status", status);
        }
        if (since > 0) {
            matched += " AND changed>=:since";
            params.put("since", since);
        }
        if (until > 0) {
            matched += " AND changed<:until";
            params.put("until", until);
        }
        long total = db.sql("SELECT COUNT(*)" + matched).params(params).query(Long.class).single();
        String order = " ORDER BY changed " + (oldest ? "ASC" : "DESC") + ", type, slug LIMIT 20 OFFSET :offset";
        var rows = db.sql("SELECT *" + matched + order).params(params).param("offset", page * 20L).query(Row.class).list();
        return new Page(rows, total);
    }
}
