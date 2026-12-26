import {useEffect,useRef,useState,type ReactNode} from 'react';
import Image from 'next/image';
import {Check,Heart,NotebookTabs,Search,X,Minus} from 'lucide-react';
import {MemberAvatar} from './member-avatar';
import {pictureAddress} from './reading-media';

export type Reference={id:string;title:string;cover?:string;author?:string;avatar?:string;likes?:number};
const tabs={bookmarked:'收藏',liked:'赞过',published:'我的贴文',history:'浏览历史'};

function Panel({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    return ()=>element.close();
  },[]);
  return <dialog className="neo-panel" aria-label={title} ref={dialog} onCancel={close}
    onClick={event=>{if(event.target===dialog.current)close();}}>
    <section><header><strong>{title}</strong><button aria-label="关闭面板" onClick={close}><X size={20}/></button></header>
    {children}</section>
  </dialog>;
}

export function PostPicker({value,apply,close,catalog}:{catalog?:Reference[];value:Reference[];apply:(items:Reference[])=>void;close:()=>void}){
  const [source,tab]=useState<keyof typeof tabs>('bookmarked');
  const [q,search]=useState('');
  const [chosen,select]=useState(value);
  const [cards,set]=useState<Reference[]>([]);
  const [page,advance]=useState(0);
  const [more,next]=useState(false);
  const [status,report]=useState('加载中…');
  const [rev,reload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      if(catalog){
        const matches=catalog.filter(item=>item.title.toLowerCase().includes(q.trim().toLowerCase()));
        set(matches.slice(0,(page+1)*24));
        next(matches.length>(page+1)*24);
        report(matches.length?'':'没有匹配的公开贴文');
        return;
      }
      report('加载中…');
      const params=new URLSearchParams({source,q:q.trim(),page:String(page)});
      try{
        const response=await fetch('/api/guide/reference-posts?'+params,{signal:controller.signal,cache:'no-store'});
        if(!response.ok)throw Error();
        const items:Reference[]=await response.json();
        if(controller.signal.aborted)return;
        set(old=>page?[...old,...items.filter(item=>!old.some(o=>o.id===item.id))]:items);
        next(items.length===24);report(!items.length&&!page?'没有匹配的贴文':'');
      }catch{if(!controller.signal.aborted)report('读取失败，请重试');}
    },q?240:0);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[source,q,page,rev,catalog]);
  function reset(){advance(0);set([]);next(false);report('加载中…');}
  const ids=new Set(chosen.map(item=>item.id));
  const visible=new Set(cards.map(item=>item.id));
  const all=cards.length>0&&cards.every(item=>ids.has(item.id));
  const some=cards.some(item=>ids.has(item.id));
  return <Panel title="贴文引用" close={close}>
    <div className="neo-picker-bar">
      <nav>{catalog?<strong>公开贴文</strong>:(Object.keys(tabs) as (keyof typeof tabs)[]).map(key=><button key={key} aria-pressed={source===key}
        onClick={()=>{if(key!==source){tab(key);search('');reset();}}}>{tabs[key]}</button>)}</nav>
      <label><Search size={16}/><input aria-label="搜索贴文" value={q} placeholder={catalog?'搜索公开贴文':'搜索'+tabs[source]+'的贴文'} maxLength={100}
        onChange={e=>{search(e.target.value);reset();}}/></label>
      {source==='history'&&<button onClick={async()=>{
        if(!confirm('清空账号的浏览历史？已发送的引用会保留。'))return;
        try{const r=await fetch('/api/guide/visits',{method:'DELETE'});if(!r.ok)throw Error();reset();reload(n=>n+1);}
        catch{report('清空失败，请重试');}
      }}>清空历史</button>}
    </div>
    <div className="neo-results" key={source+q}>
      <div className="neo-grid">{cards.map(item=>{
        const checked=ids.has(item.id),src=pictureAddress(item.cover??'');
        return <button key={item.id} className="neo-tile" disabled={!checked&&ids.size>=10} aria-pressed={checked}
          onClick={()=>select(checked?chosen.filter(o=>o.id!==item.id):[...chosen,item])}>
          <span className="neo-thumbnail">{src?<Image src={src} alt="" fill unoptimized/>:<NotebookTabs size={42}/>}
          <i>{checked&&<Check size={16}/>}</i></span>
          <strong>{item.title}</strong>{!catalog&&<small>{item.author&&<MemberAvatar author={{nickname:item.author,avatarUrl:item.avatar??null,official:false}}/>}{item.author}<Heart size={13}/>{item.likes}</small>}
        </button>;
      })}</div>
      {status&&<p role="status">{status}{status.includes('失败')&&<button onClick={()=>reload(n=>n+1)}>重试</button>}</p>}
      {more&&!status&&<button className="neo-more" onClick={()=>advance(n=>n+1)}>加载更多</button>}
    </div>
    <footer><button disabled={!cards.length} title="选择已加载的贴文，最多 10 篇" onClick={()=>
      select(all||some&&ids.size===10?chosen.filter(item=>!visible.has(item.id)):
        [...chosen,...cards.filter(item=>!ids.has(item.id))].slice(0,10))}>{all?<Check size={16}/>:some?<Minus size={16}/>:null}全选</button>
      <span>已选 {chosen.length}/10 篇</span><button onClick={close}>取消</button>
      <button className="neo-primary" onClick={()=>{apply(chosen);close();}}>导入</button>
    </footer>
  </Panel>;
}
