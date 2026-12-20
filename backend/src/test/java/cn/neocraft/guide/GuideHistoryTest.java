package cn.neocraft.guide;

import cn.neocraft.community.Members;
import cn.neocraft.security.OriginPolicy;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static cn.neocraft.guide.GuideContract.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class GuideHistoryTest {
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-19T10:00:00Z"), ZoneOffset.UTC);
    private static final ObjectMapper JSON = new ObjectMapper();

    @Test
    @SuppressWarnings("unchecked")
    void storesTheSameBoundedRedactedQuestionSentToTheAgent() {
        var db = mock(JdbcTemplate.class);
        var id = UUID.randomUUID();
        var raw = " ".repeat(1200) + "联系 reader@example.test";
        var req = new Request(UUID.randomUUID(), UUID.randomUUID(), List.of(new Message("user", raw)),
                null, null, null, null, null, "chat", null, id, null, null);
        when(db.query(startsWith("SELECT * FROM guide_conversation"), any(RowMapper.class), eq("1"), eq(id.toString())))
                .thenReturn(List.of(new GuideHistory.Conversation(id.toString(), "", "chat", 0, null)));
        var history = new GuideHistory(db, mock(Members.class), mock(OriginPolicy.class), JSON, CLOCK);
        var turn = history.begin("1", req, GuideService.checkedMessages(req));
        assertEquals("联系 [邮箱]", turn.messages().getLast().content());
        verify(db).update(startsWith("INSERT INTO guide_exchange"), eq(id.toString()), eq(req.id().toString()),
                eq("联系 [邮箱]"), eq("[]"), eq(CLOCK.millis()));
    }

    @Test
    void finishSuppressesPostIdOnRunTurnsAndKeepsItOnNonRunTurns() throws Exception {
        var db = mock(JdbcTemplate.class);
        when(db.update(startsWith("UPDATE guide_exchange SET answer=?"), any(), any(), any())).thenReturn(1);
        var history = new GuideHistory(db, mock(Members.class), mock(OriginPolicy.class), JSON, CLOCK);

        UUID convId = UUID.randomUUID();
        UUID runReqId = UUID.randomUUID();
        var runReq = new Request(runReqId, UUID.randomUUID(), List.of(new Message("user", "从北京去杭州")),
                "eastern-style", 1, null, null, null, "trip", null, convId, null, null);
        history.finish(runReq, Map.of(
                "text", "这次想玩几天？",
                "run", Map.of("id", UUID.randomUUID().toString(), "status", "waiting")
        ));

        UUID chatReqId = UUID.randomUUID();
        var chatReq = new Request(chatReqId, UUID.randomUUID(), List.of(new Message("user", "讲讲这篇")),
                "eastern-style", 1, null, null, null, null, null, convId, null, null);
        history.finish(chatReq, Map.of("text", "往往在旧与慢。"));

        ArgumentCaptor<String> answerCaptor = ArgumentCaptor.forClass(String.class);
        verify(db, times(2)).update(startsWith("UPDATE guide_exchange SET answer=?"),
                answerCaptor.capture(), anyString(), eq(convId.toString()));

        List<String> payloads = answerCaptor.getAllValues();
        Map<String, Object> runSaved = JSON.readValue(payloads.get(0), new TypeReference<>() {});
        Map<String, Object> chatSaved = JSON.readValue(payloads.get(1), new TypeReference<>() {});
        assertFalse(runSaved.containsKey("postId"), "run turns must not persist postId");
        assertEquals("eastern-style", chatSaved.get("postId"), "non-run turns must keep postId");
    }

    @Test
    @SuppressWarnings("unchecked")
    void beginFiltersParentHistoryWithPreciseTravelRegex() {
        var db = mock(JdbcTemplate.class);
        UUID parentId = UUID.randomUUID();
        UUID childId = UUID.randomUUID();
        String uid = "member-1";

        when(db.query(startsWith("SELECT * FROM guide_conversation"), any(RowMapper.class), eq(uid), eq(childId.toString())))
                .thenReturn(List.of(new GuideHistory.Conversation(childId.toString(), "", "trip", 1000L, parentId.toString())));
        when(db.query(startsWith("SELECT e.* FROM guide_exchange"), any(RowMapper.class),
                eq(uid), eq(childId.toString()), eq(Long.MAX_VALUE), eq(6)))
                .thenReturn(List.of());
        when(db.query(startsWith("SELECT answer FROM guide_exchange"), any(RowMapper.class),
                anyString(), eq(childId.toString())))
                .thenReturn(List.of());

        List<GuideHistory.Exchange> parentTurns = List.of(
                // Valid travel phrases (newest first, as ORDER BY seq DESC)
                new GuideHistory.Exchange(6, "r6", "自由行，时间待定", List.of(), Map.of("text", "收到"), 6L),
                new GuideHistory.Exchange(5, "r5", "从北京去杭州玩两天，预算不限", List.of(), Map.of("text", "收到"), 5L),
                // Ordinary reading turns containing bare 不限/待定/无限制/攻略 that must NOT match TRAVEL
                new GuideHistory.Exchange(4, "r4", "这篇文章的创作手法不限时代吗？", List.of(), Map.of("text", "是的"), 4L),
                new GuideHistory.Exchange(3, "r3", "后续章节发布日期是否待定", List.of(), Map.of("text", "暂无"), 3L),
                new GuideHistory.Exchange(2, "r2", "这里说的无限制指什么", List.of(), Map.of("text", "语义"), 2L),
                new GuideHistory.Exchange(1, "r1", "这篇手工攻略讲了什么", List.of(), Map.of("text", "木工"), 1L)
        );
        when(db.query(startsWith("SELECT e.* FROM guide_exchange"), any(RowMapper.class),
                eq(uid), eq(parentId.toString()), eq(Long.MAX_VALUE), eq(30)))
                .thenReturn(parentTurns);

        var history = new GuideHistory(db, mock(Members.class), mock(OriginPolicy.class), JSON, CLOCK);
        var req = new Request(UUID.randomUUID(), UUID.randomUUID(), List.of(new Message("user", "继续规划")),
                null, null, null, null, null, "trip", null, childId, null, null);
        var turn = history.begin(uid, req, req.messages());

        List<String> carried = turn.messages().stream().map(Message::content).toList();
        assertEquals(List.of("从北京去杭州玩两天，预算不限", "自由行，时间待定", "继续规划"), carried);
    }
}
