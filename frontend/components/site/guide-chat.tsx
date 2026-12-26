"use client";

import {useEffect,useEffectEvent,useMemo,useRef,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {PostPicker,type Reference} from './neo-tools';
import {HistoryNav,readDraft,storeDraft,useCloud,type Cloud} from './neo-history';
import {refreshTrips,showTrips,type Run} from './trips';
import {
  appendMessage,bubbles,mergeExchanges,parseTranscript,prose,removeTrip,unavailable,
  type Saved,type Source,type Transcript,type Turn,
} from './neo-transcript';
import CraftFeature, {type Feature} from './craft-feature';
import {stories} from './craft-stories';
import GuideOrb from './guide-orb';
import {GuideMessages} from './guide-messages';
import {Paperclip,Plane,ArrowUp,BookOpen,Compass,MessagesSquare,Square,SquarePen,X} from 'lucide-react';
import {registeredGuideAction,type GuideAction} from '@/lib/guide-actions';
import {isSlug,type Entry} from '@/lib/content';
import {useAtlas} from './atlas-frame';
import {useVisitorPrivacy} from './visitor-privacy';
import {useMember} from './member-session';
import Companion,{CompanionMemory,type Hint} from './companion';

type Reply={offerTrip?:boolean;run?:Run;skipped?:string[];local?:boolean;highlight?:string[];sources?:Source[];suggestions?:string[];text?:string;action?:GuideAction;choices?:GuideAction[];error?:string;agentUnavailable?:boolean};
const topicIcons=[BookOpen,Compass,MessagesSquare];
const postAction=(item:Entry):GuideAction=>({kind:'post',id:item.slug,label:item.title});
const normalize=(s:string)=>s.replace(/[《》「」，。！？\s]/g,'').toLowerCase();

function cancel(call:{id:string;controller:AbortController}|null){
  if(!call)return;
  call.controller.abort();
  void fetch('/api/guide/chat/'+call.id,{method:'DELETE',keepalive:true}).catch(()=>{});
}

function restore(account:string,key:string):Transcript{
  try{return parseTranscript(account ? localStorage.getItem(key) : null);}
  catch{return {items:[],unread:0};}
}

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
  const {article,selection,setQuote,showGuide,neoFull}=useAtlas();
  const key='neocraft:chat:v1:'+(account||'guest');
  const [legacy,forget]=useState(()=>restore(account,key));
  const [history,save]=useState<Transcript>(()=>account?{items:[],unread:0}:legacy);
  const [generation,reset]=useState(0);
  const [memory]=useState(()=>new CompanionMemory());
  const [explorationId,setExploration]=useState(()=>account&&enabled?explorationKey(account):'');
  const uid=enabled?account:'';
  useEffect(()=>{
    if(!uid&&account){
      try{sessionStorage.removeItem('neocraft:explore:'+account);}catch{}
    }
  },[account,uid]);
  const cloud=useCloud(uid,(rows,older)=>{
    save(prev=>mergeExchanges(prev,rows,older));
  },()=>{
    save({items:[],unread:0});reset(v=>v+1);setQuote('');
    if(uid){try{sessionStorage.removeItem('neocraft:explore:'+uid);}catch{}setExploration(explorationKey(uid));}
  });
  const run=useSearchParams().get('run');
  const onVisibility=useEffectEvent(()=>{
    if(!showGuide||run){cloud.cancelOpening();return;}
    if(!cloud.sending)void cloud.reopen(history.items.at(-1)?.at??0);
  });
  useEffect(()=>{onVisibility();},[showGuide]);
  const restoreBrief=useEffectEvent((id:string,signal:AbortSignal)=>cloud.resumeTrip(id,signal));
  useEffect(()=>{
    if(!uid||!run)return;
    const controller=new AbortController();
    void restoreBrief(run,controller.signal);
    return ()=>controller.abort();
  },[uid,run]);
  const scope=selection?selection.id+':'+(article?.postRevision??'loading'):'globe';
  const scene=[generation,uid,cloud.current.id].join(':');
  if(showGuide&&history.unread)save({...history,unread:0});
  useEffect(()=>{
    const clear=()=>{
      try{if(account)localStorage.removeItem(key);}catch{}
      forget({items:[],unread:0});
      if(!account)save({items:[],unread:0});
    };
    window.addEventListener('guide-clear',clear);
    const remove=(e:Event)=>save(prev=>removeTrip(prev,(e as CustomEvent<string>).detail));
    window.addEventListener('neo-removed',remove);
    return ()=>{window.removeEventListener('guide-clear',clear);window.removeEventListener('neo-removed',remove);};
  },[key,account]);
  function append(turn:Turn,replyTo?:string){
    const item={...turn,scope,at:Date.now(),id:replyTo?replyTo+'-reply':crypto.randomUUID(),
      ...(article&&!article.restricted?{postTitle:article.metadata.title}:{})};
    save(prev=>appendMessage(prev,item,Boolean(uid),replyTo));
    return item.id;
  }
  function fail(id:string){
    save(prev=>({...prev,items:prev.items.map(m=>m.id===id?{...m,failed:true}:m)}));
  }
  return <>
    <GuideOrb unread={history.unread}/>
    {uid&&<HistoryNav cloud={cloud} full={neoFull} legacy={legacy.items.length?()=>{cloud.start();save(legacy);}:undefined}/>}
    {!uid&&<div className="neo-nav"><button type="button" aria-label="开始新对话" title="开始新对话" disabled={cloud.sending} onClick={()=>cloud.start()}><SquarePen size={18}/></button></div>}
    <ChatSession cloud={cloud} explorationId={explorationId} key={scene} uid={uid} memory={memory} messages={history.items} scope={scope} append={append} fail={fail}/>
  </>;
}

