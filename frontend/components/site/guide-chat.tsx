"use client";

import {Fragment,useEffect,useRef,useState} from 'react';
import GuideOrb from './guide-orb';
import Link from 'next/link';
import {ArrowUp,RotateCw,Square,X} from 'lucide-react';
import {registeredGuideAction,type GuideAction,type GuideMessage} from '@/lib/guide-actions';
import {articleHref,isSlug,type Entry} from '@/lib/content';
import {useAtlas} from './atlas-frame';
import {useVisitorPrivacy} from './visitor-privacy';
import {useMember} from './member-session';
import type {Cue} from './guide-character';
import Companion,{CompanionMemory,type Hint} from './companion';

type Source={id:string;revision:number;title:string};
type Turn=GuideMessage & {sources?:Source[];local?:boolean;link?:string;suggestions?:string[]};
type Saved=Turn & {at:number;scope:string;id:string;postTitle?:string;failed?:boolean};
type Transcript={items:Saved[];unread:number};
type Reply={local?:boolean;highlight?:string[];sources?:Source[];suggestions?:string[];text?:string;action?:GuideAction;choices?:GuideAction[];error?:string;agentUnavailable?:boolean};
type Props={onCue:(cue:Cue)=>void};
const postAction=(item:Entry):GuideAction=>({kind:'post',id:item.slug,label:item.title});
const normalize=(s:string)=>s.replace(/[《》「」，。！？\s]/g,'').toLowerCase();

function cancel(call:{id:string;controller:AbortController}|null){
  if(!call)return;
  call.controller.abort();
  void fetch('/api/guide/chat/'+call.id,{method:'DELETE',keepalive:true}).catch(()=>{});
}

