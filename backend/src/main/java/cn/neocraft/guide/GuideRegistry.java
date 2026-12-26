package cn.neocraft.guide;

import cn.neocraft.content.ContentService;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static cn.neocraft.guide.GuideContract.*;

@Component
public class GuideRegistry {
    private static final Set<String> OUTCOMES = Set.of("lookup", "matched", "ambiguous", "unmatched", "conversation");
    private static final Pattern ARTICLE = Pattern.compile("^/content/(post)/([a-z0-9-]{1,96})/?$");
    private static final Pattern LEGACY = Pattern.compile("^/(province)/([a-z0-9-]{1,96})/?$");
    private final ContentService content;

    public GuideRegistry(ContentService content) {
        this.content = content;
    }

    public List<Target> catalog() {
        var targets = new ArrayList<Target>();
        targets.add(new Target("page", "home", "首页", List.of("首页", "站点首页", "中国非遗地图", "地球")));
        targets.add(new Target("page", "world", "海外交流地图", List.of("海外交流", "海外交流地图", "世界交流", "世界交流地图", "全球视角", "世界地图")));
        targets.add(new Target("page", "zoom-in", "放大地球", List.of("放大地球")));
        targets.add(new Target("page", "zoom-out", "缩小地球", List.of("缩小地球")));
        content.provinces().forEach(p -> targets.add(new Target("province", p.id(), p.name(),
                Stream.of(p.name(), p.fullName()).distinct().toList())));
        content.list(null, null, null, null).stream().filter(item -> !"privacy".equals(item.slug()))
                .forEach(item -> targets.add(new Target(item.type(), item.slug(), item.title(),
                        Stream.concat(Stream.of(item.title()), item.aliases().stream()).distinct().limit(32).toList())));
        if (targets.size() > 5000) return List.copyOf(targets.subList(0, 5000));
        return List.copyOf(targets);
    }

    public String eventLabel(String kind, String label) {
        if (label == null || label.length() > 180) return null;
        if (kind.equals("ai_action")) {
            String[] parts = label.split(":", -1);
            return parts.length == 2 && registered(parts[0], parts[1], catalog()) != null ? label : null;
        }
        if (!kind.equals("page_view") && !kind.equals("map_action")) return null;
        if (label.equals("/")) return "/";
        if (label.matches("^/(about|privacy)/?$")) label = "/content/post/" + label.substring(1);
        var article = ARTICLE.matcher(label);
        if (article.matches()
                && registered(article.group(1), article.group(2), catalog()) != null) {
            return "/content/" + article.group(1) + "/" + article.group(2) + "/";
        }
        var old = LEGACY.matcher(label);
        if (!old.matches() || registered(old.group(1), old.group(2), catalog()) == null) return null;
        return ("province".equals(old.group(1)) ? "/" : "/content/") + old.group(1) + "/" + old.group(2) + "/";
    }

    public Result validate(Result result) {
        if (result == null || result.text() == null || result.text().isBlank() || result.text().length() > 7000
                || result.outcome() == null || !OUTCOMES.contains(result.outcome())) throw new InvalidReply();
        Usage usage = result.usage();
        if (usage != null && (usage.inputTokens() < 0 || usage.outputTokens() < 0)) throw new InvalidReply();
        if ("conversation".equals(result.outcome()) && (usage == null || usage.total() == 0 && result.trip()==null)) throw new InvalidReply();
        List<Action> received = result.choices() == null ? List.of() : result.choices();
        Action action = null;
        List<Action> choices = List.of();
        switch (result.outcome()) {
            case "matched" -> {
                if (result.action() == null || !received.isEmpty()) throw new InvalidReply();
                action = check(result.action(), catalog());
            }
            case "ambiguous" -> {
                if (result.action() != null || received.size() < 2 || received.size() > 8) throw new InvalidReply();
                List<Target> current = catalog();
                choices = received.stream().map(candidate -> check(candidate, current)).distinct().toList();
                if (choices.size() != received.size()) throw new InvalidReply();
            }
            default -> {
                if (result.action() != null || !received.isEmpty()) throw new InvalidReply();
            }
        }
        // Suggested utterances are plain user-facing text, never executable targets.
        List<String> suggestions = result.suggestions() == null ? List.of() : result.suggestions();
        if (!suggestions.isEmpty() && !"conversation".equals(result.outcome())) throw new InvalidReply();
        if (suggestions.size() > 3 || suggestions.stream().anyMatch(s -> s == null || s.isBlank()
                || s.codePointCount(0, s.length()) > 32 || s.chars().anyMatch(Character::isISOControl))) {
            throw new InvalidReply();
        }
        return new Result(result.text().strip(), result.outcome(), action, choices, usage,
                suggestions.stream().map(String::strip).distinct().toList(),result.trip());
    }

    private Action check(Action action, List<Target> current) {
        Target match = action == null ? null : registered(action.kind(), action.id(), current);
        if (match == null) throw new InvalidReply();
        return match.action();
    }

    private Target registered(String kind, String id, List<Target> current) {
        return current.stream().filter(item -> Objects.equals(item.kind(), kind) && Objects.equals(item.id(), id))
                .findFirst().orElse(null);
    }

    public static class InvalidReply extends RuntimeException {}
}

