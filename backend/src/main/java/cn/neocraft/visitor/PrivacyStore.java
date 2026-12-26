package cn.neocraft.visitor;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Duration;
import java.util.HexFormat;

@Service
public class PrivacyStore {
    public static final Duration LEGACY_RETENTION = Duration.ofDays(180);
    private final JdbcTemplate db;
    private final byte[] secret;
    private final String version;

    public PrivacyStore(JdbcTemplate db, @Value("${site.visitor-key}") String secret,
                        @Value("${site.consent-version}") String version) {
        if (secret.length() < 32 || !version.matches("[a-zA-Z0-9.-]{1,60}")) throw new IllegalArgumentException("Invalid privacy configuration");
        this.db = db;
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

