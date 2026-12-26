package cn.neocraft.guide;

import org.junit.jupiter.api.Test;

import java.util.List;

import static cn.neocraft.guide.GuideContract.*;
import static org.junit.jupiter.api.Assertions.*;

class GuideRouteTest {
    private static Result selection(Boolean trip, Usage usage) {
        return new Result("", "selection", null, List.of(), usage, List.of(), null, trip);
    }

    @Test
    void leavesRoomForAnAnswerAndChargesTheClassifierExactlyOnce() {
        var route = GuideRoute.selected(selection(true, new Usage(20, 5)), 100);
        assertTrue(route.planning());
        assertEquals(75, route.remaining());
        assertEquals(new Usage(70, 30), route.totalUsage(new Usage(50, 25)));
        assertEquals(new Usage(20, 5), route.totalUsage(null));
        assertThrows(AgentClient.BudgetExceeded.class, () -> route.totalUsage(new Usage(50, 26)));
        assertThrows(AgentClient.BudgetExceeded.class, () -> GuideRoute.selected(selection(false, new Usage(20, 5)), 25));
    }

    @Test
    void rejectsIncompleteOrInvalidSelectionBeforePreparingTheTrip() {
        assertThrows(GuideRegistry.InvalidReply.class, () -> GuideRoute.selected(selection(null, new Usage(1, 1)), 10));
        assertThrows(GuideRegistry.InvalidReply.class, () -> GuideRoute.selected(selection(true, null), 10));
        assertThrows(GuideRegistry.InvalidReply.class, () -> GuideRoute.selected(selection(false, new Usage(-1, 2)), 10));
    }

    @Test
    void preservesAbsentUsageForUnclassifiedLocalReplies() {
        var route = new GuideRoute(false, 100, null);
        assertNull(route.totalUsage(null));
        assertEquals(new Usage(80, 20), route.totalUsage(new Usage(80, 20)));
    }
}
