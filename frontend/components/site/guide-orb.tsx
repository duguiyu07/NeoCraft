'use client';

import {useEffect,useRef,useState} from 'react';
import {usePathname, useSearchParams} from 'next/navigation';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {useMember} from './member-session';
import {useAtlas} from './atlas-frame';
import {useLayoutSession} from './layout-session';

const key='neocraft:guide-orb';
type Position={left:boolean;bottom:number};
function clamp(n:number){
  const nav=document.querySelector('.community-bottom-nav')?.getBoundingClientRect().height??0;
  return Math.max(nav+12,Math.min(innerHeight-144,n));
}

export default function GuideOrb({unread}:{unread:number}){
  const {user}=useMember();
  const desktop=useLayoutSession();
  const path=usePathname();
  const view=useSearchParams().get('view');
  const editing=path==='/mine/'&&(view==='permissions'||view==='passport');
  const {showGuide,showReaderGuide,expanded,selection,craftSlot}=useAtlas();
  const [feedVisible,setFeedVisible]=useState(false);
  const home=path==='/'&&!expanded&&!selection&&desktop===false;
  useEffect(()=>{
    if(!home||!craftSlot)return;
    const feed=document.getElementById('interests');
    if(!feed)return;
    const observer=new IntersectionObserver(([entry])=>setFeedVisible(entry.isIntersecting));
    observer.observe(feed);
    return ()=>observer.disconnect();
  },[home,craftSlot]);
  const [position,move]=useState<Position>({left:false,bottom:96});
  const drag=useRef<{x:number;y:number;start:Position;id:number;moved:boolean}|null>(null);
  useEffect(()=>{
    const resize=()=>move(p=>({...p,bottom:clamp(p.bottom)}));
    const frame=requestAnimationFrame(()=>{
      try{
        const saved=user&&JSON.parse(localStorage.getItem(key)??'null');
        if(Number.isFinite(saved?.bottom))move({left:saved.left??saved.right>innerWidth/2,bottom:clamp(saved.bottom)});
      }catch{/* Memory only */}
    });
    window.addEventListener('resize',resize);
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',resize);};
  },[user]);
  if(desktop!==false||showGuide||editing||(home&&feedVisible))return null;
  return createPortal(<div className="neo-dock" style={{bottom:position.bottom,[position.left?'left':'right']:10}}
    onPointerDown={e=>{
      if(!e.isPrimary||e.button!==0)return;
      (e.target as Element).closest('button')?.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX,y:e.clientY,start:position,id:e.pointerId,moved:false};
    }}
    onPointerMove={e=>{
      const d=drag.current;
      if(!d||e.pointerId!==d.id)return;
      if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<6)return;
      d.moved=true;
      const x=d.start.left?10:innerWidth-66;
      e.currentTarget.style.translate=(Math.max(10,Math.min(innerWidth-66,x+e.clientX-d.x))-x)+'px '+(d.start.bottom-clamp(d.start.bottom+d.y-e.clientY))+'px';
    }}
    onPointerUp={e=>{
      const d=drag.current;
      if(!d||d.id!==e.pointerId)return;
      d.id=-1;
      e.currentTarget.style.translate='';
      if(!d.moved)return;
      const next={left:e.clientX<innerWidth/2,bottom:clamp(d.start.bottom+d.y-e.clientY)};
      move(next);
      try{if(user)localStorage.setItem(key,JSON.stringify(next));}catch{}
    }}
    onPointerCancel={e=>{drag.current=null;e.currentTarget.style.translate='';}}
    onClickCapture={e=>{
      if(e.detail&&drag.current?.moved){e.stopPropagation();e.preventDefault();}
      drag.current=null;
    }}>
    <button type="button" className="guide-orb" aria-label={unread?'问Neo，'+unread+' 条未读消息':'问Neo'}
      aria-controls="neocraft-guide" onClick={()=>{window.dispatchEvent(new Event('neo-reopen'));showReaderGuide(true);}}>
      {unread>0&&<span>{unread>99?'99+':unread}</span>}
    </button>
  </div>,document.body);
}

export function SheetHeader({close}:{close:()=>void}){
  const header=useRef<HTMLDivElement>(null);
  const [height,setHeight]=useState(50);
  useEffect(()=>{
    const panel=header.current!.parentElement!;
    const viewport=window.visualViewport;
    function update(){
      const bottom=Math.max(0,innerHeight-(viewport?.height??innerHeight)-(viewport?.offsetTop??0));
      panel.style.setProperty('--keyboard',bottom+'px');
      panel.style.setProperty('--sheet-height',height/100+'');
    }
    update();
    viewport?.addEventListener('resize',update);
    viewport?.addEventListener('scroll',update);
    return ()=>{
      viewport?.removeEventListener('resize',update);
      viewport?.removeEventListener('scroll',update);
      panel.style.removeProperty('--keyboard');
      panel.style.removeProperty('--sheet-height');
    };
  },[height]);
  return <div ref={header} className="neo-sheet-header">
    <button className="companion-close" aria-label="收起陪读" onClick={close}><X size={18}/></button>
    <input type="range" aria-label="调节对话高度" min={30} max={90} value={height}
      onChange={e=>setHeight(+e.target.value)} onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);}}
      onPointerMove={e=>{
        if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
        const bottom=header.current!.parentElement!.getBoundingClientRect().bottom;
        setHeight(Math.round(Math.max(30,Math.min(90,100*(bottom-e.clientY+18)/(bottom-(visualViewport?.offsetTop??0))))));
      }}/>
  </div>;
}
