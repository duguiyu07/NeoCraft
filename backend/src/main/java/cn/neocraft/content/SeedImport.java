package cn.neocraft.content;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.util.List;
import java.util.Map;

import static cn.neocraft.content.ContentData.*;

@Component
public class SeedImport implements ApplicationRunner {
    private static final Logger LOG = LoggerFactory.getLogger(SeedImport.class);
    private final JdbcTemplate db;
    private final ContentStorage storage;
    private final MarkdownFiles markdown;
    private final ContentService content;
    private final ObjectMapper json;
    private final Clock clock;
    private final Path seed;
    private volatile boolean ready;

    public SeedImport(JdbcTemplate db, ContentStorage storage, MarkdownFiles markdown, ContentService content,
                      ObjectMapper json, Clock clock, @Value("${site.content-seed}") String seed) {
        this.db = db;
        this.storage = storage;
        this.markdown = markdown;
        this.content = content;
        this.json = json;
        this.clock = clock;
        this.seed = seed.isBlank() ? null : Path.of(seed).toAbsolutePath().normalize();
    }

    public boolean ready() {
        return ready;
    }

    @Override
    @Transactional(rollbackFor = IOException.class)
    public void run(ApplicationArguments arguments) throws IOException {
        if (seed == null) {
            if (Boolean.FALSE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM province)", Boolean.class))) {
                var resource = new org.springframework.core.io.ClassPathResource("provinces.json");
                provinces(resource.getContentAsByteArray());
            }
            afterCommit();
            return;
        }
        byte[] index = Files.readAllBytes(seed.resolve("dataset.json"));
        Dataset dataset = json.readValue(index, Dataset.class);
        String checksum = ContentStorage.hash(index);
        List<String> existing = db.queryForList("SELECT manifest_sha256 FROM import_dataset WHERE version = ? FOR UPDATE",
                String.class, dataset.version());
        if (!existing.isEmpty() && !checksum.equals(existing.getFirst())) {
            throw new IOException("Seed manifest changed without a new version");
        }
        if (existing.isEmpty() && !dataset.entries().isEmpty()
                && db.queryForObject("SELECT EXISTS(SELECT 1 FROM content_item) OR EXISTS(SELECT 1 FROM community_post)", Boolean.class))
            throw new IOException("Use an empty test database for article fixtures");
        for (var media : dataset.media().entrySet()) {
            String filename = "media/" + ContentStorage.asset("/api/media/" + media.getKey());
            storage.put(filename, Files.readAllBytes(seed.resolve(filename)), media.getValue());
            content.registerMedia(media.getKey(), media.getValue());
        }
        if (!existing.isEmpty()) {
            afterCommit();
            LOG.info("Content dataset {} is already registered", dataset.version());
            return;
        }

        if (!dataset.provinces().equals("provinces.json")) throw new IOException("Unknown province manifest");
        provinces(Files.readAllBytes(seed.resolve(dataset.provinces())));
        // An optional sample dataset owns its own non-interactive account on a new installation.
        if (!dataset.entries().isEmpty()) {
            db.update("INSERT INTO member_account(username, username_key, password_hash, created_at) VALUES (?, ?, ?, ?)",
                    "示例作者", "示例作者", "disabled", clock.millis());
        }
        String owner = db.queryForObject("SELECT LAST_INSERT_ID()", String.class);
        for (SeedEntry entry : dataset.entries()) {
            String filename = ContentStorage.filename(entry.type(), entry.slug(), entry.revision());
            byte[] bytes = Files.readAllBytes(seed.resolve(filename));
            storage.put(filename, bytes, entry.sha256());
            Detail detail = markdown.read(bytes, entry.revision());
            if (!entry.type().equals(detail.metadata().type()) || !entry.slug().equals(detail.metadata().slug())
                    || entry.sections() != detail.sections().size()) throw new IOException("Seed entry mismatch: " + filename);
            content.installSeed(detail, new VersionFile(filename, entry.sha256()), owner);
        }
        db.update("INSERT INTO import_dataset (version, manifest_sha256, imported_at) VALUES (?, ?, ?)",
                dataset.version(), checksum, clock.millis());
        afterCommit();
        LOG.info("Imported content dataset {} with {} articles and {} media files",
                dataset.version(), dataset.entries().size(), dataset.media().size());
    }

    private void provinces(byte[] data) throws IOException {
        List<SeedProvince> provinces = json.readValue(data, new TypeReference<>() {});
        for (SeedProvince p : provinces) {
            MarkdownFiles.coordinates(p.coordinates());
            db.update("""
                    INSERT INTO province(code, name, full_name, longitude, latitude, intro)
                    VALUES (?, ?, ?, ?, ?, ?) AS incoming
                    ON DUPLICATE KEY UPDATE name = incoming.name, full_name = incoming.full_name, longitude = incoming.longitude,
                        latitude = incoming.latitude, intro = incoming.intro
                    """, p.id(), p.name(), p.fullName(), p.coordinates().getFirst(), p.coordinates().getLast(), p.intro());
        }
    }

    private void afterCommit() {
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override public void afterCommit() { ready = true; }
                });
    }

    record SeedProvince(String id, String name, String fullName, List<Double> coordinates, String intro) {}
    record Dataset(String version, String provinces, List<SeedEntry> entries, Map<String, String> media) {}
    record SeedEntry(String type, String slug, String revision, String sha256, int sections) {}
}

