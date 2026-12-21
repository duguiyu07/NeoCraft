"use client";

import {Fragment,useEffect,useMemo,useRef,useState} from 'react';
import {usePathname,useSearchParams} from 'next/navigation';
import {PostPicker,TripTools,type Reference} from './neo-tools';
import {HistoryNav,shouldRenew,readDraft,storeDraft,useCloud,type Cloud} from './neo-history';
import {BriefCard,refreshTrips,Itinerary,type Trip,type Run} from './trips';
import {createPortal} from 'react-dom';
import {useLayoutSession} from './layout-session';
import PaperDeck from './paper-deck';
import CraftFeature, {PhotoCredit, type Feature} from './craft-feature';
import {stories} from './craft-stories';
import GuideOrb from './guide-orb';
import Link from 'next/link';
import {Images,Paperclip,Plane,Route,CalendarDays,Wallet,NotebookTabs,ArrowUp,BookOpen,Compass,MessagesSquare,RotateCw,Square,X} from 'lucide-react';
import {registeredGuideAction,type GuideAction,type GuideMessage} from '@/lib/guide-actions';
import {articleHref,isSlug,type Entry} from '@/lib/content';
import {useAtlas} from './atlas-frame';
import {useVisitorPrivacy} from './visitor-privacy';
import {useMember} from './member-session';
import Companion,{CompanionMemory,type Hint} from './companion';

type Source={id:string;revision:number;title:string};
type Turn=GuideMessage & {temporaryTrip?:Trip;run?:Run;topics?:boolean;sources?:Source[];local?:boolean;link?:string;suggestions?:string[]};
type Saved=Turn & {at:number;scope:string;id:string;postTitle?:string;failed?:boolean};
type Transcript={items:Saved[];unread:number};
type Reply={temporaryTrip?:Trip;run?:Run;skipped?:string[];local?:boolean;highlight?:string[];sources?:Source[];suggestions?:string[];text?:string;action?:GuideAction;choices?:GuideAction[];error?:string;agentUnavailable?:boolean};
const topicIcons=[BookOpen,Compass,MessagesSquare];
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
const unavailable=/^((?:Neo|俊达萌)暂时无法回复，请稍后重试。?|暂时连不上，稍后再试试吧。?)$/;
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

