"use client";

import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronRight,MapPin,Trash2,X} from 'lucide-react';
import {communityRequest,type MapMarker} from '../../lib/community';
import {useRouter} from 'next/navigation';

const statuses={waiting:'待补充',running:'查询中',done:'已完成',draft:'待核实',failed:'失败',cancelled:'已取消'};
export type Run={id:string;skill:string;status:keyof typeof statuses;summary:string;updatedAt:number;options?:Record<string,string>;guestTrip?:Trip};
type Trip={
  params:Record<string,string>;
  items:{day:number;start:string;end:string;title:string;cost?:number;source?:number;detail?:string;point?:[number,number]}[];
  weather?:{day:number;text:string;source:number}[];
  notices?:string[];
  links:{url:string;title:string;at:number}[];
};
type Detail={run:Run;trip?:Trip};
type Marker={id:string;summary:string;longitude:number;latitude:number};
const path='/api/guide/runs';
const date=(ms:number)=>new Date(ms).toLocaleString('zh-CN',{hour12:false});
export function refreshTrips(){window.dispatchEvent(new Event('neo-runs'));}
export function showTrips(ids:string[]){window.dispatchEvent(new CustomEvent('neo-details',{detail:ids}));}

export function useTripMarkers(uid:string|undefined,posts:MapMarker[]){
  const [state,set]=useState<{uid:string;points:Marker[]}>();
  useEffect(()=>{
    if(!uid)return;
    let request:AbortController;
    function refresh(){
      request?.abort();
      request=new AbortController();
      const {signal}=request;
      communityRequest<Marker[]>('/api/guide/trips/markers',{signal})
        .then(points=>{if(!signal.aborted)set({uid:uid!,points});})
        .catch(()=>{if(!signal.aborted)set(undefined);});
    }
    refresh();
    window.addEventListener('neo-runs',refresh);
    window.addEventListener('focus',refresh);
    return ()=>{request.abort();window.removeEventListener('neo-runs',refresh);window.removeEventListener('focus',refresh);};
  },[uid]);
  return useMemo(()=>{
    if(!uid||state?.uid!==uid)return posts;
    const groups=new Map<string,MapMarker>();
    for(const point of state.points){
      const {longitude,latitude,id,summary}=point;
      const key=longitude+','+latitude;
      const found=groups.get(key);
      if(found){found.trips?.push(id);continue;}
      groups.set(key,{type:'post',slug:'trip-'+id,title:summary,trips:[id],
        location:{longitude,latitude,name:summary,region:{country:'',province:'',city:'',district:''}}});
    }
    return [...groups.values(),...posts];
  },[uid,posts,state]);
}

export function RunButton({run}:{run:Run}){
  return <button type="button" className="neo-run" onClick={()=>showTrips([run.id])}>
    <MapPin size={18}/><span><small>旅游规划 · {statuses[run.status]}</small><strong>{run.summary}</strong></span>
    <ChevronRight size={17}/>
  </button>;
}

export function MyNeo(){
  const [page,setPage]=useState(0);
  const [data,setData]=useState<Run[]>();
  const [error,setError]=useState('');
  useEffect(()=>{
    let controller:AbortController;
    function load(){
      controller?.abort();
      controller=new AbortController();
      const {signal}=controller;
      communityRequest<Run[]>(path+'?page='+page,{signal}).then(rows=>{
        if(signal.aborted)return;
        setError('');setData(rows);
        if(!rows.length&&page)setPage(page-1);
      }).catch(()=>{if(!signal.aborted)setError('记录暂时无法加载');});
    }
    load();
    window.addEventListener('neo-runs',load);
    return ()=>{controller.abort();window.removeEventListener('neo-runs',load);};
  },[page]);
  async function remove(id:string){
    if(!confirm('删除这次规划及关联的行程和地图标记？'))return;
    try{
      const response=await fetch(path+'/'+id,{method:'DELETE'});
      if(!response.ok)throw new Error();
      window.dispatchEvent(new CustomEvent('neo-removed',{detail:id}));
      refreshTrips();
    }catch{setError('删除失败，请重试');}
  }
  return <section className="neo-history">
    <h2>我的 Neo</h2>
    <p>旅行简报 · 仅自己可见，保留至主动删除</p>
    {error&&<p role="alert">{error}</p>}
    {!data&&!error&&'正在读取…'}
    {data?.length===0&&'在 Neo 中点「旅游规划」，开始你的第一次探索。'}
    {data?.map(run=><div className="neo-history-row" key={run.id}>
      <div><time>{date(run.updatedAt)}</time><RunButton run={run}/></div>
      <button aria-label={'删除'+run.summary} onClick={()=>void remove(run.id)}><Trash2 size={17}/></button>
    </div>)}
    <div>{page>0&&<button onClick={()=>setPage(page-1)}>上一页</button>}
    {data?.length===20&&<button onClick={()=>setPage(page+1)}>下一页</button>}</div>
  </section>;
}

