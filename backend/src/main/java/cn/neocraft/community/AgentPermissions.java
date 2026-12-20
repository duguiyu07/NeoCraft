package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.conflict;
import static cn.neocraft.community.PostApi.fresh;

@Service
class AgentPermissions {
    record Policy(String member, long revision, long passportRevision, String level,
                  List<String> fields, String sharedWith, boolean matching) {}
    record Change(String member, Long revision, Long passportRevision, String level, List<String> fields,
                  Boolean matching) {}
    record Share(String member, Long revision, Long passportRevision, String recipient, Boolean confirmed) {}
    private static final Set<String> FIELDS = Set.of("interests","languages","skills","minutes","mode");
    private final JdbcClient db;
    private final ObjectMapper json;
    private final Clock clock;

    AgentPermissions(JdbcClient db, ObjectMapper json, Clock clock) {
        this.db = db;
        this.json = json;
        this.clock = clock;
    }

    private static ResponseStatusException denied() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "无可用授权或授权已撤销");
    }

    // Lock in passport-first order for edits, revocation and each use. A changed passport
    // invalidates all old grants, including recipient access, without copying its contents.
    @Transactional
    public Policy current(String member) {
        long version = db.sql("SELECT revision FROM cultural_profiles WHERE member_id=? FOR UPDATE")
                .param(member).query(Long.class).optional().orElse(0L);
        return db.sql("SELECT * FROM agent_permissions WHERE member_id=? FOR UPDATE").param(member)
                .query((rs,i) -> {
                    long rev = rs.getLong("revision");
                    if (version != rs.getLong("passport_revision")) {
                        return new Policy(member, rev, version, "L0", List.of(), null, false);
                    }
                    return new Policy(member, rev, version, "L" + rs.getInt("max_level"),
                            List.of(json.readValue(rs.getString("allowed_fields"), String[].class)),
                            rs.getString("shared_with"),rs.getBoolean("matching_enabled"));
                }).optional().orElse(new Policy(member, 0, version, "L0", List.of(), null, false));
    }

    private void check(Policy p, String member, Long revision, Long passportRevision) {
        if (!p.member.equals(member) || !Objects.equals(revision, p.revision)
                || !Objects.equals(passportRevision, p.passportRevision)) {
            throw conflict("账号、护照或授权已变化，请重新读取");
        }
        if (p.passportRevision == 0) throw bad("请先保存文化护照");
    }

    @Transactional
    public Policy change(String member, Change change) {
        Policy p = current(member);
        check(p, change.member, change.revision, change.passportRevision);
        String level = change.level;
        List<String> fields = change.fields;
        if (level == null || !level.matches("L[0-4]") || fields == null || fields.size() > FIELDS.size()
                || fields.stream().anyMatch(f -> f == null || !FIELDS.contains(f))
                || new HashSet<>(fields).size() != fields.size()) throw bad("授权范围无效");
        if (level.equals("L0") != fields.isEmpty()
                || (level.equals("L1") && !fields.equals(List.of("interests")))) throw bad("授权等级与字段不符");
        boolean matching = Boolean.TRUE.equals(change.matching);
        if (matching && !fields.contains("interests")) throw bad("双向匹配需要授权文化兴趣");
        // Every change cancels the previous explicit recipient confirmation.
        db.sql("""
            INSERT INTO agent_permissions(member_id,revision,passport_revision,max_level,allowed_fields,updated_at,matching_enabled)
            VALUES (?,?,?,?,?,?,?) AS incoming ON DUPLICATE KEY UPDATE revision=incoming.revision,
            passport_revision=incoming.passport_revision, max_level=incoming.max_level,
            allowed_fields=incoming.allowed_fields, shared_with=NULL, updated_at=incoming.updated_at,
            matching_enabled=incoming.matching_enabled
            """).params(member,p.revision+1,p.passportRevision,level.charAt(1)-'0',
                    json.writeValueAsString(fields),clock.millis(),matching).update();
        return current(member);
    }

    @Transactional
    public Policy share(String member, Share action) {
        Policy p = current(member);
        check(p, action.member, action.revision, action.passportRevision);
        if (p.level.compareTo("L3") < 0 || !Boolean.TRUE.equals(action.confirmed)) throw denied();
        if (action.recipient == null || !action.recipient.matches("[1-9][0-9]{0,17}")
                || member.equals(action.recipient)) throw bad("请选择其他伙伴");
        if (db.sql("SELECT id FROM member_account WHERE id=?").param(action.recipient)
                .query(Long.class).optional().isEmpty()) throw bad("找不到伙伴");
        db.sql("UPDATE agent_permissions SET shared_with=?, revision=revision+1, updated_at=? WHERE member_id=?")
                .params(action.recipient,clock.millis(),member).update();
        return current(member);
    }

    // Purpose is evaluated on the server. No API returns the complete passport to a partner.
    @Transactional
    public Map<String,Object> context(String member, String purpose, long revision, long passportRevision) {
        Policy p = current(member);
        if (p.revision != revision || p.passportRevision != passportRevision) throw denied();
        switch (purpose) {
            case "discover" -> {
                if (!p.fields.contains("interests") || p.level.equals("L0")) throw denied();
                return project(p,List.of("interests"));
            }
            case "negotiate" -> {
                if (p.level.compareTo("L2") < 0) throw denied();
                return project(p,p.fields);
            }
            // No confirmed project domain yet. L4 alone never grants task access.
            default -> throw denied();
        }
    }

    @Transactional
    public Map<String,Object> shared(String owner, String viewer) {
        if (!owner.matches("[1-9][0-9]{0,17}")) throw denied();
        Policy p = current(owner);
        if (!viewer.equals(p.sharedWith) || p.level.compareTo("L3") < 0) throw denied();
        return project(p,p.fields);
    }

    private Map<String,Object> project(Policy p, List<String> fields) {
        String raw = db.sql("SELECT preferences FROM cultural_profiles WHERE member_id=? AND revision=?")
                .params(p.member,p.passportRevision).query(String.class).optional().orElseThrow(AgentPermissions::denied);
        var values = json.readTree(raw);
        Map<String,Object> result = new LinkedHashMap<>();
        for (String key : fields) {
            if (!FIELDS.contains(key) || !values.has(key)) throw denied();
            result.put(key, values.get(key));
        }
        return result;
    }
}

