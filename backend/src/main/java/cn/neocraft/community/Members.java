package cn.neocraft.community;

import cn.neocraft.security.LegacyPasswords;
import cn.neocraft.visitor.PrivacyStore;
import cn.neocraft.security.OriginPolicy;
import cn.neocraft.visitor.NetworkProfile;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.conflict;

@Service
public class Members {
    private static final String COOKIE = "neocraft_member";
    private static final Duration SESSION_LIFETIME = Duration.ofDays(7);
    private static final long ATTEMPT_WINDOW = Duration.ofMinutes(5).toMillis();
    private final JdbcClient db;
    private final Clock clock;
    private final PrivacyStore privacy;
    private final OriginPolicy origin;
    private final NetworkProfile network;
    private final LegacyPasswords passwords = new LegacyPasswords();
    private final SecureRandom random = new SecureRandom();
    private final String dummyHash = passwords.encode(UUID.randomUUID().toString());
    private final ConcurrentHashMap<String, Attempts> attempts = new ConcurrentHashMap<>();

    public Members(JdbcClient db, Clock clock, OriginPolicy origin, NetworkProfile network, PrivacyStore privacy) {
        this.privacy = privacy;
        this.db = db;
        this.clock = clock;
        this.origin = origin;
        this.network = network;
    }

    public Optional<Member> current(HttpServletRequest request) {
        if (request.getAttribute(Member.class.getName()) instanceof Member member) return Optional.of(member);
        var current = session(request, false);
        current.ifPresent(member -> request.setAttribute(Member.class.getName(), member));
        return current;
    }

    public Optional<Member> session(HttpServletRequest request, boolean admin) {
        return token(request).flatMap(value -> db.sql("""
                SELECT a.id, a.username FROM member_session s
                JOIN member_account a ON a.id = s.member_id
                JOIN member_group g ON g.id = a.group_id
                JOIN visitor_preference v ON v.member_id=a.id AND v.stats_policy=:version
                WHERE s.token_hash = :token AND s.expires_at > :now
                  AND IF(:admin, g.can_admin, g.can_login)
                  AND IF(s.admin_login, g.can_admin, g.can_login)
                """).param("version", privacy.statsPolicy()).param("admin", admin).param("token", hash(value)).param("now", clock.millis())
                .query(Member.class).optional());
    }

    public GroupPolicy policy(String member) {
        return db.sql("SELECT g.* FROM member_group g JOIN member_account a ON a.group_id = g.id WHERE a.id = ?")
                .param(member).query(GroupPolicy.class).single();
    }

    public void requirePost(String member) {
        if (!policy(member).canPost()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "当前用户组不允许发帖");
    }

    public void requireComment(String member) {
        if (!policy(member).canComment()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "当前用户组不允许评论");
    }

    public Member require(HttpServletRequest request) {
        return current(request).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录"));
    }

