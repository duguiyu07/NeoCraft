"use client";

import {useEffect,useRef,useState} from 'react';
import {Layers, X, RotateCcw, ChevronLeft, ChevronRight, Map as MapIcon, Globe2} from 'lucide-react';
import {choose, defaults, designs, extras, key, loadStyle, modes, presets, sliders, type Style} from './globe-style';
import './globe-wardrobe.css';
import {useAtlas} from './atlas-frame';
import type {Entry} from '@/lib/content';

const previews:Record<string,string>={dot:'⠿',node:'✣',emoji:'🏺',label:'南通',orbit:'🛰️',photo:'🌄',live:'● LIVE',flight:'✈',card:'▧ 详',ring:'◔',pulse:'◎',weather:'🌦️',bar:'▂▅▇',spirit:'🪭',album:'🎴',silk:'⌒✦',fire:'✺',atlas:'▅▂▆'};
const kinds=[...modes.map(d=>[d[3],d[1]]),...extras];
export function GlobeWardrobe({apply,unfold}:{apply:(s:Style,entries:Entry[])=>void;unfold:number}){
  const {entries}=useAtlas();
  const [style,setStyle]=useState<Style>(loadStyle);
  const [open,setOpen]=useState(false),[tab,setTab]=useState(0);
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const [seen,setSeen]=useState(unfold);
  if(seen!==unfold){setSeen(unfold);if(style.flat)setStyle({...style,flat:false})}
  useEffect(()=>{
    apply(style,entries);
    try{localStorage.setItem(key,JSON.stringify(style))}catch{/* session only */}
  },[apply,style,entries]);
  function save(s:Style){setStyle(s)}
  function adjust(changes:Partial<Style>){save({...style,...changes})}
  useEffect(()=>{
    if(!open)return;
    function outside(e:PointerEvent){if(!root.current?.contains(e.target as Node))setOpen(false)}
    function escape(e:KeyboardEvent){if(e.key==='Escape'){e.stopPropagation();setOpen(false);trigger.current?.focus()}}
    document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape,true);
    return ()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true)}
  },[open]);
  const index=designs.findIndex(d=>d[0]===style.id);
  const label=designs[index]?.[1]??'自由搭配';
  function step(n:number){const i=(Math.max(0,index)+n+designs.length)%designs.length;save(choose(designs[i][0],style));setTab(i<13?0:1)}
  const toggle=(id:'badge'|'names'|'auto'| 'moving'|'night'|'white'|'lines',title:string)=><label key={id}>{title}<input type="checkbox" checked={style[id]} onChange={e=>adjust({[id]:e.target.checked,...(id==='night'?{white:false}:{})})}/></label>;
  const range=(id:keyof typeof sliders)=>{
    const [title,min,max,step]=sliders[id];
    return <label key={id}>{title}<input type="range" min={min} max={max} step={step} value={style[id]} onChange={e=>adjust({[id]:+e.target.value})}/><output>{style[id]}</output></label>
  };
  const note=style.kind==='weather'?'天气演示 · 非实时':style.kind==='live'?'动态演示 · 非直播':style.lines&&style.links==='web'?'地点连线示意':style.lines&&style.links==='route'?'工艺对读路线':style.kind==='avatar'?'无头像时使用图章':style.kind==='ring'?'占当前地图内容比例':style.kind==='bar'?'柱高代表内容数量':'';
  return <div className="nc16" ref={root} onKeyDown={e=>e.stopPropagation()}>
    <button ref={trigger} type="button" aria-label="地球外观" aria-expanded={open} className="nc16-trigger" onClick={()=>setOpen(!open)}><Layers size={17}/>{label}</button>
    {note&&<div className="nc16-note">{note}</div>}
    {open&&<section aria-label="地球外观设置" className="nc16-panel">
      <div className="nc16-head"><strong>地球外观</strong><button aria-label="恢复默认" title="恢复默认" onClick={()=>save({...defaults})}><RotateCcw size={16}/></button><button aria-label="关闭外观" onClick={()=>setOpen(false)}><X size={18}/></button></div>
      <div className="nc16-quick">{toggle('white','白色球面')}{toggle('lines','显示连线')}</div>
      <div className="nc16-tabs">{['效果 13','预设 5','自定义'].map((s,i)=><button key={i} aria-pressed={tab===i} onClick={()=>setTab(i)}>{s}</button>)}</div>
      <div className="nc16-scroll" key={tab}>
      {tab<2?<div className="nc16-grid">{(tab===0?modes:presets).map(([id,text,desc,kind])=><button key={id} data-design={id} title={desc} aria-pressed={style.id===id} onClick={()=>{save(choose(id,style));if(matchMedia('(max-width:760px)').matches)setOpen(false)}}>
        <i aria-hidden="true">{previews[id]??previews[kind]}</i>{text}</button>)}</div>:<>
        <label>地点标记<select value={style.kind} onChange={e=>adjust({kind:e.target.value as Style['kind'],id:'custom'})}>{kinds.map(([v,s])=><option key={v} value={v}>{s}</option>)}</select></label>
        <label>连接方式<select value={style.links} onChange={e=>adjust({links:e.target.value as Style['links'],lines:e.target.value!=='none',id:'custom'})}><option value="none">无连线</option><option value="route">对读航线</option><option value="web">文化网络</option></select></label>
        {toggle('names','显示地名')}{toggle('badge','数量角标')}{toggle('moving','动态航线')}{toggle('auto','自动旋转')}{!style.white&&toggle('night','深色球面')}
        {range('size')}{range('density')}{range('elevation')}{range('speed')}
        <details><summary>高级设置</summary>{style.white&&<p>手动选色会退出白色球面。</p>}
        {(['water','land','glow'] as const).map((k,i)=><label key={k}>{['球体颜色','陆地点阵','光晕颜色'][i]}<input type="color" value={style[k]||['#c2ded6','#17544a','#64ad9e'][i]} onChange={e=>adjust({[k]:e.target.value,white:false})}/></label>)}
        {range('samples')}{range('brightness')}{range('halo')}{range('shading')}{range('arc')}{range('arcSpeed')}
        </details><p>球面设置和航线用于远景。放大进入地形，选点与发帖维持原样。减少动态效果开启时暂停连续动画。</p>
      </>}
      </div>
      <div className="nc16-nav"><button aria-label="上个外观" onClick={()=>step(-1)}><ChevronLeft size={17}/></button><button aria-label={style.flat?'返回球体':'展开平面'} onClick={()=>adjust({flat:!style.flat})}>{style.flat?<Globe2 size={16}/>:<MapIcon size={16}/>}{style.flat?'返回球体':'平面 · 实验'}</button><button aria-label="下个外观" onClick={()=>step(1)}><ChevronRight size={17}/></button></div>
    </section>}
  </div>
}


