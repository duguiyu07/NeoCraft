package cn.neocraft.content;

import cn.neocraft.guide.TextCards;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.api.ApiErrors.conflict;
import static cn.neocraft.api.ApiErrors.missing;
import static cn.neocraft.content.ContentData.*;

@Service
public class ContentService {
    private final JdbcTemplate db;
    private final CatalogMapper catalog;
    private final ContentStorage storage;
    private final MarkdownFiles markdown;
    private final Clock clock;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;
    private final TextCards cards;

    public ContentService(JdbcTemplate db, CatalogMapper catalog, ContentStorage storage, MarkdownFiles markdown,
                          Clock clock, ObjectMapper json, TransactionTemplate transactions, TextCards cards) {
        this.db = db;
        this.catalog = catalog;
        this.storage = storage;
        this.markdown = markdown;
        this.clock = clock;
        this.json = json;
        this.transactions = transactions;
        this.cards = cards;
    }

    public List<Province> provinces() {
        return catalog.provinces().stream().map(ProvinceRow::asProvince).toList();
    }

    public List<Entry> list(String type, String province, String tag, String query) {
        filters(type, province, tag, query);
        return catalog.published(type, province, tag, query).stream()
                .map(value -> json.readValue(value, Entry.class)).toList();
    }

    public List<Item> adminList(String type, String province, String tag, String query, String state) {
        filters(type, province, tag, query);
        if (state != null && !Set.of("published", "updated", "unlisted", "draft").contains(state)) throw bad("状态无效");
        return catalog.admin(type, province, tag, query, state);
    }

    public Detail published(String type, String slug) throws IOException {
        MarkdownFiles.checkAddress(type, slug);
        Detail result = publicDocument(slug);
        if (result == null) throw missing();
        return result;
    }

    public Detail publicDocument(String slug) throws IOException {
        VersionFile file = catalog.current("post", slug);
        if (file == null) return null;
        String fileName = file.filename();
        return read(file, fileName.substring(fileName.lastIndexOf('/') + 1, fileName.length() - 3));
    }

    boolean visibleMedia(String asset) {
        return catalog.publishedMedia(asset);
    }

    PublicationDates publicationDates(String type, String slug) {
        return db.queryForObject("""
                SELECT MIN(created_at), MAX(created_at) FROM content_audit
                WHERE type = ? AND slug = ? AND operation = 'publish' AND actor <> 'dataset'
                """, (row, n) -> new PublicationDates(row.getObject(1, Long.class), row.getObject(2, Long.class)), type, slug);
    }

    record PublicationDates(Long publishedAt, Long updatedAt) {}

    @Transactional(readOnly = true)
    public AdminDetail adminDetail(String type, String slug) throws IOException {
        MarkdownFiles.checkAddress(type, slug);
        Pointers item = pointers(type, slug, false);
        if (item == null) throw missing();
        Detail draft = read(version(type, slug, item.draft()), item.draft());
        List<Audit> audit = db.query("""
                SELECT revision, operation, actor, created_at FROM content_audit
                WHERE type = ? AND slug = ? ORDER BY id DESC LIMIT 100
                """, (row, n) -> new Audit(row.getString(1), row.getString(2), row.getString(3), row.getLong(4)), type, slug);
        return new AdminDetail(draft, item.published(), audit);
    }

    public Detail draft(String type, String slug, String revision) throws IOException {
        if (revision != null) {
            ContentStorage.filename(type, slug, revision);
            return read(version(type, slug, revision), revision);
        }
        return adminDetail(type, slug).draft();
    }

    public byte[] download(String type, String slug, String revision) throws IOException {
        ContentStorage.filename(type, slug, revision);
        VersionFile file = version(type, slug, revision);
        return storage.verified(file.filename(), file.sha256());
    }

    @Transactional(rollbackFor = IOException.class)
    public Detail save(String type, String slug, String expected, Document document, String actor) throws IOException {
        return saveFile(type, slug, expected, markdown.write(document), actor);
    }

    @Transactional(rollbackFor = IOException.class)
    public Detail importDraft(String type, String slug, String expected, byte[] bytes, String actor) throws IOException {
        Detail imported = markdown.read(bytes, "");
        byte[] canonical = imported.sections().isEmpty() ? bytes
                : markdown.write(new Document(imported.metadata(), List.of(), imported.markdown()));
        return saveFile(type, slug, expected, canonical, actor);
    }

