package cn.neocraft.guide;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import static cn.neocraft.guide.GuideContract.*;

/** Build the content shared by the live response and replay, before adding quota details. */
final class GuideReply {
    private static final Pattern CITATION = Pattern.compile("参考|根据|文中|贴文|原文|文章");
    private static final Pattern RECOMMENDATION = Pattern.compile("推荐|值得|建议去|建议到|可以去|适合");

    private GuideReply() {}

    static Map<String, Object> content(Exploration exploration, Exploration.Plan plan, Result answer,
                                       GuideRuns.Attempt run, List<String> skipped) {
        var body = new LinkedHashMap<String, Object>();
        if (plan.direct() != null) {
            body.putAll(plan.direct());
        } else {
            body.put("text", answer.text());
            body.put("outcome", answer.outcome());
            if (run != null) body.put("local", true);
            if (answer.action() != null) body.put("action", answer.action());
            if (!answer.choices().isEmpty()) body.put("choices", answer.choices());
            if (!answer.suggestions().isEmpty()) body.put("suggestions", answer.suggestions());
            if (run == null || includeSources(plan.context(), answer, run.input())) {
                exploration.complete(plan, body);
            }
        }
        if (!skipped.isEmpty()) body.put("skipped", skipped);
        return body;
    }

    static boolean includeSources(Context context, Result answer, TripInput input) {
        Trip trip = answer.trip();
        if (trip.params() == null) throw new GuideRegistry.InvalidReply();
        if ("cancelled".equals(trip.status())) return false;
        if (!"waiting".equals(trip.status())) return true;
        if (context == null || answer.suggestions().containsAll(List.of("生成旅行简报", "继续调整"))) return false;

        String origin = trip.params().getOrDefault("origin", input.params().getOrDefault("origin", ""));
        String city = trip.params().getOrDefault("city", input.params().getOrDefault("city", ""));
        String text = answer.text();
        boolean citesPost = CITATION.matcher(text).find();
        boolean recommends = RECOMMENDATION.matcher(text).find();
        for (Evidence source : context.sources()) {
            String title = source.title();
            String place = source.place();
            if (title != null && !title.isBlank() && text.contains(title)) {
                if (text.contains("《" + title + "》") ||
                        (!title.equals(origin) && !title.equals(place) && !title.equals(city))) return true;
            }
            // A clarification can repeat a route endpoint without using a post.
            if (place == null || place.isBlank() || !text.contains(place)) continue;
            if (citesPost || (recommends && !overlaps(place, origin) && !overlaps(place, city))) return true;
        }
        return false;
    }

    private static boolean overlaps(String place, String endpoint) {
        return endpoint.contains(place) || (!endpoint.isBlank() && place.contains(endpoint));
    }
}
