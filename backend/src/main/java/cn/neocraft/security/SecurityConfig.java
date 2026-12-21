package cn.neocraft.security;

import cn.neocraft.community.Members;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.web.filter.OncePerRequestFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;

import java.io.IOException;

@Configuration
public class SecurityConfig {
    public static final String EDIT = "CONTENT_EDIT";
    public static final String PUBLISH = "CONTENT_PUBLISH";
    public static final String STATS = "OPERATIONS_STATS";
    public static final String CHATS = "OPERATIONS_CHATS";
    public static final String MANAGE = "AGENT_MANAGE";
    public static final String MODERATE = "MODERATE";
    public static final String GROUPS = "GROUPS";
    public static final String USERS = "USERS";
    private static final String ADMIN = "/admin/api";

    // Authentication is supplied exclusively by the member session filter.
    @Bean
    org.springframework.security.core.userdetails.UserDetailsService memberDirectory() {
        return name -> { throw new org.springframework.security.core.userdetails.UsernameNotFoundException(name); };
    }

    @Bean
    @Order(1)
    SecurityFilterChain adminSecurity(HttpSecurity http, OriginPolicy origin, Members members) {
        AuthenticationEntryPoint unauthorized = (request, response, exception) ->
                error(response, 401, "请先使用有后台权限的会员账号登录");
        var csrf = new CsrfFilter(new HttpSessionCsrfTokenRepository());
        csrf.setRequestHandler(new CsrfTokenRequestAttributeHandler());
        csrf.setAccessDeniedHandler((request, response, error) ->
                error(response, 403, "CSRF 校验失败，请刷新后台后重试"));
        csrf.setRequireCsrfProtectionMatcher(request -> {
            boolean required = CsrfFilter.DEFAULT_CSRF_MATCHER.matches(request);
            if (required && !origin.sameOrigin(request)) {
                throw new org.springframework.security.access.AccessDeniedException("Origin forbidden");
            }
            return required;
        });
        return http.securityMatcher(ADMIN + "/**")
                .addFilterBefore(memberLogin(members), AuthorizationFilter.class)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(ADMIN + "/moderation/**").hasRole(MODERATE)
                        .requestMatchers(ADMIN + "/members/**").hasRole(USERS)
                        .requestMatchers(ADMIN + "/groups/**").hasRole(GROUPS)
                        .requestMatchers(HttpMethod.GET, ADMIN + "/posts").hasAnyRole(MODERATE, EDIT, PUBLISH)
                        .requestMatchers(HttpMethod.GET, ADMIN + "/authorize", ADMIN + "/session", ADMIN + "/csrf").authenticated()
                        .requestMatchers(ADMIN + "/content/*/*/publish", ADMIN + "/content/*/*/unpublish",
                                ADMIN + "/content/recover", ADMIN + "/content/verify", ADMIN + "/content/reindex").hasRole(PUBLISH)
                        .requestMatchers(HttpMethod.GET, ADMIN + "/content", ADMIN + "/content/**").hasAnyRole(EDIT, PUBLISH)
                        .requestMatchers(ADMIN + "/content", ADMIN + "/content/**").hasRole(EDIT)
                        .requestMatchers(ADMIN + "/stats").hasRole(STATS)
                        .requestMatchers(ADMIN + "/conversations", ADMIN + "/conversations/**").hasRole(CHATS)
                        .requestMatchers(ADMIN + "/agent-settings").hasRole(MANAGE)
                        .anyRequest().denyAll())
                .csrf(csrfConfig -> csrfConfig.disable())
                .addFilterAfter(csrf, AuthorizationFilter.class)
                .requestCache(cache -> cache.disable())
                .exceptionHandling(errors -> errors.authenticationEntryPoint(unauthorized)
                        .accessDeniedHandler((req, response, error) -> error(response, 403, "此账号没有操作权限或请求来源无效")))
                .build();
    }

    private OncePerRequestFilter memberLogin(Members members) {
        return new OncePerRequestFilter() {
            @Override
            protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                            jakarta.servlet.FilterChain chain) throws IOException, jakarta.servlet.ServletException {
                members.session(request, true).ifPresent(member -> {
                    var policy = members.policy(member.id());
                    if (!policy.canAdmin()) return;
                    var authorities = AuthorityUtils.createAuthorityList(
                            policy.authorities().stream().map(role -> "ROLE_" + role).toList());
                    var context = SecurityContextHolder.createEmptyContext();
                    context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(member.id(), null, authorities));
                    SecurityContextHolder.setContext(context);
                });
                chain.doFilter(request, response);
            }
        };
    }

    @Bean
    @Order(2)
    SecurityFilterChain publicSecurity(HttpSecurity http, Members members) {
        return http
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/account", "/api/account/login", "/api/account/admin-login",
                                "/api/account/register", "/api/account/logout", "/api/visitor",
                                "/api/healthz", "/api/healthz/guide", "/actuator/health", "/actuator/metrics", "/actuator/metrics/**", "/error").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET,
                                "/api/content", "/api/content/*/*", "/api/provinces", "/api/media/**",
                                "/api/posts/*", "/api/profiles/*", "/api/profiles/*/activity/*",
                                "/api/interactions/*/*", "/api/cine-works", "/api/cine-works/*",
                                "/api/cine-works/*/picture/*", "/api/guide/quota").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.POST,
                                "/api/visitor/agreement", "/api/guide/chat", "/api/guide/visit").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/guide/chat/*").permitAll()
                        .requestMatchers("/api/**").access((authn, context) ->
                                new org.springframework.security.authorization.AuthorizationDecision(
                                        members.current(context.getRequest()).isPresent()))
                        .anyRequest().denyAll())
                .exceptionHandling(errors -> errors.authenticationEntryPoint((req, res, failure) ->
                        error(res, 401, "请先登录并同意用户协议和隐私政策")))
                .csrf(csrf -> csrf.disable())
                .headers(Customizer.withDefaults())
                .build();
    }

    private static void error(HttpServletResponse response, int status, String text) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json; charset=utf-8");
        response.getWriter().write("{\"error\":\"" + text + "\"}");
    }
}
