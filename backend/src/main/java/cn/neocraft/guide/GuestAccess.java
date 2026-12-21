package cn.neocraft.guide;

import cn.neocraft.security.OriginPolicy;
import cn.neocraft.visitor.PrivacyStore;
import cn.neocraft.visitor.PrivacyStore.Visitor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.WebUtils;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.UUID;

/** The quota identity survives a tab closing. It never grants access to an account or its history. */
@Component
final class GuestAccess {
    private final PrivacyStore privacy;
    private final OriginPolicy origin;

    GuestAccess(PrivacyStore privacy, OriginPolicy origin) {
        this.privacy = privacy;
        this.origin = origin;
    }

    static boolean isGuest(String id) {
        return id != null && id.startsWith("guest:");
    }

    private String name() {
        return origin.secureCookies() ? "__Host-nc-guest" : "nc-guest";
    }

    private boolean matches(String a, String b) {
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    private void set(HttpServletResponse response, String key, String value) {
        response.addHeader("Set-Cookie", ResponseCookie.from(key, value).path("/").httpOnly(true)
                .secure(origin.secureCookies()).sameSite("Lax").maxAge(Duration.ofDays(30)).build().toString());
    }

    Visitor resolve(HttpServletRequest request, HttpServletResponse response, String policy) {
        var cookie = WebUtils.getCookie(request, name());
        String value = cookie == null ? "" : cookie.getValue();
        String id;
        if (value.length() == 101 && value.charAt(36) == '.' &&
                matches(privacy.digest("guest:" + value.substring(0, 36)), value.substring(37))) {
            id = "guest:" + value.substring(37);
        } else {
            if (response == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请刷新页面并允许访客 Cookie");
            String nonce = UUID.randomUUID().toString();
            String signature = privacy.digest("guest:" + nonce);
            set(response, name(), nonce + "." + signature);
            id = "guest:" + signature;
        }
        var consent = WebUtils.getCookie(request, name() + "-ai");
        boolean accepted = consent != null && matches(consent.getValue(), privacy.digest(id + "|" + policy));
        return visitor(id, policy, accepted);
    }

    Visitor accept(HttpServletRequest request, HttpServletResponse response, String policy) {
        var guest = resolve(request, null, policy);
        set(response, name() + "-ai", privacy.digest(guest.id() + "|" + policy));
        return visitor(guest.id(), policy, true);
    }

    private Visitor visitor(String id, String policy, boolean accepted) {
        return new Visitor(id, accepted, false, policy, privacy.statsPolicy(), 0, 0);
    }
}
