package cn.neocraft.guide;

import cn.neocraft.community.Posts;
import cn.neocraft.operations.OperationsStore;
import cn.neocraft.visitor.NetworkProfile.Client;
import cn.neocraft.visitor.PrivacyStore;
import cn.neocraft.visitor.PrivacyStore.Visitor;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static cn.neocraft.guide.GuideContract.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class GuideServiceTest {
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-19T10:00:00Z"), ZoneOffset.UTC);

    @SuppressWarnings("unchecked")
    private Map<String, Object> runTurn(String replyText, String tripStatus, List<String> suggestions,
                                        Map<String, String> params, List<Evidence> sources,
                                        Map<String, Object> savedSink) throws Exception {
        var history = mock(GuideHistory.class);
        var privacy = mock(PrivacyStore.class);
        var registry = mock(GuideRegistry.class);
        var operations = mock(OperationsStore.class);
        var agent = mock(AgentClient.class);
        var gate = mock(GuideGate.class);
        var posts = mock(Posts.class);
        var exploration = mock(Exploration.class);
        var runs = mock(GuideRuns.class);
        var quota = mock(RedisQuota.class);

        UUID reqId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();
        UUID runId = UUID.randomUUID();
        String uid = "member-1";
        var req = new Request(reqId, UUID.randomUUID(), List.of(new Message("user", "继续规划")),
                null, null, null, null, List.of("post-1"), "trip", runId, convId, 100L, null);
        var visitor = new Visitor("v1", true, true, "p1", "s1", 1L, 1L);
        var client = new Client("127.0.0.1", false, "CN", "Chrome", "Windows", "Desktop");

        when(agent.status()).thenReturn(new Status(true, "mock", "mock"));
        when(gate.access(any(), eq(client))).thenReturn(new Access(true, 200, null));
        when(privacy.policy("mock")).thenReturn("p1");
        var reservation = new RedisQuota.Reservation(List.of("k1", "k2", "k3"), "trace-1",
                new RedisQuota.Day(LocalDate.of(2026, 12, 19), 9999999999999L), 10000, "acct");
        when(quota.reservation(eq(uid), anyInt(), eq(reqId), any(), anyLong())).thenReturn(reservation);
        when(quota.reserve(reservation)).thenReturn(5000);
        when(quota.remaining(reservation)).thenReturn(4900);

        when(history.begin(eq(uid), eq(req), any())).thenReturn(
                new GuideHistory.Turn(req.messages(), List.of("post-1"), null));

        var plan = new Exploration.Plan(List.of(new GuideSearch.Ref("post-1", 1, 0)),
                new Context("references", sources), null);
        when(exploration.references(eq(List.of("post-1")), anyString(), anyList())).thenReturn(plan);

        var attempt = new GuideRuns.Attempt(uid, runId, reqId,
                new TripInput(Map.of("origin", "北京"), null), 100L, false);
        when(runs.start(uid, req)).thenReturn(attempt);

        var trip = new Trip(tripStatus, "杭州 · 2 天", params, List.of(), List.of(), 120.1, 30.2);
        var result = new Result(replyText, "conversation", null, List.of(), new Usage(50, 20), suggestions, trip);
        var httpResponse = mock(HttpResponse.class);
        when(agent.reply(any())).thenReturn(CompletableFuture.completedFuture(httpResponse));
        when(agent.result(httpResponse)).thenReturn(result);
        when(registry.validate(result)).thenReturn(result);

        var summary = new GuideRuns.Summary(runId.toString(), "trip", tripStatus, "杭州 · 2 天", 200L, Map.of());
        when(runs.save(attempt, trip)).thenReturn(summary);
        when(gate.finish(eq(visitor), any(), eq("p1"), eq(client), eq(req), eq(result), eq(reservation), any(), any()))
                .thenAnswer(inv -> {
                    Runnable persist = inv.getArgument(8);
                    persist.run();
                    return new Access(true, 200, null);
                });
        doAnswer(inv -> {
            Map<String, Object> target = inv.getArgument(1);
            target.put("sources", List.of(new Exploration.Source("post-1", 1, sources.getFirst().title())));
            return null;
        }).when(exploration).complete(eq(plan), anyMap());

        var service = new GuideService(history, CLOCK, privacy, registry, operations, agent, gate, posts,
                exploration, runs, quota, new SimpleMeterRegistry(), 4, 5000);
        var response = service.reply(uid, 10000, req, visitor, client);

        if (params == null) {
            assertEquals(502, response.getStatusCode().value());
            verify(history, never()).finish(any(), anyMap());
            verify(runs, never()).save(any(), any());
            return response.getBody();
        }
        ArgumentCaptor<Map<String, Object>> savedCaptor = ArgumentCaptor.forClass(Map.class);
        verify(history).finish(eq(req), savedCaptor.capture());
        savedSink.putAll(savedCaptor.getValue());
        assertEquals(response.getBody().get("outcome"), savedSink.get("outcome"));
        assertEquals(response.getBody().get("local"), savedSink.get("local"));
        verify(exploration, atMostOnce()).complete(eq(plan), anyMap());
        return response.getBody();
    }

    @Test
    void suppressesSourcesOnCancelledAndPlainClarificationWithoutOriginFalsePositive() throws Exception {
        var sources = List.of(new Evidence("做东方题材越久，越觉得真正的中式感", "真正的中式感", "北京"));

        // 1. Cancelled turn suppresses sources
        var savedCancelled = new java.util.HashMap<String, Object>();
        var bodyCancelled = runTurn("已结束这次规划。", "cancelled", List.of(),
                Map.of("origin", "北京"), sources, savedCancelled);
        assertFalse(bodyCancelled.containsKey("sources"));
        assertFalse(savedCancelled.containsKey("sources"));

        // 2. Clarification waiting turn mentioning origin "北京" must NOT false-match src.place()=="北京"
        var savedWaiting = new java.util.HashMap<String, Object>();
        var bodyWaiting = runTurn("已记录从北京出发，请问这次旅行的预算是多少？", "waiting",
                List.of("人均1000元", "不限预算"), Map.of("origin", "北京", "city", "杭州"), sources, savedWaiting);
        assertFalse(bodyWaiting.containsKey("sources"));
        assertFalse(savedWaiting.containsKey("sources"));

        // 3. Summary confirmation waiting turn suppresses sources even if text mentions place/title
        var savedSummary = new java.util.HashMap<String, Object>();
        var bodySummary = runTurn("杭州 · 2 天 · 灵活时间\n北京出发 · 推荐做东方题材", "waiting",
                List.of("生成旅行简报", "继续调整"), Map.of("origin", "北京", "city", "杭州"), sources, savedSummary);
        assertFalse(bodySummary.containsKey("sources"));
        assertFalse(savedSummary.containsKey("sources"));
    }

    @Test
    void rejectsMissingTripParamsBeforeAttachingSources() throws Exception {
        var sources = List.of(new Evidence("龙井问茶", "龙井茶文化", "杭州"));
        var body = runTurn("杭州适合慢游，准备玩几天？", "waiting", List.of(), null, sources, new java.util.HashMap<>());
        assertFalse(body.containsKey("sources"));
    }

    @Test
    void distinguishesDestinationQuestionsFromPostReferences() throws Exception {
        var sources = List.of(new Evidence("龙井问茶", "龙井茶文化", "杭州"));
        var params = Map.of("city", "杭州", "origin", "北京");
        var saved = new java.util.HashMap<String, Object>();
        var question = runTurn("杭州适合慢游，准备玩几天？", "waiting", List.of(), params, sources, saved);
        assertFalse(question.containsKey("sources"));
        assertFalse(saved.containsKey("sources"));
        var reference = runTurn("参考文中的杭州路线，准备玩几天？", "waiting", List.of(), params, sources, saved);
        assertTrue(reference.containsKey("sources"));
        assertTrue(saved.containsKey("sources"));
    }

    @Test
    void preservesSourcesOnPostGroundedWaitingDraftAndDoneTurns() throws Exception {
        var sources = List.of(new Evidence("龙井问茶", "龙井茶文化", "杭州"));

        // 1. Post-grounded waiting turn citing 《title》 keeps sources
        var savedGrounded = new java.util.HashMap<String, Object>();
        var bodyGrounded = runTurn("可以参考《龙井问茶》的路线，你想去杭州玩几天？", "waiting",
                List.of("两天", "三天"), Map.of("origin", "北京", "city", "杭州"), sources, savedGrounded);
        assertTrue(bodyGrounded.containsKey("sources"));
        assertTrue(savedGrounded.containsKey("sources"));

        // 2. Draft turn keeps sources
        var savedDraft = new java.util.HashMap<String, Object>();
        var bodyDraft = runTurn("已按待定日期安排行程。", "draft", List.of(),
                Map.of("origin", "北京", "city", "杭州"), sources, savedDraft);
        assertTrue(bodyDraft.containsKey("sources"));
        assertTrue(savedDraft.containsKey("sources"));

        // 3. Done turn keeps sources
        var savedDone = new java.util.HashMap<String, Object>();
        var bodyDone = runTurn("已核实行程与报价。", "done", List.of(),
                Map.of("origin", "北京", "city", "杭州"), sources, savedDone);
        assertTrue(bodyDone.containsKey("sources"));
        assertTrue(savedDone.containsKey("sources"));
    }
}