    private Detail saveFile(String type, String slug, String expected, byte[] bytes, String actor) throws IOException {
        MarkdownFiles.checkAddress(type, slug);
        String revision = UUID.randomUUID().toString();
        Detail detail = markdown.read(bytes, revision);
        if (!detail.metadata().type().equals(type) || !detail.metadata().slug().equals(slug)) {
            throw bad("文件地址须与编辑目标一致");
        }
        insertItem(type, slug, actor);
        Pointers item = pointers(type, slug, true);
        if (!Objects.equals(item.draft(), expected)) throw conflict("草稿已更新，请重新载入后编辑");
        VersionFile file = storage.save(ContentStorage.filename(type, slug, revision), bytes);
        recordVersion(detail, file, actor);
        audit(type, slug, revision, "save", actor);
        return detail;
    }

    @Transactional(rollbackFor = IOException.class)
    public Detail publish(String type, String slug, String revision, String actor) throws IOException {
        ContentStorage.filename(type, slug, revision);
        Pointers item = pointers(type, slug, true);
        if (item == null) throw missing();
        if (!revision.equals(item.draft())) throw conflict("只能发布当前草稿版本");
        Detail detail = read(version(type, slug, revision), revision);
        verifyPublishable(detail);
        if (!revision.equals(item.published())) project(detail, actor);
        return detail;
    }

    @Transactional
    public void unpublish(String type, String slug, String expected, String actor) {
        MarkdownFiles.checkAddress(type, slug);
        Pointers item = pointers(type, slug, true);
        if (item == null) throw missing();
        if (!Objects.equals(expected, item.published())) throw conflict("公开版本已变化，请刷新");
        if (item.published() == null) return;
        db.update("UPDATE content_item SET published_revision = NULL WHERE type = ? AND slug = ?", type, slug);
        db.update("DELETE FROM content_index WHERE type = ? AND slug = ?", type, slug);
        db.update("UPDATE community_post SET withdrawn_at=? WHERE id=?", clock.millis(), slug);
        cards.remove(type, slug);
        audit(type, slug, item.published(), "unpublish", actor);
    }

    void installSeed(Detail detail, VersionFile file, String owner) throws IOException {
        Metadata data = detail.metadata();
        insertItem(data.type(), data.slug(), owner);
        if (pointers(data.type(), data.slug(), true).draft() != null) return;
        verifyPublishable(detail);
        recordVersion(detail, file, "dataset");
        project(detail, "dataset");
    }

    public void validate(String type, String slug, String revision) throws IOException {
        verifyPublishable(draft(type, slug, revision));
    }

