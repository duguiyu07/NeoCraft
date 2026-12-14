package cn.neocraft.community;

import java.util.List;
import cn.neocraft.guide.TextCards.Card;

public final class PostData {
    private PostData() {}

    public record Region(String country, String province, String city, String district) {}
    public record Location(String name, Double longitude, Double latitude, Region region) {}
    public record Picture(String src, String alt) {}
    public record Input(String requestId, String title, String markdown, List<String> tags,
                        Location location, Integer revision, List<Picture> images) {}
    public record Post(String id, String title, String summary, String markdown, String author,
                       List<String> tags, Location location, long publishedAt, long updatedAt, Long withdrawnAt,
                       int revision, List<Picture> images, String ipRegion, Card card, boolean cardPending,
                       Profiles.Author authorProfile, Long privateAt, Long hiddenAt) {}
    public record Feed(List<Post> items, String nextCursor) {}
    public record Marker(String type, String slug, String title, Location location) {}
}
