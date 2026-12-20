package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.conflict;
import static cn.neocraft.community.PostApi.fresh;

@RestController
@RequestMapping("/api/account/cine-proposal")
@Transactional(isolation = Isolation.READ_COMMITTED)
class CineProposals {
    record Pair(AgentPermissions.Policy first, AgentPermissions.Policy second) {}
    record Action(String member, String partner, Long revision, String proposalId, Boolean confirmed) {}
    record View(String id, String first, String second, CineNegotiation.Plan plan,
                boolean firstAccepted, boolean secondAccepted, String state, String projectId) {}

    private final Members members;
    private final OriginPolicy origin;
    private final AgentPermissions grants;
    private final CineNegotiation negotiation;
    private final JdbcClient db;
    private final ObjectMapper json;
    private final Clock clock;

    CineProposals(Members members, OriginPolicy origin, AgentPermissions grants,
            CineNegotiation negotiation, JdbcClient db, ObjectMapper json, Clock clock) {
        this.members = members;
        this.origin = origin;
        this.grants = grants;
        this.negotiation = negotiation;
        this.db = db;
        this.json = json;
        this.clock = clock;
    }

    private boolean allows(AgentPermissions.Policy owner, String partner) {
        return owner.level().compareTo("L3") >= 0 && partner.equals(owner.sharedWith())
                && owner.fields().contains("interests");
    }

    private Pair lock(HttpServletRequest request, String member, String partner, Long revision) {
        String viewer = members.require(request).id();
        if (!viewer.equals(member)) throw conflict("账号已切换，请刷新");
        if (partner == null || !partner.matches("[1-9][0-9]{0,17}") || viewer.equals(partner))
            throw bad("请选择另一位伙伴");
        // Same order from either side, including simultaneous confirmations and revocation.
        boolean left = Long.parseLong(viewer) < Long.parseLong(partner);
        var a = grants.current(left ? viewer : partner);
        var b = grants.current(left ? partner : viewer);
        if (!allows(a,b.member()) || !allows(b,a.member())
                || !Objects.equals((left ? a : b).revision(),revision)
                || db.sql("""
                    SELECT COUNT(*) FROM member_account m JOIN member_group g ON g.id=m.group_id
                    WHERE m.id IN (?,?) AND g.can_login
                    """).params(viewer,partner).query(Integer.class).single() != 2)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"需双方以 L3 或以上互相共享文化兴趣，且授权仍有效");
        return new Pair(a,b);
    }

    private Optional<View> current(Pair pair) {
        var a = pair.first;
        var b = pair.second;
        return db.sql("""
            SELECT p.*,j.id AS project_id FROM cine_proposals p
            LEFT JOIN cine_projects j ON j.proposal_id=p.id
            WHERE p.first_member=? AND p.second_member=? AND p.first_grant=? AND p.second_grant=?
            """).params(a.member(),b.member(),a.revision(),b.revision()).query((rs,i) -> {
                boolean declined = rs.getObject("declined_at") != null;
                String project = rs.getString("project_id");
                return new View(rs.getString("id"),a.member(),b.member(),
                    json.readValue(rs.getString("plan"),CineNegotiation.Plan.class),
                    rs.getObject("first_accepted") != null,rs.getObject("second_accepted") != null,
                    declined ? "declined" : project != null ? "active" : "pending",project);
            }).optional();
    }

    // Workspace requests hold both grant locks through the entire caller transaction.
    public View requireProject(HttpServletRequest request, String member, String partner, long revision, String project) {
        return current(lock(request,member,partner,revision))
                .filter(v -> v.firstAccepted && v.secondAccepted && v.state.equals("active")
                        && project.equals(v.projectId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN,"项目不存在或授权已失效"));
    }

    @GetMapping
    public ResponseEntity<Map<String,View>> read(@RequestParam String member, @RequestParam String partner,
            @RequestParam long revision, HttpServletRequest request) {
        var view = current(lock(request,member,partner,revision));
        return fresh(view.map(v -> Map.of("proposal",v)).orElse(Map.of()));
    }

    @PostMapping
    public ResponseEntity<View> generate(@RequestBody Action action, HttpServletRequest request) {
        origin.require(request);
        Pair pair = lock(request,action.member,action.partner,action.revision);
        Optional<View> existing = current(pair);
        if (existing.isPresent()) return fresh(existing.get());
        var a = pair.first;
        var b = pair.second;
        var plan = negotiation.negotiate(grants.shared(a.member(),b.member()),grants.shared(b.member(),a.member()));
        db.sql("""
            INSERT INTO cine_proposals(id,first_member,second_member,first_grant,second_grant,plan,created_at)
            VALUES (?,?,?,?,?,?,?)
            """).params(UUID.randomUUID().toString(),a.member(),b.member(),a.revision(),b.revision(),
                json.writeValueAsString(plan),clock.millis()).update();
        return fresh(current(pair).orElseThrow());
    }

    @PostMapping("/decision")
    public ResponseEntity<View> decide(@RequestBody Action action, HttpServletRequest request) {
        origin.require(request);
        Pair pair = lock(request,action.member,action.partner,action.revision);
        if (action.confirmed == null || action.proposalId == null) throw bad("请明确确认或拒绝这份提案");
        View view = current(pair).filter(v -> v.id.equals(action.proposalId) && v.state.equals("pending"))
                .orElseThrow(() -> conflict("提案已失效或已结束，请重新读取"));
        long now = clock.millis();
        if (!action.confirmed) {
            db.sql("UPDATE cine_proposals SET declined_at=? WHERE id=?").params(now,view.id).update();
        } else {
            boolean first = action.member.equals(view.first);
            if (first ? view.firstAccepted : view.secondAccepted) throw conflict("你已确认，不能代替伙伴确认");
            db.sql(first ? "UPDATE cine_proposals SET first_accepted=? WHERE id=?"
                         : "UPDATE cine_proposals SET second_accepted=? WHERE id=?").params(now,view.id).update();
            if (first ? view.secondAccepted : view.firstAccepted)
                db.sql("INSERT INTO cine_projects(id,proposal_id,created_at) VALUES (?,?,?)")
                        .params(UUID.randomUUID().toString(),view.id,now).update();
        }
        return fresh(current(pair).orElseThrow());
    }
}
