package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import cn.neocraft.guide.AgentClient;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/account")
public class AccountApi {
    private final Members members;
    private final OriginPolicy origin;
    private final AgentClient agent;

    public AccountApi(Members members, OriginPolicy origin, AgentClient agent) {
        this.agent = agent;
        this.members = members;
        this.origin = origin;
    }

    @GetMapping
    ResponseEntity<Session> session(HttpServletRequest request) {
        return sessionResponse(members.current(request).orElse(null));
    }

    @PostMapping("/register")
    ResponseEntity<Session> register(@RequestBody Credentials input, HttpServletRequest request, HttpServletResponse response) {
        origin.require(request);
        members.limit(request, "register", 8);
        return signedIn(members.register(input, agent.providerId(), request), response);
    }

    @PostMapping("/login")
    ResponseEntity<Session> login(@RequestBody Credentials input, HttpServletRequest request, HttpServletResponse response) {
        origin.require(request);
        members.limit(request, "login", 20);
        return signedIn(members.login(input, request, false, agent.providerId()), response);
    }

    @PostMapping("/admin-login")
    ResponseEntity<Session> adminLogin(@RequestBody Credentials input, HttpServletRequest request, HttpServletResponse response) {
        origin.require(request);
        members.limit(request, "login", 20);
        return signedIn(members.login(input, request, true, agent.providerId()), response);
    }

    @PostMapping("/logout")
    ResponseEntity<Session> logout(HttpServletRequest request, HttpServletResponse response) {
        origin.require(request);
        members.logout(request);
        var session = request.getSession(false);
        if (session != null) session.invalidate();
        members.cookie(response, null);
        return sessionResponse(null);
    }

    @PostMapping("/password")
    ResponseEntity<Session> changePassword(@RequestBody PasswordChange input, HttpServletRequest request,
                                           HttpServletResponse response) {
        origin.require(request);
        members.limit(request, "password", 12);
        return signedIn(members.changePassword(members.require(request), input.previous, input.password), response);
    }

    private ResponseEntity<Session> signedIn(Members.SignedIn session, HttpServletResponse response) {
        members.cookie(response, session.token());
        return sessionResponse(session.user());
    }

    private ResponseEntity<Session> sessionResponse(Members.Member member) {
        GroupPolicy group = member == null ? null : members.policy(member.id());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Session(
                group == null ? null : new User(member.id(), member.username(), group.canPost(), group.canComment(), group.official()),
                group != null && group.canAdmin()));
    }

    public record Credentials(String username, String password, String confirmPassword, Object agreementAccepted) {
        boolean accepted() { return Boolean.TRUE.equals(agreementAccepted); }
        @Override public String toString() { return "Credentials[redacted]"; }
    }
    record PasswordChange(String previous, String password) {}
    record User(String id, String username, boolean canPost, boolean canComment, boolean official) {}
    record Session(User user, boolean backend) {}
}