function ChatSession({cloud,explorationId,uid,memory,messages,scope,append,fail}:{
  cloud:Cloud;explorationId:string;uid:string;memory:CompanionMemory;messages:Saved[];scope:string;append:(turn:Turn,replyTo?:string)=>string;fail:(id:string)=>void;
}){
 const {preferences,record,refreshPreferences}=useVisitorPrivacy();
 const {user}=useMember();
 const guest=!user;
 const {navigate,zoomMap,markPosts,openDetail,setWorldView,article,quote,setQuote,showGuide,showReaderGuide,selection,entries,provinces,province}=useAtlas();
 const {neoFull}=useAtlas();
 const publicRefs=useMemo(()=>guest?entries.map(e=>({id:e.slug,title:e.title})):undefined,[guest,entries]);
 const conversationId=cloud.current.id;
 const [draft]=useState(()=>readDraft(uid,conversationId));
 const [text,setText]=useState(draft.text);
 const [refs,select]=useState<Reference[]>(draft.refs);
 const [planningMode,setPlanning]=useState(false);
 const [fading,fade]=useState(false);
 const [dismissed,dismiss]=useState('');
 const [picker,pick]=useState(false);
 useEffect(()=>{storeDraft(uid,conversationId,{text,refs});},[uid,conversationId,text,refs]);
 const [slug,selectStory]=useState(()=>{
   try{return uid?sessionStorage.getItem('nc19-story'):null;}catch{return null;}
 });
 const features:Feature[]=stories.flatMap(story=>{
   const entry=entries.find(item=>item.slug===story.slug);
   return entry?[{...story,entry}]:[];
 });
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
 const busy=pending||cloud.pending||queued>0;

 const resume=cloud.linkedBrief;
 const previousRun=messages.findLast(m=>m.run&&(!resume||m.run.id===resume))?.run;
 const linked=previousRun?.status==='cancelled'?null:previousRun?.id;
 const preview=Boolean(story&&!messages.length&&!cloud.current.title&&!cloud.checking&&!cloud.error&&!cloud.pending&&!resume);
 const invitation=!!latest?.offerTrip&&!planningMode&&dismissed!==latest.id;
 function beginTurn(){
   cloud.cancelOpening();
   if(preview&&!matchMedia('(prefers-reduced-motion: reduce)').matches)fade(true);
 }
 useEffect(()=>{
   if(!fading)return;
   const timer=setTimeout(()=>fade(false),2000);
   return ()=>clearTimeout(timer);
 },[fading]);
 const [idle,setIdle]=useState('');
 useEffect(()=>{
   if(!latest||!showGuide)return;
   const timer=setTimeout(()=>setIdle(latest.id),Math.max(0,latest.at+900000-Date.now()));
   return ()=>clearTimeout(timer);
 },[latest,showGuide]);
 const topics=!!latest&&!invitation&&!quote&&!planningMode&&!latest.failed&&(latest.topics||idle===latest.id);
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
 useEffect(()=>()=>cancel(active.current),[]);
 useEffect(()=>{if(quote&&showGuide)input.current?.focus();},[quote,showGuide]);
 useEffect(()=>{
   const list=log.current;
   if(list&&showGuide)list.scrollTop=list.scrollHeight;
 },[latest?.id,queued,pending,showGuide,quote,preview]);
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


 function receive(turn:Turn,targets:GuideAction[]=[],replyTo?:string){
   append(turn,replyTo);
   setActions(targets);
   setQueued(matchMedia('(prefers-reduced-motion: reduce)').matches?0:bubbles(turn.content).length-1);
 }

 function proactive(hint:Hint){
   beginTurn();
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
   say('暂时只能帮你找地点和贴文。');
 }

 async function send(value=text,retry?:Saved,confirmMode=false){
   const content=value.trim();
   if(!content||busy||active.current||locked)return;
   if(confirmMode&&!invitation)return;
   const travel=confirmMode||planningMode;
   const runId=travel?(resume||linked):null;
   if(confirmMode)setPlanning(true);
   beginTurn();
   const turn:Turn={role:'user',content};
   const yes=/^(好|好的|继续|可以|好呀|想听)[！。]?$/.test(content);
   const chosen=retry?undefined:actions.find(a=>a.label===content)??(yes&&actions.length===1?actions[0]:undefined);
   const quickFind=!uid&&/^(搜索|找找).+/.test(content);
   const browse=!uid&&/^(?:请|帮我|给我)*推荐(?:几篇|几个|些|一些|点)?(?:我可能感兴趣的)?(?:帖[子文]|贴[子文]|文章)?(?:吧|吗)?$/.test(normalize(content));
   const localList=!retry&&(browse||content==='看看本地贴文'||(yes&&current&&!article&&(!latest||latest.content.endsWith('这里的贴文吗？'))));
   turn.local=Boolean(chosen||quickFind||localList||!preferences?.enabled);
   const userId=retry?.id??append(turn);
   const focus=retry?(failedQuotes.current.get(userId)??''):quote;
   if(!retry&&!confirmMode)setText('');
   setActions([]);setAnswered(n=>n+1);
   if(/^(让我自己看看|先别打扰我|安静一会儿|让我静静|先别说话)[。！]?$/.test(content)){
     memory.pause(true);receive({role:'assistant',content:'好呀，我就在旁边。',local:true},[]);return;
   }
   if(/^(可以说话了|继续陪我|陪我聊聊吧)[。！]?$/.test(content)){
     memory.pause(false);receive({role:'assistant',content:'我在呢，刚才看到什么啦？',local:true});return;
   }
   if(/(换|给|来|提供|推荐|聊点|说点).{0,6}(新话题|个话题|别的|其他话题)/.test(content)){
     cloud.unlink();
     receive({role:'assistant',content:'换个方向吧，想从哪里开始？',topics:true,local:true});return;
   }
   if(chosen){execute(chosen);return;}
   if(localList){offer(province&&local.length?local:entries.filter(e=>e.coordinates.length===2&&e.slug!==postId));return;}
   if(quickFind||!preferences?.enabled){localReply(content);return;}
   const context=uid?[]:messages.filter(m=>!m.failed&&m.id!==retry?.id&&m.content.trim())
     .slice(-12).map(m=>({role:m.role,content:m.content.slice(0,900)}));
   context.push({role:'user',content});
   const controller=new AbortController();
   const id=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(userId)?userId:crypto.randomUUID();
   active.current={id,controller};
   session.current||=crypto.randomUUID();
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
         conversationId:uid?cloud.current.id:undefined,references:refs.map(x=>x.id),skill:travel?'trip':undefined,
         runId:uid&&runId||undefined,
         guestTrip:!uid&&runId?previousRun?.guestTrip:undefined,
         runVersion:uid&&previousRun&&runId===previousRun.id?previousRun.updatedAt:undefined,explorationId:explorationId||undefined,
         ...(!travel&&article?{postId:article.metadata.slug,revision:article.postRevision,focus}:{}),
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
     if(result.run){
       cloud.unlink();
       if(uid)refreshTrips();
       // Guests keep a single local brief across edits without sending account record IDs.
       else if(runId&&result.run.guestTrip)result.run.id=runId;
     }
     const choices=(result.choices??[]).filter(item=>registeredGuideAction(item));
     const sources=result.sources?.filter(s=>isSlug(s.id));
     receive({role:'assistant',content:body,sources,run:result.run,offerTrip:result.offerTrip,local:Boolean(result.local||sources?.length||result.action||choices.length),suggestions:result.suggestions},choices,userId);
     if(result.highlight)markPosts(result.highlight.filter(isSlug));
     if(uid)window.dispatchEvent(new Event('guide-balance'));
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
   if(invitation)return ['开启旅行模式','暂不开启'];
   if(resume&&planningMode)return ['继续调整','重新核实'];
   if(topics)return neoFull?[]:['推荐贴文','旅游规划','随便聊聊'];
   if(actions.length)return actions.map(a=>a.label);
   if(latest?.link||latest?.failed)return [];
   if(quote)return ['解释一下这段','吐槽一下这段'];
   if(!planningMode&&article&&latest&&latest.scope.split(':')[0]!==postId)return ['讲讲这篇','吐槽一下'];
   if(latest?.role==='assistant'&&latest.suggestions?.length){
     if(latest.run&&!planningMode)return [];
     return latest.suggestions;
   }
   if(planningMode)return [];
   if(latest?.run||latest?.role==='assistant'&&!latest.local)return [];
   if(article)return ['讲讲这篇','吐槽一下'];
   if(current)return ['看看本地贴文','回到首页'];
   return latest?['推荐几篇','打开世界地图']:['带我去四川','推荐几篇'];
 }

 const labels=preview||locked||busy||text||cloud.checking?[]:suggestions();
 const replies=labels.length>0&&<div className="bubble-suggestions" data-topics={!!topics} aria-label="回复建议">
      {labels.map((label,i)=>{
        const Icon=topics?topicIcons[i]:null;
        return <button key={label} type="button" onClick={()=>{
          if(invitation&&i===1){dismiss(latest!.id);return;}
          if(topics&&i===1){setPlanning(true);input.current?.focus();return;}
          void send(label,undefined,invitation&&i===0);
        }}>
          {Icon&&<Icon aria-hidden="true" strokeWidth={1.7}/>}{label}
        </button>;
      })}
    </div>;

 function askStory(){
   if(!story||busy||locked||active.current||!preview)return;
   beginTurn();
   showReaderGuide(true);
   append({role:'user',content:story.question,local:true});
   setAnswered(n=>n+1);
   receive({role:'assistant',content:story.answer,local:true},[postAction(story.entry)]);
 }
 function move(offset:number){
   const next=features[(index+offset+features.length)%features.length].slug;
   selectStory(next);
   try{if(uid)sessionStorage.setItem('nc19-story',next);}catch{/* The current view still works. */}
 }
 const conversation=(
   <div className="bubble-log" role="log" aria-label="对话消息" ref={log}>
    {cloud.cursor&&<button className="neo-more" onClick={()=>void cloud.load(cloud.cursor)}>加载更早的消息</button>}
    {resume&&!messages.length&&!cloud.pending&&<div className="chat-bubble" data-role="assistant">
      <button type="button" onClick={()=>showTrips([resume])}>查看已保存的简报</button>。开启旅行模式后可以继续调整。
    </div>}
    <GuideMessages messages={messages} entries={entries} queued={queued}
      retryScope={preferences?.enabled&&!locked?scope:null} busy={busy} retry={item=>void send(item.content,item)}
      openPost={id=>openDetail({kind:'post',id})}/>
    {cloud.error&&<div role="alert">{cloud.error}</div>}
    {locked&&article&&<div className="chat-bubble">我只能陪读公开贴文。</div>}
    {busy&&<div className="bubble-typing" role="status" aria-label="Neo正在输入"><i/><i/><i/></div>}
    {topics&&replies}
   </div>
 );
 return <section className="bubble-chat" aria-label="和Neo对话">
   {uid&&!neoFull&&!planningMode&&<Companion memory={memory} busy={busy||Boolean(text)} onHint={proactive} answered={answered}/>}
   <div className="neo-thread">
     {story&&(preview||fading)&&<div className="neo-recommendations" data-fading={fading} inert={fading}
       onAnimationEnd={event=>{if(event.target===event.currentTarget)fade(false);}}>
       <CraftFeature story={story} position={index} total={features.length} move={move} busy={busy} ask={askStory}/>
     </div>}
     {!preview&&conversation}
   </div>
   <div className="bubble-compose">
    {quote&&<button type="button" className="bubble-quote" aria-label="移除选文" onClick={()=>setQuote('')}><span>「{quote}」</span><X size={14}/></button>}
    {!preview&&!topics&&replies}
    {!!refs.length&&<div className="neo-chips">{refs.map(r=><button key={r.id} disabled={busy} title={'移除 '+r.title} onClick={()=>select(refs.filter(item=>item.id!==r.id))}>{r.title}<X size={13}/></button>)}</div>}
    <div className="neo-input">
    {(uid||guest)&&<button className="neo-attach" aria-label="贴文引用" title="贴文引用" disabled={busy} onClick={()=>pick(true)}><Paperclip size={18}/></button>}
    {(uid||guest)&&preferences?.enabled&&<button type="button" className="neo-plan-start" aria-pressed={planningMode}
      title={planningMode?'退出旅游规划':'旅游规划'} aria-label={planningMode?'退出旅游规划':'旅游规划'} disabled={busy}
      onClick={()=>{
        if(invitation&&!text.trim()){void send('开启旅行模式',undefined,true);return;}
        setPlanning(!planningMode);
        input.current?.focus();
      }}><Plane size={18}/></button>}
    <form onSubmit={e=>{e.preventDefault();void send();}}>
     <input ref={input} aria-label="发给Neo的消息" maxLength={1000} placeholder={planningMode?'旅行模式 · 和 Neo 聊聊…':article?'问问这篇贴文…':'和Neo聊聊…'} value={text}
       onChange={e=>setText(e.target.value)} readOnly={pending} disabled={locked}/>
     {pending?<button type="button" aria-label="停止回复" onClick={stop}><Square size={14} fill="currentColor"/></button>:
       <button type="submit" aria-label="发送消息" disabled={locked||busy||!text.trim()}><ArrowUp size={20}/></button>}
    </form></div>
    {picker&&<PostPicker catalog={publicRefs} value={refs} apply={select} close={()=>pick(false)}/>}
   </div>
 </section>;
}