function JourneyDay({trip,day}:{trip:Trip;day:number}){
  const weather=trip.weather?.find(w=>w.day===day);
  const start=Date.parse(trip.params.date);
  const dateText=Number.isFinite(start)?new Date(start+(day-1)*86400000).toLocaleDateString('zh-CN',{
    timeZone:'UTC',month:'long',day:'numeric',weekday:'short',
  }):'';
  return <div className="neo-day">
    <h3><span>第 {day} 天</span> {dateText}</h3>
    {weather&&<a target="_blank" rel="noreferrer" href={trip.links[weather.source]?.url}>{weather.text}</a>}
  </div>;
}

function MapActions({trip,index}:{trip:Trip;index:number}){
  const item=trip.items[index];
  if(!item.point)return null;
  const prev=trip.items[index-1];
  const base={output:'html',src:'webapp.neocraft.neo'};
  const pin=new URLSearchParams({...base,location:item.point.join(','),title:item.title,content:trip.params.city});
  const route=prev?.point&&prev.day===item.day&&new URLSearchParams({...base,mode:'transit',region:trip.params.city,
    origin:'latlng:'+prev.point.join(',')+'|name:'+prev.title,
    destination:'latlng:'+item.point.join(',')+'|name:'+item.title});
  return <>
    <a href={'https://api.map.baidu.com/marker?'+pin} target="_blank" rel="noreferrer">地图</a>
    {route&&<a href={'https://api.map.baidu.com/direction?'+route} target="_blank" rel="noreferrer">公交路线</a>}
  </>;
}

function sourceName(url:string){
  if(url.startsWith('https://m.ly.com/travel/flight/'))return '查机票';
  if(url.startsWith('https://m.ly.com/travel/train/'))return '查车票';
  if(url.startsWith('https://hk.trip.com/hotels/'))return '查房价';
  if(url.startsWith('https://you.ctrip.com/'))return '景点来源';
  return '查看来源';
}

