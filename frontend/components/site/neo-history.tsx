import {useCallback,useEffect,useRef,useState} from 'react';
import * as z from 'zod/mini';
import {History,PanelLeft,SquarePen,Trash2,X} from 'lucide-react';
import {NeoQuota} from './community-account';
import type {Run} from './trips';
import type {Options,Reference} from './neo-tools';

export type Conversation={id:string;title:string;skill:'chat'|'trip';updatedAt:number;parentId?:string};
type Exchange={seq:number;id:string;question:string;refs:string[];at:number;answer?:{
  text:string;postId?:string;deletedRun?:boolean;run?:Run;sources?:{id:string;title:string;revision:number}[];suggestions?:string[];skipped?:string[]}};
type Draft={text:string;refs:Reference[];options:Options;dirty?:boolean};
const base='/api/guide/conversations';
const conversationSchema=z.object({
  id:z.uuid(),title:z.string(),skill:z.enum(['chat','trip']),updatedAt:z.number(),
  parentId:z.optional(z.nullable(z.uuid())),
});
const draftSchema=z.object({
  text:z.string(),
  refs:z.array(z.object({id:z.string(),title:z.string()})).check(z.maxLength(10)),
  options:z.record(z.string(),z.string()),
  dirty:z.optional(z.boolean()),
});
export function readDraft(uid:string,id:string):Draft{
  try{
    const raw=localStorage.getItem('neo:draft:'+uid+':'+id);
    if(raw)return draftSchema.parse(JSON.parse(raw));
  }catch{/* Treat unavailable, outdated or malformed storage as an empty draft. */}
  return {text:'',refs:[],options:{}};
}
export function storeDraft(uid:string,id:string,draft:Draft){
  if(!uid)return;
  try{
    const key='neo:draft:'+uid+':'+id;
    if(draft.text||draft.refs.length||Object.keys(draft.options).length)localStorage.setItem(key,JSON.stringify(draft));
    else localStorage.removeItem(key);
  }catch{}
}
function blank(skill:Conversation['skill']='chat',parentId?:string):Conversation{
  return {id:crypto.randomUUID(),skill,title:'',updatedAt:Date.now(),parentId};
}
export function shouldRenew(at:number,now:number,mode:boolean,protectedInput:boolean){
  return !mode&&!protectedInput&&now-at>=2*60*60*1000;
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
          storeDraft(uid,id,{text:'',refs:[],options:{}});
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
  const open=useCallback((c:Conversation)=>{
    if(sending)return;
    if(new URLSearchParams(location.search).has('run'))window.history.replaceState(null,'','/guide/');
    show(false);
    if(c.id===current.id){void load();return;}
    marker.current='';clearRef.current();set(c);warn('');lock(!!c.title);older(undefined);
  },[current.id,load,sending]);

  function start(trip=false){
    const c=blank(trip?'trip':'chat',trip&&current.title?current.id:undefined);
    if(trip)storeDraft(uid,c.id,readDraft(uid,current.id));
    open(c);
  }
  async function resumeTrip(id:string,signal:AbortSignal){
    try{
      const response=await fetch(base+'/for-run/'+encodeURIComponent(id),{signal,cache:'no-store'});
      if(!response.ok)throw Error();
      const dest:Conversation|null=await response.json();
      if(signal.aborted)return;
      if(dest){open(dest);return;}
      // No linked thread survives. The report itself is still the starting point.
      if(current.skill==='trip'&&!current.title)return;
      marker.current='';clearRef.current();set(blank('trip'));lock(false);older(undefined);
    }catch{if(!signal.aborted)warn('无法读取原对话，请重试。');}
  }
  async function stillIdle(){
    const id=current.id;
    try{
      const res=await fetch(base+'/'+id+'/messages',{cache:'no-store'});
      if(!res.ok)return false;
      const rows:Exchange[]=await res.json();
      return marker.current===id&&rows.length>0&&!!rows[0].answer&&
        shouldRenew(rows[0].at,Date.now(),current.skill!=='chat',false);
    }catch{return false;}
  }
  async function prepare(signal:AbortSignal){
    if(current.title)return;
    const result=await fetch(base,{method:'POST',signal,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id:current.id,skill:current.skill,parentId:current.parentId})});
    if(!result.ok)throw Error();
  }
  function accepted(title:string){
    set(c=>({...c,title:c.title||title.slice(0,60),updatedAt:Date.now()}));
  }
  async function remove(c:Conversation){
    if(!confirm('删除这段云端对话？「我的 Neo」中的旅行简报会保留。'))return;
    try{
      const res=await fetch(base+'/'+c.id,{method:'DELETE'});
      if(!res.ok)throw Error();
      storeDraft(uid,c.id,{text:'',refs:[],options:{}});
      if(c.id===current.id)start();
      void refresh();
    }catch{warn('删除失败，请重试');}
  }
  return {current,list,more,cursor,error,pending,sending,busy,collapsed,fold,drawer,show,refresh,load,open,resumeTrip,stillIdle,start,prepare,accepted,remove};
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
