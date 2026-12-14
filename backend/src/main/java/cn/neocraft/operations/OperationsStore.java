package cn.neocraft.operations;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import cn.neocraft.guide.GuideContract.Usage;
import cn.neocraft.visitor.NetworkProfile.Client;
import cn.neocraft.visitor.PrivacyStore;
import cn.neocraft.visitor.PrivacyStore.Visitor;
import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.missing;

@Service
public class OperationsStore {
    public static final ZoneId SHANGHAI = ZoneId.of("Asia/Shanghai");
    private static final Duration RETENTION = Duration.ofDays(30);
    private static final List<String> KINDS = List.of("page_view", "map_action", "ai_reply", "ai_error", "ai_action", "quota_block");
    private final JdbcTemplate db;
    private final PrivacyStore privacy;
    private final Clock clock;
    private final boolean enabled;

    public OperationsStore(JdbcTemplate db, PrivacyStore privacy, Clock clock, @Value("${site.analytics-enabled}") boolean enabled) {
        this.db = db;
        this.privacy = privacy;
        this.clock = clock;
        this.enabled = enabled;
    }

    public boolean enabled() {
        return enabled;
    }

    @Transactional
    public boolean event(Visitor before, String id, String kind, String label, Client client) {
        if (!allowed(before)) return false;
        Visitor latest = privacy.lock(before.id());
        if (!allowed(latest) || latest.analyticsRev() != before.analyticsRev()) return false;
        writeEvent(before.id(), id, kind, label, client, clock.millis());
        return true;
    }

    public void writeReply(Visitor before, Visitor latest, String session, String id, String user, String answer,
                           String outcome, String action, Client client) {
        if (!allowed(before) || !allowed(latest) || latest.analyticsRev() != before.analyticsRev()) return;
        long now = clock.millis();
        db.update("""
                INSERT IGNORE INTO guide_turn(visitor, session_id, request_id, created_at, user_text, assistant, action_label)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, latest.id(), session, id, now, user, answer, action);
        writeEvent(latest.id(), id + ":ai_reply", "ai_reply", outcome, client, now);
    }

    private boolean allowed(Visitor visitor) {
        return enabled && visitor != null && visitor.permitsStats(privacy.statsPolicy());
    }

    private void writeEvent(String visitor, String id, String kind, String label, Client client, long now) {
        db.update("""
                INSERT IGNORE INTO operation_event(visitor, event_id, created_at, day, kind, label, region, browser, os, device)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, visitor, id, now, day(now), kind, label, client.region(), client.browser(), client.os(), client.device());
    }

    @Scheduled(initialDelay = 15000, fixedDelay = 60000)
    @Transactional
    public void cleanup() {
        db.queryForObject("SELECT id FROM operation_maintenance WHERE id = 1 FOR UPDATE", Integer.class);
        long now = clock.millis();
        long cutoff = now - RETENTION.toMillis();
        db.update("""
                INSERT INTO operation_daily(day, kind, total)
                SELECT day, kind, amount FROM (
                    SELECT day, kind, COUNT(*) AS amount FROM operation_event WHERE created_at <= ? GROUP BY day, kind
                ) historical
                ON DUPLICATE KEY UPDATE total = operation_daily.total + historical.amount
                """, cutoff);
        db.update("DELETE FROM guide_token_daily WHERE usage_day < ?", day(now).minusDays(89));
        db.update("DELETE FROM operation_event WHERE created_at <= ?", cutoff);
        db.update("DELETE FROM guide_turn WHERE created_at <= ?", cutoff);
        db.update("DELETE FROM visitor_preference WHERE member_id IS NULL AND updated_at <= ? AND NOT EXISTS (SELECT 1 FROM operation_event e WHERE e.visitor = visitor_preference.id) AND NOT EXISTS (SELECT 1 FROM guide_turn t WHERE t.visitor = visitor_preference.id)", now - PrivacyStore.LEGACY_RETENTION.toMillis());
    }

    // Operational counters are independent of optional conversation analytics.
    // accountKey is a day-specific HMAC for conversations, empty for server jobs.
    public void writeTokens(LocalDate date, String accountKey, String provider, String purpose, Usage usage) {
        if (usage == null || usage.total() == 0) return;
        if (usage.inputTokens() < 0 || usage.outputTokens() < 0) throw new IllegalArgumentException("Invalid usage");
        db.update("""
                INSERT INTO guide_token_daily (usage_day, account_key, provider, purpose, requests, input_tokens, output_tokens)
                VALUES (?, ?, ?, ?, 1, ?, ?)
                ON DUPLICATE KEY UPDATE requests = requests + 1,
                    input_tokens = input_tokens + ?, output_tokens = output_tokens + ?
                """, date, accountKey, provider, purpose, usage.inputTokens(), usage.outputTokens(),
                usage.inputTokens(), usage.outputTokens());
    }

