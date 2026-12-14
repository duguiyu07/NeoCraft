package cn.neocraft.visitor;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Clock;
import java.time.Duration;
import java.util.HexFormat;

@Service
public class PrivacyStore {
    public static final Duration LEGACY_RETENTION = Duration.ofDays(180);
    private final JdbcTemplate db;
    private final Clock clock;
    private final byte[] secret;
    private final String version;

    public PrivacyStore(JdbcTemplate db, Clock clock, @Value("${site.visitor-key}") String secret,
                        @Value("${site.consent-version}") String version) {
        if (secret.length() < 32 || !version.matches("[a-zA-Z0-9.-]{1,60}")) throw new IllegalArgumentException("Invalid privacy configuration");
        this.db = db;
        this.clock = clock;
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        this.version = version;
    }

    public String policy(String provider) {
        return version + "|read1|" + provider;
    }

    public String statsPolicy() {
        return version;
    }

    public String digest(String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException(error);
        }
    }

    public Visitor forMember(String member) {
        return find("member_id", member, false);
    }

    public Visitor lock(String id) {
        return find("id", id, true);
    }

    private Visitor find(String column, String value, boolean lock) {
        return db.query("""
                SELECT id, ai, analytics, ai_policy, stats_policy, ai_rev, analytics_rev
                FROM visitor_preference WHERE %s = ?
                """.formatted(column) + (lock ? " FOR UPDATE" : ""),
                (row, i) -> new Visitor(row.getString(1), row.getBoolean(2), row.getBoolean(3), row.getString(4),
                        row.getString(5), row.getLong(6), row.getLong(7)), value)
                .stream().findFirst().orElse(null);
    }

    // Called in the same transaction as account creation or authenticated renewal.
    public void accept(String member, String provider) {
        db.update("""
                INSERT INTO visitor_preference(id, member_id, ai, analytics, ai_policy, stats_policy, ai_rev, analytics_rev, updated_at)
                VALUES (?, ?, TRUE, TRUE, ?, ?, 1, 1, ?)
                ON DUPLICATE KEY UPDATE ai=TRUE, analytics=TRUE, ai_policy=?, stats_policy=?,
                    ai_rev=ai_rev+1, analytics_rev=analytics_rev+1, updated_at=?
                """, digest("agreement:" + member), member, policy(provider), version, clock.millis(),
                policy(provider), version, clock.millis());
    }

    public record Visitor(String id, boolean ai, boolean analytics, String aiPolicy, String statsPolicy,
                          long aiRev, long analyticsRev) {
        public boolean permitsAi(String expected) {
            return ai && aiPolicy.equals(expected);
        }

        public boolean permitsStats(String expected) {
            return analytics && statsPolicy.equals(expected);
        }
    }
}

