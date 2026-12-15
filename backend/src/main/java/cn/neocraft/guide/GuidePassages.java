package cn.neocraft.guide;

import cn.neocraft.community.PostData.Post;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** Index positions and answer evidence must use identical, ordered chunks. */
final class GuidePassages {
    private static final Pattern MEDIA = Pattern.compile("(?s)<!--.*?-->|!\\[[^\\]]*]\\([^)]*\\)");
    private static final Pattern LINKS = Pattern.compile("(?m)^\\s*[-*] \\[.*$|https?://\\S+");

    private GuidePassages() {}

    static List<String> chunks(Post post) {
        String body = LINKS.matcher(MEDIA.matcher(post.markdown()).replaceAll("")).replaceAll("").strip();
        List<String> parts = new ArrayList<>();
        for (int start = 0; start < body.length(); ) {
            int end = Math.min(start + 340, body.length());
            if (end < body.length()) {
                int split = Math.max(body.lastIndexOf('\n', end), body.lastIndexOf('。', end));
                if (split > start + 175) end = split + 1;
                if (end < body.length() && Character.isLowSurrogate(body.charAt(end))) end--;
            }
            String excerpt = body.substring(start, end).strip();
            if (!excerpt.isEmpty()) parts.add(excerpt);
            start = end;
        }
        if (parts.isEmpty()) parts.add(post.summary().isBlank() ? post.title() : post.summary());
        return parts;
    }

    static String excerpt(Post post, int position) {
        var parts = chunks(post);
        return Redaction.clean(parts.get(Math.clamp(position, 0, parts.size() - 1)));
    }

    static String evidence(Post post, int position) {
        var parts = chunks(post);
        int count = Math.min(3, parts.size());
        int start = Math.clamp((long) position - 1, 0, parts.size() - count);
        return Redaction.clean(String.join("\n", parts.subList(start, start + count)));
    }
}
