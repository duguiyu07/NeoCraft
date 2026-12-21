"use client";

import {useEffect,useState} from 'react';
import {useAccess} from './admin-toolbar';
import {adminData} from '@/lib/admin-client';
import DisplayTime from './display-time';

type Counts={page_view:number;map_action:number;ai_reply:number;ai_error:number;ai_action:number;quota_block:number};
type Breakdown={label:string;total:number}[];
type TokenDay={day:string;provider:string;purpose:'chat'|'card';requests:number;inputTokens:number;outputTokens:number};
type Stats={
 tokenDaily:TokenDay[];
 days:number;
 totals:Counts;
 unique:number;
 daily:({day:string}&Counts)[];
 pages:Breakdown;
 regions:Breakdown;
 browsers:Breakdown;
 systems:Breakdown;
 devices:Breakdown;
 actions:Breakdown;
 canReadChats:boolean;
 canManageAgent:boolean;
};
type Conversation={key:string;username:string;turns:number;last:number};
type ConversationPage={items:Conversation[];hasMore:boolean};
type Turn={created:number;user:string;assistant:string;action:string|null};
type AgentAccess='off'|'campus'|'all';
type AgentSettings={guestDailyTokens:number;access:AgentAccess;modelReady:boolean;analyticsAvailable:boolean};

const number=new Intl.NumberFormat('zh-CN');
const actionLabels:Record<string,string>={matched:'匹配到目标',ambiguous:'待访客选择',unmatched:'未匹配到目标'};

function Distribution({title,items}:{title:string;items:Breakdown}){
 return <section className="guide-admin-card">
  <h2>{title}</h2>
  {items.length?<ol>{items.map(({label,total})=><li key={label}><span>{label==='/'?'首页':label}</span><strong>{number.format(total)}</strong></li>)}</ol>:<p>此日期范围内暂无记录。</p>}
 </section>;
}

function TokenStats({rows}:{rows:TokenDay[]}){
 const sum=(key:'requests'|'inputTokens'|'outputTokens')=>rows.reduce((total,row)=>total+row[key],0);
 const input=sum('inputTokens'),output=sum('outputTokens');
 return <section className="guide-admin-card">
   <h2>模型 Token 用量</h2>
   <p>共 {number.format(sum('requests'))} 次，合计 {number.format(input+output)} Token（输入 {number.format(input)}，输出 {number.format(output)}）</p>
   <p>统计已结算的模型对话及文字卡生成。文字卡不占个人额度，站内导航和主动提示不调用模型。</p>
   {rows.length>0&&<details><summary>按日期和用途查看</summary>
     <div style={{overflowX:'auto'}}><table style={{width:'100%',whiteSpace:'nowrap',textAlign:'left',borderSpacing:'12px 8px'}}>
       <thead><tr>{['日期','模型服务','用途','调用','输入','输出','合计'].map(label=><th key={label}>{label}</th>)}</tr></thead>
       <tbody>{rows.map(row=><tr key={[row.day,row.provider,row.purpose].join('/')}>
         <td>{row.day}</td><td>{row.provider}</td><td>{row.purpose==='chat'?'对话':'文字卡'}</td>
         {[row.requests,row.inputTokens,row.outputTokens,row.inputTokens+row.outputTokens].map((value,i)=><td key={i}>{number.format(value)}</td>)}
       </tr>)}</tbody>
     </table></div>
   </details>}
 </section>;
}