    public Map<String, Long> accountUsage(LocalDate date, String key) {
        return db.queryForObject("""
                SELECT SUM(requests), SUM(input_tokens), SUM(output_tokens) FROM guide_token_daily
                WHERE usage_day = ? AND account_key = ? AND purpose = 'chat'
                """, (rs, row) -> Map.of("requests", rs.getLong(1), "inputTokens", rs.getLong(2),
                "outputTokens", rs.getLong(3)), date, key);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> stats(int days) {
        if (!List.of(7, 30, 90).contains(days)) throw bad("统计日期范围无效");
        long now = clock.millis();
        LocalDate since = day(now).minusDays(days - 1);
        var daily = new LinkedHashMap<LocalDate, Map<String, Object>>();
        var totals = zeroes();
        for (int i = 0; i < days; i++) {
            LocalDate date = since.plusDays(i);
            Map<String, Object> row = zeroes();
            row.put("day", date.toString());
            daily.put(date, row);
        }
        db.query("""
                SELECT day, kind, SUM(amount) AS amount FROM (
                    SELECT day, kind, COUNT(*) AS amount FROM operation_event WHERE day >= ? GROUP BY day, kind
                    UNION ALL SELECT day, kind, total AS amount FROM operation_daily WHERE day >= ?
                ) source GROUP BY day, kind
                """, row -> {
            Map<String, Object> date = daily.get(row.getObject("day", LocalDate.class));
            String kind = row.getString("kind");
            long value = row.getLong("amount");
            if (date != null && KINDS.contains(kind)) {
                date.put(kind, value);
                totals.put(kind, (long) totals.get(kind) + value);
            }
        }, since, since);
        long cutoff = now - RETENTION.toMillis();
        var stats = new LinkedHashMap<String, Object>();
        stats.put("tokenDaily", db.query("""
                SELECT usage_day, provider, purpose, SUM(requests), SUM(input_tokens), SUM(output_tokens)
                FROM guide_token_daily WHERE usage_day BETWEEN ? AND ?
                GROUP BY usage_day, provider, purpose ORDER BY usage_day DESC, provider, purpose
                """, (rs, row) -> Map.of("day", rs.getString(1), "provider", rs.getString(2), "purpose", rs.getString(3),
                "requests", rs.getLong(4), "inputTokens", rs.getLong(5), "outputTokens", rs.getLong(6)), since, day(now)));
        stats.put("days", days);
        stats.put("totals", totals);
        stats.put("daily", daily.values());
        stats.put("unique", db.queryForObject("""
                SELECT COUNT(DISTINCT visitor) FROM operation_event WHERE day >= ? AND created_at > ? AND kind = 'page_view'
                """, Long.class, since, cutoff));
        stats.put("pages", top("label", since, cutoff));
        stats.put("regions", top("region", since, cutoff));
        stats.put("browsers", top("browser", since, cutoff));
        stats.put("systems", top("os", since, cutoff));
        stats.put("devices", top("device", since, cutoff));
        stats.put("actions", db.queryForList("""
                SELECT label, COUNT(*) AS total FROM operation_event
                WHERE day >= ? AND created_at > ? AND kind = 'ai_reply' AND label <> 'conversation'
                GROUP BY label ORDER BY total DESC, label
                """, since, cutoff));
        return stats;
    }

    public Map<String, Object> sessions(int page) {
        if (page < 1 || page > 500) throw bad("无效页码");
        List<Conversation> rows = db.query("""
                SELECT a.id, a.username, COUNT(*) AS turns, MAX(t.created_at) AS latest
                FROM guide_turn t JOIN visitor_preference v ON t.visitor=v.id
                JOIN member_account a ON a.id=v.member_id WHERE t.created_at > ?
                GROUP BY a.id, a.username ORDER BY latest DESC, a.id LIMIT 21 OFFSET ?
                """, (row, n) -> new Conversation(row.getString(1), row.getString(2), row.getLong(3), row.getLong(4)),
                clock.millis() - RETENTION.toMillis(), (page - 1) * 20);
        return Map.of("items", rows.stream().limit(20).toList(), "hasMore", rows.size() > 20);
    }

    public Map<String, Object> conversation(String key, int page) {
        if (!key.matches("[1-9][0-9]{0,18}")) throw missing();
        if (page < 1 || page > 100000) throw bad("无效页码");
        var turns = db.query("""
                SELECT t.created_at, t.user_text, t.assistant, t.action_label FROM guide_turn t
                JOIN visitor_preference v ON v.id=t.visitor
                WHERE v.member_id=? AND t.created_at > ?
                ORDER BY t.created_at DESC, t.request_id DESC LIMIT 101 OFFSET ?
                """, (row, n) -> new Turn(row.getLong(1), row.getString(2), row.getString(3), row.getString(4)),
                key, clock.millis() - RETENTION.toMillis(), (page - 1) * 100);
        if (turns.isEmpty()) throw missing();
        return Map.of("items", turns.subList(0, Math.min(100, turns.size())).reversed(), "hasMore", turns.size() > 100);
    }

    private List<Map<String, Object>> top(String field, LocalDate since, long cutoff) {
        return db.queryForList("SELECT " + field + " AS label, COUNT(*) AS total FROM operation_event"
                + " WHERE day >= ? AND created_at > ? AND kind = 'page_view' GROUP BY " + field
                + " ORDER BY total DESC, label LIMIT 10", since, cutoff);
    }

    private static Map<String, Object> zeroes() {
        var map = new LinkedHashMap<String, Object>();
        KINDS.forEach(kind -> map.put(kind, 0L));
        return map;
    }

    public static LocalDate day(long time) {
        return Instant.ofEpochMilli(time).atZone(SHANGHAI).toLocalDate();
    }

    public record Conversation(String key, String username, long turns, long last) {}
    public record Turn(long created, String user, String assistant, String action) {}
}

