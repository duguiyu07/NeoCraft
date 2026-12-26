package cn.neocraft.game;

import cn.neocraft.community.Members;
import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.web.bind.annotation.*;

import static cn.neocraft.api.ApiErrors.conflict;

@RestController
@RequestMapping("/api/game")
class GameApi {
    private final Members members;
    private final OriginPolicy origin;
    private final GameStore store;

    GameApi(Members members, OriginPolicy origin, GameStore store) {
        this.members = members;
        this.origin = origin;
        this.store = store;
    }

    private String writer(HttpServletRequest request, String expected) {
        origin.require(request);
        String member = members.require(request).id();
        if (!member.equals(expected)) throw conflict("账号已切换，请重新进入百艺镇");
        members.limit(request, "baiyi", 600);
        return member;
    }

    @GetMapping("/levels")
    List<Paper.Level> levels() {
        return Paper.LEVELS;
    }

    @GetMapping("/bootstrap")
    GameStore.Save bootstrap(HttpServletRequest request) {
        return store.read(members.require(request).id());
    }

    @GetMapping("/creations")
    List<GameStore.Cloth> creations(HttpServletRequest request, @RequestParam(defaultValue="9223372036854775807") long before) {
        return store.creations(members.require(request).id(), before);
    }

    @PutMapping("/location")
    GameStore.Location move(HttpServletRequest request, @RequestBody Position input) {
        return store.move(writer(request, input.member()), input.location());
    }

    @PostMapping("/quests/indigo/{action:accept|collect|learn|complete}")
    GameStore.Save quest(HttpServletRequest request, @PathVariable String action, @RequestBody Command input) {
        return store.advance(writer(request, input.member()), input.revision(), action, null);
    }

    @PostMapping("/crafting/complete")
    GameStore.Save craft(HttpServletRequest request, @RequestBody Command input) {
        return store.advance(writer(request, input.member()), input.revision(), "craft", input.design());
    }

    @PostMapping("/paper/complete")
    GameStore.Save paper(HttpServletRequest request, @RequestBody Paper.Attempt input) {
        return store.paper(writer(request, input.member()), input);
    }

    record Position(String member, GameStore.Location location) {}
    record Command(String member, Long revision, GameStore.Design design) {}
}