function Overview({stats}:{stats:Stats}){
 const cards=[
  ['页面访问',stats.totals.page_view],['AI 成功回复',stats.totals.ai_reply],
  ['AI 调用失败',stats.totals.ai_error],['AI 站内动作',stats.totals.ai_action],
  ['地图交互',stats.totals.map_action],['账号限额触发',stats.totals.quota_block],
 ] as const;
 const largest=Math.max(1,...stats.daily.map(row=>Math.max(row.page_view,row.ai_reply)));
 return <>
  <dl className="guide-admin-metrics">{cards.map(([label,total])=><div key={label}><dt>{label}</dt><dd>{number.format(total)}</dd></div>)}</dl>
  <TokenStats rows={stats.tokenDaily??[]}/>
  <section className="guide-admin-card guide-admin-trends">
   <h2>访问与 AI 回复趋势</h2>
   <p>访问人数 {number.format(stats.unique)}。近 30 天按账号去重，升级前的访问按浏览器统计。</p>
   <div className="guide-admin-legend"><span>页面访问</span><span>AI 回复</span></div>
   <ol>{[...stats.daily].reverse().map(row=><li key={row.day}>
    <time dateTime={row.day}>{row.day.slice(5)}</time>
    <div className="guide-admin-bars" aria-label={'页面访问 '+row.page_view+' 次，AI 回复 '+row.ai_reply+' 条'}>
     <div><i><span style={{width:row.page_view/largest*100+'%'}}/></i><b>{row.page_view}</b></div>
     <div><i><span style={{width:row.ai_reply/largest*100+'%'}}/></i><b>{row.ai_reply}</b></div>
    </div>
   </li>)}</ol>
  </section>
  <div className="guide-admin-distributions">
   <Distribution title="热门页面" items={stats.pages}/>
   <Distribution title="IP 推断地域" items={stats.regions}/>
   <Distribution title="浏览器" items={stats.browsers}/>
   <Distribution title="操作系统" items={stats.systems}/>
   <Distribution title="设备类别" items={stats.devices}/>
   <Distribution title="AI 目标匹配" items={stats.actions.map(item=>({...item,label:actionLabels[item.label]??item.label}))}/>
  </div>
 </>;
}

function Conversations(){
 const [page,setPage]=useState(1);
 const [list,setList]=useState<ConversationPage|null>(null);
 const [selected,setSelected]=useState<string|null>(null);
 const [historyPage,setHistoryPage]=useState(1);
 const [older,setOlder]=useState(false);
 const [turns,setTurns]=useState<Turn[]|null>(null);
 const [error,setError]=useState('');

 useEffect(()=>{
  const request=new AbortController();
  void adminData<ConversationPage>('conversations?page='+page,{signal:request.signal})
   .then(setList,error=>{if(!request.signal.aborted)setError(error.message);});
  return()=>request.abort();
 },[page]);

 useEffect(()=>{
  if(!selected)return;
  const request=new AbortController();
  void adminData<{items:Turn[];hasMore:boolean}>('conversations/'+selected+'?page='+historyPage,{signal:request.signal})
   .then(data=>{if(!request.signal.aborted){setTurns(data.items);setOlder(data.hasMore);}},error=>{if(!request.signal.aborted)setError(error.message);});
  return()=>request.abort();
 },[selected,historyPage]);

 function switchPage(next:number){
  setError('');setSelected(null);setTurns(null);setList(null);setPage(next);
 }

 return <div className="guide-admin-conversations">
  <section className="guide-admin-card">
   <h2>用户对话</h2>
   <p>按账号合并近 30 天的脱敏记录。</p>
   {list?list.items.length?<ul>{list.items.map(item=><li key={item.key}><button type="button" aria-pressed={item.key===selected} onClick={()=>{
    if(item.key===selected)return;
    setError('');setTurns(null);setHistoryPage(1);setSelected(item.key);
   }}><span><strong>{item.username} · UID {item.key}</strong><br/><DisplayTime timestamp={item.last}/></span><span>{item.turns} 轮</span></button></li>)}</ul>:<p>暂无脱敏会话。</p>:!error&&<p role="status">正在载入会话…</p>}
   <div className="guide-admin-page-buttons">
    <button type="button" disabled={page<=1} onClick={()=>switchPage(page-1)}>上一页</button>
    <span>第 {page} 页</span>
    <button type="button" disabled={!list?.hasMore} onClick={()=>switchPage(page+1)}>下一页</button>
   </div>
  </section>
  <section className="guide-admin-card">
   <h2>{list?.items.find(c=>c.key===selected)?.username || '对话详情'}</h2>
   {turns && (older || historyPage>1) && <div className="guide-admin-page-buttons">
    <button disabled={!older} onClick={()=>{setTurns(null);setHistoryPage(historyPage+1);}}>更早记录</button>
    <button disabled={historyPage===1} onClick={()=>{setTurns(null);setHistoryPage(historyPage-1);}}>较新记录</button>
   </div>}
   {error&&<p className="guide-error" role="alert">{error}</p>}
   {turns?<ol className="guide-admin-turns">{turns.map((turn,index)=><li key={turn.created+'-'+index}>
    <DisplayTime timestamp={turn.created}/>
    <p><strong>用户</strong>{turn.user}</p>
    <p><strong>Neo</strong>{turn.assistant}</p>
    {turn.action&&<small>站内动作 {turn.action}</small>}
   </li>)}</ol>:!error&&<p>{selected?'正在载入详情…':'请选择一个账号。'}</p>}
  </section>
 </div>;
}

