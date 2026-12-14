package cn.neocraft.guide;

import java.util.HashSet;
import java.util.Set;

import static cn.neocraft.api.ApiErrors.bad;
import static cn.neocraft.guide.GuideContract.Reading;

/** Bounded extractive context for a single, already authorized document. */
final class ReadingWindow {
    private static final int WINDOW = 3600;
    private static final int STEP = 600;

    private ReadingWindow() {}

    static Reading build(String title, String body, String selected, String question) {
        String focus = selected == null ? "" : selected.strip();
        if (focus.length() > 400 || !body.contains(focus)) throw bad("选文已变化，请重新选择原文");
        int anchor = focus.isEmpty() ? locate(body, question) : body.indexOf(focus);
        int start = Math.max(0, Math.min(body.length() - WINDOW, anchor - 1400));
        if (start > 0 && Character.isLowSurrogate(body.charAt(start))) start--;
        int end = Math.min(body.length(), start + WINDOW);
        if (end < body.length() && Character.isLowSurrogate(body.charAt(end))) end--;
        return new Reading(Redaction.clean(title), Redaction.clean(body.substring(start, end)), Redaction.clean(focus));
    }

    // Chinese bigram overlap. Count each term once per overlapping passage.
    private static int locate(String body, String query) {
        if (body.length() <= WINDOW) return 0;
        Set<String> terms = new HashSet<>();
        for (int i = 1; i < query.length(); i++) {
            if (Character.isLetterOrDigit(query.charAt(i - 1)) && Character.isLetterOrDigit(query.charAt(i)))
                terms.add(query.substring(i - 1, i + 1));
        }
        int best = 0, high = 0;
        for (int start = 0; start < body.length(); start += STEP) {
            int end = Math.min(body.length(), start + STEP * 2);
            Set<String> matched = new HashSet<>();
            for (int i = start + 1; i < end; i++) {
                String pair = body.substring(i - 1, i + 1);
                if (terms.contains(pair)) matched.add(pair);
            }
            if (matched.size() > high) {
                high = matched.size();
                best = start + STEP;
            }
        }
        return best;
    }
}
