package cn.neocraft.content;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.HashSet;

import static cn.neocraft.content.ContentData.*;
import static org.junit.jupiter.api.Assertions.*;

class SeedFilesTest {
    private final ObjectMapper json = new ObjectMapper();
    private final MarkdownFiles markdown = new MarkdownFiles(json);

    @Test
    void importFilesRetainSourceSectionsLinksAndMedia() throws Exception {
        Path root = Path.of("../test/content-data");
        var seed = json.readValue(Files.readAllBytes(root.resolve("dataset.json")), SeedImport.Dataset.class);
        assertEquals(34, json.readTree(Files.readAllBytes(root.resolve("provinces.json"))).size());
        var counts = new HashMap<String, Integer>();
        var referenced = new HashSet<String>();
        for (var entry : seed.entries()) {
            String name = ContentStorage.filename(entry.type(), entry.slug(), entry.revision());
            byte[] bytes = Files.readAllBytes(root.resolve(name));
            assertEquals(entry.sha256(), ContentStorage.hash(bytes), name);
            Detail data = assertDoesNotThrow(() -> markdown.read(bytes, entry.revision()), name);
            assertDoesNotThrow(() -> MarkdownFiles.checkPublished(data), name);
            assertEquals(entry.type() + "/" + entry.slug(), data.metadata().id(), name);
            assertEquals(entry.sections(), data.sections().size(), name);
            assertFalse(data.markdown().isBlank(), name);
            counts.merge(entry.type(), 1, Integer::sum);
            for (Image image : data.metadata().images()) {
                referenced.add(ContentStorage.asset(image.src()));
            }
        }
        assertEquals(java.util.Map.of("post", 118), counts);
        assertEquals(referenced, seed.media().keySet());
        assertEquals(176, seed.media().size());
        for (var image : seed.media().entrySet()) {
            assertEquals(image.getValue(), ContentStorage.hash(Files.readAllBytes(root.resolve("media").resolve(image.getKey()))));
        }
    }

    @Test
    void changingSectionOrderDoesNotChangeItsAnchor() throws Exception {
        byte[] bytes = Files.readAllBytes(Path.of("../test/content-data/post/privacy/seed-v1.md"));
        Detail original = markdown.read(bytes, "seed-v1");
        var sections = original.sections().reversed();
        Detail revised = markdown.read(markdown.write(new Document(original.metadata(), sections)), "next");
        assertEquals(sections, revised.sections());
    }

    @Test
    void fencedExamplesAndIndentedMarkdownDoNotChangeSectionBoundaries() throws Exception {
        var base = markdown.read(Files.readAllBytes(Path.of("../test/content-data/post/privacy/seed-v1.md")), "seed-v1");
        String sample = "    一段缩进代码\n\n~~~markdown\n<!-- section-id: example -->\n## 标记样例\n~~~";
        var actual = List.of(new Section("overview", "概述", sample), new Section("next", "后续", "下一节"));
        byte[] rendered = markdown.write(new Document(base.metadata(), actual));
        assertEquals(actual, markdown.read(rendered, "next").sections());
    }

    @Test
    void unsupportedMetadataAndDuplicateAnchorsAreRejected() throws Exception {
        String file = Files.readString(Path.of("../test/content-data/post/privacy/seed-v1.md"));
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> markdown.read(file.replace("id:", "unexpected:").getBytes(java.nio.charset.StandardCharsets.UTF_8), "bad"));
        Detail detail = markdown.read(file.getBytes(java.nio.charset.StandardCharsets.UTF_8), "seed-v1");
        Section section = detail.sections().getFirst();
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> markdown.write(new Document(detail.metadata(), List.of(section, section))));
    }
}

