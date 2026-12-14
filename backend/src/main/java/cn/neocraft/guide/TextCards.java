package cn.neocraft.guide;

import cn.neocraft.operations.OperationsStore;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.util.List;

@Service
public class TextCards {
    private final JdbcClient db;
    private final Clock clock;
    private final ObjectMapper json;
    private final AgentClient agent;
    private final OperationsStore operations;

    public TextCards(JdbcClient db, Clock clock, ObjectMapper json, AgentClient agent, OperationsStore operations) {
        this.operations = operations;
        this.db = db;
        this.clock = clock;
        this.json = json;
        this.agent = agent;
    }

    public void schedule(String type, String id, String revision, String title, String markdown, boolean noImages) {
        if (!noImages) {
            remove(type, id);
            return;
        }
        db.sql("DELETE FROM post_text_card WHERE content_type = :type AND content_id = :id AND revision <> :revision")
                .param("type", type).param("id", id).param("revision", revision).update();
        db.sql("""
                INSERT IGNORE INTO post_text_card (content_type, content_id, revision, title, body, due_at)
                VALUES (:type, :id, :revision, :title, :body, :now)
                """).param("type", type).param("id", id).param("revision", revision).param("title", title)
                .param("body", limit(markdown, 3500)).param("now", clock.millis()).update();
    }

    public void remove(String type, String id) {
        db.sql("DELETE FROM post_text_card WHERE content_type = :type AND content_id = :id")
                .param("type", type).param("id", id).update();
    }

    public State state(String type, String id, String revision) {
        return db.sql("""
                SELECT result_json, due_at FROM post_text_card
                WHERE content_type = :type AND content_id = :id AND revision = :revision
                """).param("type", type).param("id", id).param("revision", revision)
                .query((row, n) -> {
                    String value = row.getString("result_json");
                    return new State(value == null ? null : json.readValue(value, Card.class), row.getObject("due_at") != null);
                }).optional().orElse(new State(null, false));
    }

    @Scheduled(initialDelay = 1500, fixedDelay = 1500)
    public void process() {
        long now = clock.millis();
        Job job = db.sql("""
                SELECT content_type, content_id, revision, title, body, due_at, attempts
                FROM post_text_card WHERE due_at <= :now ORDER BY due_at LIMIT 1
                """).param("now", now).query(Job.class).optional().orElse(null);
        if (job == null) return;
        long lease = now + 35_000;
        String guard = " WHERE content_type = :type AND content_id = :id AND revision = :revision AND due_at = :due";
        int claimed = guarded("UPDATE post_text_card SET due_at = :lease, attempts = attempts + 1" + guard,
                job, job.dueAt()).param("lease", lease).update();
        if (claimed != 1) return;
        Card result = null;
        try {
            if (job.attempts() < 2) {
                var reply = agent.textCard(job.title(), job.body());
                result = checked(new Card(reply.text(), reply.highlights()));
                operations.writeTokens(OperationsStore.day(now), "", reply.provider(), "card", reply.usage());
            }
        } catch (RuntimeException ignored) {
            // Reading keeps using the title or summary until a result is available.
        }
        Long next = result == null && job.attempts() == 0 ? clock.millis() + 20_000 : null;
        guarded("UPDATE post_text_card SET due_at = :next, result_json = :result, body = :body" + guard, job, lease)
                .param("next", next).param("result", result == null ? null : json.writeValueAsString(result))
                .param("body", next == null ? "" : job.body()).update();
    }

    private JdbcClient.StatementSpec guarded(String sql, Job job, long due) {
        return db.sql(sql).param("type", job.contentType()).param("id", job.contentId())
                .param("revision", job.revision()).param("due", due);
    }

    private static Card checked(Card result) {
        if (result == null || result.text() == null || result.text().isBlank()) return null;
        String text = limit(result.text().strip(), 96);
        var highlights = result.highlights() == null ? List.<String>of() : result.highlights().stream()
                .filter(term -> term != null && !term.isBlank() && term.length() <= 24 && text.contains(term))
                .distinct().limit(4).toList();
        return new Card(text, highlights);
    }

    private static String limit(String value, int size) {
        return value.substring(0, value.offsetByCodePoints(0, Math.min(size, value.codePointCount(0, value.length()))));
    }

    record Generation(String text, List<String> highlights, GuideContract.Usage usage, String provider) {}
    public record Card(String text, List<String> highlights) {}
    public record State(Card card, boolean pending) {}
    private record Job(String contentType, String contentId, String revision, String title, String body,
                       long dueAt, int attempts) {}
}