@RestController
@RequestMapping("/api/account/agent-permissions")
class AgentPermissionsApi {
    private final Members members;
    private final OriginPolicy origin;
    private final AgentPermissions permissions;

    AgentPermissionsApi(Members members, OriginPolicy origin, AgentPermissions permissions) {
        this.members = members;
        this.origin = origin;
        this.permissions = permissions;
    }

    @GetMapping
    ResponseEntity<AgentPermissions.Policy> get(HttpServletRequest request) {
        return fresh(permissions.current(members.require(request).id()));
    }

    @PutMapping
    ResponseEntity<AgentPermissions.Policy> change(@RequestBody AgentPermissions.Change change, HttpServletRequest request) {
        origin.require(request);
        return fresh(permissions.change(members.require(request).id(),change));
    }

    @PostMapping("/share")
    ResponseEntity<AgentPermissions.Policy> share(@RequestBody AgentPermissions.Share share, HttpServletRequest request) {
        origin.require(request);
        return fresh(permissions.share(members.require(request).id(),share));
    }

    @GetMapping("/context/{purpose}")
    ResponseEntity<Map<String,Object>> context(@PathVariable String purpose, @RequestParam long revision,
            @RequestParam long passportRevision, @RequestParam String member, HttpServletRequest request) {
        String id = members.require(request).id();
        if (!id.equals(member)) throw conflict("账号已切换，请刷新");
        return fresh(permissions.context(id,purpose,revision,passportRevision));
    }

    @GetMapping("/shared/{owner}")
    ResponseEntity<Map<String,Object>> shared(@PathVariable String owner, HttpServletRequest request) {
        return fresh(permissions.shared(owner,members.require(request).id()));
    }
}