export default function GuideChat(){
  const {preferences}=useVisitorPrivacy();
  const {user,checking}=useMember();
  if(checking||!preferences)return null;
  return <History key={(user?.id??'')+':'+(user?preferences.ai:'local')+':'+preferences.enabled} account={user?.id??''} enabled={preferences.ai&&preferences.enabled}/>;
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

function History({account,enabled}:{account:string;enabled:boolean}){
  const {article,selection,setQuote,showGuide}=useAtlas();
  const key='neocraft:chat:v1:'+(account||'guest');
  const [legacy,forget]=useState(()=>restore(account,key));
  const [history,save]=useState<Transcript>(()=>account?{items:[],unread:0}:legacy);
  const {neoFull}=useAtlas();
  const [generation,reset]=useState(0);
  const [memory]=useState(()=>new CompanionMemory());
  const [explorationId,setExploration]=useState(()=>account?(enabled?explorationKey(account):''):explorationKey('guest'));
  const uid=enabled?account:'';
  useEffect(()=>{
    if(!uid&&account){
      try{sessionStorage.removeItem('neocraft:explore:'+account);}catch{}
    }
  },[account,uid]);
  const cloud=useCloud(uid,(rows,older)=>{
    const incoming:Saved[]=rows.flatMap(row=>{
      const scope=row.answer?.postId?row.answer.postId+':saved':'cloud';
      const pair:Saved[]=[{role:'user',content:row.question,id:row.id,at:row.at,scope}];
      if(row.answer)pair.push({role:'assistant',id:row.id+'-reply',scope,at:row.at,
        content:row.answer.deletedRun?'该行程已删除。':prose(row.answer.text)+(row.answer.skipped?.length?'\n部分引用已不可用。':''),
        suggestions:row.answer.suggestions,sources:row.answer.sources,run:row.answer.run});
      return pair;
    });
    save(prev=>{
      const ids=new Set(incoming.map(m=>m.id));
      const prior=prev.items.filter(m=>!ids.has(m.id));
      const items=older?[...incoming,...prior]:[...prior,...incoming].sort((a,b)=>a.at-b.at);
      return JSON.stringify(items)===JSON.stringify(prev.items)?prev:{items,unread:prev.unread};
    });
  },()=>{
    save({items:[],unread:0});reset(v=>v+1);setQuote('');
    if(uid){try{sessionStorage.removeItem('neocraft:explore:'+uid);}catch{}setExploration(explorationKey(uid));}
  });
  const trip=cloud.current.skill==='trip';
  const scope=trip?'cloud':selection?selection.id+':'+(article?.postRevision??'loading'):'globe';
  const scene=[generation,uid,cloud.current.id].join(':');
  if(showGuide&&history.unread)save({...history,unread:0});
  useEffect(()=>{
    if(account)return;
    try{sessionStorage.setItem(key,JSON.stringify(history));}catch{}
  },[account,key,history]);
  useEffect(()=>{
    const clear=()=>{
      try{storage(account).removeItem(key);}catch{}
      forget({items:[],unread:0});
      if(!account)save({items:[],unread:0});
    };
    window.addEventListener('guide-clear',clear);
    const remove=(e:Event)=>save(prev=>({...prev,items:prev.items.map(m=>m.run?.id===(e as CustomEvent).detail?{...m,run:undefined,suggestions:[],content:'该行程已删除。'}:m)}));
    window.addEventListener('neo-removed',remove);
    return ()=>{window.removeEventListener('guide-clear',clear);window.removeEventListener('neo-removed',remove);};
  },[key,account]);
  function append(turn:Turn,replyTo?:string){
    const item={...turn,scope,at:Date.now(),id:replyTo?replyTo+'-reply':crypto.randomUUID(),
      ...(!trip&&article&&!article.restricted?{postTitle:article.metadata.title}:{})};
    save(prev=>{
      const items=[...prev.items];
      const index=replyTo?items.findIndex(m=>m.id===replyTo):-1;
      if(index>=0){
        items[index]={...items[index],failed:false};
        items.splice(index+1,0,item);
      }else items.push(item);
      return {items:uid?items:recent(items),unread:Math.min(100,prev.unread+(turn.role==='assistant'?count(turn):0))};
    });
    return item.id;
  }
  function fail(id:string){
    save(prev=>({...prev,items:prev.items.map(m=>m.id===id?{...m,failed:true}:m)}));
  }
  return <>
    <GuideOrb unread={history.unread}/>
    {uid&&<HistoryNav cloud={cloud} full={neoFull} legacy={legacy.items.length?()=>{cloud.start();save(legacy);}:undefined}/>}
    <ChatSession cloud={cloud} explorationId={explorationId} key={scene} uid={uid} memory={memory} messages={history.items} scope={scope} append={append} fail={fail}/>
  </>;
}

function ChatSession({cloud,explorationId,uid,memory,messages,scope,append,fail}:{
  cloud:Cloud;explorationId:string;uid:string;memory:CompanionMemory;messages:Saved[];scope:string;append:(turn:Turn,replyTo?:string)=>string;fail:(id:string)=>void;
}){
 const {preferences,record,refreshPreferences,acceptGuest}=useVisitorPrivacy();
 const {user}=useMember();
 const guest=!user;
 const consent=useRef<HTMLDialogElement>(null);
 const [consentError,setConsentError]=useState('');
 const [consenting,setConsenting]=useState(false);
 const resumeAfterConsent=useRef<()=>void>(()=>{});
 const {navigate,zoomMap,markPosts,openDetail,setWorldView,article,quote,setQuote,showGuide,showReaderGuide,selection,entries,provinces,province}=useAtlas();
 const {neoFull}=useAtlas();
 const publicRefs=useMemo(()=>guest?entries.map(e=>({id:e.slug,title:e.title})):undefined,[guest,entries]);
 const conversationId=cloud.current.id;
 const [draft]=useState(()=>readDraft(uid,conversationId));
 const [text,setText]=useState(draft.text);
 const [refs,select]=useState<Reference[]>(draft.refs);
 const [localOptions,configure]=useState(draft.options);
 const [picker,pick]=useState(false);
 const [dirty,change]=useState(draft.dirty??!cloud.current.title);
 useEffect(()=>{storeDraft(uid,conversationId,{text,refs,options:localOptions,dirty});},[uid,conversationId,text,refs,localOptions,dirty]);
 const path=usePathname();
 const desktop=useLayoutSession();
 const {expanded,craftSlot}=useAtlas();
 const home=path==='/'&&!selection&&!expanded;
 const [slug,selectStory]=useState(()=>{
   try{return sessionStorage.getItem('nc19-story');}catch{return null;}
 });
 const [talk,setTalk]=useState(Boolean(cloud.current.title||draft.refs.length||messages.length));
 const features:Feature[]=home?stories.flatMap(story=>{
   const entry=entries.find(item=>item.slug===story.slug);
   return entry?[{...story,entry}]:[];
 }):[];
 const index=Math.max(0,features.findIndex(item=>item.slug===slug));
 const story=features[index];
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
 const latest=messages.at(-1);
 const last=latest;
 const busy=pending||cloud.pending||queued>0;

 const queryRun=useSearchParams().get('run');
 const resume=guest?null:queryRun;
 const resumeRef=useRef(cloud.resumeTrip);
 useEffect(()=>{resumeRef.current=cloud.resumeTrip;},[cloud.resumeTrip]);
 useEffect(()=>{
   if(!uid||!resume)return;
   const controller=new AbortController();
   void resumeRef.current(resume,controller.signal);
   return ()=>controller.abort();
 },[uid,resume]);
 const [resumeState,setResume]=useState({query:resume,id:resume});
 if(resumeState.query!==resume)setResume({query:resume,id:resume});
 const previousRun=messages.findLast(m=>m.run)?.run;
 const options=dirty?localOptions:previousRun?.options??localOptions;
 const continuing=previousRun&&previousRun.status!=='cancelled'?previousRun.id:null;
 const runId=resumeState.id||continuing;
 const planningMode=cloud.current.skill==='trip'||!!runId;
 const preview=Boolean(desktop&&story&&!talk&&!neoFull&&!planningMode&&!picker);
 const paged=!selection&&!planningMode&&!expanded;
 // Anchor each card to its question so prepending cloud history keeps the same turn in view.
 const starts=paged?messages.flatMap((m,i)=>i===0||m.role==='user'?[i]:[]):[];
 const [page,setPage]=useState<{first:string;latest?:string}>();
 const selected=page&&page.latest===latest?.id?starts.findIndex(i=>messages[i].id===page.first):-1;
 const position=selected<0?Math.max(0,starts.length-1):selected;
 const readingBack=position<starts.length-1;
 const offset=starts[position]??0;
 const visible=paged?messages.slice(offset,starts[position+1]):messages;
 const photo=paged&&visible[0]?.local?stories.find(s=>s.question===visible[0].content):undefined;
 const dividers=planningMode?null:postDividers(messages,entries);
 useEffect(()=>{
   const reopen=async()=>{
     if(!uid||!cloud.current.title)return;
     const at=Math.max(cloud.current.updatedAt,latest?.at??0,cloud.list.find(c=>c.id===cloud.current.id)?.updatedAt??0);
     if(shouldRenew(at,Date.now(),planningMode,Boolean(busy||text||quote||refs.length||latest?.failed))&&
        await cloud.stillIdle()&&!input.current?.value&&!readDraft(uid,conversationId).refs.length)cloud.start();
     else void cloud.load();
   };
   window.addEventListener('neo-reopen',reopen);
   return ()=>window.removeEventListener('neo-reopen',reopen);
 },[cloud,uid,planningMode,busy,text,quote,refs,latest,conversationId]);
 const [idle,setIdle]=useState('');
 useEffect(()=>{
   if(!latest||!showGuide)return;
   const timer=setTimeout(()=>setIdle(latest.id),Math.max(0,latest.at+900000-Date.now()));
   return ()=>clearTimeout(timer);
 },[latest,showGuide]);
 const topics=!quote&&!planningMode&&!last?.failed&&(last?.topics||(!article&&!latest)||idle===latest?.id);
 const postId=article&&!article.restricted?article.metadata.slug:null;
 const revision=article?.postRevision;
 useEffect(()=>{
   if(!preferences?.ai||!preferences.enabled||!explorationId||!postId||!revision)return;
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
 },[preferences?.ai,preferences?.enabled,postId,revision,explorationId]);
 const welcome=current?'到'+current.name+'啦！':'你好呀，我是Neo！';
 useEffect(()=>()=>cancel(active.current),[]);
 useEffect(()=>{if(quote&&showGuide)input.current?.focus();},[quote,showGuide]);
 useEffect(()=>{
   const list=log.current;
   if(list&&showGuide)list.scrollTop=paged?0:list.scrollHeight;
 },[latest?.id,queued,pending,showGuide,quote,preview,position,paged]);
 useEffect(()=>{
   if(!queued)return;
   const timer=setTimeout(()=>setQueued(n=>Math.max(0,n-1)),480);
   return ()=>clearTimeout(timer);
 },[queued]);

 // Keep native links for new tabs. In-tab navigation shares the map's history and focus handling.
 function openSource(id:string){
   return (event:{preventDefault:()=>void})=>{
     event.preventDefault();
     openDetail({kind:'post',id});
   };
 }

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


 function receive(turn:Turn,targets:GuideAction[]=[],replyTo?:string){
   append(turn,replyTo);
   setActions(targets);
   setQueued(matchMedia('(prefers-reduced-motion: reduce)').matches?0:bubbles(turn.content).length-1);
 }

 function proactive(hint:Hint){
   setTalk(true);
   const entry=entries.find(e=>e.slug===hint.target);
   receive({role:'assistant',content:hint.text,local:true},entry?[{...postAction(entry),label:'去看'+entry.title}]:[]);
 }

 function stop(){
   cancel(active.current);
   active.current=null;
   cloud.busy(false);setPending(false);
 }

 function offer(items:Entry[]){
   const choices=items.slice(0,3).map(postAction);
   receive({role:'assistant',local:true,content:choices.length?'想先看哪一篇？':'没找到这篇。换个关键词试试？'},choices);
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

 async function send(value=text,retry?:Saved,agreed=false){
   const content=value.trim()||(planningMode&&dirty&&Object.values(options).some(Boolean)?'按这些条件规划旅行':'');
   if(!content||busy||active.current||locked)return;
   if(home)setTalk(true);
   if((uid||guest)&&!planningMode&&['旅游规划','实地旅行'].includes(content)){cloud.start(true);return;}
   const turn:Turn={role:'user',content};
   const yes=/^(好|好的|继续|可以|好呀|想听)[！。]?$/.test(content);
   const chosen=retry?undefined:actions.find(a=>a.label===content)??(yes&&actions.length===1?actions[0]:undefined);
   const quickFind=!uid&&/^(搜索|找找).+/.test(content);
   const browse=!uid&&/^(?:请|帮我|给我)*推荐(?:几篇|几个|些|一些|点)?(?:我可能感兴趣的)?(?:帖[子文]|贴[子文]|文章)?(?:吧|吗)?$/.test(normalize(content));
   const localList=!retry&&(browse||content==='看看本地贴文'||(yes&&current&&!article&&(!last||last.content.endsWith('这里的贴文吗？'))));
   if(guest&&preferences?.enabled&&!preferences.ai&&!agreed&&!chosen&&!quickFind&&!localList){
     resumeAfterConsent.current=()=>void send(value,retry,true);
     setConsentError('');
     consent.current?.showModal();
     return;
   }
   turn.local=Boolean(chosen||quickFind||localList||!preferences?.enabled);
   const userId=retry?.id??append(turn);
   const focus=retry?(failedQuotes.current.get(userId)??''):quote;
   if(!retry)setText('');
   setActions([]);setAnswered(n=>n+1);
   if(/^(让我自己看看|先别打扰我|安静一会儿|让我静静|先别说话)[。！]?$/.test(content)){
     memory.pause(true);receive({role:'assistant',content:'好呀，我就在旁边。',local:true},[]);return;
   }
   if(/^(可以说话了|继续陪我|陪我聊聊吧)[。！]?$/.test(content)){
     memory.pause(false);receive({role:'assistant',content:'我在呢，刚才看到什么啦？',local:true});return;
   }
   if(/(换|给|来|提供|推荐|聊点|说点).{0,6}(新话题|个话题|别的|其他话题)/.test(content)){
     setResume({query:resume,id:null});
     receive({role:'assistant',content:'换个方向吧，想从哪里开始？',topics:true,local:true});return;
   }
   if(content==='结束规划'&&last?.run?.status==='draft'){
     setResume({query:resume,id:null});
     receive({role:'assistant',content:guest?'草案仅保留在当前会话中。':'草案已留在「我的 Neo」，稍后可以继续。',local:true});return;
   }
   if(chosen){execute(chosen);return;}
   if(localList){offer(province&&local.length?local:entries.filter(e=>e.coordinates.length===2&&e.slug!==postId));return;}
   if(quickFind||(!uid&&(!guest||!preferences?.enabled))){localReply(content);return;}
   const history=guest?messages.filter(m=>m.scope===scope&&!m.failed&&!m.local&&m.id!==retry?.id)
     .slice(-12).map(m=>({role:m.role,content:m.content.slice(0,3500)})):[];
   const context=[...history,{role:'user',content}];
   const controller=new AbortController();
   const id=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(userId)?userId:crypto.randomUUID();
   active.current={id,controller};
   session.current||=guest?explorationId:crypto.randomUUID();
   function failed(){
     if(focus)failedQuotes.current.set(userId,focus);
     fail(userId);
   }
   cloud.busy(true);setPending(true);
   try{
     if(uid)await cloud.prepare(controller.signal);
     const response=await fetch('/api/guide/chat',{
       method:'POST',headers:{'Content-Type':'application/json',...(guest?{'X-Neo-Mode':'guest'}:{})},signal:controller.signal,
       body:JSON.stringify({id,session:session.current,messages:context,
         conversationId:uid?cloud.current.id:undefined,references:refs.map(x=>x.id),skill:planningMode?'trip':undefined,
         options:planningMode&&dirty?options:undefined,runId:runId||undefined,
         runVersion:runId===previousRun?.id?previousRun.updatedAt:undefined,explorationId:explorationId||undefined,
         ...(!planningMode&&article?{postId:article.metadata.slug,revision:article.postRevision,focus}:{}),
       }),
     });
     const result:Reply=await response.json();
     if(controller.signal.aborted)return;
     if(result.agentUnavailable||response.status===403||response.status===401)refreshPreferences();
     if(guest&&response.status===429){
       receive({role:'assistant',local:true,content:result.error||'今日访客额度不足，北京时间零点恢复。',link:'/mine/'},[],retry?.id);
       return;
     }
     const body=prose(result.text??'');
     if(response.status>=500||response.status===408||unavailable.test(result.error??body)||(response.ok&&!body)){
       failed();
       return;
     }
     if(!response.ok){
       receive({role:'assistant',local:true,content:result.error||'我刚刚没听清，再试一次吧。'},[],retry?.id);
       if(!retry)setText(content);
       return;
     }
     failedQuotes.current.delete(userId);
     if(focus&&quote===focus)setQuote('');
     if(uid)cloud.accepted(content);
     if(uid)select([]);
     change(false);configure({});
     if(result.run){
       setResume({query:resume,id:null});
       refreshTrips();
       if(resume)window.history.replaceState(null,'','/guide/');
     }
     const choices=(result.choices??[]).filter(item=>registeredGuideAction(item));
     const sources=result.sources?.filter(s=>isSlug(s.id));
     receive({role:'assistant',content:body,sources,run:result.run,temporaryTrip:result.temporaryTrip,local:Boolean(result.local||sources?.length||result.action||choices.length),suggestions:result.suggestions},choices,userId);
     if(result.highlight)markPosts(result.highlight.filter(isSlug));
     window.dispatchEvent(new Event('guide-balance'));
     if(result.action){
       if(result.action.kind==='post'&&sources?.length)markPosts([result.action.id],false);
       execute(result.action);
     }
   }catch{
     if(!controller.signal.aborted)failed();
   }finally{
     if(active.current?.controller===controller){active.current=null;cloud.busy(false);setPending(false);}
   }
 }

 function suggestions(){
   if(resumeState.id)return ['继续规划','重新核实'];
   if(topics)return neoFull?[]:['推荐贴文','旅游规划','随便聊聊'];
   if(actions.length)return actions.map(a=>a.label);
   if(last?.link||last?.failed)return [];
   if(quote)return ['解释一下这段','吐槽一下这段'];
   if(last?.role==='assistant'&&last.suggestions?.length){
     if(planningMode&&dirty&&last.suggestions.includes('生成旅行简报'))return [];
     return last.suggestions;
   }
   if(latest?.role==='assistant'&&latest.sources?.some(s=>s.id===postId)&&latest.suggestions?.includes('结束旅行'))return latest.suggestions;
   if(planningMode)return [];
   if(last?.run||last?.role==='assistant'&&!last.local)return [];
   if(article)return ['讲讲这篇','吐槽一下'];
   if(current)return ['看看本地贴文','回到首页'];
   return last?['推荐几篇','打开世界地图']:['带我去四川','推荐几篇'];
 }

 const replies=!readingBack&&!locked&&!busy&&!text&&suggestions().length>0&&<div className="bubble-suggestions" data-topics={!!topics} aria-label="回复建议">
      {suggestions().map((label,i)=>{
        const Icon=topics?topicIcons[i]:null;
        return <button key={label} type="button" onClick={()=>void send(label)}>
          {Icon&&<Icon aria-hidden="true" strokeWidth={1.7}/>}{label}
        </button>;
      })}
    </div>;

 function openChat(){
   setTalk(true);
   showReaderGuide(true);
   if(desktop)requestAnimationFrame(()=>input.current?.focus({preventScroll:true}));
 }
 function askStory(){
   if(!story||busy||locked||active.current)return;
   openChat();
   append({role:'user',content:story.question,local:true});
   setAnswered(n=>n+1);
   receive({role:'assistant',content:story.answer,local:true},[postAction(story.entry)]);
 }
 function move(offset:number){
   const next=features[(index+offset+features.length)%features.length].slug;
   selectStory(next);
   try{sessionStorage.setItem('nc19-story',next);}catch{/* The current view still works. */}
 }
 const feature=story&&<CraftFeature story={story} position={index} total={features.length}
    move={move} inline={!desktop} busy={busy} ask={askStory} open={openChat} plan={uid||guest?()=>cloud.start(true):undefined}/>;
 const conversation=(
   <div className="bubble-log" role="log" aria-label="对话消息" ref={log}>
    {photo&&<div className="neo-photo">
      <div role="img" aria-label={photo.alt} style={{backgroundImage:'url('+photo.src+')'}}/>
      <PhotoCredit story={photo}/>
    </div>}
    {!offset&&cloud.cursor&&<button className="neo-more" onClick={()=>void cloud.load(cloud.cursor)}>加载更早的消息</button>}
    {!messages.length&&(!article||neoFull||planningMode)&&<div className="neo-welcome">
      <strong>{planningMode?'想去哪？一起规划旅程':neoFull?'你好，我是 Neo':welcome}</strong>
      {planningMode&&<div className="neo-preview"><span><Route/>路线概览</span><span><CalendarDays/>每日行程</span><span><Wallet/>费用参考</span></div>}
    </div>}
    {visible.map((item,index)=>{
      const i=offset+index;
      const canRetry=item.role==='user'&&item.failed&&item.scope===scope&&Boolean(uid||guest)&&!locked;
      const parts=item.role==='user'?[item.content]:bubbles(item.content);
      const post=dividers?.get(item.id);
      const prev=messages[i-1];
      const isBrief=(m:Saved)=>m.run?.id===item.run?.id&&['done','draft'].includes(m.run?.status??'');
      const currentCard=item.run&&isBrief(item)&&(guest||!messages.slice(0,i).some(isBrief))?item.run:null;
      const newDay=!prev||date.format(prev.at)!==date.format(item.at);
      return <Fragment key={item.id}>
        {!paged&&(newDay||item.at-prev.at>=300000)&&<time className="bubble-date" dateTime={new Date(item.at).toISOString()}>
          {newDay?date.format(item.at)+'  ':''}{time.format(item.at)}
        </time>}
        {post&&<div className="bubble-post">
          <span title={post.title}>《{post.title}》</span>
          <Link href={articleHref({kind:'post',id:post.slug})} prefetch={false}
            aria-label={'查看原帖：'+post.title}
            onNavigate={openSource(post.slug)}>
            查看原帖
          </Link>
        </div>}
        {parts.slice(0,parts.length-(item===latest?queued:0)).map((part,j)=>
         <div className="chat-bubble" key={j} data-role={item.role} data-failed={canRetry||undefined} title={date.format(item.at)+' '+time.format(item.at)}>
           {canRetry&&<button className="bubble-retry" type="button" title="重试发送" aria-label="重试发送"
             disabled={busy} onClick={()=>void send(item.content,item)}><RotateCw size={17} aria-hidden="true"/></button>}
           <span className="sr-only">{item.role==='user'?'你说':'Neo说'} </span>{part}
           {j===parts.length-1&&Array.isArray(item.sources)&&item.sources.filter(s=>s&&isSlug(s.id)&&typeof s.title==='string').map((s,k)=>
             <Link key={s.id} href={articleHref({kind:'post',id:s.id})} prefetch={false} title={s.title} onNavigate={openSource(s.id)}
               aria-label={'查看原文：'+s.title}>{' 原文'+(k+1)}</Link>)}

           {item.link&&<Link href={item.link}>{guest?'登录 / 注册':'前往我的'}</Link>}
         </div>)}
        {currentCard&&(guest?item.temporaryTrip&&<article className="neo-brief"><h2>{currentCard.summary}</h2>
          <Itinerary trip={item.temporaryTrip}/></article>:<BriefCard run={currentCard}/>)}
      </Fragment>;
    })}
    {cloud.error&&<div role="alert">{cloud.error}</div>}
    {locked&&article&&<div className="chat-bubble">我只能陪读公开贴文。</div>}
    {busy&&!readingBack&&<div className="bubble-typing" role="status" aria-label="Neo正在输入"><i/><i/><i/></div>}
    {topics&&replies}
   </div>
 );
 return <>
  {preview?feature:desktop===false&&craftSlot&&feature&&!planningMode?createPortal(feature,craftSlot):null}
  {story&&desktop&&!neoFull&&!planningMode&&talk&&<button className="craft-return" title="今日一艺" aria-label="今日一艺" onClick={()=>{
    setTalk(false);
    requestAnimationFrame(()=>document.querySelector<HTMLElement>('.craft-question')?.focus({preventScroll:true}));
  }} disabled={busy}><Images size={19}/></button>}
 <section className="bubble-chat" aria-label="和Neo对话">
   {uid&&!neoFull&&!planningMode&&<Companion memory={memory} busy={busy||Boolean(text)} onHint={proactive} answered={answered}/>}

   {!preview&&(paged?<PaperDeck label="轮对话" position={position} total={starts.length}
     move={delta=>setPage({first:messages[starts[position+delta]].id,latest:latest?.id})}>
     {conversation}
   </PaperDeck>:conversation)}
   <div className="bubble-compose">
    {quote&&<button type="button" className="bubble-quote" aria-label="移除选文" onClick={()=>setQuote('')}><span>「{quote}」</span><X size={14}/></button>}
    {!preview&&!topics&&replies}
    {!!refs.length&&<div className="neo-chips">{refs.map(r=><button key={r.id} disabled={busy} title={'移除 '+r.title} onClick={()=>select(refs.filter(item=>item.id!==r.id))}>{r.title}<X size={13}/></button>)}</div>}
    <div className="neo-input">
    {(uid||guest)&&<button className="neo-attach" aria-label="贴文引用" title="贴文引用" disabled={busy} onClick={()=>{setTalk(true);pick(true);}}><Paperclip size={18}/></button>}
    {(uid||guest)&&!preview&&!planningMode&&(!topics||neoFull)&&<button className="neo-plan-start" title="旅游规划" aria-label="旅游规划" disabled={busy} onClick={()=>cloud.start(true)}><Plane size={18}/></button>}
    <form onSubmit={e=>{e.preventDefault();void send();}}>
     <input ref={input} aria-label="发给Neo的消息" maxLength={1000} placeholder={planningMode?'输入旅行偏好，或补充行程需求…':article?'问问这篇贴文…':'和Neo聊聊…'} value={text}
       onChange={e=>setText(e.target.value)} readOnly={pending} disabled={locked}/>
     {pending?<button type="button" aria-label="停止回复" onClick={stop}><Square size={14} fill="currentColor"/></button>:
       <button type="submit" aria-label="发送消息" disabled={locked||busy||(!text.trim()&&!(planningMode&&dirty&&Object.values(options).some(Boolean)))}><ArrowUp size={20}/></button>}
    </form></div>
    {(uid||guest)&&planningMode&&<TripTools value={options} apply={v=>{configure(v);change(true);}} disabled={busy} exit={()=>{
      const parent=cloud.list.find(c=>c.id===cloud.current.parentId);
      if(resume)window.history.replaceState(null,'','/guide/');
      if(parent)cloud.open(parent);else cloud.start();
    }}/>}
    {planningMode&&(uid||guest)&&!messages.length&&<button className="neo-import" onClick={()=>{setTalk(true);pick(true);}}><NotebookTabs size={20}/>导入贴文</button>}
    {guest&&<dialog className="neo-panel" ref={consent} aria-label="访客 AI 服务">
      <section><header><strong>和 Neo 聊聊</strong><button aria-label="关闭" onClick={()=>consent.current?.close()}><X size={20}/></button></header>
        <p>Neo 会把近期对话、选文和相关公开贴文交给{preferences?.provider}处理。请勿发送敏感信息。</p>
        <p>访客对话和行程仅在本次会话中使用。我们通过匿名 Cookie 计算每日用量。<a href="/agreement/#privacy" target="_blank" rel="noreferrer">查看协议和隐私政策</a></p>
        {consentError&&<p role="alert">{consentError}</p>}
        <footer><button onClick={()=>consent.current?.close()}>继续浏览</button>
          <button className="neo-primary" disabled={consenting} onClick={async()=>{
            setConsenting(true);
            try{await acceptGuest();if(consent.current?.open){consent.current.close();resumeAfterConsent.current();}}
            catch{setConsentError('请允许本站 Cookie 并重试。');refreshPreferences();}
            finally{setConsenting(false);}
          }}>同意并发送</button></footer>
      </section>
    </dialog>}
    {picker&&<PostPicker catalog={publicRefs} value={refs} apply={select} close={()=>pick(false)}/>}
   </div>
 </section>
 </>;
}
