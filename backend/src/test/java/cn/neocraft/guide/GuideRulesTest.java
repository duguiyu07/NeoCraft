package cn.neocraft.guide;

import cn.neocraft.content.ContentData;
import cn.neocraft.content.ContentService;
import cn.neocraft.security.LegacyPasswords;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static cn.neocraft.guide.GuideContract.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GuideRulesTest {
    @Test
    void conversationalSuggestionsAreLimitedPlainText() {
        var registry = new GuideRegistry(mock(ContentService.class));
        var usage = new Usage(20, 8);
        var result = registry.validate(new Result("提到留白。", "conversation", null, null, usage,
                List.of("为什么留白？", "为什么留白？")));
        assertEquals(List.of("为什么留白？"), result.suggestions());
        assertNull(result.action());
        assertThrows(GuideRegistry.InvalidReply.class, () -> registry.validate(
                new Result("答", "conversation", null, null, usage, List.of("a\nb"))));
        assertThrows(GuideRegistry.InvalidReply.class, () -> registry.validate(
                new Result("答", "unmatched", null, null, null, List.of("别的"))));
    }

    @Test
    void matchesSyntheticLegacyScryptVector() {
        String hash = "1553cc62ff246044c683a61e203e6554:eef3529b21c13eaf040d3e3a1feefc448fe61fe1d4aa942da999ffce4f65ff21bba719eb4d334f358d552d16be9c9727b0737f94d2a55e7aeb3c9fd37214ac17";
        var encoder = new LegacyPasswords();
        assertTrue(encoder.matches("editor-demo", hash));
        assertFalse(encoder.matches("publisher-demo", hash));
    }

    @Test
    void structuralValidationReplacesLabelsAndRejectsUnpublishedTargets() {
        ContentService content = mock(ContentService.class);
        when(content.provinces()).thenReturn(List.of(new ContentData.Province("510000", "四川", "四川省", List.of(105.0, 31.0), "", 3)));
        when(content.list(null, null, null, null)).thenReturn(List.of());
        var registry = new GuideRegistry(content);
        var accepted = registry.validate(new Result("带你打开", "matched", new Action("province", "510000", "外部标签"), null, null, null));
        assertEquals("四川", accepted.action().label());
        assertThrows(GuideRegistry.InvalidReply.class,
                () -> registry.validate(new Result("尝试", "matched", new Action("post", "private", "草稿"), null, null, null)));
        assertNull(registry.eventLabel("page_view", "/experience/"));
    }

    @Test
    void redactsIdentityAndAuthenticatorsBeforeHandoff() {
        String text = "我叫张同学，邮箱 fake@example.test，手机号 13800138000，密码 secret-test-123，IP 203.0.113.10。";
        String output = Redaction.clean(text);
        for (String detail : List.of("张同学", "fake@example.test", "13800138000", "secret-test-123", "203.0.113.10")) {
            assertFalse(output.contains(detail));
        }
        assertTrue(output.contains("[邮箱]"));
    }

    @Test
    void quotaDayChangesAtBeijingMidnight() {
        long midnight = Instant.parse("2026-12-09T16:00:00Z").toEpochMilli();
        assertEquals(midnight, RedisQuota.day(midnight - 1).resetAt());
        assertEquals("2026-12-10", RedisQuota.day(midnight).date().toString());
        assertEquals(midnight + 86_400_000, RedisQuota.day(midnight).resetAt());
    }
}

