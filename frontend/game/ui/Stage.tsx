import {useEffect,useRef,useState} from 'react';
import {ArrowRight, ArrowUpRight, BookOpen, Backpack, ScrollText, MessageCircle, MapPin, Volume2, VolumeX} from 'lucide-react';
import {objective,type Place,type Point,type Save,type Target} from '../core/model';
import {scenes} from '../config/scenes';
import type {createWorld} from '../engine/world';
import {Flower} from '../minigames/PaperCut';

type Props={
  place:Place;state:Save;blocked:boolean;muted:boolean;toggle:()=>void;
  arrive:(p:Point,id?:Target)=>void;
  open:(id:'bag'|'book')=>void;
};

export default function Stage({place,state,blocked,arrive,open,muted,toggle}:Props){
  const board=useRef<HTMLDivElement>(null);
  const world=useRef<ReturnType<typeof createWorld>|null>(null);
  const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
  const map=scenes[place.scene];
  const [target,message]=objective(state,place.scene);
  const latestCut=state.paper[0];
  const paperMission=place.scene==='paper'||target==='shop';
  const latest=useRef(arrive);
  useEffect(()=>{latest.current=arrive;},[arrive]);
  useEffect(()=>{
    let disposed=false;
    void import('../engine/world').then(({createWorld})=>{
      if(disposed || !board.current)return;
      world.current=createWorld(board.current,place,{
        ready:()=>setStatus('ready'),fail:()=>setStatus('error'),
        arrive:(p,id)=>latest.current(p,id),
      });
    }).catch(()=>{if(!disposed)setStatus('error');});
    return ()=>{disposed=true;world.current?.destroy();world.current=null;};
  },[place]);
  useEffect(()=>{if(status==='ready')world.current?.refresh();},[target,status]);
  useEffect(()=>{
    if(status!=='ready')return;
    const sync=()=>world.current?.pause(blocked||document.hidden);
    sync();
    document.addEventListener('visibilitychange',sync);
    return ()=>document.removeEventListener('visibilitychange',sync);
  },[blocked,status]);
  return <div className="stage" inert={blocked}>
    <div className="world" ref={board}>
      {place.scene==='paper'&&latestCut&&<div className="window-art">
        <Flower board={state.levels[latestCut.level-1]} mask={state.levels[latestCut.level-1].goal} palette={latestCut.palette}/>
      </div>}
      {status==='ready'&&map.spots.map(s=><button key={s.id} data-spot={s.id} className="spot"
        data-active={s.id===target} style={{left:s.x,top:s.y}} onClick={()=>world.current?.visit(s.id)}>
        {s.id===target?<b aria-hidden="true">!</b>:s.actor?<MessageCircle size={16}/>:<ArrowUpRight size={16}/>}{s.name}
      </button>)}
    </div>
    {status==='ready'?<>
      <div className="location"><MapPin size={17}/>{map.name}</div>
      <button className="mission" onClick={()=>world.current?.visit(target)}>
        <ScrollText size={29}/><span><small>{paperMission?'窗花 · '+state.paper.length+' / '+state.levels.length:state.stage==='done'?'自由游历':'初遇 · 一方蓝白'}</small>{message}</span><ArrowRight size={19}/>
      </button>
      {place.scene!=='town'&&target!=='exit'&&<button className="leave" onClick={()=>world.current?.visit('exit')}>回小镇</button>}
      <div className="tools">
        <button className="audio" aria-label={muted?'开启音效':'关闭音效'} onClick={toggle}>{muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</button>
        <button onClick={()=>open('book')}><BookOpen/>百艺录</button>
        <button onClick={()=>open('bag')}><Backpack/>行囊</button>
      </div>
    </>:<div className="loading">{status==='loading'?'正在前往'+map.name+'…':<button onClick={()=>location.reload()}>场景加载失败，点击重试</button>}</div>}
  </div>;
}
