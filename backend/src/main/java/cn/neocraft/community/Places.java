package cn.neocraft.community;

import cn.neocraft.content.ContentData.Entry;
import cn.neocraft.content.ContentData.Province;
import cn.neocraft.content.ContentService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Clock;
import java.time.Duration;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.community.PostData.*;

@Service
public class Places {
    private static final int LIMIT = 8;
    private static final int RESPONSE_LIMIT = 512_000;
    private final URI endpoint;
    private final Clock clock;
    private final ContentService content;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final LinkedHashMap<String, CachedPlaces> cache = new LinkedHashMap<>(64, 0.75f, true);
    private final Map<String, String> countryCodes = Arrays.stream(Locale.getISOCountries())
            .collect(Collectors.toMap(code -> Locale.of("", code).getDisplayCountry(Locale.SIMPLIFIED_CHINESE),
                    String::toLowerCase, (a, b) -> a));
    private long nextCall;
    private boolean requesting;

    public Places(ContentService content, ObjectMapper json, Clock clock,
                  @Value("${site.geocoder-url}") String configured) {
        this.content = content;
        this.json = json;
        this.clock = clock;
        endpoint = configured.isBlank() ? null : URI.create(configured.replaceAll("/+$", ""));
        if (endpoint != null && (!List.of("http", "https").contains(endpoint.getScheme())
                || endpoint.getHost() == null || endpoint.getRawUserInfo() != null
                || endpoint.getRawQuery() != null || endpoint.getRawFragment() != null)) {
            throw new IllegalArgumentException("NEOCRAFT_GEOCODER_URL must be a Photon HTTP(S) base URL");
        }
    }

    public Search find(String query) {
        String term = query == null ? "" : query.strip();
        if (term.isBlank() || term.length() > 100) throw bad("请输入 1 至 100 个字符的地点名称");
        String lower = term.toLowerCase(Locale.ROOT);
        Optional<List<Location>> candidates = remote("/api?q=" + URLEncoder.encode(term, StandardCharsets.UTF_8) + "&limit=" + LIMIT);
        List<Location> local = catalogPlaces().stream()
                .filter(item -> (item.title() + " " + item.location().name()).toLowerCase(Locale.ROOT).contains(lower))
                .map(item -> new Location(item.location().name() + " · " + item.title(), item.location().longitude(),
                        item.location().latitude(), item.location().region()))
                .limit(LIMIT).toList();
        var found = new LinkedHashMap<String, Location>();
        Stream.concat(candidates.orElseGet(List::of).stream(), local.stream()).forEach(place ->
                found.putIfAbsent(place.longitude() + ":" + place.latitude(), place));
        return new Search(found.values().stream().limit(LIMIT).toList(), candidates.isPresent());
    }

    public Location reverse(double longitude, double latitude) {
        checkCoordinates(longitude, latitude);
        String query = String.format(Locale.ROOT, "/reverse?lon=%.5f&lat=%.5f&limit=1", longitude, latitude);
        return remote(query).flatMap(result -> result.stream().findFirst())
                .map(place -> new Location(place.name(), longitude, latitude, place.region()))
                .orElse(new Location("", longitude, latitude, new Region("", "", "", "")));
    }

    public List<Marker> catalogPlaces() {
        Map<String, Province> provinces = content.provinces().stream().collect(Collectors.toMap(Province::id, Function.identity()));
        return content.list(null, null, null, null).stream().filter(entry -> entry.coordinates().size() == 2)
                .map(entry -> new Marker(entry.type(), entry.slug(), entry.title(), existingLocation(entry, provinces))).toList();
    }

    private Location existingLocation(Entry article, Map<String, Province> provinces) {
        boolean domestic = article.provinceCode() != null;
        Province province = article.provinceCode() == null ? null : provinces.get(article.provinceCode());
        String name = article.city() == null || article.city().isBlank() ? article.title() : article.city();
        String country = domestic ? "cn" : countryCodes.getOrDefault(article.country() == null ? "" : article.country(),
                regionKey(article.country()));
        String[] parts = name.split("\\s*[·・]\\s*");
        String city = regionKey(parts.length > 1 ? parts[1] : name);
        String district = parts.length > 2 ? regionKey(parts[2]) : "";
        return new Location(name, article.coordinates().getFirst(), article.coordinates().getLast(),
                new Region(country, province == null ? "" : regionKey(province.name()), city, district));
    }