    private void verifyPublishable(Detail detail) throws IOException {
        MarkdownFiles.checkPublished(detail);
        Metadata data = detail.metadata();
        if (data.provinceCode() != null && !Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM province WHERE code = ?)", Boolean.class, data.provinceCode()))) {
            throw bad("该省级地区不存在");
        }
        for (Image image : data.images()) {
            String asset = ArticleText.localAsset(image.src());
            if (asset == null) continue;
            String hash = db.queryForList("SELECT sha256 FROM content_media WHERE path = ?", String.class, asset)
                    .stream().findFirst().orElse(null);
            if (hash == null || !Files.isRegularFile(storage.resolve("media/" + asset))) {
                throw bad("未找到配图文件 " + image.src());
            }
            storage.verified("media/" + asset, hash);
        }
    }

    void registerMedia(String asset, String hash) {
        db.update("INSERT IGNORE INTO content_media(path, sha256) VALUES (?, ?)", asset, hash);
        if (!hash.equals(db.queryForObject("SELECT sha256 FROM content_media WHERE path = ?", String.class, asset))) {
            throw conflict("媒体校验值与已有记录不一致");
        }
    }

    public String upload(org.springframework.web.multipart.MultipartFile file) throws IOException {
        String src = storage.upload(file);
        String path = ContentStorage.asset(src);
        String hash = path.substring("uploads/".length(), path.lastIndexOf('.'));
        registerMedia(path, hash);
        return src;
    }

    @Transactional(readOnly = true)
    public java.util.Map<String, Integer> integrity() throws IOException {
        List<VersionFile> versions = db.query("SELECT filename, sha256 FROM content_revision",
                (row, n) -> new VersionFile(row.getString(1), row.getString(2)));
        for (VersionFile file : versions) storage.verified(file.filename(), file.sha256());
        List<VersionFile> media = db.query("SELECT CONCAT('media/', path), sha256 FROM content_media",
                (row, n) -> new VersionFile(row.getString(1), row.getString(2)));
        for (VersionFile file : media) storage.verified(file.filename(), file.sha256());
        long mismatched = db.queryForObject("""
                SELECT COUNT(*) FROM content_item i LEFT JOIN content_index c ON c.type = i.type AND c.slug = i.slug
                WHERE NOT (i.published_revision <=> c.revision)
                """, Long.class);
        if (mismatched != 0) throw new IOException("Published index mismatch");
        return java.util.Map.of("versions", versions.size(), "media", media.size());
    }

    @Transactional(rollbackFor = IOException.class)
    public int reindex(String actor) throws IOException {
        List<Published> entries = db.query("""
                SELECT type, slug, published_revision FROM content_item WHERE published_revision IS NOT NULL
                ORDER BY seq FOR UPDATE
                """, (row, n) -> new Published(row.getString(1), row.getString(2), row.getString(3)));
        for (Published entry : entries) {
            Detail detail = draft(entry.type(), entry.slug(), entry.revision());
            verifyPublishable(detail);
            rebuildIndex(detail);
            audit(entry.type(), entry.slug(), entry.revision(), "reindex", actor);
        }
        return entries.size();
    }

    private record Published(String type, String slug, String revision) {}

    private void recordVersion(Detail detail, VersionFile file, String actor) {
        Metadata data = detail.metadata();
        db.update("""
                INSERT INTO content_revision(type, slug, revision, filename, sha256, actor, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, data.type(), data.slug(), detail.revision(), file.filename(), file.sha256(), actor, clock.millis());
        db.update("""
                UPDATE content_item SET draft_revision = ?, draft_title = ?, draft_province = ?, draft_tags = ?
                WHERE type = ? AND slug = ?
                """, detail.revision(), data.title(), data.provinceCode(), json.writeValueAsString(data.tags()), data.type(), data.slug());
    }

    private void project(Detail detail, String actor) {
        rebuildIndex(detail);
        Metadata data = detail.metadata();
        db.update("UPDATE content_item SET published_revision = ? WHERE type = ? AND slug = ?",
                detail.revision(), data.type(), data.slug());
        syncPost(detail);
        audit(data.type(), data.slug(), detail.revision(), "publish", actor);
        if (!"dataset".equals(actor)) {
            cards.schedule(data.type(), data.slug(), detail.revision(), data.title(), detail.markdown(), data.images().isEmpty());
        }
    }

    // The version editor publishes into the same feed, visibility and interaction rows as the composer.
    private void syncPost(Detail detail) {
        var data = detail.metadata();
        var owner = db.queryForObject("SELECT author_id FROM content_item WHERE slug=?", Long.class, data.slug());
        var pictures = data.images().stream().map(image ->
                new cn.neocraft.community.PostData.Picture(image.src(), image.alt())).toList();
        String location = null;
        if (data.coordinates().size() == 2) {
            String province = data.provinceCode() == null ? "" : db.queryForObject(
                    "SELECT name FROM province WHERE code=?", String.class, data.provinceCode());
            location = json.writeValueAsString(new cn.neocraft.community.PostData.Location(
                    data.city() == null ? data.title() : data.city(), data.coordinates().getFirst(),
                    data.coordinates().getLast(), new cn.neocraft.community.PostData.Region(
                            data.provinceCode() == null ? orEmpty(data.country()) : "cn", province, orEmpty(data.city()), "")));
        }
        long now = clock.millis();
        db.update("""
                INSERT INTO community_post (id, author_id, title, summary, markdown, tags_json, location_json,
                    published_at, updated_at, images_json) VALUES (?,?,?,?,?,?,?,?,?,?) AS incoming
                ON DUPLICATE KEY UPDATE title=incoming.title, summary=incoming.summary, markdown=incoming.markdown,
                    tags_json=incoming.tags_json, location_json=incoming.location_json, updated_at=incoming.updated_at,
                    images_json=incoming.images_json, withdrawn_at=NULL, revision=community_post.revision+1
                """, data.slug(), owner, data.title(), data.summary(), detail.markdown(),
                json.writeValueAsString(data.tags()), location, now, now, json.writeValueAsString(pictures));
        db.update("DELETE FROM community_post_media WHERE post_id=?", data.slug());
        for (var image : pictures) {
            var path = ArticleText.localAsset(image.src());
            if (path != null) {
                db.update("INSERT IGNORE INTO community_post_media VALUES (?, ?)", data.slug(), path);
                db.update("INSERT IGNORE INTO community_media_owner VALUES (?, ?)", owner, path);
            }
        }
    }

    private void rebuildIndex(Detail detail) {
        Metadata data = detail.metadata();
        List<Double> coordinates = data.coordinates();
        db.update("DELETE FROM content_index WHERE type = ? AND slug = ?", data.type(), data.slug());
        String keywords = String.join(" ", Arrays.asList(data.title(), orEmpty(data.summary()), orEmpty(data.city()),
                orEmpty(data.country()), orEmpty(data.continent()), String.join(" ", data.aliases()),
                String.join(" ", data.tags())));
        db.update("""
                INSERT INTO content_index(type, slug, revision, title, province_code, longitude, latitude, tags, keywords, projection)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, data.type(), data.slug(), detail.revision(), data.title(), data.provinceCode(),
                coordinates.isEmpty() ? null : coordinates.getFirst(), coordinates.isEmpty() ? null : coordinates.getLast(),
                json.writeValueAsString(data.tags()), keywords, json.writeValueAsString(Entry.of(data, detail.revision())));
        for (String src : data.images().stream().map(Image::src).distinct().toList()) {
            String asset = ArticleText.localAsset(src);
            if (asset != null) db.update("INSERT INTO published_media(type, slug, path) VALUES (?, ?, ?)",
                    data.type(), data.slug(), asset);
        }
    }

    @Scheduled(initialDelay = 3600000, fixedDelay = 3600000)
    public int recoverOrphans() throws IOException {
        long cutoff = clock.millis() - Duration.ofDays(1).toMillis();
        int removed = 0;
        for (String type : TYPES) {
            Path directory = storage.resolve(type);
            if (!Files.isDirectory(directory)) continue;
            try (var walk = Files.walk(directory, 2)) {
                for (Path path : walk.filter(Files::isRegularFile).toList()) {
                    String name = path.getFileName().toString();
                    if (Files.getLastModifiedTime(path).toMillis() >= cutoff
                            || !name.matches("(?:[a-f0-9-]{36}\\.md|\\.saving-.*\\.tmp)")) continue;
                    String slug = path.getParent().getFileName().toString();
                    MarkdownFiles.checkAddress(type, slug);
                    boolean deleted = Boolean.TRUE.equals(transactions.execute(tx -> {
                        pointers(type, slug, true);
                        String relative = type + "/" + slug + "/" + name;
                        if (Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS (SELECT 1 FROM content_revision WHERE filename = ?)",
                                Boolean.class, relative))) return false;
                        try {
                            return Files.deleteIfExists(path);
                        } catch (IOException error) {
                            throw new UncheckedIOException(error);
                        }
                    }));
                    if (deleted) removed++;
                }
            }
        }
        return removed;
    }

    private void insertItem(String type, String slug, String owner) {
        if (Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM community_post p WHERE p.id=? AND NOT EXISTS
                    (SELECT 1 FROM content_item WHERE slug=p.id))
                """, Boolean.class, slug))) throw conflict("帖子标识已被使用");
        db.update("""
                INSERT INTO content_item(type, slug, author_id)
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE slug = content_item.slug
                """, type, slug, owner);
    }

    private void audit(String type, String slug, String revision, String action, String actor) {
        db.update("INSERT INTO content_audit(type, slug, revision, operation, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                type, slug, revision, action, actor, clock.millis());
    }

    private record Pointers(String draft, String published) {}

    private Pointers pointers(String type, String slug, boolean lock) {
        return db.query("SELECT draft_revision, published_revision FROM content_item WHERE type = ? AND slug = ?"
                        + (lock ? " FOR UPDATE" : ""), (row, n) -> new Pointers(row.getString(1), row.getString(2)), type, slug)
                .stream().findFirst().orElse(null);
    }

    private VersionFile version(String type, String slug, String revision) {
        return db.query("SELECT filename, sha256 FROM content_revision WHERE type = ? AND slug = ? AND revision = ?",
                        (row, n) -> new VersionFile(row.getString(1), row.getString(2)), type, slug, revision)
                .stream().findFirst().orElseThrow(() -> missing());
    }

    private Detail read(VersionFile file, String revision) throws IOException {
        return markdown.read(storage.verified(file.filename(), file.sha256()), revision);
    }

    private static String orEmpty(String value) {
        return value == null ? "" : value;
    }

    private static void filters(String type, String province, String tag, String query) {
        if ((type != null && !TYPES.contains(type)) || (province != null && !province.matches("[0-9]{6}"))
                || (tag != null && tag.length() > 80) || (query != null && query.length() > 200)) throw bad("筛选条件无效");
    }
}