    public void limit(HttpServletRequest request, String operation, int maximum) {
        String address = network.identify(request).address();
        long now = clock.millis();
        Attempts count = attempts.compute(operation + ":" + address,
                (key, old) -> old == null || old.expiresAt <= now
                        ? new Attempts(1, now + ATTEMPT_WINDOW) : new Attempts(old.count + 1, old.expiresAt));
        if (count.count > maximum) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "操作太频繁，请稍后重试");
        }
    }

    @Transactional
    public SignedIn register(AccountApi.Credentials input, String provider, HttpServletRequest request) {
        String username = input.username(), password = input.password();
        String name = Normalizer.normalize(username == null ? "" : username.strip(), Normalizer.Form.NFKC);
        if (!name.matches("[\\p{L}\\p{N}_-]{3,30}")) {
            throw bad("用户名需为 3 至 30 个字母、汉字、数字、下划线或短横线");
        }
        validatePassword(password);
        if (!input.accepted()) throw bad("请先阅读并同意用户协议和隐私政策");
        confirm(password, input.confirmPassword());
        Member member;
        try {
            db.sql("""
                    INSERT INTO member_account (username, username_key, password_hash, created_at)
                    VALUES (:name, :key, :password, :now)
                    """).param("name", name).param("key", key(name))
                    .param("password", passwords.encode(password)).param("now", clock.millis()).update();
            member = new Member(db.sql("SELECT LAST_INSERT_ID()").query(String.class).single(), name);
        } catch (DuplicateKeyException duplicate) {
            throw conflict("该用户名已被使用");
        }
        logout(request);
        privacy.accept(member.id, provider);
        return start(member, false);
    }

    @Transactional
    public SignedIn login(AccountApi.Credentials input, HttpServletRequest request, boolean backendOnly, String provider) {
        String username = input.username(), password = input.password();
        String name = username == null ? "" : username.strip();
        if (name.length() > 90 || password == null || password.length() > 128) throw denied();
        Optional<Account> account = db.sql("""
                SELECT id, username, password_hash FROM member_account WHERE username_key = :key
                """).param("key", key(name)).query(Account.class).optional();
        if (!passwords.matches(password, account.map(Account::passwordHash).orElse(dummyHash)) || account.isEmpty()) {
            throw denied();
        }
        Account row = account.get();
        if (backendOnly && !policy(row.id).canAdmin()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "该账号没有后台访问权限");
        }
        // Recheck under lock so a concurrent reset cannot issue a session with the old password.
        String currentHash = db.sql("SELECT password_hash FROM member_account WHERE id=? FOR SHARE")
                .param(row.id).query(String.class).single();
        if (!currentHash.equals(row.passwordHash)) throw denied();
        var previous = privacy.forMember(row.id);
        if (previous == null || !previous.permitsStats(privacy.statsPolicy())
                || (!provider.equals("unavailable") && !previous.permitsAi(privacy.policy(provider)))) {
            if (!input.accepted())
                throw new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED, "请阅读并同意当前协议后继续登录");
            privacy.accept(row.id, provider);
            db.sql("DELETE FROM member_session WHERE member_id=?").param(row.id).update();
        }
        logout(request);
        return start(new Member(row.id, row.username), backendOnly);
    }

    @Transactional
    public SignedIn changePassword(Member member, String previous, String next) {
        validatePassword(next);
        String stored = db.sql("SELECT password_hash FROM member_account WHERE id = :id")
                .param("id", member.id).query(String.class).single();
        if (previous == null || !passwords.matches(previous, stored)) throw bad("当前密码不正确");
        int count = db.sql("""
                UPDATE member_account SET password_hash = :next
                WHERE id = :id AND password_hash = :previous
                """).param("next", passwords.encode(next)).param("id", member.id).param("previous", stored).update();
        if (count != 1) throw conflict("密码已变更，请重新登录");
        db.sql("DELETE FROM member_session WHERE member_id = :id").param("id", member.id).update();
        return start(member, false);
    }

    static void confirm(String password, String confirmation) {
        if (!password.equals(confirmation)) throw bad("两次输入的密码不一致");
    }

    void resetPassword(String id, String password, String confirmation) {
        validatePassword(password);
        confirm(password, confirmation);
        db.sql("UPDATE member_account SET password_hash=? WHERE id=?").params(passwords.encode(password), id).update();
        db.sql("DELETE FROM member_session WHERE member_id=?").param(id).update();
    }

    public void logout(HttpServletRequest request) {
        token(request).ifPresent(value -> db.sql("DELETE FROM member_session WHERE token_hash = :token")
                .param("token", hash(value)).update());
    }

    public void cookie(HttpServletResponse response, String token) {
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(COOKIE, token == null ? "" : token)
                .path("/").httpOnly(true).secure(origin.secureCookies()).sameSite("Strict")
                .maxAge(token == null ? Duration.ZERO : SESSION_LIFETIME).build().toString());
    }

    @Scheduled(fixedDelay = 900_000)
    public void expire() {
        long now = clock.millis();
        attempts.entrySet().removeIf(entry -> entry.getValue().expiresAt <= now);
        db.sql("DELETE FROM member_session WHERE expires_at <= :now").param("now", now).update();
    }

    private SignedIn start(Member member, boolean admin) {
        if (!db.sql("SELECT IF(?, g.can_admin, g.can_login) FROM member_group g JOIN member_account a ON a.group_id = g.id WHERE a.id = ? FOR SHARE")
                .params(admin, member.id).query(Boolean.class).single())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "当前用户组不允许登录");
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        db.sql("""
                INSERT INTO member_session (token_hash, member_id, expires_at, admin_login) VALUES (:token, :member, :expires, :admin)
                """).param("token", hash(token)).param("member", member.id)
                .param("admin", admin).param("expires", clock.millis() + SESSION_LIFETIME.toMillis()).update();
        return new SignedIn(member, token);
    }

    private static Optional<String> token(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            for (Cookie cookie : cookies) {
                if (COOKIE.equals(cookie.getName()) && cookie.getValue().matches("[A-Za-z0-9_-]{43}")) {
                    return Optional.of(cookie.getValue());
                }
            }
        }
        return Optional.empty();
    }

    private static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private static String key(String username) {
        return Normalizer.normalize(username, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
    }

    private static void validatePassword(String password) {
        if (password == null || password.length() < 8 || password.length() > 128 || password.isBlank()) {
            throw bad("密码需为 8 至 128 个字符");
        }
    }

    private static ResponseStatusException denied() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "用户名或密码不正确");
    }

    public record Member(String id, String username) {}
    public record SignedIn(Member user, String token) {}
    private record Account(String id, String username, String passwordHash) {}
    private record Attempts(int count, long expiresAt) {}
}
