"use client";

import {useEffect,useRef,useState} from 'react';
import {animatePortrait} from './guide-portrait';
import type {createGuideModel} from './guide-model-runtime';

export type Cue='idle'|'smile'|'point'|'think'|'laugh'|'surprise';
type Motion=Cue|'wave';
const entryMotions=['wave','point','laugh'] as const;
const reactions=[
 {cue:'wave',text:'你好呀！'},
 {cue:'laugh',text:'嘿嘿！'},
 {cue:'smile',text:'见到你真开心！'},
] as const;
let coreReady:Promise<void>|undefined;

function loadCore(){
 if('Live2DCubismCore' in window)return Promise.resolve();
 coreReady??=new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='/guide/live2dcubismcore.min.js';
  script.onload=()=>'Live2DCubismCore' in window?resolve():reject(new Error('Cubism Core did not initialize'));
  script.onerror=()=>{
   script.remove();
   reject(new Error('Cubism Core could not load'));
  };
  document.head.appendChild(script);
 }).catch(error=>{
  coreReady=undefined;
  throw error;
 });
 return coreReady;
}

export default function GuideCharacter({cue,mapKey,detailKey,onReady,children}:{cue:Cue;mapKey:string|null;detailKey:string|null;onReady:()=>void;children?:React.ReactNode}){
 const canvas=useRef<HTMLCanvasElement>(null);
 const layers=useRef<HTMLCanvasElement>(null);
 const portrait=useRef<HTMLImageElement>(null);
 const actor=useRef<Awaited<ReturnType<typeof createGuideModel>>|null>(null);
 const greeted=useRef(false);
 const currentCue=useRef<Motion>(cue);
 const previousEntry=useRef<{mapKey:string|null;detailKey:string|null;motion:Motion}>({mapKey:null,detailKey:null,motion:'idle'});
 const nextReaction=useRef(0);
 const reactionTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const [live,setLive]=useState(false);
 const [reaction,setReaction]=useState('');

 useEffect(()=>{
  const previous=previousEntry.current;
  const entering=(mapKey!==null&&mapKey!==previous.mapKey)||(detailKey!==null&&detailKey!==previous.detailKey);
  let motion:Motion=cue;
  if(entering && cue==='idle'){
   const options=entryMotions.filter(option=>option!==previous.motion);
   motion=options[Math.floor(Math.random()*options.length)];
   previous.motion=motion;
   clearTimeout(reactionTimer.current);
   setReaction('');
  }
  previous.mapKey=mapKey;
  previous.detailKey=detailKey;
  currentCue.current=motion;
  actor.current?.play(motion);
 },[cue,mapKey,detailKey]);
 useEffect(()=>()=>clearTimeout(reactionTimer.current),[]);

 useEffect(()=>{
  const image=portrait.current,overlay=layers.current;
  if(live||!image||!overlay)return;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let dispose:(()=>void)|undefined;
  const update=()=>{
   dispose?.();
   dispose=undefined;
   if(!motion.matches&&image.complete&&image.naturalWidth===194&&image.naturalHeight===365)
    dispose=animatePortrait(image,overlay);
  };
  update();
  image.addEventListener('load',update);
  motion.addEventListener('change',update);
  return ()=>{
   image.removeEventListener('load',update);
   motion.removeEventListener('change',update);
   dispose?.();
  };
 },[live]);

 const greet=()=>{
  const response=reactions[nextReaction.current];
  nextReaction.current=(nextReaction.current+1)%reactions.length;
  actor.current?.play(response.cue);
  setReaction(response.text);
  clearTimeout(reactionTimer.current);
  reactionTimer.current=setTimeout(()=>{
   setReaction('');
   if(response.cue==='smile')actor.current?.play(currentCue.current==='smile'?'smile':'idle');
  },2300);
 };

 useEffect(()=>{
  const surface=canvas.current,fallback=portrait.current;
  if(!surface||!fallback)return;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let pending:AbortController|undefined;
  let deadline:ReturnType<typeof setTimeout>|undefined;

  const stop=()=>{
   clearTimeout(deadline);
   pending?.abort();
   actor.current?.dispose();
   actor.current=null;
  };
  const start=()=>{
   stop();
   setLive(false);
   pending=new AbortController();
   const {signal}=pending;
   const showPortrait=()=>{
    if(signal.aborted)return;
    setLive(false);
    void fallback.decode().catch(()=>{}).then(()=>{
     if(signal.aborted)return;
     clearTimeout(deadline);
     onReady();
    });
   };
   deadline=setTimeout(()=>{
    pending?.abort();
    onReady();
   },20000);
   if(process.env.NEXT_PUBLIC_HAS_LIVE2D !== 'true' || motion.matches){showPortrait();return;}
   const gl=surface.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:true});
   if(!gl){showPortrait();return;}
   void loadCore().then(async()=>{
    if(signal.aborted)return;
    const {createGuideModel}=await import('./guide-model-runtime');
    if(signal.aborted)return;
    const model=await createGuideModel(surface,gl,signal,showPortrait);
    if(signal.aborted){
     model.dispose();
     return;
    }
    clearTimeout(deadline);
    actor.current=model;
    model.play(!greeted.current&&currentCue.current==='idle'?'wave':currentCue.current);
    greeted.current=true;
    setLive(true);
    onReady();
   }).catch(error=>{
    if(!signal.aborted){
     console.warn('俊达萌 Live2D 加载失败',error);
     showPortrait();
    }
   });
  };
  start();
  motion.addEventListener('change',start);
  return()=>{
   motion.removeEventListener('change',start);
   stop();
  };
 },[onReady]);

 return <div className="guide-character" data-model={live?'live':'portrait'}>
  <img ref={portrait} className="guide-character-portrait" src="/guide/zundamon.png" alt=""/>
  <canvas hidden ref={layers} className="guide-character-portrait" aria-hidden="true"/>
  <canvas className="guide-character-canvas" ref={canvas} aria-hidden="true"/>
  <button className="guide-character-action" type="button" aria-label="和俊达萌打个招呼" onClick={greet}/>
  <span className="guide-character-reaction" role="status">{reaction}</span>
  {children}
 </div>;
}
