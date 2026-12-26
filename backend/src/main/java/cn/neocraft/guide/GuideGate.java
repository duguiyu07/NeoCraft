package cn.neocraft.guide;

import cn.neocraft.operations.OperationsStore;
import cn.neocraft.visitor.NetworkProfile.Client;
import cn.neocraft.visitor.PrivacyStore;
import cn.neocraft.visitor.PrivacyStore.Visitor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.util.Set;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.guide.GuideContract.*;
import static org.springframework.http.HttpStatus.FORBIDDEN;

@Service
public class GuideGate {
    private static final Set<String> MODES = Set.of("all", "off", "campus");
    private final JdbcTemplate db;
    private final PrivacyStore privacy;
    private final OperationsStore operations;
    private final AgentClient agent;
    private final RedisQuota quota;
    private final Clock clock;
    private final String defaultAccess;

    public GuideGate(JdbcTemplate db, PrivacyStore privacy, OperationsStore operations, AgentClient agent,
                     RedisQuota quota, Clock clock, @Value("${site.default-access}") String defaultAccess) {
        if (!MODES.contains(defaultAccess)) throw new IllegalArgumentException("Invalid default Agent access");
        this.db = db;
        this.privacy = privacy;
        this.operations = operations;
        this.agent = agent;
        this.quota = quota;
        this.clock = clock;
        this.defaultAccess = defaultAccess;
    }

    String mode(boolean lock) {
        String stored = db.queryForObject("SELECT access_mode FROM guide_settings WHERE id = 1"
                + (lock ? " FOR SHARE" : ""), String.class);
        return stored == null ? defaultAccess : stored;
    }

    int guestLimit() {
        return db.queryForObject("SELECT guest_daily_tokens FROM guide_settings WHERE id=1", Integer.class);
    }

    void save(String mode, Integer guestLimit) {
        if (mode == null || !MODES.contains(mode)) throw bad("开放范围无效");
        if (guestLimit != null && (guestLimit < 0 || guestLimit > 100_000_000)) throw bad("访客每日额度无效");
        db.update("UPDATE guide_settings SET access_mode=?, guest_daily_tokens=COALESCE(?,guest_daily_tokens) WHERE id=1",
                mode, guestLimit);
    }

    static Access access(String mode, boolean ready, boolean campus) {
        if (!ready || mode.equals("off")) return new Access(false, 503, "大模型资源有限，AGENT 功能暂时关闭。");
        if (mode.equals("campus") && !campus) {
            return new Access(false, 403, "大模型资源有限，AGENT 功能暂时仅对校园网用户开放。");
        }
        return new Access(true, 200, null);
    }

    Access access(Status status, Client client) {
        return access(mode(false), status.ready(), client.campus());
    }

    @Transactional
    public Access finish(Visitor started, Status status, String policy, Client client, Request request, Result result,
                         RedisQuota.Reservation reservation, java.util.function.BooleanSupplier cancelled, Runnable persist) {
        Access access = access(mode(true), status.ready(), client.campus());
        if (!access.enabled()) return access;
        if (cancelled.getAsBoolean() || !privacy.policy(status.providerId()).equals(policy)) {
            return new Access(false, 403, "此对话已停止，请重试");
        }
        // Guests settle only the anonymous daily allowance. Never persist their inputs or replies.
        if (started != null && GuestAccess.isGuest(started.id())) {
            if (!quota.settle(reservation, result.usage() == null ? 0 : result.usage().total(), clock.millis()))
                throw new ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT, "请求预占已失效，请重试");
            return access;
        }
        Visitor latest = started == null ? null : privacy.lock(started.id());
        String action = result.action() != null ? result.action().label() : switch (result.outcome()) {
            case "ambiguous" -> "待访客选择";
            case "unmatched" -> "未匹配到站内目标";
            default -> null;
        };
        if (latest != null && latest.permitsAi(policy)) operations.writeReply(started, latest, request.session().toString(), request.id().toString(),
                Redaction.clean(request.messages().getLast().content(), 1100),
                Redaction.clean(result.text(), 3500), result.outcome(), action, client);
        if (cancelled.getAsBoolean()) {
            throw new ResponseStatusException(FORBIDDEN, "此对话已停止");
        }
        if (result.usage() != null) {
            operations.writeTokens(reservation.day().date(), reservation.accountKey(), status.provider(), "chat", result.usage());
        }
        persist.run();
        if (!quota.settle(reservation, result.usage() == null ? 0 : result.usage().total(), clock.millis())) {
            throw new ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT, "请求预占已失效，请重试");
        }
        return access;
    }

    Settings settings() {
        return new Settings(mode(false), agent.status().ready(), operations.enabled(), guestLimit());
    }

    public record Settings(String access, boolean modelReady, boolean analyticsAvailable, int guestDailyTokens) {}
}

