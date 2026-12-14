package cn.neocraft.content;

import org.springframework.stereotype.Component;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.content.ContentData.*;

@Component
public class MarkdownFiles {
    public static final int MAX_BYTES = 512 * 1024;
    static final Set<String> EXTRA_ANCHORS = Set.of("process", "reading-guide", "source", "cover", "event-file");
    private static final Pattern MARKER = Pattern.compile("<!-- section-id: ([a-z0-9][a-z0-9-]{0,63}) -->");
    private static final Pattern FENCE = Pattern.compile("^ {0,3}([`]{3,}|~{3,})(.*)$");
    private static final Pattern SLUG = Pattern.compile("[a-z0-9][a-z0-9-]{0,95}");
    private static final Set<String> FIELDS = Set.of(
            "id", "type", "slug", "title", "summary", "tags", "aliases", "sources", "images",
            "provinceCode", "city", "coordinates", "level", "steps", "notes", "date",
            "country", "continent", "relatedHeritage", "effectiveDate");
    private final ObjectMapper json;

    public MarkdownFiles(ObjectMapper json) {
        this.json = json;
    }

    static void checkAddress(String type, String slug) {
        if (type == null || !TYPES.contains(type) || slug == null || !SLUG.matcher(slug).matches()) {
            throw bad("内容类型或地址无效");
        }
    }

    public Detail read(byte[] bytes, String revision) {
        if (bytes.length > MAX_BYTES) throw bad("Markdown 文件过大");
        String text;
        try {
            text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString()
                    .replaceFirst("^\uFEFF", "").replace("\r\n", "\n");
        } catch (CharacterCodingException error) {
            throw bad("Markdown 文件须采用 UTF-8");
        }
        int end = text.indexOf("\n---\n", 3);
        if (!text.startsWith("---\n") || end < 0) throw bad("Markdown 文件缺少 YAML 文件头");
        Metadata metadata = readMetadata(text.substring(4, end));
        String body = trimBlankLines(text.substring(end + 5));
        if (!MARKER.matcher(body.lines().findFirst().orElse("")).matches()) {
            checkDraft(new Document(metadata, List.of(), body));
            return new Detail(metadata, List.of(), body, revision);
        }
        List<Section> sections = readSections(body);
        checkDraft(new Document(metadata, sections));
        return new Detail(metadata, sections, legacyBody(metadata, sections), revision);
    }

