package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.community.PostApi.fresh;

@RestController
class ProfileApi {
    private final Profiles profiles;
    private final ProfileFeed feed;
    private final Members members;
    private final OriginPolicy origin;

    ProfileApi(Profiles profiles, ProfileFeed feed, Members members, OriginPolicy origin) {
        this.profiles = profiles;
        this.feed = feed;
        this.members = members;
        this.origin = origin;
    }

    @GetMapping("/api/account/profile-options")
    ProfileOptions options() { return ProfileOptions.current(); }

    @GetMapping("/api/account/profile")
    ResponseEntity<Profiles.Settings> settings(HttpServletRequest request) {
        return fresh(profiles.settings(members.require(request).id()));
    }

    @PutMapping("/api/account/profile")
    ResponseEntity<Profiles.Settings> save(@RequestBody Profiles.Settings input, HttpServletRequest request) {
        origin.require(request);
        return fresh(profiles.save(members.require(request).id(), input));
    }

    @GetMapping("/api/profiles/{id}")
    ResponseEntity<Profiles.Profile> profile(@PathVariable String id, HttpServletRequest request) {
        return fresh(profiles.view(id, viewer(request)));
    }

    @PutMapping("/api/profiles/{id}/follow")
    ResponseEntity<Profiles.Profile> follow(@PathVariable String id, @RequestBody Follow input, HttpServletRequest request) {
        origin.require(request);
        String viewer = members.require(request).id();
        if (input.following() == null) throw bad("请选择关注状态");
        members.limit(request, "profile-follow", 120);
        return fresh(profiles.follow(id, viewer, input.following()));
    }

    @GetMapping("/api/profiles/{id}/following")
    ResponseEntity<Profiles.People> following(@PathVariable String id, @RequestParam(required = false) String after) {
        return fresh(profiles.people(id, false, after));
    }

    @GetMapping("/api/profiles/{id}/followers")
    ResponseEntity<Profiles.People> followers(@PathVariable String id, @RequestParam(required = false) String after) {
        return fresh(profiles.people(id, true, after));
    }

    @GetMapping("/api/profiles/{id}/activity/{tab}")
    ResponseEntity<ProfileFeed.Page> activity(@PathVariable String id, @PathVariable String tab,
                                              @RequestParam(required = false) String before, HttpServletRequest request) {
        return fresh(feed.read(id, viewer(request), tab, before));
    }

    private String viewer(HttpServletRequest request) {
        return members.current(request).map(Members.Member::id).orElse(null);
    }

    record Follow(Boolean following) {}
}
