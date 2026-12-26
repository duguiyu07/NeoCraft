package cn.neocraft.content;

import cn.neocraft.community.Members;
import cn.neocraft.community.PostMedia;
import cn.neocraft.community.Profiles;
import cn.neocraft.guide.TextCards;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.MediaTypeFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.util.List;

import static cn.neocraft.api.ApiErrors.missing;
import static cn.neocraft.content.ContentData.*;

@RestController
public class ContentApi {
    private final ContentService content;
    private final ContentStorage storage;
    private final ObjectMapper json;
    private final PostMedia media;
    private final Members members;
    private final TextCards cards;
    private final Profiles profiles;

    public ContentApi(ContentService content, ContentStorage storage, ObjectMapper json, PostMedia media,
                      Members members, TextCards cards, Profiles profiles) {
        this.content = content;
        this.storage = storage;
        this.json = json;
        this.media = media;
        this.members = members;
        this.cards = cards;
        this.profiles = profiles;
    }

    @GetMapping("/api/provinces")
    List<Province> provinces() {
        return content.provinces();
    }

    @GetMapping("/api/content")
    List<ObjectNode> list(@RequestParam(required = false) String type, @RequestParam(required = false) String province,
                          @RequestParam(required = false) String tag, @RequestParam(required = false) String q) {
        var authors = profiles.articleAuthors();
        return content.list(type, province, tag, q).stream().filter(entry -> !"privacy".equals(entry.slug()))
                .map(entry -> withAuthor(json.valueToTree(entry), authors.get(entry.type() + "/" + entry.slug())))
                .toList();
    }

    @GetMapping("/api/content/{type}/{slug}")
    ObjectNode detail(@PathVariable String type, @PathVariable String slug) throws IOException {
        Detail published = content.published(type, slug);
        ObjectNode detail = json.valueToTree(published);
        withAuthor((ObjectNode) detail.get("metadata"), profiles.articleAuthor(type, slug).orElse(null));
        var card = cards.state(type, slug, published.revision());
        detail.set("card", json.valueToTree(card.card()));
        detail.put("cardPending", card.pending());
        var dates = content.publicationDates(type, slug);
        if (dates.publishedAt() != null) detail.put("publishedAt", dates.publishedAt());
        if (dates.updatedAt() != null) detail.put("updatedAt", dates.updatedAt());
        return detail;
    }

    private ObjectNode withAuthor(ObjectNode node, Profiles.Author author) {
        node.put("author", author == null ? "" : author.nickname());
        if (author != null) node.set("authorProfile", json.valueToTree(author));
        return node;
    }

    @GetMapping("/api/media/{*path}")
    ResponseEntity<FileSystemResource> media(@PathVariable String path, HttpServletRequest request) {
        String asset = ContentStorage.asset("/api/media" + path);
        if (!content.visibleMedia(asset) && !media.published(asset)
                && members.current(request).filter(member -> media.owned(member.id(), asset)).isEmpty()) throw missing();
        return mediaResponse(storage.media(asset));
    }

    static ResponseEntity<FileSystemResource> mediaResponse(FileSystemResource file) {
        MediaType mime = MediaTypeFactory.getMediaType(file).orElse(MediaType.APPLICATION_OCTET_STREAM);
        return ResponseEntity.ok().contentType(mime).cacheControl(CacheControl.noStore())
                .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
                .body(file);
    }
}

