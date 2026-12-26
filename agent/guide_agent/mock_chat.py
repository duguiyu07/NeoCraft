"""Offline answers and simulated provider faults for the guide."""
import asyncio
import re

from .contracts import Context, Message, Reading
from .gateway import GatewayError, Settings


def mock_reading(reading: Reading, query: str, history: list[Message] | None = None) -> str:
    text = re.sub(r"<!--.*?-->|^#+ .*?$|^[-*] \[.*?$|#[^\s#]+", "", reading.excerpt, flags=re.M)
    lines = [s.strip(" *") for s in re.split(r"[。！？\n]+", text) if len(s.strip()) > 3]
    if not lines:
        return "这篇可读的正文有点少。你最在意画面里的什么细节？"
    previous = "".join(turn.content for turn in history or [] if turn.role == "assistant")
    fresh = [s for s in lines if s not in previous]
    lead = lines[0][:110]
    example = next((s for s in lines[1:] if len(s) > 9), lines[-1])[:115]
    title = reading.title[:32]
    art = "留白" in text or ("中式" in title and "慢" in text)
    if "吐槽" in query:
        if re.search("灾|伤亡|病|去世|悼|事故|痛苦|战争|逝世", text):
            return "读到这里，我想先安静地陪你一会儿。"
        if "七杯茶" in text:
            return "七杯茶？[[NEXT]]我怕我喝完，今晚能把整颗地球的贴文都看一遍！"
        if "釉色" in text:
            return "本来只想挑个喜欢的颜色。[[NEXT]]读着读着，感觉自己要去学烧窑了。"
        if art:
            return "读完这篇，我想把画面里的东西减掉一半。[[NEXT]]再看看我的桌面……好像得先从收拾桌子开始。"
        return f"光是「{lead[:36]}」就够我研究半天了。[[NEXT]]我的好奇心能不能排个队呀？"
    if re.search("主题|主旨|中心|核心|表达什么|讲的是什么|讲了什么|想说什么", query):
        if art:
            return "我读到的主题是中式审美里的留白，给时间和想象留出位置。[[NEXT]]" + example + "。这些细节让人感受到画面的节奏。"
        return f"这篇的核心可以从这句看出来：{lead}。" + (f"[[NEXT]]文中还提到，{example}。" if example != lead else "")
    if art and re.search("构图|换个角度|留白|如果填满|为什么会觉得慢", query):
        if "构图" in query or "换个角度" in query:
            return "从构图看，可以先找画面里最实的那一小块。[[NEXT]]周围越空，目光越容易落到它身上。你第一眼看到了什么？"
        if "填满" in query:
            return "填满也能有韵味，比如热闹的市集。[[NEXT]]但这里刻意空出的地方，恰好让人有时间想象画外发生的事。"
        return "我的理解是，留白给了视线停顿的地方。[[NEXT]]比如文中写的「" + example + "」，读者可以自己补全画面。"
    if re.search("聊聊|聊一聊|探讨|讨论|怎么看|看法|你觉得|赏析|换个角度", query):
        if art:
            return "我想聊聊画面里的“慢”。东西少了，视线反而愿意多停一会儿。[[NEXT]]假如把空处都填上，你觉得那份安静还在吗？"
        point = next((s for s in fresh if s != lead), example)[:90]
        return f"我最想聊的是这句：「{point}」。[[NEXT]]如果把这个细节拿掉，你对《{title}》的印象会变吗？"
    if query.strip("！。 ") in {"好的", "好", "继续", "继续讲", "再说说", "想听", "还有哪些细节？", "往下讲讲"}:
        return "。[[NEXT]]".join(s[:140] for s in fresh[:2]) + "。" if fresh else "这段里的细节我们已经聊过一遍啦。"
    if reading.focus:
        return "我们一起看这段：「" + reading.focus + "」。[[NEXT]]" + (example if reading.focus not in example else lead) + "。"
    if re.search("讲讲|概要|总结|概括|介绍|解读|梳理", query):
        return "。[[NEXT]]".join(s[:120] for s in lines[:2]) + "。"
    if art and re.search("留白|慢|画面|空处", query):
        return "我的理解是，留白给了视线停顿的地方。[[NEXT]]比如文中写的「" + example + "」，读者可以自己补全画面。"
    words = {query[i:i+2] for i in range(len(query)-1)}
    def score(line):
        return sum(word in line for word in words)
    best = max(lines, key=score)
    if score(best):
        return "我想到文中这个细节：「" + best[:170] + "」。"
    return f"单看这篇，我还不能确定。[[NEXT]]和《{title}》有关的线索里，我会先看「{lead[:48]}」。"


