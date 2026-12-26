import {useCallback,useEffect,useRef,useState} from 'react';
import * as z from 'zod/mini';
import {History,PanelLeft,SquarePen,Trash2,X} from 'lucide-react';
import {NeoQuota} from './community-account';
import type {Exchange} from './neo-transcript';
import type {Reference} from './neo-tools';

export type Conversation={id:string;title:string;skill:'chat'|'trip';updatedAt:number;parentId?:string};
type Draft={text:string;refs:Reference[]};
const base='/api/guide/conversations';
const conversationSchema=z.object({
  id:z.uuid(),title:z.string(),skill:z.enum(['chat','trip']),updatedAt:z.number(),
  parentId:z.optional(z.nullable(z.uuid())),
});
const draftSchema=z.object({
  text:z.string(),
  refs:z.array(z.object({id:z.string(),title:z.string()})).check(z.maxLength(10)),
});
export function readDraft(uid:string,id:string):Draft{
  try{
    const raw=uid&&localStorage.getItem('neo:draft:'+uid+':'+id);
    if(raw)return draftSchema.parse(JSON.parse(raw));
  }catch{/* Treat unavailable, outdated or malformed storage as an empty draft. */}
  return {text:'',refs:[]};
}
export function storeDraft(uid:string,id:string,draft:Draft){
  if(!uid)return;
  try{
    const key='neo:draft:'+uid+':'+id;
    if(draft.text||draft.refs.length)localStorage.setItem(key,JSON.stringify(draft));
    else localStorage.removeItem(key);
  }catch{}
}
function blank():Conversation{
  return {id:crypto.randomUUID(),skill:'chat',title:'',updatedAt:0};
}
export function shouldRenew(at:number,now:number){
  return now-at>5*60_000;
}
export function useCloud(uid:string,restore:(rows:Exchange[],older:boolean)=>void,clear:()=>void){
  const key='neo:current:'+uid;
  const [current,set]=useState<Conversation>(()=>{
    try{
      const saved=uid&&localStorage.getItem(key);
      if(saved){
        const current=conversationSchema.parse(JSON.parse(saved));
        return {...current,parentId:current.parentId??undefined};
      }
    }catch{/* Start a new conversation if this device has no usable selection. */}
    return blank();
  });
  const [checking,checkOpening]=useState(Boolean(uid));
  const opening=useRef(0);
  const [linkedBrief,link]=useState<string|null>(null);
  const [list,update]=useState<Conversation[]>([]);
  const [more,hasMore]=useState(false);
  const [cursor,older]=useState<number>();
  const [error,warn]=useState('');
  const [pending,lock]=useState(Boolean(uid&&current.title));
  const [sending,busy]=useState(false);
  const [collapsed,fold]=useState(false);
  const [drawer,show]=useState(false);
  const marker=useRef('');
  const clearRef=useRef(clear);
  useEffect(()=>{clearRef.current=clear;},[clear]);
  const restoreRef=useRef(restore);
  useEffect(()=>{restoreRef.current=restore;},[restore]);
  const refresh=useCallback(async(page=0)=>{
    if(!uid)return;
    try{
      const res=await fetch(base+'?page='+page,{cache:'no-store'});
      if(!res.ok)throw Error();
      const records:Conversation[]=await res.json();
      update(prior=>page?[...prior,...records.filter(c=>!prior.some(o=>o.id===c.id))]:records);
      hasMore(records.length===30);
    }catch{warn('暂时无法读取对话列表');}
  },[uid]);
  const load=useCallback(async(before?:number)=>{
    if(!uid||sending||!current.title)return;
    const id=current.id;
    try{
      const res=await fetch(base+'/'+id+'/messages'+(before?'?before='+before:''),{cache:'no-store'});
      if(marker.current!==id)return;
      if(!res.ok){
        if(res.status===404){
          marker.current='';
          const next=blank();
          storeDraft(uid,next.id,readDraft(uid,id));
          storeDraft(uid,id,{text:'',refs:[]});
          clearRef.current();set(next);lock(false);older(undefined);warn('这段对话已在其他设备删除。');return;
        }
        throw Error();
      }
      const rows:Exchange[]=await res.json();
      if(marker.current!==id)return;
      if(!before)lock(rows.some(r=>!r.answer));
      if(rows.length)restoreRef.current(rows.reverse(),!!before);
      older(prev=>!before&&prev&&rows.length&&prev<rows[0].seq?prev:rows.length===30?rows[0].seq:undefined);
      warn('');
    }catch{if(marker.current===id){lock(false);warn('同步失败，已保留本机输入。');}}
  },[current.id,current.title,sending,uid]);
  useEffect(()=>{
    if(!uid)return;
    try{localStorage.setItem(key,JSON.stringify(current));}catch{}
  },[uid,key,current]);
  useEffect(()=>{
    if(!uid||sending)return;
    marker.current=current.id;
    const check=()=>{void refresh();void load();};
    const timer=setTimeout(check,0);
    const poll=pending?setInterval(()=>void load(),2200):null;
    window.addEventListener('online',check);
    window.addEventListener('focus',check);
    return ()=>{clearTimeout(timer);if(poll)clearInterval(poll);marker.current='';window.removeEventListener('online',check);window.removeEventListener('focus',check);};
  },[current.id,load,pending,refresh,sending,uid]);
  const open=useCallback((c:Conversation,brief:string|null=null)=>{
    if(sending)return;
    opening.current++;
    checkOpening(false);
    link(brief);
    if(new URLSearchParams(location.search).has('run'))window.history.replaceState(null,'','/guide/');
    show(false);
    if(c.id===current.id){void load();return;}
    marker.current='';clearRef.current();set(c);warn('');lock(!!c.title);older(undefined);
  },[current.id,load,sending]);

  function start(){open(blank());}

  // Only an actual opening may select a recent conversation. A late response
  // must never override a manual selection, a new chat, or a just-sent turn.
  async function reopen(latestAt:number){
    const ticket=++opening.current;
    const now=Date.now();
    if(!uid){
      if(latestAt&&shouldRenew(latestAt,now))start();
      return;
    }
    checkOpening(true);
    try{
      const response=await fetch(base+'?page=0',{cache:'no-store'});
      if(!response.ok)throw Error();
      const records:Conversation[]=await response.json();
      if(ticket!==opening.current)return;
      update(records);hasMore(records.length===30);
      const recent=records[0];
      const at=Math.max(latestAt,recent?.updatedAt??0);
      if(!at||shouldRenew(at,now)){
        if(latestAt||current.title)start();
      }else if(recent&&recent.updatedAt>=latestAt){
        open(recent);
      }
    }catch{
      if(ticket===opening.current)warn('暂时无法同步最近对话，已保留本机输入。');
    }finally{
      if(ticket===opening.current)checkOpening(false);
    }
  }
  function cancelOpening(){
    opening.current++;
    checkOpening(false);
  }
  async function resumeTrip(id:string,signal:AbortSignal){
    const ticket=++opening.current;
    checkOpening(true);
    try{
      const response=await fetch(base+'/for-run/'+encodeURIComponent(id),{signal,cache:'no-store'});
      if(!response.ok)throw Error();
      const dest:Conversation|null=await response.json();
      if(signal.aborted||ticket!==opening.current)return;
      // The brief outlives its original thread. Only explicit mode selection enables editing.
      open(dest??blank(),id);
    }catch{
      if(!signal.aborted&&ticket===opening.current){
        checkOpening(false);
        warn('无法读取原对话，请重试。');
      }
    }
  }
  async function prepare(signal:AbortSignal){
    if(current.title)return;
    const result=await fetch(base,{method:'POST',signal,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id:current.id,skill:'chat'})});
    if(!result.ok)throw Error();
  }
  function accepted(title:string){
    set(c=>({...c,title:c.title||title.slice(0,60),updatedAt:Date.now()}));
  }
  async function remove(c:Conversation){
    if(!confirm('删除这段云端对话？「我的 Neo」中已保存的简报会保留。'))return;
    try{
      const res=await fetch(base+'/'+c.id,{method:'DELETE'});
      if(!res.ok)throw Error();
      storeDraft(uid,c.id,{text:'',refs:[]});
      if(c.id===current.id)start();
      void refresh();
    }catch{warn('删除失败，请重试');}
  }
  return {current,linkedBrief,unlink:()=>link(null),list,more,cursor,error,pending,sending,busy,collapsed,fold,drawer,show,refresh,load,open,resumeTrip,checking,reopen,cancelOpening,start,prepare,accepted,remove};
}
export type Cloud=ReturnType<typeof useCloud>;