export function BriefCard({run}:{run:Run}){
  const [detail,set]=useState<Detail|null>();
  useEffect(()=>{
    if(run.guestTrip)return;
    let controller:AbortController;
    function refresh(){
      controller?.abort();
      const next=new AbortController();controller=next;
      communityRequest<Detail>(path+'/'+encodeURIComponent(run.id),{signal:next.signal})
        .then(d=>{if(!next.signal.aborted)set(d);}).catch(()=>{if(!next.signal.aborted)set(null);});
    }
    refresh();
    window.addEventListener('neo-runs',refresh);window.addEventListener('focus',refresh);
    return ()=>{controller.abort();window.removeEventListener('neo-runs',refresh);window.removeEventListener('focus',refresh);};
  },[run.id,run.guestTrip]);
  if(run.guestTrip)return <article className="neo-brief">
    <h2>{run.summary}</h2><Itinerary trip={run.guestTrip}/>
  </article>;
  return <article className="neo-brief">
    {detail?.trip?<><h2>{detail.trip.params.city} · {detail.trip.params.days} 天</h2>
      <Itinerary trip={detail.trip}/></>:detail===null?'简报已删除或暂不可用':'正在读取简报…'}
  </article>;
}
export function Itinerary({trip}:{trip:Trip}){
  const priced=trip.items.filter(i=>i.cost!=null);
  return <>
    <div className="neo-overview">{[...new Set(trip.items.flatMap(i=>i.title.split(' · ')[0].split(' → ')))].filter(n=>!['入住','住宿','去程','返程'].includes(n)).slice(0,8).join(' → ')}</div>
    {priced.length>0&&<strong>已列费用小计 ¥{priced.reduce((sum,i)=>sum+(i.cost??0),0).toLocaleString()}</strong>}
    <p>{[trip.params.origin&&trip.params.origin+'出发',trip.params.people&&trip.params.people+' 人',
      trip.params.budget==='不限'?'预算不限':trip.params.budget&&('预算'+(trip.params.strength||'')+' '+(trip.params.basis||'')+' ¥'+trip.params.budget),
      trip.params.company,trip.params.pace,trip.params.drive==='是'&&'自驾',
      trip.params.transport==='自理'?'交通自理':trip.params.transport!=='自动'&&trip.params.transport,
      trip.params.lodging==='自理'&&'住宿自理',trip.params.likes].filter(Boolean).join(' · ')}</p>
    {trip.notices?.map((notice,i)=><p key={i}>{notice}</p>)}
    {trip.items.map((item,i)=><div key={i}>
      {trip.items[i-1]?.day!==item.day&&<JourneyDay day={item.day} trip={trip}/>}
      <div className="neo-stop">
        <time>{item.detail?.includes('样本 ')?'参考价':item.start+' – '+item.end}</time>
        <div><strong>{item.title}</strong>
          {item.detail&&<small>{item.detail}</small>}
          <div className="neo-actions">
            {item.cost!=null&&<b>{item.cost===0?'免费':'¥ '+item.cost}</b>}
            {item.source!=null&&<a href={trip.links[item.source]?.url} target="_blank" rel="noreferrer">{sourceName(trip.links[item.source]?.url||'')}</a>}
            <MapActions trip={trip} index={i}/>
          </div>
        </div>
      </div>
    </div>)}
    <details hidden={!trip.links.length}><summary>查看来源</summary>
    {trip.links.map((link,i)=><p id={'neo-source-'+i} key={i}>
      <a href={link.url} target="_blank" rel="noreferrer">{i+1}. {link.title}</a> · {date(link.at)}
    </p>)}</details>
    {!!trip.items.length&&<small className="neo-notice">AI 生成内容可能不准确，请仔细核对</small>}
  </>;
}

export function TripDialog(){
  const dialog=useRef<HTMLDialogElement>(null);
  const [ids,setIds]=useState<string[]>([]);
  const [details,save]=useState<(Detail|null)[]>([]);
  const router=useRouter();
  useEffect(()=>{
    const open=(event:Event)=>{
      const next=(event as CustomEvent<string[]>).detail;
      save([]);setIds(next);dialog.current?.showModal();
    };
    window.addEventListener('neo-details',open);
    return ()=>window.removeEventListener('neo-details',open);
  },[]);
  useEffect(()=>{
    if(!ids.length)return;
    const controller=new AbortController();
    void Promise.all(ids.map(id=>communityRequest<Detail>(path+'/'+encodeURIComponent(id),{signal:controller.signal})
      .catch(()=>null))).then(data=>{if(!controller.signal.aborted)save(data);});
    return ()=>controller.abort();
  },[ids]);
  const detail=details.length===1?details[0]:null;
  const trip=detail?.trip;
  return <dialog className="neo-dialog neo-trip" aria-label="旅行计划" ref={dialog} onClose={()=>{save([]);setIds([]);}}>
    <section>
      <header><strong>{ids.length>1?'选择行程':'旅行计划'}</strong>
        <button aria-label="关闭行程" onClick={()=>dialog.current?.close()}><X size={21}/></button></header>
      {!details.length?'读取中…':!details.some(Boolean)?'记录已删除或暂时不可用。':null}
      {details.length>1&&details.map(d=>d&&<RunButton run={d.run} key={d.run.id}/>)}
      {detail&&<>
        <h2>{detail.run.summary}</h2>
        <p>{date(detail.run.updatedAt)}</p>
        {trip&&<Itinerary trip={trip}/>}
        {['waiting','failed','draft','cancelled','done'].includes(detail.run.status)&&
          <button className="neo-resume" onClick={()=>{
            dialog.current?.close();
            router.push('/guide/?run='+detail.run.id);
          }}>{trip?.items.length?'调整行程':'继续规划'}</button>}
      </>}
    </section>
  </dialog>;
}
