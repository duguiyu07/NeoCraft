"""Small fixed single-target smoke set. Run from agent/ after fetching weights."""
import os
import re
import time
from pathlib import Path

from guide_agent.retrieval import Encoder

cases = {
    "杯子上那层像玉一样的绿色是怎么烧的": "longquan-celadon",
    "杭州人怎么用手炒出扁扁的叶子": "longjing-tea",
    "想看狮城那次边喝茶边听河南戏": "singapore-tea-2025",
    "哪种表演用灯光把小人的影子投到幕布上": "huaxian-shadow",
    "山东春天放飞的纸鸟": "weifang-kites",
    "哪里能看四川人瞬间换一张脸": "sichuan-opera",
    "云南用绳子把布捆起来染颜色": "bai-tie-dye",
    "天津用泥捏的小人物": "niren-zhang",
    "用木头刻字再排版印书": "wooden-type",
    "牧民喉咙里同时唱出高低两个声音": "khoomei",
    "京城戏台上的生旦净丑": "jingju",
    "贵州用蜡在布上画花纹": "miao-batik",
    "江南水乡一针一线绣出双面图案": "suzhou-embroidery",
    "宫廷里金属丝勾出花纹再填色烧制": "cloisonne",
    "用鱼的皮做衣服": "hezhen-fishskin",
    "蒙古草原琴头是一匹马的乐器": "morin-khuur",
}
if __name__ == "__main__":
    docs = {}
    for file in sorted(Path("../test/content-data/post").glob("*/*.md")):
        raw = file.read_text(encoding="utf8")
        if file.parent.name in ("privacy", "about"):
            continue
        docs[file.parent.name] = re.search('title: "(.*)"', raw)[1] + "\n" + re.sub(
            r"<!--.*?-->|^#.*", "", raw.split("\n---\n", 1)[1], flags=re.M).strip()[:340]
    t = time.perf_counter()
    encoder = Encoder(Path(os.getenv("GUIDE_MODEL_DIR", "models")))
    print("load", time.perf_counter()-t)
    start = time.perf_counter()
    mat = encoder.encode(list(docs.values()))
    print("docs", len(docs), "index", time.perf_counter()-start, "bytes", mat.nbytes)
    times = []
    counts = [0]*3
    for q, target in cases.items():
        start = time.perf_counter()
        scores = mat @ encoder.encode(["为这个句子生成表示以用于检索相关文章："+q])[0]
        sem = [list(docs)[i] for i in (-scores).argsort()]
        times.append(time.perf_counter()-start)
        grams = {q[i:i+2] for i in range(len(q)-1)}
        lexical = {k:sum(g in text for g in grams) for k,text in docs.items()}
        kw = sorted((k for k in docs if lexical[k]), key=lexical.get, reverse=True)
        mix = sorted(sem,key=lambda k: 1/(10+sem.index(k))+(0.5/(10+kw.index(k)) if k in kw else 0),reverse=True)
        for i, order in enumerate((kw, sem, mix)):
            counts[i] += target in order[:10]
        print(target, sem.index(target)+1, mix.index(target)+1, round(float(scores.max()), 3))
    print("hits@10 keyword/semantic/mixed",counts,"of",len(cases),"p95",sorted(times)[int(.95*len(times))])
