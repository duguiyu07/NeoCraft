package cn.neocraft.guide;

import cn.neocraft.content.SeedImport;
import cn.neocraft.operations.OperationsStore;
import cn.neocraft.security.AdminSession;
import cn.neocraft.security.SecurityConfig;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
public class OperationsApi {
    private final OperationsStore operations;
    private final GuideService guide;
    private final GuideGate gate;
    private final AgentClient agent;
    private final SeedImport seed;
    private final JdbcTemplate db;
    private final StringRedisTemplate redis;

    public OperationsApi(OperationsStore operations, GuideService guide, GuideGate gate, AgentClient agent,
                         SeedImport seed, JdbcTemplate db, StringRedisTemplate redis) {
        this.operations = operations;
        this.guide = guide;
        this.gate = gate;
        this.agent = agent;
        this.seed = seed;
        this.db = db;
        this.redis = redis;
    }

    @GetMapping("/api/healthz")
    ResponseEntity<Map<String, Boolean>> health() {
        boolean healthy = seed.ready() && Integer.valueOf(1).equals(db.queryForObject("SELECT 1", Integer.class));
        return ResponseEntity.status(healthy ? 200 : 503).body(Map.of("ok", healthy));
    }

    @GetMapping("/api/healthz/guide")
    ResponseEntity<Map<String, Boolean>> readiness() {
        boolean model = agent.status().ready();
        boolean quota;
        try {
            quota = Boolean.TRUE.equals(redis.execute((org.springframework.data.redis.core.RedisCallback<Boolean>)
                    connection -> "PONG".equals(connection.ping())));
        } catch (org.springframework.dao.DataAccessException error) {
            quota = false;
        }
        return ResponseEntity.status(model && quota ? 200 : 503)
                .body(Map.of("ok", model && quota, "modelReady", model, "quotaReady", quota));
    }

    @GetMapping("/admin/api/stats")
    Map<String, Object> stats(@RequestParam(defaultValue = "7") int days, Authentication user) {
        Map<String, Object> data = operations.stats(days);
        data.put("canReadChats", AdminSession.can(user, SecurityConfig.CHATS));
        data.put("canManageAgent", AdminSession.can(user, SecurityConfig.MANAGE));
        return data;
    }

    @GetMapping("/admin/api/conversations")
    Map<String, Object> conversations(@RequestParam(defaultValue = "1") int page) {
        return operations.sessions(page);
    }

    @GetMapping("/admin/api/conversations/{key}")
    Map<String, Object> conversation(@PathVariable String key, @RequestParam(defaultValue = "1") int page) {
        return operations.conversation(key, page);
    }

    @GetMapping("/admin/api/agent-settings")
    GuideGate.Settings settings() {
        return gate.settings();
    }

    @PostMapping(path = "/admin/api/agent-settings", consumes = MediaType.APPLICATION_JSON_VALUE)
    GuideGate.Settings settings(@RequestBody Mode mode) {
        gate.save(mode.access(), mode.guestDailyTokens());
        guide.cancelForMode(gate.mode(false));
        return gate.settings();
    }

    record Mode(String access, Integer guestDailyTokens) {}
}

