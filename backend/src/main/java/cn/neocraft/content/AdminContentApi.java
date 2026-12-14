package cn.neocraft.content;

import org.springframework.core.io.FileSystemResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.security.Principal;
import java.util.List;
import java.util.Map;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.content.ContentData.*;

@RestController
@RequestMapping("/admin/api/content")
public class AdminContentApi {
    private final ContentService content;
    private final ContentStorage storage;

    public AdminContentApi(ContentService content, ContentStorage storage) {
        this.content = content;
        this.storage = storage;
    }

    @GetMapping
    List<Item> list(@RequestParam(required = false) String type, @RequestParam(required = false) String province,
                    @RequestParam(required = false) String tag, @RequestParam(required = false) String q,
                    @RequestParam(required = false) String status) {
        return content.adminList(type, province, tag, q, status);
    }

    @GetMapping("/{type}/{slug}")
    AdminDetail detail(@PathVariable String type, @PathVariable String slug) throws IOException {
        return content.adminDetail(type, slug);
    }

    @PutMapping(path = "/{type}/{slug}/draft", consumes = MediaType.APPLICATION_JSON_VALUE)
    Detail save(@PathVariable String type, @PathVariable String slug, @RequestBody SaveDraft draft,
                Principal editor) throws IOException {
        return content.save(type, slug, draft.expectedRevision(), draft.document(), editor.getName());
    }

    @PostMapping(path = "/{type}/{slug}/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    Detail importDraft(@PathVariable String type, @PathVariable String slug, @RequestParam MultipartFile file,
                       @RequestParam(required = false) String expectedRevision, Principal editor) throws IOException {
        if (file.getSize() > MarkdownFiles.MAX_BYTES) throw bad("Markdown 文件过大");
        return content.importDraft(type, slug, expectedRevision, file.getBytes(), editor.getName());
    }

    @GetMapping("/{type}/{slug}/preview")
    Detail preview(@PathVariable String type, @PathVariable String slug,
                   @RequestParam(required = false) String revision) throws IOException {
        return content.draft(type, slug, revision);
    }

    @GetMapping("/{type}/{slug}/validate")
    Map<String, Boolean> validate(@PathVariable String type, @PathVariable String slug,
                                 @RequestParam String revision) throws IOException {
        content.validate(type, slug, revision);
        return Map.of("valid", true);
    }

    @GetMapping("/{type}/{slug}/download")
    ResponseEntity<byte[]> download(@PathVariable String type, @PathVariable String slug,
                                    @RequestParam String revision) throws IOException {
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("text/markdown; charset=utf-8"))
                .headers(headers -> headers.setContentDisposition(ContentDisposition.attachment().filename(slug + "-" + revision + ".md").build()))
                .body(content.download(type, slug, revision));
    }

    @PostMapping(path = "/{type}/{slug}/publish", consumes = MediaType.APPLICATION_JSON_VALUE)
    Detail publish(@PathVariable String type, @PathVariable String slug, @RequestBody Revision version,
                   Principal publisher) throws IOException {
        return content.publish(type, slug, version.revision(), publisher.getName());
    }

    @PostMapping(path = "/{type}/{slug}/unpublish", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> unpublish(@PathVariable String type, @PathVariable String slug, @RequestBody Revision version,
                                   Principal publisher) {
        content.unpublish(type, slug, version.revision(), publisher.getName());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/media")
    List<String> library() throws IOException {
        return storage.mediaLibrary();
    }

    @GetMapping("/media/{*path}")
    ResponseEntity<FileSystemResource> media(@PathVariable String path) {
        return ContentApi.mediaResponse(storage.media(path.substring(1)));
    }

    @PostMapping(path = "/media", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    Map<String, String> upload(@RequestParam MultipartFile file) throws IOException {
        return Map.of("src", content.upload(file));
    }

    @GetMapping("/verify")
    Map<String, Integer> verify() throws IOException {
        return content.integrity();
    }

    @PostMapping("/reindex")
    Map<String, Integer> reindex(Principal publisher) throws IOException {
        return Map.of("reindexed", content.reindex(publisher.getName()));
    }

    @PostMapping("/recover")
    Map<String, Integer> recover() throws IOException {
        return Map.of("removed", content.recoverOrphans());
    }

    record SaveDraft(String expectedRevision, Document document) {}
    record Revision(String revision) {}
}

