package cn.neocraft.community;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.text.Normalizer;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

import static cn.neocraft.api.ApiErrors.conflict;
import static cn.neocraft.community.PostApi.fresh;

@RestController
@RequestMapping("/api/account/agent-permissions")
class CineMatches {
    record Link(String a, String b, String common, String difference, String question) {}
    record Suggestion(String id, String nickname, int priority, String first, String second,
                      String reason, String contrast, String idea) {}

    private final Map<String,String> names = new LinkedHashMap<>();
    private final Map<String,Set<String>> terms = new HashMap<>();
    private final List<Link> links = new ArrayList<>();
    private final Members members;
    private final AgentPermissions permissions;
    private final JdbcClient db;
    private final ObjectMapper json;

    CineMatches(Members members, AgentPermissions permissions, JdbcClient db, ObjectMapper json) throws IOException {
        this.members = members;
        this.permissions = permissions;
        this.db = db;
        this.json = json;
        var data = json.readTree(new ClassPathResource("cine-v1.json").getContentAsByteArray());
        for (var sample : data.required("samples")) {
            String id = sample.required("id").asString();
            String name = sample.required("name").asString();
            if (names.put(id,name) != null) throw new IllegalStateException("Duplicate CINE sample");
            index(name,id);
            index(sample.required("method").asString(),id);
            for (var alias : sample.required("aliases")) index(alias.asString(),id);
        }
        index("蓝印花布","nantong");
        index("型染","katazome");
        for (var item : data.required("comparisons")) {
            Link edge = json.treeToValue(item, Link.class);
            if (!names.containsKey(edge.a) || !names.containsKey(edge.b) || edge.a.equals(edge.b))
                throw new IllegalStateException("Invalid CINE reference");
            links.add(edge);
        }
    }

    private static String normalize(String text) {
        return Normalizer.normalize(text,Normalizer.Form.NFKC).strip().toLowerCase(Locale.ROOT);
    }

    private void index(String term, String id) {
        if (!names.containsKey(id)) throw new IllegalStateException("Missing CINE sample");
        terms.computeIfAbsent(normalize(term), k -> new HashSet<>()).add(id);
    }

    private Set<String> resolve(String raw) {
        Set<String> result = new HashSet<>();
        for (String value : json.readValue(raw,String[].class))
            result.addAll(terms.getOrDefault(normalize(value),Set.of()));
        return result;
    }

    // Prefer a documented bridge between distinct topics. A broad tag that expands
    // to the same set on both sides is shared ground, not evidence of a difference.
    private Suggestion recommend(Set<String> mine, Set<String> theirs, String id, String nickname) {
        for (Link link : links) {
            boolean forward = mine.contains(link.a) && theirs.contains(link.b);
            boolean reverse = mine.contains(link.b) && theirs.contains(link.a);
            if (forward == reverse) continue;
            return new Suggestion(id,nickname,2,names.get(link.a),names.get(link.b),
                    link.common,link.difference,"一起做一张工艺对照卡，回答“" + link.question + "”");
        }
        for (String key : names.keySet()) {
            if (mine.contains(key) && theirs.contains(key))
                return new Suggestion(id,nickname,1,names.get(key),null,
                        "双方的兴趣都能关联到这一公开样本。",null,"各选一道工序，合写一份图文笔记。");
        }
        return null;
    }

    // Called only with interests projected through reciprocal sharing by the proposal service.
    Suggestion topic(List<String> left, List<String> right) {
        return recommend(resolve(json.writeValueAsString(left)),resolve(json.writeValueAsString(right)),"","");
    }

    @GetMapping("/matches")
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ResponseEntity<List<Suggestion>> matches(@RequestParam String member, @RequestParam long revision,
            @RequestParam long passportRevision, HttpServletRequest request) {
        String viewer = members.require(request).id();
        if (!viewer.equals(member)) throw conflict("账号已切换，请刷新");
        var policy = permissions.current(viewer);
        if (!policy.matching() || policy.level().equals("L0") || !policy.fields().contains("interests")
                || policy.revision() != revision || policy.passportRevision() != passportRevision)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"匹配授权已关闭或发生变化");
        members.limit(request,"cine-matches",120);
        Set<String> mine = resolve(db.sql("""
            SELECT JSON_EXTRACT(preferences,'$.interests') FROM cultural_profiles WHERE member_id=?
            """).param(viewer).query(String.class).single());
        if (mine.isEmpty()) return fresh(List.of());

        // Only current bilateral opt-ins. Never deserialize a candidate's full passport.
        var rows = db.sql("""
            SELECT a.id, COALESCE(p.nickname,a.username), JSON_EXTRACT(c.preferences,'$.interests')
            FROM agent_permissions g JOIN cultural_profiles c
              ON c.member_id=g.member_id AND c.revision=g.passport_revision
            JOIN member_account a ON a.id=g.member_id
            JOIN member_group mg ON mg.id=a.group_id AND mg.can_login
            LEFT JOIN member_profile p ON p.member_id=a.id
            WHERE g.matching_enabled AND g.max_level >= 1 AND a.id <> ?
              AND JSON_CONTAINS(g.allowed_fields, JSON_QUOTE('interests'))
            ORDER BY a.id
            """).param(viewer).query((rs,i) -> recommend(mine,resolve(rs.getString(3)),
                    rs.getString(1),rs.getString(2))).list();
        return fresh(rows.stream().filter(Objects::nonNull)
                .sorted(Comparator.comparingInt(Suggestion::priority).reversed()).limit(5).toList());
    }
}
