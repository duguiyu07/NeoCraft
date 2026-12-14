import {useId,useState} from 'react';
import {Check, Droplets, RotateCcw, Scissors} from 'lucide-react';
import {patterns,toggleKnot,type Design} from '../core/model';

const colors=['#fcf1d8','#72a9bd','#387f9e','#245a86','#193f70','#132956'];
const grid=Array.from({length:25},(_,i)=>i);
// Optional stencils leave room for freehand designs.
const samples=[
  {name:'山茶',pattern:'flower',knots:[2,6,8,10,12,14,16,18,22],dips:3},
  {name:'水波',pattern:'ring',knots:[0,2,4,6,8,10,12,14,16,18,20,22,24],dips:2},
  {name:'星河',pattern:'star',knots:[0,4,6,8,12,16,18,20,24],dips:5},
] as const;

function Motif({pattern}:{pattern:Design['pattern']}) {
  return <g fill="none" stroke="currentColor" strokeWidth="2.6">
    <circle r="5" fill="currentColor"/>
    {pattern==='ring'?<>
      <circle r="16" strokeWidth="6"/><circle r="27" strokeDasharray="5 3"/><circle r="32"/>
    </>:Array.from({length:8},(_,i)=><g key={i} transform={'rotate('+i*45+')'}>
      {pattern==='star'?<path d="M0 -6 L-5 -16 L0 -34 L5 -16 Z" fill="currentColor"/>:
        <path d="M0 -8 Q-13 -24 0 -30 Q13 -24 0 -8Z"/>}
      <circle cy="-33" r="1.7" fill="currentColor"/>
    </g>)}
  </g>;
}

export function Fabric({design,preview=false}:{design:Design;preview?:boolean}) {
  const id=useId().replaceAll(':','');
  return <svg className="fabric" viewBox="0 0 400 400" role="img" aria-label={patterns[design.pattern]+'纹样，浸染'+design.dips+'次'}>
    <defs>
      <radialGradient id={id+'halo'}>
        <stop offset="0%" stopColor="#f4fbff" stopOpacity=".32"/>
        <stop offset="67%" stopColor="#d2edff" stopOpacity=".15"/>
        <stop offset="100%" stopColor="white" stopOpacity="0"/>
      </radialGradient>
      <filter id={id} x="-5%" width="110%" y="-5%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency=".065" numOctaves="3" seed={design.knots.length}/>
        <feDisplacementMap in="SourceGraphic" scale="7" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
      <pattern id={id+'thread'} width="4" height="4" patternUnits="userSpaceOnUse">
        <path d="M0 0H4M0 0V4" stroke="#ffffff" opacity=".15"/>
        <path d="M0 2H4M2 0V4" stroke="#132956" opacity=".08"/>
      </pattern>
    </defs>
    <rect width="400" height="400" fill={colors[design.dips]}/>
    <g color={design.dips?'#fffbed':'#416f80'} filter={preview?undefined:'url(#'+id+')'}>
      <rect x="6" y="6" width="388" height="388" stroke="currentColor" fill="none" strokeWidth="3" strokeDasharray="5 5"/>
      {design.knots.map(n=><g key={n} transform={'translate('+(40+n%5*80)+' '+(40+Math.floor(n/5)*80)+')'}>
        {design.dips>0 && <circle r="44" fill={'url(#'+id+'halo)'}/>}
        <Motif pattern={design.pattern}/>
      </g>)}
    </g>
    <rect width="400" height="400" fill={'url(#'+id+'thread)'}/>
  </svg>;
}

