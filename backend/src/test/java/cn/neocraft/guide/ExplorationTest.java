package cn.neocraft.guide;

import cn.neocraft.community.PostData.Post;
import org.junit.jupiter.api.Test;

import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ExplorationTest {
    @Test void languageAndOrdering() {
        assertEquals(1, Exploration.ordinal("打开刚才说的第二篇"));
        assertEquals(0, Exploration.ordinal("第1篇在哪儿"));
        assertEquals(-1, Exploration.ordinal("前一篇"));
        assertEquals("刺绣",GuideSearch.theme("帮我找几篇关于刺绣的贴文"));
        assertEquals("",GuideSearch.theme("推荐几篇"));
        assertEquals("",GuideSearch.theme("给我推荐帖子"));
        assertEquals("青瓷",GuideSearch.theme("给我推荐几篇青瓷的帖子"));
        assertEquals("茶文化",GuideSearch.theme("带我逛逛茶文化"));
    }

    @Test void doNotLearnAboutSomeoneElse() {
        assertTrue(GuideMemory.likes("我朋友喜欢青瓷").isEmpty());
        assertTrue(GuideMemory.likes("我不喜欢青瓷").isEmpty());
        assertTrue(GuideMemory.likes("我对青瓷不感兴趣").isEmpty());
        assertTrue(GuideMemory.likes("你喜欢青瓷吗？").isEmpty());
        assertEquals(List.of("刺绣"),GuideMemory.likes("我是给朋友挑礼物，自己更喜欢刺绣"));
        assertEquals(List.of("刺绣"),GuideMemory.likes("请帮我记住，我喜欢刺绣但不喜欢青瓷"));
        assertEquals(List.of("刺绣"),GuideMemory.likes("帮我记住我喜欢刺绣"));
        assertTrue(GuideMemory.likes("我喜欢剪纸吗").isEmpty());
        assertTrue(GuideMemory.readingTopics("蜀绣").contains("刺绣"));
        assertTrue(GuideMemory.readingTopics("汉绣").contains("刺绣"));
    }

    @Test void keepChunkBoundariesAndStripMetadata() {
        Post post=mock(Post.class);
        when(post.markdown()).thenReturn("<!-- internal -->\n"+"茶".repeat(339)+"🍵"+"杯".repeat(220)+"\n- [链接](https://example.org)");
        var chunks=GuideIndex.chunks(post);
        assertEquals(2,chunks.size());
        assertEquals("茶".repeat(339)+"🍵"+"杯".repeat(220),String.join("",chunks));
    }
}
