package cn.neocraft.guide;

import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static cn.neocraft.guide.GuideContract.*;
import static org.junit.jupiter.api.Assertions.*;

class GuideRunsTest {
    @Test void rejectsIncompleteProviderRowsAsInvalidReplies() {
        var missingTime = new TripItem(1, null, "10:00", "参观", null, null);
        assertThrows(GuideRegistry.InvalidReply.class, () -> GuideRuns.validate(
                trip(List.of(missingTime), "https://example.org")));
        assertThrows(GuideRegistry.InvalidReply.class, () -> GuideRuns.validate(
                trip(List.of(new TripItem(1, "09:00", "10:00", "参观", 20, 0)), null)));
    }

    @Test void distinguishesReadingAndPhysicalTravel() {
        var req=new Request(UUID.randomUUID(), UUID.randomUUID(),List.of(),null,null,null);
        assertFalse(GuideRuns.mockPlanning(req,"帮我规划路线"));
        assertFalse(GuideRuns.mockPlanning(req,"带我逛逛站内的茶文化贴文"));
        assertFalse(GuideRuns.mockPlanning(req,"下一站"));
        assertTrue(GuideRuns.mockPlanning(req,"参考这篇贴文帮我规划旅行"));
        assertTrue(GuideRuns.mockPlanning(req,"周末去杭州玩两天，怎么走"));
    }

    @Test void rejectsInvalidCoordinatesAndWeatherReferences() {
        var point=new TripItem(1,"09:00","10:00","景点",0,0,"免费", List.of(91.0,108.0));
        assertThrows(GuideRegistry.InvalidReply.class,()->GuideRuns.validate(trip(List.of(point),"https://example.org")));
        var invalid=new Trip("draft","行程",Map.of(),List.of(),List.of(),null,null,
            List.of(new TripWeather(1,"多云",0)),List.of());
        assertThrows(GuideRegistry.InvalidReply.class,()->GuideRuns.validate(invalid));
    }

    @Test void tripWireFormatAndPrivateSnapshotRoundTrip() throws Exception {
        var mapper = new tools.jackson.databind.ObjectMapper();
        var path = System.getenv().getOrDefault("TEST_NEO_REPLY","../tests/fixtures/neo-trip.json");
        var result = mapper.readValue(java.nio.file.Files.readString(java.nio.file.Path.of(path)), Result.class);
        GuideRuns.validate(result.trip());
        var saved = mapper.writeValueAsString(result.trip());
        var restored = mapper.readValue(saved, Trip.class);
        assertEquals(result.trip(), restored);
        assertEquals(3, restored.weather().size());
        assertTrue(restored.items().stream().anyMatch(i->i.point()!=null));
        assertTrue(restored.items().stream().anyMatch(i->i.detail()!=null&&i.detail().contains("晚含税总价")));
        assertEquals("成都",restored.params().get("city"));
        var legacy=mapper.readValue("{\"status\":\"draft\",\"summary\":\"旧行程\",\"params\":{},\"items\":[],\"links\":[]}",Trip.class);
        assertTrue(legacy.weather().isEmpty() && legacy.notices().isEmpty());
    }

    private Trip trip(List<TripItem> items,String url) {
        return new Trip("done","测试",Map.of(),items,List.of(new TripLink("交通",url,1)),120.16,30.25);
    }

    @Test void validationChecksTimesLinksAndUnverifiedPrices() {
        var item=new TripItem(1,"09:00","10:00","参观",20,0);
        var source="https://example.org/";
        assertDoesNotThrow(()->GuideRuns.validate(trip(List.of(item),source)));
        assertThrows(GuideRegistry.InvalidReply.class,()->GuideRuns.validate(trip(List.of(item,item),source)));
        assertThrows(GuideRegistry.InvalidReply.class,()->GuideRuns.validate(trip(List.of(item),"javascript:alert(1)")));
        var missing=new TripItem(1,"09:00","10:00","参观",20,null);
        assertThrows(GuideRegistry.InvalidReply.class,()->GuideRuns.validate(trip(List.of(missing),source)));
    }

