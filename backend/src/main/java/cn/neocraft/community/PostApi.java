package cn.neocraft.community;

import cn.neocraft.security.OriginPolicy;
import cn.neocraft.visitor.NetworkProfile;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import cn.neocraft.content.ContentService;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import java.util.List;
import java.util.Map;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.community.PostData.*;

@RestController
@RequestMapping("/api/posts")
public class PostApi {
    private final Posts posts;
    private final Members members;
    private final Places places;
    private final OriginPolicy origin;
    private final PostMedia media;
    private final NetworkProfile network;
    private final ContentService content;
    private final ObjectMapper json;

    public PostApi(Posts posts, Members members, Places places, OriginPolicy origin, PostMedia media, NetworkProfile network, ContentService content, ObjectMapper json) {
        this.content = content;
        this.json = json;
        this.posts = posts;
        this.members = members;
        this.places = places;
        this.origin = origin;
        this.media = media;
        this.network = network;
    }

    @GetMapping("/feed")
    ResponseEntity<Feed> feed(@RequestParam(required = false) Long before, @RequestParam(defaultValue = "12") int limit) {
        return fresh(posts.feed(before, limit));
    }

    @GetMapping("/discover")
    ResponseEntity<Feed> discover(@RequestParam(required = false) Long before,
                                  @RequestParam(defaultValue = "12") int limit,
                                  @RequestParam(defaultValue = "") String q) {
        return fresh(posts.discover(before, limit, q));
    }

    @GetMapping("/globe")
    ResponseEntity<List<Marker>> markers() {
        return fresh(posts.markers());
    }

    @GetMapping("/mine")
    ResponseEntity<Feed> mine(@RequestParam(required = false) Long before, @RequestParam(defaultValue = "20") int limit,
                              HttpServletRequest request) {
        return fresh(posts.mine(members.require(request).id(), before, limit));
    }

    @GetMapping("/mine/{id}")
    ResponseEntity<Post> own(@PathVariable String id, HttpServletRequest request) {
        return fresh(posts.own(id, members.require(request).id()));
    }

    @GetMapping("/{id}")
    ResponseEntity<ObjectNode> detail(@PathVariable String id, HttpServletRequest request) throws IOException {
        Post post = posts.published(id, members.current(request).map(Members.Member::id).orElse(null));
        ObjectNode result = json.valueToTree(post);
        var document = content.publicDocument(id);
        if (document != null) result.set("document", json.valueToTree(document));
        return fresh(result);
    }

    @PostMapping
    ResponseEntity<Post> publish(@RequestBody Input input, HttpServletRequest request) {
        String author = author(request);
        members.requirePost(author);
        members.limit(request, "publish", 30);
        String region = network.identify(request).region();
        return fresh(posts.publish(author, input, region.isBlank() || "未知".equals(region) ? null : region));
    }

    @PostMapping("/media")
    ResponseEntity<Map<String, String>> upload(@RequestPart MultipartFile file, HttpServletRequest request) throws IOException {
        String member = author(request);
        members.limit(request, "post-media", 45);
        return fresh(Map.of("src", media.upload(member, file)));
    }

    @PutMapping("/{id}")
    ResponseEntity<Post> edit(@PathVariable String id, @RequestBody Input input, HttpServletRequest request) {
        String member = author(request);
        members.requirePost(member);
        return fresh(posts.edit(id, member, input));
    }

    @PostMapping("/{id}/withdraw")
    ResponseEntity<Post> withdraw(@PathVariable String id, HttpServletRequest request) {
        return fresh(posts.withdraw(id, author(request)));
    }

    @PutMapping("/{id}/visibility")
    ResponseEntity<Post> visibility(@PathVariable String id, @RequestBody Visibility input, HttpServletRequest request) {
        String member = author(request);
        if (input.privatePost() == null) throw bad("请选择贴文可见性");
        if (!input.privatePost()) members.requirePost(member);
        return fresh(posts.visibility(id, member, input.privatePost()));
    }

    @DeleteMapping("/{id}")
    ResponseEntity<Map<String, Boolean>> delete(@PathVariable String id, HttpServletRequest request) {
        posts.delete(id, author(request));
        return fresh(Map.of("deleted", true));
    }

    record Visibility(Boolean privatePost) {}

    private String author(HttpServletRequest request) {
        origin.require(request);
        return members.require(request).id();
    }

    static <T> ResponseEntity<T> fresh(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }
}
