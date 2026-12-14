package cn.neocraft.content;

import cn.neocraft.community.PostData.Picture;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.security.Principal;
import java.time.Clock;
import java.util.List;

import static cn.neocraft.api.ApiErrors.*;

@RestController
@RequestMapping("/admin/api/moderation")
public class ModerationApi {
    // Reuse the same scope for results, direct links, attachments and locked mutations.
    static final String SCOPE = """
             FROM community_post p
             JOIN member_account author ON author.id = p.author_id
             JOIN member_group g ON g.id = author.group_id
             JOIN member_account actor ON actor.id = :actor
             JOIN member_group staff ON staff.id = actor.group_id
             JOIN moderation_target scope ON scope.manager_id = actor.group_id AND scope.author_group_id = g.id
             WHERE staff.can_admin AND staff.can_moderate
               AND p.deleted_at IS NULL AND p.withdrawn_at IS NULL
               AND (p.private_at IS NULL OR p.hidden_at IS NOT NULL)
            """;
    private final JdbcClient db;
    private final ObjectMapper json;
    private final ContentStorage storage;
    private final Clock clock;

    public ModerationApi(JdbcClient db, ObjectMapper json, ContentStorage storage, Clock clock) {
        this.db = db;
        this.json = json;
        this.storage = storage;
        this.clock = clock;
    }

    record Item(String id, String title, String username, Long hiddenAt) {}
    record Detail(String markdown, List<Picture> images) {}
    record Decision(Boolean hidden) {}
    record State(Long hiddenAt) {}

    private JdbcClient.StatementSpec scoped(Principal principal, String select, String condition) {
        return db.sql(select + SCOPE + condition)
                .param("actor", principal.getName());
    }

    @GetMapping
    List<Item> list(Principal principal, @RequestParam(defaultValue = "0") int page,
                    @RequestParam(defaultValue = "false") boolean hidden) {
        if (page < 0) throw bad("分页参数无效");
        return scoped(principal, """
                SELECT p.id, IF(p.private_at IS NULL, p.title, NULL) AS title,
                       IF(p.private_at IS NULL, author.username, NULL) AS username, p.hidden_at
                """, " AND (p.hidden_at IS NOT NULL) = :hidden ORDER BY p.seq DESC LIMIT 21 OFFSET :offset")
                .param("hidden", hidden).param("offset", page * 20L).query(Item.class).list();
    }

    @GetMapping("/{id}")
    Detail detail(Principal principal, @PathVariable String id) {
        return scoped(principal, "SELECT p.markdown, COALESCE(p.images_json, JSON_ARRAY())", " AND p.id = :id AND p.private_at IS NULL")
                .param("id", id).query((row, index) -> new Detail(row.getString(1),
                        json.readValue(row.getString(2), new TypeReference<List<Picture>>() {})))
                .optional().orElseThrow(() -> missing());
    }

    @GetMapping("/{id}/media/{*path}")
    ResponseEntity<FileSystemResource> media(Principal principal, @PathVariable String id, @PathVariable String path) {
        String asset = ContentStorage.asset("/api/media" + path);
        scoped(principal, "SELECT p.id", """
                AND p.id = :id AND p.private_at IS NULL
                AND EXISTS (SELECT 1 FROM community_post_media WHERE post_id = p.id AND path = :path)
                """).param("id", id).param("path", asset).query(String.class).optional().orElseThrow(() -> missing());
        return ContentApi.mediaResponse(storage.media(asset));
    }

    @PutMapping("/{id}")
    @Transactional
    public void moderate(Principal principal, @PathVariable String id, @RequestBody Decision input) {
        if (input.hidden == null) throw bad("请选择操作");
        State state = scoped(principal, "SELECT p.hidden_at", " AND p.id = :id FOR UPDATE")
                .param("id", id).query(State.class).optional().orElseThrow(() -> missing());
        if (input.hidden == (state.hiddenAt != null)) return;
        long now = clock.millis();
        db.sql("UPDATE community_post SET hidden_at = :time WHERE id = :id")
                .param("time", input.hidden ? now : null).param("id", id).update();
        db.sql("INSERT INTO post_moderation (post_id, actor_id, hidden, changed_at) VALUES (?, ?, ?, ?)")
                .params(id, principal.getName(), input.hidden, now).update();
    }
}