function group(at:number){
  const date=new Date(at);
  const now=new Date();
  const diff=Math.round((now.setHours(0,0,0,0)-date.setHours(0,0,0,0))/86400000);
  return diff<=0?'今天':diff===1?'昨天':diff<=7?'近 7 天':diff<=30?'近 30 天':date.getFullYear()+' 年 '+(date.getMonth()+1)+' 月';
}
export function HistoryNav({cloud:c,full,legacy}:{cloud:Cloud;full:boolean;legacy?:()=>void}){
  const visible=full?!c.collapsed:c.drawer;
  return <div className="neo-nav" data-open={visible} data-full={full}>
    <div className="neo-nav-head">
      {visible&&<strong>Neo AI</strong>}
      <button aria-label={visible?'收起历史对话':'展开历史对话'} title="历史对话" aria-expanded={visible}
        onClick={()=>{if(!visible)void c.refresh();if(full)c.fold(visible);else c.show(!visible);}}>
        {full?<PanelLeft size={19}/>:visible?<X size={18}/>:<History size={18}/>}
      </button>
      <button aria-label="开始新对话" disabled={c.sending} title="开始新对话" onClick={()=>c.start()}><SquarePen size={18}/>{visible&&'开始新对话'}</button>
    </div>
    {visible&&<>
      <div className="neo-conversations">
        {c.list.map((item,i)=><div key={item.id}>
          {(!i||group(item.updatedAt)!==group(c.list[i-1].updatedAt))&&<small>{group(item.updatedAt)}</small>}
          <div aria-current={item.id===c.current.id}>
            <button disabled={c.sending} onClick={()=>c.open(item)} title={item.title}>{item.title||'新对话'}</button>
            <button disabled={c.sending} aria-label={'删除对话 '+item.title} onClick={()=>void c.remove(item)}><Trash2 size={15}/></button>
          </div>
        </div>)}
        {!c.list.length&&<small>还没有历史对话</small>}
        {c.more&&<button onClick={()=>void c.refresh(Math.ceil(c.list.length/30))}>更早的对话</button>}
        {legacy&&<button disabled={c.sending} onClick={legacy}>查看本机旧记录</button>}
      </div>
      {full&&<NeoQuota/>}
    </>}
  </div>;
}