    byte[] write(Document document) {
        checkDraft(document);
        Map<String, Object> fields = json.convertValue(document.metadata(), new TypeReference<>() {});
        boolean legacy = document.markdown() == null;
        if (!legacy) {
            fields.remove("sources");
            fields.remove("steps");
            fields.remove("notes");
            fields.put("images", document.metadata().images().stream()
                    .map(image -> Map.of("src", image.src(), "alt", image.alt())).toList());
        }
        var file = new StringBuilder("---\n");
        fields.forEach((name, value) -> {
            if (value != null) file.append(name).append(": ").append(json.writeValueAsString(value)).append('\n');
        });
        file.append("---\n\n");
        int bodyStart = file.length();
        if (legacy) {
            document.sections().forEach(section -> file.append("<!-- section-id: ").append(section.id())
                    .append(" -->\n## ").append(section.title()).append("\n\n")
                    .append(trimBlankLines(section.markdown())).append("\n\n"));
        } else {
            file.append(trimBlankLines(document.markdown())).append('\n');
        }
        byte[] bytes = file.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) throw bad("Markdown 文件过大");
        if (legacy && !readSections(file.substring(bodyStart)).stream().map(Section::id).toList()
                .equals(document.sections().stream().map(Section::id).toList())) {
            throw bad("请闭合代码围栏并检查正文中的章节标记");
        }
        return bytes;
    }

    private static String legacyBody(Metadata data, List<Section> sections) {
        var body = new StringBuilder();
        for (Section section : sections) {
            body.append("## ").append(section.title()).append("\n\n")
                    .append(ArticleText.legacyBody(section.markdown())).append("\n\n");
        }
        if (!data.steps().isEmpty()) {
            body.append("## 工艺流程\n\n");
            for (String step : data.steps()) body.append("1. ").append(step).append('\n');
            body.append('\n');
        }
        if (!data.notes().isEmpty()) {
            body.append("## 阅读词条\n\n");
            for (Note note : data.notes()) body.append("- **").append(note.term())
                    .append("** ").append(note.definition()).append('\n');
            body.append('\n');
        }
        if (!data.sources().isEmpty()) {
            body.append("## 参考资料\n\n");
            for (Source source : data.sources()) body.append("- ").append(link(source.label(), source.url())).append('\n');
            body.append('\n');
        }
        if (data.images().stream().anyMatch(image -> image.caption() != null || image.page() != null)) {
            body.append("## 配图说明\n\n");
            for (Image image : data.images()) {
                if (image.caption() == null && image.page() == null) continue;
                body.append("- ").append(link(image.caption() == null ? image.alt() : image.caption(), image.page()));
                if (image.author() != null && !image.author().isBlank()) body.append(" · ").append(image.author());
                if (image.license() != null && !image.license().isBlank()) body.append(" · ")
                        .append(link(image.license(), image.licenseUrl()));
                body.append('\n');
            }
        }
        return trimBlankLines(body.toString());
    }

    private static String link(String label, String url) {
        return url == null || url.isBlank() ? label : "[" + label.replace("[", "\\[").replace("]", "\\]") + "](<" + url + ">)";
    }

    private static String trimBlankLines(String value) {
        String normalized = value.replace("\r\n", "\n");
        int start = 0;
        int end = normalized.length();
        while (start < end) {
            int newline = normalized.indexOf('\n', start);
            if (newline < 0 || !normalized.substring(start, newline).isBlank()) break;
            start = newline + 1;
        }
        while (end > start) {
            int newline = normalized.lastIndexOf('\n', end - 1);
            if (newline < start || !normalized.substring(newline + 1, end).isBlank()) break;
            end = newline;
        }
        return normalized.substring(start, end);
    }


    private Metadata readMetadata(String frontMatter) {
        var options = new LoaderOptions();
        options.setAllowDuplicateKeys(false);
        options.setMaxAliasesForCollections(0);
        options.setNestingDepthLimit(12);
        options.setCodePointLimit(150000);
        try {
            Object parsed = new Yaml(new SafeConstructor(options)).load(frontMatter);
            if (!(parsed instanceof Map<?, ?> map) || !FIELDS.containsAll(map.keySet())) {
                throw bad("YAML 含有不支持的元数据字段");
            }
            var normalized = new java.util.LinkedHashMap<Object, Object>(map);
            for (String key : List.of("date", "effectiveDate")) {
                if (map.get(key) instanceof java.util.Date date) {
                    normalized.put(key, date.toInstant().atZone(java.time.ZoneOffset.UTC).toLocalDate().toString());
                }
            }
            return json.convertValue(normalized, Metadata.class);
        } catch (org.yaml.snakeyaml.error.YAMLException | IllegalArgumentException error) {
            throw bad("YAML 元数据格式无效");
        }
    }

    private List<Section> readSections(String body) {
        var sections = new ArrayList<Section>();
        if (body.isBlank()) return sections;
        String[] lines = body.split("\n", -1);
        String id = null;
        String title = null;
        var markdown = new StringBuilder();
        String openFence = "";
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            var fence = FENCE.matcher(line);
            if (fence.matches()) {
                String token = fence.group(1);
                if (openFence.isEmpty() && (token.charAt(0) == '~' || !fence.group(2).contains("`"))) {
                    openFence = token;
                } else if (!openFence.isEmpty() && token.charAt(0) == openFence.charAt(0)
                        && token.length() >= openFence.length() && fence.group(2).isBlank()) {
                    openFence = "";
                }
            }
            var marker = MARKER.matcher(line);
            if (openFence.isEmpty() && marker.matches()) {
                if (id != null) sections.add(new Section(id, title, trimBlankLines(markdown.toString())));
                id = marker.group(1);
                if (++i >= lines.length || !lines[i].startsWith("## ")) throw bad("章节标记后须有二级标题");
                title = lines[i].substring(3).strip();
                markdown.setLength(0);
            } else if (id != null) {
                markdown.append(line).append('\n');
            } else if (!line.isBlank()) {
                throw bad("正文应以章节 ID 和标题开始");
            }
        }
        if (id == null) throw bad("正文缺少章节 ID");
        sections.add(new Section(id, title, trimBlankLines(markdown.toString())));
        return sections;
    }

    private void checkDraft(Document doc) {
        if (doc == null || doc.metadata() == null) throw bad("缺少内容元数据");
        Metadata data = doc.metadata();
        checkAddress(data.type(), data.slug());
        if (!(data.type() + "/" + data.slug()).equals(data.id())) throw bad("内容 ID 与地址不一致");
        text(data.title(), 200, false);
        if (data.summary() != null && data.summary().length() > 2000) throw bad("摘要过长");
        text(data.level(), 80, false);
        text(data.city(), 120, false);
        text(data.country(), 80, false);
        text(data.continent(), 80, false);
        if (data.provinceCode() != null && !data.provinceCode().matches("[0-9]{6}")) throw bad("省份编号无效");
        strings(data.tags(), 24, 80);
        strings(data.aliases(), 30, 200);
        strings(data.steps(), 40, 250);
        strings(data.relatedHeritage(), 100, 96);
        if (data.relatedHeritage().stream().anyMatch(slug -> !SLUG.matcher(slug).matches())) throw bad("关联非遗地址无效");
        coordinates(data.coordinates());
        text(data.date(), 80, false);
        date(data.effectiveDate());
        boolean legacy = doc.markdown() == null;
        if (!legacy) {
            if (doc.markdown().length() > MAX_BYTES) throw bad("正文过大");
            ArticleText.requireText(doc.markdown());
        }

        var ids = new HashSet<String>();
        if (doc.sections().size() > 100) throw bad("章节数量过多");
        for (Section section : doc.sections()) {
            if (section.id() == null || !section.id().matches("[a-z0-9][a-z0-9-]{0,63}") || !ids.add(section.id())) {
                throw bad("章节 ID 重复或格式无效");
            }
            text(section.title(), 250, true);
            if (section.markdown() == null || section.markdown().length() > MAX_BYTES) throw bad("小节正文过大");
        }
        ids.addAll(EXTRA_ANCHORS);
        if (data.sources().size() > 100 || data.images().size() > 100 || data.notes().size() > 100) {
            throw bad("附件、出处或词条数量过多");
        }
        for (Source source : data.sources()) {
            text(source.label(), 300, true);
            webUrl(source.url());
            if (legacy) anchor(source.sectionId(), ids);
        }
        for (Image image : data.images()) {
            ArticleText.localAsset(image.src());
            if (legacy && (image.kind() == null || !Set.of("photo", "map", "diagram").contains(image.kind()))) {
                throw bad("图片类型无效");
            }
            if (image.alt() == null) throw bad("缺少图片替代文本");
            text(image.alt(), 1000, legacy);
            text(image.caption(), 1000, legacy);
            text(image.author(), 300, false);
            text(image.license(), 150, false);
            if (image.page() != null && !image.page().isBlank()) webUrl(image.page());
            if (image.licenseUrl() != null && !image.licenseUrl().isBlank()) webUrl(image.licenseUrl());
            dimension(image.width());
            dimension(image.height());
            if (legacy) anchor(image.sectionId(), ids);
        }
        for (Note note : data.notes()) {
            text(note.term(), 150, true);
            text(note.definition(), 2000, true);
        }
    }

    static void checkPublished(Detail detail) {
        Metadata data = detail.metadata();
        text(data.title(), 200, true);
        if (data.summary() == null || data.summary().isBlank()) throw bad("发布需要摘要");
        if (detail.markdown().isBlank() || detail.sections().stream().anyMatch(section -> section.markdown().isBlank())) {
            throw bad("发布需要 Markdown 正文");
        }
        for (Image image : data.images()) {
            if (!detail.sections().isEmpty() && ("photo".equals(image.kind()) || image.src().startsWith("/api/media/uploads/"))) {
                text(image.license(), 150, true);
                text(image.author(), 300, true);
                webUrl(image.page());
            }
        }
    }

    private static void anchor(String id, Set<String> ids) {
        if (id != null && !ids.contains(id)) throw bad("配图或出处关联了不存在的章节");
    }

    private static void webUrl(String url) {
        try {
            URI uri = URI.create(url == null ? "" : url);
            if (url == null || url.length() > 2000 || uri.getHost() == null || uri.getUserInfo() != null
                    || !("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))) {
                throw bad("出处与图片授权须采用 HTTP 或 HTTPS 链接");
            }
        } catch (IllegalArgumentException error) {
            throw bad("链接格式无效");
        }
    }

    private static void strings(List<String> values, int count, int length) {
        if (values.size() > count) throw bad("元数据条目过多");
        for (String value : values) text(value, length, true);
    }

    private static void text(String value, int length, boolean required) {
        if ((required && (value == null || value.isBlank())) || (value != null
                && (value.length() > length || value.indexOf('\n') >= 0 || value.indexOf('\r') >= 0))) {
            throw bad("必填字段缺失或长度无效");
        }
    }

    private static void dimension(Integer value) {
        if (value != null && (value < 1 || value > 12000)) throw bad("图片尺寸无效");
    }

    private static void date(String value) {
        if (value == null) return;
        try {
            LocalDate.parse(value);
            if (value.length() != 10) throw bad("日期格式应为 YYYY-MM-DD");
        } catch (DateTimeParseException error) {
            throw bad("日期格式应为 YYYY-MM-DD");
        }
    }

    static void coordinates(List<Double> point) {
        if (point.isEmpty()) return;
        if (point.size() != 2 || !Double.isFinite(point.get(0)) || !Double.isFinite(point.get(1))
                || Math.abs(point.get(0)) > 180 || Math.abs(point.get(1)) > 90) {
            throw bad("经纬度无效");
        }
    }
}