    @Test void editingCancelClearsPendingDetailWhilePreservingSavedTrip() {
        var db = org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class);
        var json = new tools.jackson.databind.ObjectMapper();
        var clock = java.time.Clock.fixed(java.time.Instant.parse("2026-12-19T10:00:00Z"), java.time.ZoneOffset.UTC);
        var runs = new GuideRuns(db, org.mockito.Mockito.mock(cn.neocraft.community.Members.class),
                org.mockito.Mockito.mock(cn.neocraft.security.OriginPolicy.class), json, clock, true, null);

        UUID runId = UUID.randomUUID();
        UUID reqId = UUID.randomUUID();
        String uid = "member-1";
        var savedItem = new TripItem(1, "09:00", "11:00", "西湖", 0, 0);
        var savedTrip = trip(List.of(savedItem), "https://example.org/");
        var savedDetail = new GuideRuns.Detail(
                new GuideRuns.Summary(runId.toString(), "trip", "done", "杭州 · 1 天", 100L, Map.of()),
                savedTrip);

        org.mockito.Mockito.when(db.query(
                org.mockito.ArgumentMatchers.startsWith("SELECT * FROM guide_run WHERE member_id=? AND id=?"),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<GuideRuns.Detail>>any(),
                org.mockito.ArgumentMatchers.eq(uid),
                org.mockito.ArgumentMatchers.eq(runId.toString())))
                .thenReturn(List.of(savedDetail));
        org.mockito.Mockito.when(db.queryForObject("SELECT pending_detail FROM guide_run WHERE id=? AND member_id=?",
                String.class, runId.toString(), uid))
                .thenReturn(json.writeValueAsString(new Trip("waiting", "杭州", Map.of("city", "杭州", "origin", "上海"),
                        List.of(), List.of(), 120.1, 30.2)));
        org.mockito.Mockito.when(db.update(
                org.mockito.ArgumentMatchers.contains("SET pending_detail=NULL"),
                org.mockito.ArgumentMatchers.anyLong(),
                org.mockito.ArgumentMatchers.eq(uid),
                org.mockito.ArgumentMatchers.eq(runId.toString()),
                org.mockito.ArgumentMatchers.eq(100L)))
                .thenReturn(1);
        org.mockito.Mockito.when(db.queryForObject(
                org.mockito.ArgumentMatchers.eq("SELECT * FROM guide_run WHERE member_id=? AND id=?"),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<GuideRuns.Summary>>any(),
                org.mockito.ArgumentMatchers.eq(uid),
                org.mockito.ArgumentMatchers.eq(runId.toString())))
                .thenReturn(new GuideRuns.Summary(runId.toString(), "trip", "cancelled", "已取消编辑", clock.millis(), Map.of()));

        var req = new Request(reqId, UUID.randomUUID(), List.of(new Message("user", "结束规划")),
                null, null, null, null, null, "trip", runId, UUID.randomUUID(), 100L, null);
        var attempt = runs.start(uid, req);
        assertTrue(attempt.editing());

        var cancelled = new Trip("cancelled", "已取消", Map.of("city", "杭州"), List.of(), List.of(), 120.1, 30.2);
        runs.save(attempt, cancelled);

        org.mockito.Mockito.verify(db).update(
                org.mockito.ArgumentMatchers.contains("SET pending_detail=NULL"),
                org.mockito.ArgumentMatchers.eq(clock.millis()),
                org.mockito.ArgumentMatchers.eq(uid),
                org.mockito.ArgumentMatchers.eq(runId.toString()),
                org.mockito.ArgumentMatchers.eq(100L));
        org.mockito.Mockito.verify(db, org.mockito.Mockito.never()).update(
                org.mockito.ArgumentMatchers.contains("SET status=?,summary=?,detail=?"),
                org.mockito.Mockito.<Object[]>any());
    }
}
