package cn.neocraft.operations;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.util.UUID;

@Component
@ConditionalOnProperty(name = "site.demo-events", havingValue = "true")
public class DemoOperations implements ApplicationRunner {
    private final JdbcTemplate db;
    private final Clock clock;

    public DemoOperations(JdbcTemplate db, Clock clock) {
        this.db = db;
        this.clock = clock;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (Boolean.TRUE.equals(db.queryForObject("SELECT demo_seeded FROM operation_maintenance WHERE id = 1 FOR UPDATE", Boolean.class))) {
            return;
        }
        String visitor = "de".repeat(32);
        long now = clock.millis();
        db.update("""
                INSERT INTO visitor_preference(id, ai, analytics, ai_policy, stats_policy, ai_rev, analytics_rev, updated_at)
                VALUES (?, false, false, 'demo', 'demo', 1, 1, ?)
                """, visitor, now);
        for (int days : new int[]{1, 4, 13, 24, 47, 62}) {
            long timestamp = now - Duration.ofDays(days).toMillis();
            db.update("""
                    INSERT INTO operation_event(visitor, event_id, created_at, day, kind, label, region, browser, os, device)
                    VALUES (?, ?, ?, ?, 'page_view', ?, '示例地区', 'Chrome', 'Windows', '电脑')
                    """, visitor, UUID.randomUUID().toString(), timestamp, OperationsStore.day(timestamp),
                    days % 2 == 0 ? "/content/post/longquan-celadon/" : "/");
        }
        db.update("UPDATE operation_maintenance SET demo_seeded = TRUE WHERE id = 1");
    }
}

