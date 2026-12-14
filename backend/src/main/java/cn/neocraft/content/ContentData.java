package cn.neocraft.content;

import java.util.List;
import java.util.Set;

public final class ContentData {
    public static final Set<String> TYPES = Set.of("post");

    private ContentData() {}

    public record Source(String label, String url, String sectionId) {}
    public record Image(String src, String alt, String caption, String kind, String sectionId,
                        Integer width, Integer height, String page, String author, String license, String licenseUrl) {}
    public record Note(String term, String definition) {}

    public record Metadata(String id, String type, String slug, String title, String summary,
                           List<String> tags, List<String> aliases, List<Source> sources, List<Image> images,
                           String provinceCode,  String city, List<Double> coordinates, String level,
                           List<String> steps, List<Note> notes, String date, String country, String continent,
                           List<String> relatedHeritage, String effectiveDate) {
        public Metadata {
            tags = list(tags);
            aliases = list(aliases);
            sources = list(sources);
            images = list(images);
            coordinates = list(coordinates);
            steps = list(steps);
            notes = list(notes);
            relatedHeritage = list(relatedHeritage);
        }

    }

    public record Section(String id, String title, String markdown) {}
    public record Document(Metadata metadata, List<Section> sections, String markdown) {
        public Document {
            sections = list(sections);
        }
        public Document(Metadata metadata, List<Section> sections) {
            this(metadata, sections, null);
        }
    }

    public record Detail(Metadata metadata, List<Section> sections, String markdown, String revision) {}
    public record Entry(String type, String slug, String title, String summary, String provinceCode, 
                        String city, List<Double> coordinates, List<String> tags, List<String> aliases,
                        String cover, String country, String continent, String date, String revision) {
        public static Entry of(Metadata data, String revision) {
            var cover = data.images().stream().filter(image -> "cover".equals(image.sectionId())).findFirst()
                    .or(() -> data.images().stream().filter(image -> "photo".equals(image.kind())).findFirst())
                    .or(() -> data.images().stream().findFirst());
            return new Entry(data.type(), data.slug(), data.title(), data.summary(), data.provinceCode(),
                    data.city(), data.coordinates(), data.tags(), data.aliases(),
                    cover.map(Image::src).orElse(null), data.country(), data.continent(), data.date(), revision);
        }
    }

    public record Province(String id, String name, String fullName, List<Double> coordinates, String intro, long count) {}
    public record ProvinceRow(String id, String name, String fullName, double longitude, double latitude,
                              String intro, long count) {
        public Province asProvince() {
            return new Province(id, name, fullName, List.of(longitude, latitude), intro, count);
        }
    }

    public record Item(String type, String slug, String draftRevision, String publishedRevision,
                       String draftTitle, String draftProvince, String tags, String status) {}
    public record Audit(String revision, String operation, String actor, long createdAt) {}
    public record AdminDetail(Detail draft, String publishedRevision, List<Audit> history) {}
    public record VersionFile(String filename, String sha256) {}

    private static <T> List<T> list(List<T> values) {
        return values == null ? List.of() : List.copyOf(values);
    }
}

