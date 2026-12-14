package cn.neocraft.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;

@Component
public class OriginPolicy {
    private final String origin;

    public OriginPolicy(@Value("${site.origin}") String origin) {
        URI address = URI.create(origin);
        if (!("http".equals(address.getScheme()) || "https".equals(address.getScheme()))
                || address.getHost() == null || address.getUserInfo() != null
                || !address.getRawPath().isEmpty() || address.getRawQuery() != null || address.getRawFragment() != null) {
            throw new IllegalArgumentException("SITE_ORIGIN must be an HTTP(S) origin");
        }
        this.origin = origin;
    }

    public boolean sameOrigin(HttpServletRequest request) {
        return origin.equals(request.getHeader("Origin"));
    }

    public void require(HttpServletRequest request) {
        if (!sameOrigin(request)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "无效请求来源");
    }

    public boolean secureCookies() {
        return origin.startsWith("https:");
    }
}

