package cn.neocraft.guide;

import cn.neocraft.community.Members;
import cn.neocraft.operations.OperationsStore;
import cn.neocraft.security.OriginPolicy;
import cn.neocraft.visitor.NetworkProfile;
import cn.neocraft.visitor.NetworkProfile.Client;
import cn.neocraft.visitor.PrivacyStore;
import cn.neocraft.visitor.PrivacyStore.Visitor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.util.UUID;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.guide.GuideContract.*;
import static org.springframework.http.HttpStatus.FORBIDDEN;
import static org.springframework.http.HttpStatus.CONTENT_TOO_LARGE;

@RestController
public class VisitorApi {
    private final Members members;
    private final GuestAccess guests;
    private final PrivacyStore privacy;
    private final OperationsStore operations;
    private final GuideGate gate;
    private final GuideService guide;
    private final Exploration exploration;
    private final GuideRegistry registry;
    private final AgentClient agent;
    private final NetworkProfile networks;
    private final OriginPolicy origin;
    private final ObjectMapper json;
    private final String controller;
    private final String contact;

    private final GuideHistory history;

    public VisitorApi(GuestAccess guests, GuideHistory history, Exploration exploration, Members members, PrivacyStore privacy, OperationsStore operations, GuideGate gate, GuideService guide,
                      GuideRegistry registry, AgentClient agent, NetworkProfile networks, OriginPolicy origin,
                      ObjectMapper json, @Value("${site.controller}") String controller, @Value("${site.contact}") String contact) {
        this.guests = guests;
        this.history=history;
        this.members = members;
        this.privacy = privacy;
        this.operations = operations;
        this.gate = gate;
        this.guide = guide;
        this.exploration=exploration;
        this.registry = registry;
        this.agent = agent;
        this.networks = networks;
        this.origin = origin;
        this.json = json;
        this.controller = controller;
        this.contact = contact;
    }

    @GetMapping("/api/visitor")
    Preferences get(HttpServletRequest request, HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
        var status = agent.status();
        var member = members.current(request);
        Visitor visitor = member.isPresent() ? privacy.forMember(member.get().id())
                : guests.resolve(request, response, privacy.policy(status.providerId()));
        return view(visitor, networks.identify(request), status);
    }

    @PostMapping(path = "/api/visitor/agreement", consumes = MediaType.APPLICATION_JSON_VALUE)
    Preferences agree(HttpServletRequest request, HttpServletResponse response, @RequestBody Renewal input) {
        origin.require(request);
        var status = agent.status();
        if (members.current(request).isPresent() || !Boolean.TRUE.equals(input.agreementAccepted())
                || !privacy.policy(status.providerId()).equals(input.policy())) throw bad("请确认当前版本的 AI 服务协议");
        return view(guests.accept(request, response, input.policy()), networks.identify(request), status);
    }

    private record Caller(String id, int limit, Visitor visitor, boolean guest) {}

    private Caller caller(HttpServletRequest request) {
        var member = members.current(request);
        if (member.isPresent()) {
            if ("guest".equals(request.getHeader("X-Neo-Mode"))) throw bad("登录状态已变更，请刷新页面");
            String id = member.get().id();
            return new Caller(id, members.policy(id).dailyTokens(), privacy.forMember(id), false);
        }
        var guest = guests.resolve(request, null, privacy.policy(agent.status().providerId()));
        return new Caller(guest.id(), gate.guestLimit(), guest, true);
    }

