package cn.neocraft.guide;

import cn.neocraft.community.PostData.Post;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ExplorationTest {
    @Test void detailIncludesMatchedPassageAndKeepsSourceOrder() {
        var state = new Exploration.State();
        var ref = new GuideSearch.Ref("tea", 7, 4);
        state.batch.add(ref);
        var json = new ObjectMapper();
        var redis = mock(StringRedisTemplate.class, RETURNS_DEEP_STUBS);
        when(redis.opsForValue().get(anyString())).thenReturn(json.writeValueAsString(state));
        var search = mock(GuideSearch.class);
        var post = mock(Post.class);
        when(search.read(ref)).thenReturn(post);
        when(post.title()).thenReturn("茶");
        when(post.markdown()).thenReturn("甲".repeat(340) + "乙".repeat(340) + "丙".repeat(340)
                + "丁".repeat(340) + "炒制 13812345678");
        var exploration = new Exploration(search, new GuideMemory(null, null, false), redis, json, null, true);
        var request = new GuideContract.Request(UUID.randomUUID(), UUID.randomUUID(), List.of(), null, null, null, UUID.randomUUID());
        var plan = exploration.prepare("u", request, "第一篇讲了什么");
        assertEquals("detail", plan.context().purpose());
        assertEquals("丙".repeat(340) + "\n" + "丁".repeat(340) + "\n炒制 [手机号]",
                plan.context().sources().getFirst().excerpt());
    }

    @Test void referencesReadEveryPostInRequestedOrder() {
        var search=mock(GuideSearch.class);
        var posts=mock(cn.neocraft.community.Posts.class);
        var exploration=new Exploration(search,null,null,null,posts,false);
        var ids=java.util.stream.IntStream.range(0,10).mapToObj(i->"post-"+i).toList();
        for(String id:ids) {
            var post=mock(Post.class);
            when(post.id()).thenReturn(id);
            when(post.revision()).thenReturn(1);
            when(post.title()).thenReturn(id);
            when(post.markdown()).thenReturn("excerpt "+id);
            when(posts.published(id,null)).thenReturn(post);
            when(search.read(GuideSearch.Ref.of(post))).thenReturn(post);
        }
        var plan=exploration.references(ids,"excerpt",new java.util.ArrayList<>());
        assertEquals(ids,plan.context().sources().stream().map(GuideContract.Evidence::title).toList());
        assertEquals("excerpt post-9",plan.context().sources().getLast().excerpt());
        exploration.verify(plan);
        verify(search,times(10)).read(any());
    }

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
        var chunks=GuidePassages.chunks(post);
        assertEquals(2,chunks.size());
        assertEquals("茶".repeat(339)+"🍵"+"杯".repeat(220),String.join("",chunks));
    }

    @Test void evidenceClampsPositionsAndFallsBackToSummary() {
        Post post = mock(Post.class);
        when(post.markdown()).thenReturn("甲".repeat(340) + "乙".repeat(340) + "丙".repeat(340) + "丁");
        assertTrue(GuidePassages.evidence(post, -1).startsWith("甲"));
        assertTrue(GuidePassages.evidence(post, 2).startsWith("乙"));
        assertTrue(GuidePassages.evidence(post, 999).endsWith("丁"));
        when(post.markdown()).thenReturn("<!-- nothing -->");
        when(post.summary()).thenReturn("摘要");
        assertEquals("摘要", GuidePassages.evidence(post, 0));
    }
}
