"use client";

import {useEffect, useEffectEvent, useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {useAtlas} from './atlas-frame';
import {useLayoutSession} from './layout-session';
import type {Cue} from './guide-character';

export type Hint = {key:string; text:string; cue:Cue; target?:string};
type Reaction = Pick<Hint,'text'|'cue'>;

function reactTo(body:string, title:string):Reaction {
  if (/灾难|去世|伤亡|地震|悼念|战争|住院|事故|离世|逝世|病痛/.test(body+title))
    return {text:'这段值得慢慢读。需要的话，我可以陪你梳理一下。',cue:'think'};
  if (body.includes('七杯茶')) return {text:'七杯茶？！\n\n喝到第七杯，我大概能清醒地转完三圈地球。',cue:'surprise'};
  if (body.includes('釉色')&&body.includes('青瓷')) return {text:'看着只是一抹青，窑火却得拿捏得这么准。换我来，可能每次开窑都像拆盲盒。',cue:'laugh'};
  if (body.includes('刺绣')) return {text:'一针一线，光想象穿针的过程，我已经开始佩服这份耐心了。',cue:'smile'};
  if (body.includes('炒制')) return {text:'读到炒制这一步，我已经开始脑补茶香了。',cue:'smile'};
  const detail=body.split(/\n/).map(line=>line.trim()).find(line=>/^[\p{L}]/u.test(line)&&line.length>8);
  if(detail) return {text:'我停在了「'+detail.slice(0,24)+(detail.length>24?'…':'')+'」这句。你读到这里，最想追问什么？',cue:'think'};
  return {text:'《'+title.slice(0,26)+'》里哪一段最吸引你？选中原文就可以问我。',cue:'smile'};
}

export class CompanionMemory {
  private seen=new Set<string>();
  private until=0;
  private misses=0;
  private paused=false;
  pause(value:boolean){this.paused=value;}

  seenBefore(key:string){return this.seen.has(key);}
  coolingDown(){return this.paused||Date.now()<this.until;}
  remember(key:string){
    this.seen.add(key);
    this.until=Date.now()+45000;
  }
  respond(ignored:boolean){
    this.misses=ignored?this.misses+1:0;
    if(this.misses>=2){this.until=Date.now()+600000;this.misses=0;}
  }
}

export default function Companion({busy,onHint,answered,memory}:{
  memory:CompanionMemory; busy:boolean; onHint:(hint:Hint)=>void; answered:number;
}) {
  const {article,showGuide,showReaderGuide,entries,quote}=useAtlas();
  const emit=useEffectEvent(onHint);
  const desktop=useLayoutSession();
  const [hint,setHint]=useState<Hint|null>(null);
  const related=entries.find(e=>article?.metadata.relatedHeritage.includes(e.slug));
  useEffect(()=>{
    if (!article||article.restricted||busy||quote||hint||answered||(!showGuide&&desktop!==false&&!location.search.includes('mode=full'))) return;
    const {metadata,markdown}=article;
    const key='post:'+metadata.slug;
    if(memory.seenBefore(key))return;
    // Count only foreground reading time. A suspended tab cannot accrue dwell.
    let elapsed=0, previous=performance.now();
    const timer=window.setInterval(()=>{
      const now=performance.now();
      const delta=now-previous;
      previous=now;
      if(document.hidden||!document.hasFocus()||delta>1500||
         document.activeElement?.closest('input,textarea,[contenteditable=true],select')||
         document.querySelector('.reading-lightbox, [data-closing]')||window.getSelection()?.toString())return;
      elapsed+=delta;
      if(elapsed<15000||memory.coolingDown())return;
      clearInterval(timer);
      const next:Hint={key,...reactTo(markdown,metadata.title),target:related?.slug};
      if(related)next.text+='\n\n要一起看看《'+related.title+'》吗？';
      memory.remember(key);
      setHint(next);
      emit(next);
    },500);
    return ()=>clearInterval(timer);
  },[memory,article,busy,quote,related,showGuide,desktop,hint,answered]);

  function dismiss(ignored:boolean){
    memory.respond(ignored);
    setHint(null);
  }
  useEffect(()=>{
    if(!hint)return;
    let visible=0,last=performance.now();
    const timer=setInterval(()=>{
      const now=performance.now(),delta=now-last;
      last=now;
      if(document.hidden||!document.hasFocus()||delta>1500||(!showGuide&&desktop===false))return;
      visible+=delta;
      if(visible>=25000)dismiss(true);
    },500);
    return ()=>clearInterval(timer);
  },[hint,showGuide,desktop]); // eslint-disable-line react-hooks/exhaustive-deps
  const scene=answered;
  const [lastScene,setScene]=useState(scene);
  if(lastScene!==scene){setScene(scene);setHint(null);}
  useEffect(()=>{if(answered)memory.respond(false);},[answered,memory]);

  if(!hint||showGuide||!desktop||busy)return null;
  return createPortal(<aside className="companion-float">
    <button type="button" onClick={()=>{
      dismiss(false);
      showReaderGuide(true);
    }}>{hint.text}</button>
    <button type="button" aria-label="先不聊" onClick={()=>dismiss(true)}><X size={15}/></button>
  </aside>,document.body);
}
