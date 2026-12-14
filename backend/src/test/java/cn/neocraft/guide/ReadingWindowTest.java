package cn.neocraft.guide;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ReadingWindowTest {
    @Test
    void followsQuestionOrExplicitSelectionAndRedactsBeforeSending() {
        String body = "开头" + "🍵".repeat(2500) + "豫剧唱腔和茶会 fake@example.test " + "结尾".repeat(2400);
        var match = ReadingWindow.build("茶会", body, null, "介绍豫剧唱腔");
        assertTrue(match.excerpt().contains("豫剧唱腔和茶会 [邮箱]"));
        assertTrue(match.excerpt().length() <= 3600);
        assertFalse(Character.isLowSurrogate(match.excerpt().charAt(0)));
        assertFalse(Character.isHighSurrogate(match.excerpt().charAt(match.excerpt().length() - 1)));
        assertTrue(ReadingWindow.build("茶会", body, "开头", "豫剧唱腔").excerpt().startsWith("开头"));
        assertEquals("[邮箱]", ReadingWindow.build("茶会", body, "fake@example.test", "邮件").focus());
    }
}
