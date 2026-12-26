import {useEffect,useRef,useState,type ReactNode} from 'react';
import Image from 'next/image';
import {Check,Heart,NotebookTabs,Plane,Search,X,Plus,Minus} from 'lucide-react';
import {MemberAvatar} from './member-avatar';
import {pictureAddress} from './reading-media';

export type Reference={id:string;title:string;cover?:string;author?:string;avatar?:string;likes?:number};
export type Options=Record<string,string>;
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

function dateText(d:Date){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function offset(start:string,n:number){
  const date=new Date(start+'T12:00:00');
  date.setDate(date.getDate()+n);return dateText(date);
}
const groups=[['company','同行伙伴','一个人','情侣','朋友','带小孩','带老人','带宠物'],
  ['pace','行程节奏','轻松','适中','紧凑','特种兵'],['drive','是否自驾','是','否']];
export function TripTools({value,apply,exit,disabled}:{value:Options;apply:(value:Options)=>void;exit:()=>void;disabled:boolean}){
  const [panel,open]=useState('');
  const [draft,set]=useState<Options>({});
  const [end,setEnd]=useState('');
  const today=dateText(new Date());
  const flexible=draft.date==='待定';
  const keys=panel==='时间'?['date','days']:panel==='地点'?['city']:['company','people','pace','drive'];
  const choose=(key:string,v:string)=>set({...draft,[key]:v});
  const rangeValid=draft.date>=today&&end>=draft.date&&end<=offset(draft.date,9);
  return <div className="neo-mode">
    <button className="neo-tag" disabled={disabled} onClick={exit} aria-label="退出旅游规划"><Plane size={16}/>旅游规划<X size={14}/></button>
    {['地点','时间','偏好'].map((label,i)=><button key={label} disabled={disabled} title={label}
      onClick={()=>{open(label);set(value);setEnd(value.date&&value.date!=='待定'?offset(value.date,Number(value.days||1)-1):'');}}>
      {[value.city,value.days&&(!value.date||value.date==='待定'?value.days+' 天':value.date.slice(5)+' 起'),[value.people&&value.people+' 人',value.pace].filter(Boolean).join(' · ')][i]||label}
    </button>)}
    {panel&&<Panel title={'旅行'+panel} close={()=>open('')}>
      <div className="neo-options">
        {panel==='地点'?<label>目的地<input placeholder="输入城市" maxLength={32} value={draft.city||''} onChange={e=>choose('city',e.target.value)}/></label>:
        panel==='时间'?<>
          <nav><button aria-pressed={!flexible} onClick={()=>choose('date','')}>日期</button>
          <button aria-pressed={flexible} onClick={()=>set({...draft,date:'待定',days:draft.days||'3'})}>灵活时间</button></nav>
          {flexible?<div>{Array.from({length:10},(_,i)=><button key={i} aria-pressed={draft.days===String(i+1)} onClick={()=>choose('days',String(i+1))}>{i+1} 天</button>)}</div>:
           <><label>出发日期<input type="date" min={today} value={draft.date||''} onChange={e=>{choose('date',e.target.value);setEnd(e.target.value);}}/></label>
           <label>结束日期<input type="date" min={draft.date||today} max={draft.date?offset(draft.date,9):undefined} value={end} onChange={e=>setEnd(e.target.value)}/></label>
           <small>含出发日和结束日，支持 1 至 10 天</small></>}
        </>:<>
          <label>同行人数<button aria-label="减少人数" onClick={()=>choose('people',String(Math.max(1,Number(draft.people||1)-1)))}><Minus size={16}/></button>
          <input type="number" min={1} max={99} value={draft.people||''} placeholder="人数" onChange={e=>choose('people',e.target.value)}/>
          <button aria-label="增加人数" onClick={()=>choose('people',String(Math.min(99,Number(draft.people||0)+1)))}><Plus size={16}/></button></label>
          {groups.map(([key,title,...options])=><div key={key}><strong>{title}</strong>{options.map(v=>
            <button key={v} aria-pressed={draft[key]===v} onClick={()=>{const selected=draft[key]===v?'':v;
              set({...draft,[key]:selected,...(selected==='一个人'?{people:'1'}:selected==='情侣'?{people:'2'}:{})});}}>{v}</button>)}</div>)}
        </>}
      </div>
      <footer><button onClick={()=>{apply({...value,...Object.fromEntries(keys.map(k=>[k,'']))});open('');}}>清空</button>
        <button className="neo-primary" disabled={panel==='时间'&&!flexible&&!rangeValid||!!draft.people&&!/^([1-9]|[1-9][0-9])$/.test(draft.people)}
          onClick={()=>{apply(panel==='时间'&&!flexible?{...draft,days:String(1+(Date.parse(end)-Date.parse(draft.date))/86400000)}:draft);open('');}}>确认</button></footer>
    </Panel>}
  </div>;
}