// A whole assistant turn stays intact for follow-ups even when displayed as several bubbles.
function bubbles(text:string){
  const parts=text.split(/\n{2,}/).map(t=>t.trim()).filter(Boolean);
  return parts.length>4?[...parts.slice(0,3),parts.slice(3).join('\n\n')]:parts;
}
function count(turn:Turn){return turn.role==='assistant'?bubbles(turn.content).length:1;}
function recent(items:Saved[]){
  let remaining=100;
  let start=items.length;
  while(start&&(remaining-=count(items[start-1]))>=0)start--;
  return items.slice(start);
}
function storage(account:string){return account?localStorage:sessionStorage;}
// Clean up old responses too, without rewriting anything the member typed.
function prose(value:string){
  return value.replace(/(?:^|\s+|\[\[NEXT\]\]|(?<=[。！？!?]))(?:```(?:json)?\s*)?\{?\s*["']?suggest(?:ion)?s?["']?\s*(?:[:：=]|(?=\[))[\s\S]*$/i,'')
    .replace(/(?:^|\n+|\[\[NEXT\]\])\s*\[\s*["'“][\s\S]*$/,'').trim();
}
const unavailable=/^(俊达萌暂时无法回复，请稍后重试。?|暂时连不上，稍后再试试吧。?)$/;
function cleanHistory(saved:Saved[]){
  const items:Saved[]=[];
  for(const m of saved){
    if(m.role==='assistant'){
      m.content=prose(m.content);
      if(!m.content||unavailable.test(m.content)){
        const previous=items.at(-1);
        if(previous?.role==='user'&&previous.scope===m.scope)previous.failed=true;
        continue;
      }
    }
    items.push(m);
  }
  return recent(items);
}
function restore(account:string,key:string):Transcript{
  try{
    const data=JSON.parse(storage(account).getItem(key)??'null');
    if(Array.isArray(data?.items)){
      const items=cleanHistory(data.items.filter((m:Saved)=>m&&['user','assistant'].includes(m.role)&&
        typeof m.content==='string'&&m.content.trim()&&Number.isFinite(m.at)&&typeof m.scope==='string'&&
        typeof m.id==='string'&&(!m.link||m.link==='/mine/')&&
        (!m.suggestions||(Array.isArray(m.suggestions)&&m.suggestions.every(v=>typeof v==='string')))));
      return {items,unread:Number.isInteger(data.unread)?Math.max(0,Math.min(data.unread,100)):0};
    }
  }catch{/* Corrupt or disabled browser storage should not block chat. */}
  return {items:[],unread:0};
}
// Only label a continuous stretch of post messages once it includes a user turn.
// Older local transcripts stored just the slug and revision, without a title.
function postDividers(items:Saved[],entries:Entry[]){
  const dividers=new Map<string,{slug:string;title:string}>();
  for(let i=0;i<items.length;){
    const start=items[i];
    const slug=start.scope.split(':')[0];
    let title='',sent=false;
    do{
      const item=items[i++];
      if(typeof item.postTitle==='string')title=item.postTitle;
      if(item.role==='user')sent=true;
    }while(i<items.length&&items[i].scope.split(':')[0]===slug);
    if(!sent||!start.scope.includes(':')||!isSlug(slug))continue;
    dividers.set(start.id,{slug,title:title||entries.find(e=>e.slug===slug)?.title||'历史贴文'});
  }
  return dividers;
}

const date=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric'});
const time=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});

export default function GuideChat({onCue}:Props){
  const {preferences}=useVisitorPrivacy();
  const {user,checking}=useMember();
  if(checking||!preferences)return null;
  return <History key={(user?.id??'')+':'+preferences.ai+':'+preferences.enabled} account={user?.id??''} enabled={preferences.ai&&preferences.enabled} onCue={onCue}/>;
}

function explorationKey(uid:string){
  const key='neocraft:explore:'+uid;
  try{
    const cached=sessionStorage.getItem(key);
    if(cached)return cached;
    const id=crypto.randomUUID();
    sessionStorage.setItem(key,id);
    return id;
  }catch{return crypto.randomUUID();}
}

function History({account,enabled,onCue}:Props&{account:string;enabled:boolean}){
  const {article,selection,setQuote,showGuide}=useAtlas();
  const key='neocraft:chat:v1:'+(account||'guest');
  const [history,save]=useState(()=>restore(account,key));
  const [generation,reset]=useState(0);
  const [memory]=useState(()=>new CompanionMemory());
  const [explorationId,setExploration]=useState(()=>account&&enabled?explorationKey(account):'');
  const scope=selection?selection.id+':'+(article?.postRevision??'loading'):'globe';
  const uid=enabled?account:'';
  useEffect(()=>{
    if(!uid&&account){
      try{sessionStorage.removeItem('neocraft:explore:'+account);}catch{}
    }
  },[account,uid]);
  const scene=[generation,uid,scope].join(':');
  if(showGuide&&history.unread)save({...history,unread:0});
  useEffect(()=>{
    try{
      if(history.items.length)storage(account).setItem(key,JSON.stringify(history));
      else storage(account).removeItem(key);
    }catch{/* Fall back to in-memory history. */}
  },[account,key,history]);
  useEffect(()=>{
    const clear=()=>{
      if(uid){
        try{sessionStorage.removeItem('neocraft:explore:'+uid);}catch{}
        setExploration(explorationKey(uid));
      }
      save({items:[],unread:0});reset(v=>v+1);setQuote('');};
    window.addEventListener('guide-clear',clear);
    return ()=>window.removeEventListener('guide-clear',clear);
  },[setQuote,uid]);
  useEffect(()=>{onCue('idle');},[scene,onCue]);
  function append(turn:Turn,replyTo?:string){
    const item={...turn,scope,at:Date.now(),id:crypto.randomUUID(),postTitle:article&&!article.restricted?article.metadata.title:undefined};
    save(prev=>{
      const items=[...prev.items];
      const index=replyTo?items.findIndex(m=>m.id===replyTo):-1;
      if(index>=0){
        items[index]={...items[index],failed:false};
        items.splice(index+1,0,item);
      }else items.push(item);
      return {items:recent(items),unread:Math.min(100,prev.unread+(turn.role==='assistant'?count(turn):0))};
    });
    return item.id;
  }
  function fail(id:string){
    save(prev=>({...prev,items:prev.items.map(m=>m.id===id?{...m,failed:true}:m)}));
  }
  return <>
    <GuideOrb unread={history.unread}/>
    <ChatSession explorationId={explorationId} key={scene} uid={uid} memory={memory} onCue={onCue} messages={history.items} scope={scope} append={append} fail={fail}/>
  </>;
}

function ChatSession({explorationId,uid,memory,onCue,messages,scope,append,fail}:Props&{
  explorationId:string;uid:string;memory:CompanionMemory;messages:Saved[];scope:string;append:(turn:Turn,replyTo?:string)=>string;fail:(id:string)=>void;
}){
 const {preferences,record,refreshPreferences}=useVisitorPrivacy();
 const {navigate,zoomMap,markPosts,openDetail,setWorldView,article,quote,setQuote,showGuide,showReaderGuide,selection,entries,provinces,province}=useAtlas();
 const [text,setText]=useState('');
 const [actions,setActions]=useState<GuideAction[]>([]);
 const [queued,setQueued]=useState(0);
 const [pending,setPending]=useState(false);
 const [answered,setAnswered]=useState(0);
 const active=useRef<{id:string;controller:AbortController}|null>(null);
 const session=useRef('');
 const failedQuotes=useRef(new Map<string,string>());
 const input=useRef<HTMLInputElement>(null);
 const log=useRef<HTMLDivElement>(null);
 const local=entries.filter(e=>e.provinceCode===province);
 const current=provinces.find(p=>p.id===province);
 const locked=Boolean(selection&&(!article||article.restricted));
 const dividers=postDividers(messages,entries);
 const latest=messages.at(-1);
 const last=latest?.scope===scope?latest:undefined;
 const busy=pending||queued>0;
 const postId=article&&!article.restricted?article.metadata.slug:null;
 const revision=article?.postRevision;
 useEffect(()=>{
   if(!uid||!explorationId||!postId||!revision)return;
   const controller=new AbortController();
   function visit(engaged:boolean){
     void fetch('/api/guide/visit',{method:'POST',headers:{'Content-Type':'application/json'},
       signal:controller.signal,body:JSON.stringify({postId,revision,explorationId,engaged})}).catch(()=>{});
   }
   visit(false);
   let elapsed=0,previous=performance.now();
   const timer=setInterval(()=>{
     const now=performance.now(),delta=now-previous;
     previous=now;
     if(document.hidden||!document.hasFocus()||delta>1500||document.activeElement?.closest('input,textarea,[contenteditable=true]'))return;
     elapsed+=delta;
     if(elapsed>=15000){clearInterval(timer);visit(true);}
   },500);
   return ()=>{controller.abort();clearInterval(timer);};
 },[uid,postId,revision,explorationId]);
 const welcome=current?'到'+current.name+'啦！':'你好呀，我是俊达萌！';
 useEffect(()=>()=>cancel(active.current),[]);
 useEffect(()=>{if(quote&&showGuide)input.current?.focus();},[quote,showGuide]);
 useEffect(()=>{
   const list=log.current;
   if(list&&showGuide)list.scrollTop=list.scrollHeight;
 },[messages,queued,pending,showGuide,quote]);
 useEffect(()=>{
   if(!queued)return;
   const timer=setTimeout(()=>setQueued(n=>Math.max(0,n-1)),480);
   return ()=>clearTimeout(timer);
 },[queued]);

 function execute(action:GuideAction){
  const target=registeredGuideAction(action);
  if(!target)return;
  if(target.kind==='province')navigate(target.id);
  if(target.kind==='post')openDetail({kind:target.kind,id:target.id});
  if(target.kind==='page'&&target.id==='home')setWorldView(false);
  if(target.kind==='page'&&['zoom-in','zoom-out'].includes(target.id)){
    zoomMap(target.id==='zoom-in' ? .66 : 1.52);
  }
  if(target.kind==='page'&&target.id==='world')setWorldView(true);
  record('ai_action',target.kind+':'+target.id);
 }


 function receive(turn:Turn,targets:GuideAction[]=[],cue:Cue='smile',replyTo?:string){
   append(turn,replyTo);
   setActions(targets);
   onCue(cue);
   setQueued(matchMedia('(prefers-reduced-motion: reduce)').matches?0:bubbles(turn.content).length-1);
 }

 function proactive(hint:Hint){
   const entry=entries.find(e=>e.slug===hint.target);
   receive({role:'assistant',content:hint.text,local:true},entry?[{...postAction(entry),label:'去看'+entry.title}]:[],hint.cue);
 }

 function stop(){
   cancel(active.current);
   active.current=null;
   setPending(false);
   onCue('idle');
 }

 function offer(items:Entry[]){
   const choices=items.slice(0,3).map(postAction);
   receive({role:'assistant',local:true,content:choices.length?'想先看哪一篇？':'没找到这篇。换个关键词试试？'},choices,'point');
 }

 function localReply(content:string){
   const say=(content:string,link?:string)=>receive({role:'assistant',content,local:true,link});
   const key=normalize(content).replace(/^(带我去|去|打开|看看|搜索|找找)/,'');
   const region=provinces.find(p=>p.name===key||p.fullName===key);
   const entry=entries.find(e=>normalize(e.title)===key);
   if(region){navigate(region.id);say('到'+region.name+'啦，想看这里的贴文吗？');return;}
   if(entry){openDetail({kind:'post',id:entry.slug});return;}
   if(/^(放大地球|缩小地球|拉近一点|拉远一点)$/.test(key)){
     zoomMap(/放大|拉近/.test(key) ? .66 : 1.52);say('好啦，这个距离怎么样？');return;
   }
   if(/^(世界地图|全球视角|回到首页|首页)$/.test(key)){
     setWorldView(/世界|全球/.test(key));say('还想去哪里？');return;
   }
   const matches=key?entries.filter(e=>[e.title,e.city,...e.tags,...e.aliases].some(s=>s&&normalize(s).includes(key))):[];
   if(/^(搜索|找找)/.test(content)||(matches.length&&!article)){offer(matches);return;}
   if(!preferences?.enabled){say(preferences?.agentNotice||'暂时只能帮你找地点和贴文。');return;}
   say('请重新登录并确认最新协议后继续对话。','/mine/');
 }

 async function send(value=text,retry?:Saved){
   const content=value.trim();
   if(!content||busy||active.current||locked)return;
   const turn:Turn={role:'user',content};
   const yes=/^(好|好的|继续|可以|好呀|想听)[！。]?$/.test(content);
   const chosen=retry?undefined:actions.find(a=>a.label===content)??(yes&&actions.length===1?actions[0]:undefined);
   const quickFind=!uid&&/^(搜索|找找).+/.test(content);
   const browse=!uid&&/^(?:请|帮我|给我)*推荐(?:几篇|几个|些|一些|点)?(?:我可能感兴趣的)?(?:帖[子文]|贴[子文]|文章)?(?:吧|吗)?$/.test(normalize(content));
   const localList=!retry&&(browse||content==='看看本地贴文'||(yes&&current&&!article&&(!last||last.content.endsWith('这里的贴文吗？'))));
   turn.local=Boolean(chosen||quickFind||localList||!uid);
   const userId=retry?.id??append(turn);
   const focus=retry?(failedQuotes.current.get(userId)??''):quote;
   if(!retry)setText('');
   setActions([]);setAnswered(n=>n+1);
   if(/^(让我自己看看|先别打扰我|安静一会儿|让我静静|先别说话)[。！]?$/.test(content)){
     memory.pause(true);receive({role:'assistant',content:'好呀，我就在旁边。',local:true},[],'idle');return;
   }
   if(/^(可以说话了|继续陪我|陪我聊聊吧)[。！]?$/.test(content)){
     memory.pause(false);receive({role:'assistant',content:'我在呢，刚才看到什么啦？',local:true});return;
   }
   if(chosen){execute(chosen);return;}
   if(localList){offer(province&&local.length?local:entries.filter(e=>e.coordinates.length===2&&e.slug!==postId));return;}
   if(quickFind||!uid){localReply(content);return;}
   // Only send completed question/reply pairs from this article revision.
   const previous=retry?messages.slice(0,messages.indexOf(retry)):messages;
   const recentTurns=previous.filter(m=>m.scope===scope&&!m.local&&!m.failed);
   const next:Turn[]=recentTurns.flatMap((m,i)=>m.role==='assistant'&&recentTurns[i-1]?.role==='user'?[recentTurns[i-1],m]:[]);
   next.push(turn);
   const context=next.slice(-7).map(m=>({role:m.role,content:m.content.slice(0,1200)}));
   const controller=new AbortController();
   const id=crypto.randomUUID();
   active.current={id,controller};
   session.current||=crypto.randomUUID();
   function failed(){
     if(focus)failedQuotes.current.set(userId,focus);
     fail(userId);
     onCue('idle');
   }
   setPending(true);onCue('think');
   try{
     const response=await fetch('/api/guide/chat',{
       method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,
       body:JSON.stringify({id,session:session.current,messages:context,explorationId:explorationId||undefined,
         ...(article?{postId:article.metadata.slug,revision:article.postRevision,focus}:{}),
       }),
     });
     const result:Reply=await response.json();
     if(controller.signal.aborted)return;
     if(result.agentUnavailable||response.status===403)refreshPreferences();
     const body=prose(result.text??'');
     if(response.status>=500||response.status===408||unavailable.test(result.error??body)||(response.ok&&!body)){
       failed();
       return;
     }
     if(!response.ok){
       receive({role:'assistant',local:true,content:result.error||'我刚刚没听清，再试一次吧。'},[],'idle',retry?.id);
       if(!retry)setText(content);
       return;
     }
     failedQuotes.current.delete(userId);
     if(focus&&quote===focus)setQuote('');
     const choices=(result.choices??[]).filter(item=>registeredGuideAction(item));
     const cue=result.action?'point':content.includes('吐槽')&&!/安静|难过|遗憾|沉重/.test(body)?'laugh':'smile';
     const sources=result.sources?.filter(s=>isSlug(s.id));
     receive({role:'assistant',content:body,sources,local:Boolean(result.local||sources?.length||result.action||choices.length),suggestions:result.suggestions},choices,cue,retry?.id);
     if(result.highlight)markPosts(result.highlight.filter(isSlug));
     window.dispatchEvent(new Event('guide-balance'));
     if(result.action){
       if(result.action.kind==='post'&&sources?.length)markPosts([result.action.id],false);
       execute(result.action);
     }
   }catch{
     if(!controller.signal.aborted)failed();
   }finally{
     if(active.current?.controller===controller){active.current=null;setPending(false);}
   }
 }

 function suggestions(){
   if(actions.length)return actions.map(a=>a.label);
   if(last?.link||last?.failed)return [];
   if(quote)return ['解释一下这段','吐槽一下这段'];
   if(last?.role==='assistant'&&last.suggestions?.length)return last.suggestions;
   if(latest?.role==='assistant'&&latest.sources?.some(s=>s.id===postId)&&latest.suggestions?.includes('结束旅行'))return latest.suggestions;
   if(last?.role==='assistant'&&!last.local)return [];
   if(article)return ['讲讲这篇','吐槽一下'];
   if(current)return ['看看本地贴文','回到首页'];
   return last?['推荐几篇','打开世界地图']:['带我去四川','推荐几篇'];
 }

 return <section className="bubble-chat" aria-label="和俊达萌对话">
   {uid&&<Companion memory={memory} busy={busy||Boolean(text)} onHint={proactive} answered={answered}/>}
   <div className="bubble-log" role="log" aria-label="对话消息" ref={log}>
    {!messages.length&&!article&&!selection&&<div className="chat-bubble" data-role="assistant">{welcome}</div>}
    {messages.map((item,i)=>{
      const canRetry=item.role==='user'&&item.failed&&item.scope===scope&&Boolean(uid)&&!locked;
      const parts=item.role==='user'?[item.content]:bubbles(item.content);
      const post=dividers.get(item.id);
      const prev=messages[i-1];
      const newDay=!prev||date.format(prev.at)!==date.format(item.at);
      return <Fragment key={item.id}>
        {(newDay||item.at-prev.at>=300000)&&<time className="bubble-date" dateTime={new Date(item.at).toISOString()}>
          {newDay?date.format(item.at)+'  ':''}{time.format(item.at)}
        </time>}
        {post&&<div className="bubble-post">
          <span title={post.title}>《{post.title}》</span>
          <Link href={articleHref({kind:'post',id:post.slug})} prefetch={false}
            aria-label={'查看原帖：'+post.title}
            onNavigate={()=>{if(input.current?.closest('[data-sheet="true"]'))showReaderGuide(false);}}>
            查看原帖
          </Link>
        </div>}
        {parts.slice(0,parts.length-(item===latest?queued:0)).map((part,j)=>
         <div className="chat-bubble" key={j} data-role={item.role} data-failed={canRetry||undefined} title={date.format(item.at)+' '+time.format(item.at)}>
           {canRetry&&<button className="bubble-retry" type="button" title="重试发送" aria-label="重试发送"
             disabled={busy} onClick={()=>void send(item.content,item)}><RotateCw size={17} aria-hidden="true"/></button>}
           <span className="sr-only">{item.role==='user'?'你说':'俊达萌说'} </span>{part}
           {j===parts.length-1&&Array.isArray(item.sources)&&item.sources.filter(s=>s&&isSlug(s.id)&&typeof s.title==='string').map((s,k)=>
             <Link key={s.id} href={articleHref({kind:'post',id:s.id})} prefetch={false} title={s.title}
               aria-label={'查看原文：'+s.title}>{' 原文'+(k+1)}</Link>)}
           {item.link&&<Link href={item.link}>{'前往我的'}</Link>}
         </div>)}
      </Fragment>;
    })}
    {locked&&article&&<div className="chat-bubble">我只能陪读公开贴文。</div>}
    {busy&&<div className="bubble-typing" role="status" aria-label="俊达萌正在输入"><i/><i/><i/></div>}
   </div>
   <div className="bubble-compose">
    {quote&&<button type="button" className="bubble-quote" aria-label="移除选文" onClick={()=>setQuote('')}><span>「{quote}」</span><X size={14}/></button>}
    {!locked&&!busy&&!text&&suggestions().length>0&&<div className="bubble-suggestions" aria-label="回复建议">
      {suggestions().map((label,i)=><button key={i} type="button" onClick={()=>void send(label)}>{label}</button>)}
    </div>}
    <form onSubmit={e=>{e.preventDefault();void send();}}>
     <input ref={input} aria-label="发给俊达萌的消息" maxLength={1000} placeholder={article?'问问这篇贴文…':'和俊达萌聊聊…'} value={text}
       onChange={e=>setText(e.target.value)} readOnly={pending} disabled={locked}/>
     {pending?<button type="button" aria-label="停止回复" onClick={stop}><Square size={14} fill="currentColor"/></button>:
       <button type="submit" aria-label="发送消息" disabled={locked||busy||!text.trim()}><ArrowUp size={20}/></button>}
    </form>
   </div>
 </section>;
}