def mock_suggestions(reading: Reading, query: str, history: list[Message]) -> list[str]:
    material = reading.title + reading.excerpt
    topic = next((word for word in ("留白", "中式", "梅子青", "青瓷", "七杯茶", "豫剧", "刺绣", "龙井")
                  if word in material and word not in query), reading.title[:10])
    options = [f"聊聊{topic}吧", "这篇的主题是什么？", "还有哪些细节？", "你怎么理解这篇？", "吐槽一下"]
    art = "留白" in material or ("中式" in material and "慢" in material)
    if re.search("聊聊|探讨|讨论|怎么看|看法", query):
        options = (["如果填满画面呢？", "为什么会觉得慢？"] if art else
                   ["还有哪些细节？", "这篇的主题是什么？", "吐槽一下"])
    elif re.search("主题|主旨|中心|核心", query):
        options = (["怎么理解留白？", "从构图角度聊聊"] if art else
                   [f"文中怎么写{topic}的？", "换个角度呢？"])
    elif art:
        options = ["聊聊构图吧", "这篇的主题是什么？", "还有哪些细节？"]
    if "吐槽" in query:
        options = ["认真讲讲这篇", f"文中怎么写{topic}的？"]
    asked = {turn.content for turn in history if turn.role == "user"}
    return [item for item in options if item not in asked and item != query][:2]


def mock_context(context: Context) -> str:
    messages = []
    for item in context.sources:
        clean = re.sub(r"(?m)^#.*|\[\[(?:NEXT|REPLIES)]]|[*_]", "", item.excerpt)
        line = next((s.strip() for s in re.split("[。！？\n]", clean) if len(s.strip()) > 7), "")
        lead = ("再看看" if messages else "我先想到") if context.purpose == "recommend" else ""
        messages.append(f"{lead}《{item.title}》" + (f"里有这么一句，「{line[:85]}」。" if line else "这篇写得很短。"))
    return "[[NEXT]]".join(messages)


async def mock_answer(settings: Settings, messages: list[Message], reading: Reading | None,
                      context: Context | None) -> str:
    query = messages[-1].content
    if settings.demo_faults and query == "[mock:timeout]":
        await asyncio.sleep(60)
    await asyncio.sleep(settings.mock_delay_ms / 1000)
    if settings.demo_faults and query == "[mock:error]":
        raise GatewayError("Simulated model failure")
    if context:
        return mock_context(context)
    if reading:
        # An article must not introduce protocol markers into a simulated reply.
        reading = Reading(**{k: re.sub(r"\[\[(NEXT|REPLIES)\]\]", "", v) for k, v in reading.model_dump().items()})
        answer = mock_reading(reading, query, messages[:-1])
        suggestions = mock_suggestions(reading, query, messages)
        if suggestions:
            answer += "[[REPLIES]]" + "\n".join(suggestions)
        return answer
    if query in {"好的", "好", "继续", "继续讲"}:
        return "我们先去浙江吧。\n\n龙泉有青瓷，杭州有龙井，你更想看哪一个？[[REPLIES]]搜索青瓷\n搜索龙井"
    answer = ("我们可以接着聊。想先到地图看看，还是从一篇非遗文章开始？" if len(messages) > 1 else
              "你好，我是Neo！你可以说「带我去四川」或「打开龙泉青瓷烧制技艺」。")
    return answer + "[[REPLIES]]带我去浙江\n推荐几篇"
