import {useEffect,useState} from 'react';
import {BookOpen, ExternalLink, PackageOpen} from 'lucide-react';
import {platform} from '../bridge/platform';
import {patterns,title,type Cloth,type Save} from '../core/model';
import {Flower} from '../minigames/PaperCut';
import {Fabric} from '../minigames/TieDye';

export function Handbook({state,initialPaper}:{state:Save;initialPaper:boolean}) {
  const [paper,choose]=useState(initialPaper);
  return <section className="book">
    <small>百艺录　/　收录 {Number(state.collected)+Number(!!state.paper.length)} · 2</small>
    <div className="choices">
      <button aria-pressed={!paper} onClick={()=>choose(false)}>白族扎染</button>
      <button aria-pressed={paper} onClick={()=>choose(true)}>蔚县剪纸</button>
    </div>
    <Entry key={String(paper)} paper={paper} unlocked={paper?!!state.paper.length:state.collected}/>
  </section>;
}

function Entry({paper,unlocked}:{paper:boolean;unlocked:boolean}) {
  const [article,setArticle]=useState<Awaited<ReturnType<typeof platform.article>>>();
  const [reading,setReading]=useState(false);
  useEffect(()=>{
    let active=true;
    if(unlocked)void platform.article(paper?'yuxian-paper':'bai-tie-dye').then(data=>{if(active)setArticle(data);}).catch(()=>{if(active)setArticle(null);});
    return ()=>{active=false;};
  },[unlocked,paper]);
  return <section>
    <h2>{unlocked?(paper?'蔚县剪纸':'白族扎染技艺'):'一页待填的故事'}</h2>
    {!unlocked?<p>{paper?'到窗花铺完成第一幅窗花。':'去扎染工坊做出第一方花布。'}</p>:<>
      <strong>{paper?'河北 · 蔚县':'云南 · 大理'}</strong>
      <p>{paper?'蔚县剪纸以刻纸和点染见长。镂空和保留的部分一起构成形象，刻好再施色，贴在窗上便能借光看花。花瓣联动是游戏谜题。':
        '用线扎紧或缝起布面，让染液难以渗进被束住的地方。拆掉线结，蓝与白的交界会留下深浅不一的晕纹。'}</p>
      {article && !reading && <button onClick={()=>setReading(true)}><BookOpen size={17}/>阅读非遗资料</button>}
      {reading && article && <article>
        <h3>{article.title} · NeoCraft</h3>
        <p>{article.text??article.summary}</p>
        {article.notes.map(n=><p key={n.term}><b>{n.term}　</b>{n.definition}</p>)}
        <a href={article.href} target="_blank" rel="noreferrer">在新标签页看原帖 <ExternalLink size={15}/></a>
      </article>}
      {article===null&&<footer>关联贴文暂不可用，已收录的图鉴仍会保留。</footer>}
    </>}
  </section>;
}

export function Bag({state,nickname,avatar,inspect,replay}:{state:Save;nickname:string;avatar?:string|null;inspect:(c:Cloth)=>void;replay:(level:number)=>void}) {
  const [items,setItems]=useState(state.creations);
  const [status,setStatus]=useState('');
  async function more(){
    setStatus('读取中…');
    try{
      const next=await platform.older(items[items.length-1].revision);
      setItems([...items,...next]); setStatus('');
    } catch {setStatus('读取失败，重试');}
  }
  return <section>
    <small>行囊　/　{title(state)} · {state.xp} 经验</small>
    <h2>{avatar&&<span className="avatar" style={{backgroundImage:'url("'+encodeURI(avatar)+'")'}}/>}{nickname}</h2>
    {state.member==='guest'&&<p>访客进度仅本次有效，刷新或离开后清空。</p>}
    <p>白棉布 × {state.cotton}　　染布作品 × {state.count}</p>
    <p>窗花 {state.paper.length} / {state.levels.length}　·　点击作品可重新挑战</p>
    {!items.length&&!state.paper.length&&<p><PackageOpen/> 做好的作品会收在这里。</p>}
    <div className="gallery">{state.paper.map(w=>{
      const b=state.levels[w.level-1];
      return <button key={w.level} onClick={()=>replay(w.level)}>
        <Flower board={b} mask={b.goal} palette={w.palette}/>{b.name} · {w.best} 步{w.best===b.par?' ★':''}
      </button>;
    })}</div>
    <div className="gallery">{items.map(c=><button key={c.revision} aria-label={patterns[c.design.pattern]+' · '+c.design.dips+' 染'} onClick={()=>inspect(c)}>
      <Fabric design={c.design}/>{patterns[c.design.pattern]} · {c.design.dips} 染
    </button>)}</div>
    {items.length<state.count&&<button disabled={status==='读取中…'} onClick={more}>{status||'再看一些'}</button>}
  </section>;
}

export function Result({cloth,fresh,read,close}:{cloth:Cloth;fresh:boolean;read:()=>void;close:()=>void}){
  return <div className="craft result">
    <Fabric design={cloth.design}/>
    <section>
      <small>{fresh?'新作已收入行囊':'行囊 · 我的作品'}</small>
      <h2>{patterns[cloth.design.pattern]}纹花布</h2>
      <p>扎结 {cloth.design.knots.length} 处　浸染 {cloth.design.dips} 次<br/>{new Date(cloth.createdAt).toLocaleDateString('zh-CN')}</p>
      <p>每一朵白花，都是一处线结留住了棉布本来的颜色。</p>
      <div className="actions"><button className="quiet" onClick={read}>翻开百艺录</button>
        <button onClick={close}>{fresh?'收好作品':'回到行囊'}</button></div>
    </section>
  </div>;
}