    @PostMapping(path = "/api/account/agreement", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Preferences renew(HttpServletRequest request, @RequestBody Renewal input) {
        origin.require(request);
        var member = members.require(request);
        var status = agent.status();
        if (!Boolean.TRUE.equals(input.agreementAccepted()) || !privacy.policy(status.providerId()).equals(input.policy()))
            throw bad("请确认当前版本的用户协议和隐私政策");
        if (!privacy.forMember(member.id()).permitsAi(input.policy()))
            privacy.accept(member.id(), status.providerId());
        return view(privacy.forMember(member.id()), networks.identify(request), status);
    }

    record Renewal(Object agreementAccepted, String policy) {}

    @PostMapping(path = "/api/visitor/events", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> event(HttpServletRequest request) throws IOException {
        origin.require(request);
        Visitor visitor = privacy.forMember(members.require(request).id());
        if (visitor == null || !visitor.permitsStats(privacy.statsPolicy()) || !operations.enabled()) {
            throw new ResponseStatusException(FORBIDDEN, "运营统计未启用");
        }
        Event event = body(request, Event.class);
        if (event.id() == null || event.kind() == null) throw bad("事件格式无效");
        String label = registry.eventLabel(event.kind(), event.label());
        if (label == null) throw bad("无效事件");
        if (!operations.event(visitor, event.id().toString(), event.kind(), label, networks.identify(request))) {
            throw new ResponseStatusException(FORBIDDEN, "运营统计未启用");
        }
        return ResponseEntity.noContent().build();
    }

    @PostMapping(path = "/api/guide/chat", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> reply(HttpServletRequest request) throws IOException {
        origin.require(request);
        Request chat = body(request, Request.class);
        var who = caller(request);
        if (who.guest() && chat.conversationId() != null) throw new ResponseStatusException(FORBIDDEN, "请先登录");
        return guide.reply(who.id(), who.limit(), chat, who.visitor(), networks.identify(request));
    }

    @PostMapping(path="/api/guide/visit",consumes=MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> visit(HttpServletRequest request) throws IOException {
        origin.require(request);
        var member=caller(request);
        var status=agent.status();
        if(!gate.access(status,networks.identify(request)).enabled()) throw new ResponseStatusException(FORBIDDEN);
        gate.initialConsent(member.visitor(),privacy.policy(status.providerId()));
        var visit=body(request,Exploration.Visit.class);
        exploration.visit(member.id(),visit);
        if (!member.guest()) history.visit(member.id(),visit.postId());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/api/guide/quota")
    ResponseEntity<?> balance(HttpServletRequest request) {
        var member = caller(request);
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(guide.balance(member.id(), member.limit()));
    }

    @DeleteMapping("/api/guide/chat/{id}")
    ResponseEntity<Void> cancel(HttpServletRequest request, @PathVariable UUID id) {
        origin.require(request);
        guide.cancelRequest(caller(request).visitor(), id);
        return ResponseEntity.noContent().build();
    }

    private Preferences view(Visitor visitor, Client client, Status status) {
        Access access = gate.access(status, client);
        String aiPolicy = privacy.policy(status.providerId());
        boolean chosen = visitor != null && visitor.statsPolicy().equals(privacy.statsPolicy())
                && (visitor.aiPolicy().equals(aiPolicy) || !visitor.ai());
        return new Preferences(visitor != null && visitor.permitsAi(aiPolicy),
                visitor != null && visitor.permitsStats(privacy.statsPolicy()), chosen, access.enabled(), access.notice(),
                operations.enabled(), client.campus(), aiPolicy, controller, contact, status.provider());
    }

    private <T> T body(HttpServletRequest request, Class<T> type) throws IOException {
        int max = 65_536;
        if (request.getContentLengthLong() > max) throw new ResponseStatusException(CONTENT_TOO_LARGE, "请求过大");
        byte[] data = request.getInputStream().readNBytes(max + 1);
        if (data.length > max) throw new ResponseStatusException(CONTENT_TOO_LARGE, "请求过大");
        try {
            T value = json.readValue(data, type);
            if (value == null) throw bad("请求格式无效");
            return value;
        } catch (JacksonException error) {
            throw bad("请求格式无效");
        }
    }

    record Event(UUID id, String kind, String label) {}
    record Preferences(boolean ai, boolean analytics, boolean chosen, boolean enabled, String agentNotice,
                       boolean analyticsAvailable, boolean campus, String policy, String controller, String contact, String provider) {}
}

