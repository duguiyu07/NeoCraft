'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {communityRequest} from '@/lib/community';
import {drawCard,exportCard,type Card} from './cine-print';
import s from './cine-publication.module.css';

type Review={id:string;card:Card|null;mine:boolean;partner:boolean;state:'draft'|'public'|'withdrawn'};
type Work={id:string;card:Card};
type Props={project:string;member:string;partner:string;revision:number;edition:number;owners:string[]};

function Artwork({card,pictures,verify,onReady}:{card:Card;pictures:string[];verify:()=>Promise<void>;onReady?:()=>void}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState('');
  const stable=JSON.stringify({card,pictures});
  useEffect(()=>{
    let active=true;
    const data=JSON.parse(stable);
    drawCard(data.card,data.pictures).then(source=>{
      if(!active || !canvas.current) return;
      const c=canvas.current;
      c.width=source.width;c.height=source.height;
      c.getContext('2d')!.drawImage(source,0,0);
      setReady(true);onReady?.();
    }).catch(()=>{if(active)setError('配图读取失败，请重新打开作品');});
    return ()=>{active=false;};
  },[stable,onReady]);
  async function save(format:'PNG'|'PDF'){
    try {
      const blob=await exportCard(canvas.current!,format);
      await verify();
      if(!canvas.current) return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);
      link.download='NeoCraft-CINE-v'+card.edition+'.'+format.toLowerCase();
      link.click();window.setTimeout(()=>URL.revokeObjectURL(link.href),10000);
    } catch {setError('导出失败，请重新核对作品状态');}
  }
  return <>
    <canvas ref={canvas} aria-label={card.title+' 双语对照卡'}/>
    {error && <p role="alert">{error}</p>}
    <div className={s.controls}>{(['PNG','PDF'] as const).map(type=>
      <button key={type} disabled={!ready} onClick={()=>save(type)}>导出 {type}</button>)}</div>
    <details><summary>作品文字、共同署名与来源</summary>
      <h3>{card.title}</h3><p>{card.reason}</p>
      {card.crafts.map(c=><p key={c.name}>{c.name} · {c.english} — {c.explanation}<br/>
        {c.sources.map((url,i)=><a key={url} href={url} target="_blank" rel="noreferrer">资料 {i+1} ↗　</a>)}</p>)}
      {card.credits.map((c,i)=><p key={i}><b>{c.name}</b> · {c.role} / {c.englishRole}<br/>{c.caption}</p>)}
    </details>
  </>;
}

export function PublicArtwork({id}:{id:string}) {
  const [work,setWork]=useState<Work>();
  const [missing,setMissing]=useState(false);
  const url='/api/cine-works/'+encodeURIComponent(id);
  useEffect(()=>{
    let active=true;
    let count=0;
    const load=async()=>{
      const n=++count;
      try {
        const next=await communityRequest<Work>(url);
        if(active && count===n){setWork(next);setMissing(false);}
      } catch {if(active && count===n){setWork(undefined);setMissing(true);}}
    };
    void load();
    const timer=window.setInterval(load,5000);
    window.addEventListener('focus',load);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',load);};
  },[url]);
  return <main className={s.publicPage}>
    <Link href="/#interests">← 返回社区</Link>
    {work && work.id===id ? <><h1>{work.card.title}</h1>
      <Artwork key={id} card={work.card} pictures={work.card.credits.map((_,i)=>url+'/picture/'+i)}
        verify={async()=>{await communityRequest(url);}}/></> :
      <p role="status">{missing?'作品未公开或已撤回，请确认已登录社区':'正在读取作品…'}</p>}
  </main>;
}

export default function Publication({project,member,partner,revision,edition,owners}:Props){
  const [review,setReview]=useState<Review>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [checked,setChecked]=useState(false);
  const [ready,setReady]=useState(false);
  const markReady=useCallback(()=>setReady(true),[]);
  const [withdraw,setWithdraw]=useState(false);
  const seq=useRef(0);
  const query=new URLSearchParams({member,partner,revision:String(revision)}).toString();
  const url='/api/account/cine-publications/'+project+'?'+query;
  useEffect(()=>{
    if(busy) return;
    let active=true;
    const load=async()=>{
      const n=++seq.current;
      try {
        const data=await communityRequest<{review?:Review}>(url);
        if(active && n===seq.current) setReview(data.review);
      } catch {
        if(active && n===seq.current){setReview(undefined);setChecked(false);setReady(false);setError('无法核对作品权限');}
      }
    };
    void load();
    const timer=window.setInterval(load,5000);
    window.addEventListener('focus',load);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',load);};
  },[url,busy]);
  async function action(name:'generate'|'publish'|'withdraw'){
    if(busy)return;
    seq.current++;setBusy(true);setError('');
    try {
      const result=await communityRequest<Review>(url,{method:'POST',body:JSON.stringify({
        action:name,id:review?.id,edition,confirmed:name==='publish'?checked:withdraw,
      })});
      setReview(result);
      window.dispatchEvent(new Event('cine-published'));
    }catch(e){setError(e instanceof Error?e.message:'未能完成操作');}
    finally{setBusy(false);setChecked(false);setWithdraw(false);}
  }
  return <section className={s.panel} aria-label="共创成果发布">
    <h3>共创成果发布</h3>
    {error && <p role="alert">{error}</p>}
    {!review && <><small>生成后固定双方当前公开昵称、贡献、配图与原文。生成和导出均不会发布。</small>
      <button disabled={busy} onClick={()=>action('generate')}>生成双语对照卡</button></>}
    {review?.state==='withdrawn' && <p role="status">已撤回，本次发布已结束</p>}
    {review?.card && <>
      <Artwork key={review.id} card={review.card}
        pictures={owners.map(owner=>'/api/account/cine-workspace/'+project+'/picture?'+query+'&owner='+owner+'&edition='+edition)}
        onReady={markReady}
        verify={async()=>{
          const data=await communityRequest<{review?:Review}>(url);
          if(!data.review?.card || data.review.id!==review.id)throw Error();
        }}/>
      {review.state==='public' ? <p role="status">双方已同意发布 · <a href={'/cine/works/'+review.id+'/'}>查看公开作品</a></p> :
        <><p role="status">{review.mine?'已同意，等待伙伴发布确认':review.partner?'伙伴已同意，等待你确认':'仅双方可见，尚未发布'}</p>
          {!review.mine && <>
            <small>双方同意后，已登录的社区成员可在社区和工艺地图查看及下载卡片。已下载的副本无法收回。</small>
            <label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>我已核对署名、文字与图片，同意公开此版作品</label>
            <button disabled={!checked || !ready || busy} onClick={()=>action('publish')}>确认公开发布</button>
          </>}
        </>}
      {!withdraw ? <button disabled={busy} onClick={()=>setWithdraw(true)}>撤回作品</button> :
        <><p>撤回后本次发布永久结束，已验收的工作空间仍保留。</p>
          <button disabled={busy} onClick={()=>action('withdraw')}>确认撤回</button>
          <button disabled={busy} onClick={()=>setWithdraw(false)}>取消撤回</button></>}
    </>}
  </section>;
}
