"use client";

import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useAtlas} from './atlas-frame';
import {useLayoutSession} from './layout-session';

const key='neocraft:guide-orb';
type Position={right:number;bottom:number};
const home:Position={right:16,bottom:92};

function clamp(p:Position){
  return {right:Math.max(10,Math.min(innerWidth-66,p.right)),
          bottom:Math.max(86,Math.min(innerHeight-118,p.bottom))};
}

export default function GuideOrb({unread}:{unread:number}){
  const desktop=useLayoutSession();
  const {showGuide,showReaderGuide}=useAtlas();
  const [position,move]=useState(home);
  const drag=useRef<{x:number;y:number;start:Position;id:number;moved:boolean}|null>(null);
  useEffect(()=>{
    const resize=()=>move(previous=>clamp(previous));
    const frame=requestAnimationFrame(()=>{
      try{
        const saved=JSON.parse(localStorage.getItem(key)??'null');
        if(Number.isFinite(saved?.right)&&Number.isFinite(saved?.bottom))move(clamp(saved));
      }catch{/* Storage is optional. */}
    });
    window.addEventListener('resize',resize);
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',resize);};
  },[]);
  if(desktop!==false||showGuide)return null;
  return createPortal(<button type="button" className="guide-orb" style={position}
    aria-label={unread?'问俊达萌，'+unread+' 条未读消息':'问俊达萌'} aria-controls="neocraft-guide"
    onPointerDown={e=>{
      if(!e.isPrimary||e.button!==0)return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX,y:e.clientY,start:position,id:e.pointerId,moved:false};
    }}
    onPointerMove={e=>{
      const d=drag.current;
      if(!d||d.id!==e.pointerId||!e.currentTarget.hasPointerCapture(e.pointerId))return;
      const dx=e.clientX-d.x,dy=e.clientY-d.y;
      if(!d.moved&&Math.hypot(dx,dy)<6)return;
      d.moved=true;
      move(clamp({right:d.start.right-dx,bottom:d.start.bottom-dy}));
    }}
    onPointerUp={e=>{
      if(drag.current?.id!==e.pointerId)return;
      if(drag.current.moved){
        try{localStorage.setItem(key,JSON.stringify(position));}catch{/* Session only. */}
      }
    }}
    onPointerCancel={()=>{drag.current=null;}}
    onClick={e=>{
      if(!e.detail||!drag.current?.moved)showReaderGuide(true);
      drag.current=null;
    }}>
      {unread>0&&<span aria-hidden="true">{unread>99?'99+':unread}</span>}
  </button>,document.body);
}
