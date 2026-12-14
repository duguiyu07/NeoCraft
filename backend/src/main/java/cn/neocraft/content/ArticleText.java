package cn.neocraft.content;

import java.net.URI;
import java.util.function.UnaryOperator;
import java.util.regex.Pattern;

import static cn.neocraft.api.ApiErrors.bad;

public final class ArticleText {
    private static final Pattern FENCE = Pattern.compile("^ {0,3}(" + "\u0060" + "{3,}|~{3,})(.*)$");
    private static final Pattern CODE = Pattern.compile("(\u0060+)(?=[^\u0060]).+?\\1(?!\u0060)");
    private static final Pattern IMAGE = Pattern.compile("(?i)(?<!\\\\)(?:\\\\\\\\)*!\\[|<\\s*img\\b");
    private static final Pattern LEGACY_IMAGE = Pattern.compile("(?<!\\\\)!\\[([^\\]\\n]*)\\](?:\\([^\\n)]*\\)|\\[[^\\]\\n]*\\])");

    private ArticleText() {}

    static String legacyBody(String markdown) {
        return markdown.contains("![") ? outsideCode(markdown, text -> LEGACY_IMAGE.matcher(text).replaceAll("$1")) : markdown;
    }

    public static void requireText(String markdown) {
        if (!IMAGE.matcher(markdown).find()) return;
        outsideCode(markdown, text -> {
            if (IMAGE.matcher(text).find()) throw bad("正文中的图片请添加到总配图");
            return text;
        });
    }

    private static String outsideCode(String markdown, UnaryOperator<String> edit) {
        String open = "";
        String[] lines = markdown.split("\n", -1);
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            var fence = FENCE.matcher(line);
            if (fence.matches()) {
                String token = fence.group(1);
                if (open.isEmpty() && (token.charAt(0) == '~' || fence.group(2).indexOf(96) < 0)) {
                    open = token;
                    continue;
                }
                if (!open.isEmpty() && token.charAt(0) == open.charAt(0) && token.length() >= open.length()
                        && fence.group(2).isBlank()) {
                    open = "";
                    continue;
                }
            }
            if (open.isEmpty() && !line.startsWith("    ") && !line.startsWith("\t")) {
                var codes = CODE.matcher(line);
                var result = new StringBuilder();
                int offset = 0;
                while (codes.find()) {
                    result.append(edit.apply(line.substring(offset, codes.start()))).append(codes.group());
                    offset = codes.end();
                }
                lines[i] = result.append(edit.apply(line.substring(offset))).toString();
            }
        }
        return String.join("\n", lines);
    }

    public static String localAsset(String src) {
        if (src != null && src.startsWith("/api/media/")) return ContentStorage.asset(src);
        webAddress(src);
        return null;
    }

    static void webAddress(String value) {
        try {
            URI uri = URI.create(value == null ? "" : value);
            if (value != null && value.length() <= 2000 && uri.getHost() != null && uri.getUserInfo() == null
                    && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))) {
                return;
            }
        } catch (IllegalArgumentException ignored) {
            // Malformed address.
        }
        throw bad("请输入有效的 HTTP 或 HTTPS 地址");
    }
}
