package cn.neocraft.guide;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static cn.neocraft.guide.GuideContract.*;
import static org.junit.jupiter.api.Assertions.*;

class GuideReplyTest {
    private static boolean cites(String text, String title, String place) {
        var context = new Context("references", List.of(new Evidence(title, "", place)));
        var input = new TripInput(Map.of("origin", "北京市", "city", "杭州"), null);
        var trip = new Trip("waiting", "", Map.of(), List.of(), List.of(), null, null);
        var answer = new Result(text, "conversation", null, List.of(), null, List.of(), trip);
        return GuideReply.includeSources(context, answer, input);
    }

    @Test
    void distinguishesPlaceNamesFromExplicitTitlesAndOtherRecommendations() {
        assertFalse(cites("从北京出发，建议去杭州市吗？", "故宫", "北京"));
        assertFalse(cites("杭州市适合慢游。", "杭州", "杭州市"));
        assertTrue(cites("看看《杭州》怎么样？", "杭州", "杭州市"));
        assertTrue(cites("推荐去龙井村。", "茶山", "龙井村"));
        assertTrue(cites("可以先读一读茶山。", "茶山", null));
    }
}
