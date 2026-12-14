package cn.neocraft.security;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

import static cn.neocraft.security.SecurityConfig.*;

@RestController
@RequestMapping("/admin/api")
public class AdminSession {
    @GetMapping("/authorize")
    ResponseEntity<Void> authorize(Authentication user, jakarta.servlet.http.HttpServletRequest request) {
        String path = request.getHeader("X-Admin-Path");
        boolean allowed = path == null || switch (path.replaceFirst("/$", "")) {
            case "/admin" -> true;
            case "/admin/content", "/admin/moderation" -> can(user, MODERATE) || can(user, EDIT) || can(user, PUBLISH);
            case "/admin/pages" -> can(user, EDIT) || can(user, PUBLISH);
            case "/admin/members" -> can(user, USERS);
            case "/admin/groups" -> can(user, GROUPS);
            case "/admin/operations" -> can(user, STATS) || can(user, CHATS) || can(user, MANAGE);
            case "/admin/chats" -> can(user, CHATS);
            case "/admin/agent" -> can(user, MANAGE);
            default -> false;
        };
        return allowed ? ResponseEntity.noContent().build() : ResponseEntity.status(403).build();
    }

    @GetMapping("/session")
    Map<String, Boolean> session(Authentication user) {
        return Map.of("canManageGroups", can(user, GROUPS), "canModerate", can(user, MODERATE), "canManageUsers", can(user, USERS),
                "canEdit", can(user, EDIT), "canPublish", can(user, PUBLISH),
                "canReadStats", can(user, STATS), "canReadChats", can(user, CHATS), "canManageAgent", can(user, MANAGE));
    }

    @GetMapping("/csrf")
    Map<String, String> csrf(CsrfToken token) {
        return Map.of("headerName", token.getHeaderName(), "token", token.getToken());
    }

    public static boolean can(Authentication user, String role) {
        return user.getAuthorities().stream().anyMatch(authority -> authority.getAuthority().equals("ROLE_" + role));
    }
}

