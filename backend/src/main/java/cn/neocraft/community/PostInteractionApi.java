package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.community.PostApi.fresh;

@RestController
@RequestMapping("/api/interactions/{type}/{id}")
class PostInteractionApi {
    private final PostInteractions interactions;
    private final Members members;
    private final OriginPolicy origin;

    PostInteractionApi(PostInteractions interactions, Members members, OriginPolicy origin) {
        this.interactions = interactions;
        this.members = members;
        this.origin = origin;
    }

    @GetMapping
    ResponseEntity<PostInteractions.Page> read(@PathVariable String type, @PathVariable String id,
                                              @RequestParam(required = false) Long before, @RequestParam(required=false) Long focus, HttpServletRequest request) {
        return fresh(interactions.read(type, id, members.current(request).map(Members.Member::id).orElse(null), before, focus));
    }

    @PutMapping("/like")
    ResponseEntity<PostInteractions.Likes> like(@PathVariable String type, @PathVariable String id,
                                               @RequestBody Like input, HttpServletRequest request) {
        String member = author(request);
        if (input.liked() == null) throw bad("请选择点赞状态");
        members.limit(request, "post-like", 240);
        return fresh(interactions.like(type, id, member, input.liked()));
    }

    @PutMapping("/bookmark")
    ResponseEntity<PostInteractions.Bookmark> bookmark(@PathVariable String type, @PathVariable String id,
                                                        @RequestBody Bookmark input, HttpServletRequest request) {
        String member = author(request);
        if (input.saved() == null) throw bad("请选择收藏状态");
        members.limit(request, "post-bookmark", 240);
        return fresh(interactions.bookmark(type, id, member, input.saved()));
    }

    @PostMapping("/comments")
    ResponseEntity<PostInteractions.Page> comment(@PathVariable String type, @PathVariable String id,
                                                 @RequestBody Comment input, HttpServletRequest request) {
        String member = author(request);
        members.requireComment(member);
        members.limit(request, "post-comment", 60);
        return fresh(interactions.comment(type, id, member, input.requestId(), input.body(), input.parentId(), input.mentions()));
    }

    private String author(HttpServletRequest request) {
        origin.require(request);
        return members.require(request).id();
    }

    record Like(Boolean liked) {}
    record Bookmark(Boolean saved) {}
    record Comment(String requestId, String body, Long parentId, java.util.List<PostInteractions.Mention> mentions) {}

    @PutMapping("/comments/{comment}/like")
    ResponseEntity<PostInteractions.Likes> react(@PathVariable String type, @PathVariable String id,
                @PathVariable long comment, @RequestBody Like input, HttpServletRequest request) {
        String member = author(request);
        if (input.liked() == null) throw bad("请选择点赞状态");
        members.limit(request, "comment-like", 240);
        return fresh(interactions.react(type, id, member, comment, input.liked()));
    }
}