export function TieDye({finish,busy}:{finish:(d:Design)=>void;busy:boolean}) {
  const [pattern,setPattern]=useState<Design['pattern']>('flower');
  const [knots,setKnots]=useState<number[]>([]);
  const [step,setStep]=useState(0);
  const [dips,setDips]=useState(0);
  const [tied,setTied]=useState<number[]>([]);
  const [index,setIndex]=useState(-1);
  const sample=samples[index];
  const correct=sample && sample.knots.every(n=>knots.includes(n)) && sample.knots.length===knots.length && sample.pattern===pattern;
  const design={pattern,knots,dips};
  function touch(i:number) {
    if(step===0) setKnots(toggleKnot(knots,i));
    if(step===2) setTied(tied.filter(k=>k!==i));
  }
  return <div className="craft">
    <div className={'loom step'+step}>
      <Fabric preview design={{...design,knots:knots.filter(k=>!tied.includes(k))}}/>
      {step===1 && <div className="water" key={dips}/>}
      <div className="stitches">{grid.map(i=><button key={i} aria-label={(step===2?'解结':'扎结')+(i+1)}
        data-knot={tied.includes(i)} aria-pressed={knots.includes(i)} data-guide={step===0 && sample?.knots.some(k=>k===i)}
        disabled={step===1 || (step===2&&!tied.includes(i))} onClick={()=>touch(i)}>
        {tied.includes(i)?'✤':step===0&&!knots.includes(i)?'＋':''}
      </button>)}</div>
    </div>
    <section>
      <small>白族扎染技艺　/　{step+1} · 3</small>
      <h2>{['扎出花样','浸入靛蓝','解结展布'][step]}</h2>
      {step===0&&<div className="stencils">
        {['自由',...samples.map(s=>s.name)].map((name,i)=><button key={name} aria-pressed={index===i-1}
          onClick={()=>setIndex(i-1)}>{name}</button>)}
      </div>}
      {sample&&<div className="reference">
        <Fabric preview design={{...sample,knots:[...sample.knots]}}/>
        <span>{sample.name} · {patterns[sample.pattern]} · {sample.dips} 染<br/>
          {!correct?'虚线圈是花样的位置，也可自由发挥。':step===0?'扎结位置都对上了！':
            dips===sample.dips?'花样和蓝色都对上了！':dips>sample.dips?'比样布更深一分。':'比样布更浅一些。'}</span>
      </div>}
      {step===0 && <>
        {!sample&&<p>选一种扎法，再点白布上的位置。扎得紧的地方不易吃色，拆开时便会留白。</p>}
        <div className="choices">{(Object.keys(patterns) as Design['pattern'][]).map(key=>
          <button key={key} aria-pressed={key===pattern} onClick={()=>setPattern(key)}>{patterns[key]}</button>)}</div>
        <div className="actions">
          <button className="quiet" onClick={()=>setKnots([])}><RotateCcw size={16}/>重选</button>
          <button disabled={!knots.length} onClick={()=>{setTied(knots);setStep(1);}}>扎紧 · {knots.length} 处</button>
        </div>
      </>}
      {step===1 && <>
        <p>每次浸染、晾氧后，蓝色就深一分。试试让布面停在你喜欢的颜色。</p>
        <div className="shades">{colors.slice(1).map((color,i)=><i key={color} style={{background:color}}>{i+1===dips&&<Check size={18}/>}</i>)}</div>
        <div className="actions">
          <button disabled={dips===5} onClick={()=>setDips(dips+1)}><Droplets size={17}/>浸染 {dips}/5</button>
          <button className="quiet" disabled={!dips} onClick={()=>setStep(2)}>晾干</button>
        </div>
      </>}
      {step===2 && <>
        <p>{tied.length?'点开布上的每个线结，看一看蓝底下藏着什么。':'白花显出来了！这方花布可以收入行囊，随时取出来欣赏。'}</p>
        <div className="actions">{tied.length>0?<button onClick={()=>setTied([])}><Scissors size={17}/>解开剩余 {tied.length} 处</button>:
          <button disabled={busy} onClick={()=>finish(design)}>{busy?'正在收好…':'展开作品'}</button>}</div>
      </>}
      <footer>游戏中的纹样与浸染效果为简化示意。</footer>
    </section>
  </div>;
}