function AgentControls(){
 const [settings,setSettings]=useState<AgentSettings|null>(null);
 const [selection,setSelection]=useState<AgentAccess>('off');
 const [limit,setLimit]=useState('20000');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [saved,setSaved]=useState(false);

 useEffect(()=>{
  const request=new AbortController();
  void adminData<AgentSettings>('agent-settings',{signal:request.signal}).then(data=>{
   setSettings(data);
   setSelection(data.access);
   setLimit(String(data.guestDailyTokens));
  },error=>{if(!request.signal.aborted)setError(error.message);});
  return()=>request.abort();
 },[]);

 async function save(){
  setBusy(true);
  setSaved(false);
  setError('');
  try{
   const data=await adminData<AgentSettings>('agent-settings',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({access:selection,guestDailyTokens:Number(limit)}),
   });
   setSettings(data);
   setSelection(data.access);
   setLimit(String(data.guestDailyTokens));
   setSaved(true);
  }catch(error){setError(error instanceof Error?error.message:'保存失败，请稍后重试。');}
  finally{setBusy(false);}
 }

 return <section className="guide-admin-card guide-admin-settings">
  <h2>开放范围</h2>
  {settings?<>
   {!settings.modelReady&&settings.access!=='off'&&<p className="guide-ai-unavailable">模型配置待补齐，访客当前看到暂停提示。</p>}
   <form onSubmit={event=>{event.preventDefault();void save();}}>
    <label>开放范围 <select value={selection} disabled={busy} onChange={event=>{
     setSelection(event.target.value as AgentAccess);setSaved(false);
    }}>
     <option value="all">全站开放</option>
     <option value="campus">仅北邮校园网开放</option>
     <option value="off">全站关闭</option>
    </select></label>
    <label>访客每日 Token 额度 <input type="number" min={0} max={100000000} step={1} required
      value={limit} disabled={busy} onChange={e=>{setLimit(e.target.value);setSaved(false);}}/></label>
    <button type="submit" disabled={busy||(selection===settings.access&&Number(limit)===settings.guestDailyTokens)}>{busy?'正在保存…':'保存设置'}</button>
   </form>
   <p>访客额度按北京时间每日零点重置，设为 0 可暂停访客模型调用。登录后按账号累计 Token，管理员可在「用户组权限」配置每日额度。</p>
   <p>{settings.analyticsAvailable?'访问统计已开放，由访客自行选择。':'访问统计暂未开放。'}</p>
  </>:!error&&<p role="status">正在载入设置…</p>}
  {saved&&<p role="status">已保存。</p>}
  {error&&<p role="alert" className="guide-error">{error}</p>}
 </section>;
}

export default function GuideAdmin({view:requested}:{view?:'overview'|'chats'|'agent'}){
 const [days,setDays]=useState(7);
 const [stats,setStats]=useState<Stats|null>(null);
 const permissions=useAccess();
 const view=requested ?? (permissions.canReadStats?'overview':permissions.canReadChats?'chats':'agent');
 const [error,setError]=useState('');

 useEffect(()=>{
  if(view!=='overview'||!permissions.canReadStats)return;
  const request=new AbortController();
  void adminData<Stats>('stats?days='+days,{signal:request.signal})
   .then(setStats,error=>{if(!request.signal.aborted)setError(error.message);});
  return()=>request.abort();
 },[days,permissions,view]);

 return <main className="guide-admin">
  <header className="guide-admin-header">
   <h1>{{overview:'访问统计',chats:'脱敏会话',agent:'Agent 设置'}[view]}</h1>
   {view==='overview'&&permissions?.canReadStats&&<label>日期范围 <select value={days} onChange={event=>{
    setError('');setStats(null);setDays(Number(event.target.value));
   }}><option value={7}>最近 7 天</option><option value={30}>最近 30 天</option><option value={90}>最近 90 天</option></select></label>}
  </header>
  {error&&<p className="guide-error" role="alert">{error}</p>}
  {permissions&&!permissions.canReadStats&&!permissions.canReadChats&&!permissions.canManageAgent&&<p>当前账号没有运营权限。</p>}
  {view==='overview'&&permissions?.canReadStats&&(stats?<Overview stats={stats}/>:!error&&<p role="status">正在载入统计…</p>)}
  {view==='chats'&&permissions?.canReadChats&&<Conversations/>}
  {view==='agent'&&permissions?.canManageAgent&&<AgentControls/>}
 </main>;
}