    private Optional<List<Location>> remote(String query) {
        if (endpoint == null) return Optional.empty();
        synchronized (cache) {
            long now = clock.millis();
            CachedPlaces hit = cache.get(query);
            if (hit != null && hit.expiresAt > now) return Optional.of(hit.items);
            if (requesting || now < nextCall) return Optional.empty();
            requesting = true;
            nextCall = now + 1_000;
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint + query))
                    .timeout(Duration.ofSeconds(4)).header("Accept", "application/json")
                    .header("User-Agent", "NeoCraft/0.2").GET().build();
            HttpResponse<byte[]> response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() != 200 || response.body().length > RESPONSE_LIMIT) return Optional.empty();
            JsonNode features = json.readTree(response.body()).path("features");
            if (!features.isArray()) return Optional.empty();
            var result = new java.util.ArrayList<Location>();
            for (JsonNode feature : features) {
                location(feature).ifPresent(result::add);
                if (result.size() == LIMIT) break;
            }
            List<Location> items = List.copyOf(result);
            synchronized (cache) {
                cache.put(query, new CachedPlaces(items, clock.millis() + Duration.ofHours(12).toMillis()));
                if (cache.size() > 512) cache.pollFirstEntry();
            }
            return Optional.of(items);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        } catch (IOException | tools.jackson.core.JacksonException error) {
            return Optional.empty();
        } finally {
            synchronized (cache) {
                requesting = false;
            }
        }
    }

    private static Optional<Location> location(JsonNode feature) {
        JsonNode properties = feature.path("properties");
        JsonNode coordinates = feature.path("geometry").path("coordinates");
        if (coordinates.size() < 2 || !coordinates.get(0).isNumber() || !coordinates.get(1).isNumber()) return Optional.empty();
        double lon = coordinates.get(0).doubleValue(), lat = coordinates.get(1).doubleValue();
        if (!validCoordinates(lon, lat)) return Optional.empty();
        String name = text(properties, "name");
        String state = text(properties, "state");
        String city = text(properties, "city");
        String district = text(properties, "district");
        String type = text(properties, "type");
        if (city.isEmpty() && "city".equals(type)) city = name;
        if (state.isEmpty() && "state".equals(type)) state = name;
        if (district.isEmpty()) district = text(properties, "county");
        String label = Stream.of(name, city, state, text(properties, "country"))
                .filter(value -> !value.isBlank()).distinct().collect(Collectors.joining(" · "));
        return label.isEmpty() ? Optional.empty() : Optional.of(new Location(crop(label, 160), lon, lat, new Region(
                regionKey(text(properties, "countrycode")), regionKey(state), regionKey(city), regionKey(district))));
    }

    static String regionKey(String raw) {
        if (raw == null) return "";
        String value = Normalizer.normalize(raw.strip(), Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                .replaceAll("\\s+", " ").replaceFirst("(特别行政区|自治区|自治州|地区|省|市|县|区)$", "");
        if (value.matches("广西壮族|新疆维吾尔|宁夏回族")) value = value.substring(0, 2);
        return crop(value, 80);
    }

    private static String crop(String value, int length) {
        int codePoints = value.codePointCount(0, value.length());
        return value.substring(0, value.offsetByCodePoints(0, Math.min(codePoints, length)));
    }

    private static String text(JsonNode node, String field) {
        return node.path(field).asString("").strip();
    }

    static void checkCoordinates(Double longitude, Double latitude) {
        if (longitude == null || latitude == null || !validCoordinates(longitude, latitude)) throw bad("地点经纬度无效");
    }

    private static boolean validCoordinates(double longitude, double latitude) {
        return Double.isFinite(longitude) && Double.isFinite(latitude)
                && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90;
    }

    public record Search(List<Location> items, boolean online) {}
    private record CachedPlaces(List<Location> items, long expiresAt) {}
}
