package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.util.List;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.conflict;
import static cn.neocraft.community.PostApi.fresh;

/** Private CINE inputs. This endpoint grants no permission to share or match. */
@RestController
@RequestMapping("/api/account/passport")
class CulturalPassportApi {
    record Preferences(List<String> languages, List<String> interests, List<String> skills,
                       Integer minutes, String mode, String goal) {}
    record Passport(String member, Long revision, Preferences preferences) {}

    private final Members members;
    private final OriginPolicy origin;
    private final JdbcClient db;
    private final ObjectMapper json;
    private final Clock clock;

    CulturalPassportApi(Members members, OriginPolicy origin, JdbcClient db, ObjectMapper json, Clock clock) {
        this.members = members;
        this.origin = origin;
        this.db = db;
        this.json = json;
        this.clock = clock;
    }

    @GetMapping
    ResponseEntity<Passport> read(HttpServletRequest request) {
        String id = members.require(request).id();
        return fresh(db.sql("SELECT revision, preferences FROM cultural_profiles WHERE member_id=?")
                .param(id).query((rs, i) -> new Passport(id, rs.getLong(1),
                        json.readValue(rs.getString(2), Preferences.class)))
                .optional().orElse(new Passport(id, 0L, null)));
    }

    private static String clean(String value, int length) {
        if (value == null || value.isBlank() || value.length() > length
                || value.chars().anyMatch(Character::isISOControl)) throw bad("请检查护照文字的长度和格式");
        return value.strip();
    }

    private static List<String> tags(List<String> values) {
        if (values == null || values.isEmpty() || values.size() > 8) throw bad("每组请选择 1 到 8 项");
        return values.stream().map(value -> clean(value, 24)).distinct().toList();
    }

    @PutMapping
    ResponseEntity<Passport> save(@RequestBody Passport input, HttpServletRequest request) {
        origin.require(request);
        String id = members.require(request).id();
        // The submitted member is only a guard against account switching, never a lookup key.
        if (!id.equals(input.member)) throw conflict("账号已切换，请重新打开文化护照");
        members.limit(request, "passport", 60);
        Preferences p = input.preferences;
        if (input.revision == null || input.revision < 0 || p == null) throw bad("护照信息不完整");
        if (p.minutes == null || p.minutes < 1 || p.minutes > 1440) throw bad("每天可用时间须为 1 至 1440 分钟");
        if (p.mode == null || !List.of("async", "sync", "either").contains(p.mode)) throw bad("请选择协作方式");
        var value = new Preferences(tags(p.languages), tags(p.interests), tags(p.skills), p.minutes,
                p.mode, p.goal == null || p.goal.isBlank() ? "" : clean(p.goal, 120));
        String data = json.writeValueAsString(value);
        String stale = "护照已在其他页面更新，请重新读取后再编辑";
        if (input.revision == 0) {
            try {
                db.sql("INSERT INTO cultural_profiles(member_id,revision,preferences,updated_at) VALUES (?,1,?,?)")
                        .params(id, data, clock.millis()).update();
            } catch (DuplicateKeyException e) {
                throw conflict(stale);
            }
        } else if (db.sql("""
                UPDATE cultural_profiles SET revision=revision+1, preferences=?, updated_at=?
                WHERE member_id=? AND revision=?
                """).params(data, clock.millis(), id, input.revision).update() != 1) {
            throw conflict(stale);
        }
        return fresh(new Passport(id, input.revision + 1, value));
    }
}
