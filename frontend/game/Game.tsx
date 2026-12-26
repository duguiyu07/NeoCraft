'use client';

import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import {useMember} from '@/components/site/member-session';
import {platform} from './bridge/platform';
import {scenes} from './config/scenes';
import {dialogue} from './core/dialogue';
import type {Action,Cloth,Design,Point,Target} from './core/model';
import Stage from './ui/Stage';
import {Bag,Handbook,Result} from './ui/Collection';
import {TieDye} from './minigames/TieDye';
import {PaperCut} from './minigames/PaperCut';
import type {Attempt} from './core/paper';

type Panel = Target|'book'|'bag'|'reward'|'dye'|'result'|'inspect'|'cut';
type Entry = Awaited<ReturnType<typeof platform.start>>;

export default function Game(){
  const {user}=useMember();
  const [entry,setEntry]=useState<Entry>();
  const [failed,setFailed]=useState(false);
  const id=user?.id??'guest';
  useEffect(()=>{
    let active=true;
    void platform.start(id).then(data=>{if(active)setEntry(data);}).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[id]);
  if(!entry||entry.state.member!==id)return <div className="loading">{failed?
    <button onClick={()=>location.reload()}>未能读取存档，点击重试</button>:'正在翻开百艺录…'}</div>;
  return <Adventure key={id} entry={entry} nickname={entry.author?.nickname||user?.username||'游客'}/>;
}

function Adventure({entry,nickname}:{entry:Entry;nickname:string}) {
  const [state,setState]=useState(entry.state);
  const [place,setPlace]=useState(state.location);
  const [panel,open]=useState<Panel|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [selected,select]=useState<Cloth>();
  const [level,setLevel]=useState(1);
  const [paperPage,setPaperPage]=useState(false);
  const [muted,mute]=useState(false);
  const audio=useRef<AudioContext|null>(null);
  const version=useRef(place.version);
  const pending=useRef(Promise.resolve());
  const modal=useRef<HTMLDivElement>(null);
  useEffect(()=>()=>{void audio.current?.close();},[]);
  useEffect(()=>{modal.current?.focus();},[panel]);

  function chime(high=false){
    if(muted||!window.AudioContext)return;
    const ctx=audio.current??=new AudioContext();
    if(ctx.state==='suspended')void ctx.resume();
    (high?[523,659,784,1046]:[440,659]).forEach((hz,i)=>{
      const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+.087*i;
      osc.frequency.value=hz;
      gain.gain.setValueAtTime(.045,t);
      gain.gain.exponentialRampToValueAtTime(.0001,t+.42);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);osc.stop(t+.43);
    });
  }

  function arrive(p:Point,id?:Target){
    const scene=id==='exit'?'town':id==='door'?'studio':id==='shop'?'paper':place.scene;
    const point=scene===place.scene?p:id==='exit'&&place.scene==='paper'?{x:604,y:601}:scenes[scene].spawn;
    pending.current=pending.current.then(async()=>{
      const saved=await platform.move(state.member,{scene,...point,version:version.current});
      version.current=saved.version;
    }).catch(()=>setError('位置未同步，请刷新读取最新存档。'));
    if(scene!==place.scene)setPlace({scene,...point,version:version.current});
    else if(id==='bench')startCut();
    else if(id)open(id);
    if(id)chime();
  }

  async function submit(action:Action,design?:Design){
    if(busy)return;
    setBusy(true);
    try {
      const next=await platform.commit(state,action,design);
      setState(next);
      if(action==='craft'){select(next.creations[0]); open('result');}
      else open(action==='complete'?'reward':null);
      chime(true);
    }catch(e){setError(e instanceof Error?e.message:'暂时无法保存，稍后再试');}
    finally{setBusy(false);}
  }

  function startCut(id=Math.min(state.levels.length,state.paper.length+1)){
    setLevel(id);open('cut');
  }
  function handbook(paper:boolean){
    setPaperPage(paper);open('book');
  }
  async function submitPaper(attempt:Attempt){
    if(busy)return false;
    setBusy(true);
    try{
      setState(await platform.paper(state,attempt));
      chime(true);
      return true;
    }catch(e){setError(e instanceof Error?e.message:'保存窗花失败，请重试');return false;}
    finally{setBusy(false);}
  }

  const line=panel&&panel!=='cut'&&panel!=='dye'&&panel!=='book'&&panel!=='bag'&&panel!=='result'&&panel!=='inspect'?
    dialogue(panel,state):null;
  function close(){if(!busy)open(null);}
  function proceed(){
    if(line?.action==='dye') open('dye');
    else if(line?.action==='cut') startCut();
    else if(line?.action)void submit(line.action);
    else close();
  }
  return <main className="adventure">
    <Stage key={place.scene} place={place} state={state} blocked={!!panel} muted={muted} toggle={()=>mute(!muted)} arrive={arrive}
      open={id=>id==='book'?handbook(place.scene==='paper'||(!state.collected&&state.paper.length>0)):open(id)}/>
    {panel&&<div className={'scrim'+(line?' conversation':'')} onKeyDown={e=>{if(e.key==='Escape')close();}}>
      <div className={'paper '+panel} role="dialog" aria-modal="true" ref={modal} tabIndex={-1}
        aria-label={line?.speaker??({cut:'窗花挑战',dye:'扎染',bag:'行囊',book:'百艺录',result:'新作品',inspect:'作品'} as Record<string,string>)[panel]}>
        <button className="close" disabled={busy} onClick={close} aria-label="关闭"><X size={19}/></button>
        {line&&<div className="dialogue">
          {line.portrait&&<div className={'portrait '+line.portrait}/>}
          <section><h2>{line.speaker}</h2><p>{line.words}</p>
            <div className="actions"><button onClick={proceed} disabled={busy}>{line.button??'知道了'}</button></div></section>
        </div>}
        {panel==='dye'&&<TieDye busy={busy} finish={design=>submit('craft',design)}/>}
        {panel==='cut'&&<PaperCut state={state} initial={level} busy={busy} finish={submitPaper} read={()=>handbook(true)} close={close}/>}
        {(panel==='result'||panel==='inspect')&&selected&&<Result cloth={selected} fresh={panel==='result'} read={()=>handbook(false)}
          close={()=>open(panel==='inspect'?'bag':null)}/>}
        {panel==='bag'&&<Bag state={state} nickname={nickname} avatar={entry.author?.avatarUrl} replay={startCut}
          inspect={cloth=>{select(cloth);open('inspect');}}/>}
        {panel==='book'&&<Handbook state={state} initialPaper={paperPage}/>}
      </div>
    </div>}
    {error&&<div className="error" role="alert">{error}
      <button onClick={()=>location.reload()}>刷新</button><button onClick={()=>setError('')}>关闭</button>
    </div>}
  </main>;
}
