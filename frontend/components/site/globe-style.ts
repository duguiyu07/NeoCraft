import type {Arc} from 'cobe';
import type {Point} from '@/lib/content';
import type {MapMarker} from '@/lib/community';

export const modes = [
  ['base','纯净点阵','COBE v2','dot'],['cdn','文化网络','CDN','node'],
  ['stickers','文化贴纸','Stickers','emoji'],['labels','地名签','Labels','label'],
  ['satellites','环绕星标','Satellites','orbit'],['polaroids','拍立得','Polaroids','photo'],
  ['live','动态徽章','Live Badge','live'],['flights','对读航线','Flights','flight'],
  ['interactive','互动名片','Interactive','card'],['analytics','内容占比','Analytics','ring'],
  ['pulse','呼吸光点','Pulse','pulse'],['weather','天气','Weather','weather'],
  ['bars','内容立柱','Bars','bar'],
] as const;
export const presets = [
  ['spirit','万物有灵','灵动贴纸','emoji'],['album','世界相册','相纸与底片','photo'],
  ['silk','文明之路','金色对读航线','flight'],['fire','星火人间','夜色微光','pulse'],
  ['atlas','文化图谱','地名与立柱','bar'],
] as const;
export const extras = [['number','原有数字'],['svg','手绘图章'],['round','圆形封面'],['avatar','作者头像']] as const;
export const designs = [...modes,...presets];
export type Kind = typeof designs[number][3] | typeof extras[number][0];
export type Style = {
  id:string; kind:Kind; links:'none'|'web'|'route'; badge:boolean; names:boolean;
  size:number; density:number; elevation:number; auto:boolean; speed:number;
  white:boolean; lines:boolean; moving:boolean; flat:boolean; samples:number; brightness:number; halo:number; shading:number;
  water:string; land:string; glow:string; arc:number; arcSpeed:number; night:boolean;
};
export const defaults:Style={id:'spirit',kind:'emoji',links:'none',badge:true,names:false,size:100,density:14,elevation:0,
  white:true,lines:false,auto:false,speed:3,moving:true,flat:false,samples:26000,brightness:1.85,halo:1,shading:.27,water:'',land:'',glow:'',arc:.18,arcSpeed:1,night:false};
export const key='neocraft.globe.v16';
export const sliders = {
  size:['标记大小',75,135,5],density:['标记密度',5,32,1],elevation:['悬浮高度',0,22,1],
  speed:['自转速度',1,9,1],samples:['点阵密度',8000,60000,1000],brightness:['点阵亮度',.5,4,.05],
  halo:['边缘光晕',0,1.6,.1],shading:['立体光照',0,1,.01],arc:['航线高度',.04,.48,.02],arcSpeed:['流动速度',.25,3,.25],
} as const;
export function loadStyle():Style {
  const s={...defaults};
  try {
    const data=JSON.parse(localStorage.getItem(key) || '{}');
    if(!data || (!designs.some(d=>d[0]===data.id)&&data.id!=='custom')) return s;
    if(![...designs.map(d=>d[3]),...extras.map(d=>d[0])].includes(data.kind)) return s;
    s.id=data.id;s.kind=data.kind;
    if(['web','route','none'].includes(data.links))s.links=data.links;
    for(const k of ['badge','names','auto','moving','flat','night','white','lines'] as const)if(typeof data[k]==='boolean')s[k]=data[k];
    for(const k of Object.keys(sliders) as (keyof typeof sliders)[]){
      const [,lo,hi]=sliders[k];
      if(Number.isFinite(data[k]))s[k]=Math.max(lo,Math.min(hi,data[k]));
    }
    for(const k of ['water','land','glow'] as const)if(/^#[\da-f]{6}$/i.test(data[k]))s[k]=data[k];
  } catch {return s;}
  return s;
}
export function choose(id:string, previous:Style):Style {
  const d=designs.find(item=>item[0]===id)!;
  const s={...defaults,id,kind:d[3],white:previous.white,lines:previous.lines,flat:previous.flat,auto:previous.auto,speed:previous.speed};
  s.links=id==='cdn'?'web':s.kind==='flight'?'route':'none';
  s.badge=['stickers','spirit','labels','album','interactive'].includes(id);
  if(id==='album')Object.assign(s,{size:115,density:9,water:'#e8e3ce',land:'#3a665d',elevation:8});
  if(id==='silk')Object.assign(s,{night:true,water:'#102832',land:'#92b5ad',glow:'#d1a566',arc:.28});
  if(id==='fire')Object.assign(s,{night:true,water:'#04121e',land:'#326675',glow:'#3c94ae',size:115,halo:1.3});
  if(id==='atlas')Object.assign(s,{names:true,water:'#f0e8d4',land:'#8d9e83',size:105});
  if(id==='base')s.density=32;
  if(id==='stickers')s.size=90;
  if(id==='weather'||id==='polaroids')s.density=10;
  return s;
}

// The same three editorial comparisons as the textile atlas. These are not journeys or user locations.
const routes:Arc[]=[
  {from:[32,120.86],to:[35,136]},{from:[25.9,100.12],to:[23,72]},{from:[26.2,107.8],to:[-7,110]},
];
export function connections(markers:MapMarker[],links:Style['links']):Arc[]{
  if(links==='none')return [];
  const pair=(m:MapMarker):[number,number]=>[m.location.latitude,m.location.longitude];
  if(links==='web'){
    const cells=new Map<string,MapMarker>();
    for(const m of markers){
      const [y,x]=pair(m),key=Math.round(y/12)+'/'+Math.round(x/12);
      if(!cells.has(key))cells.set(key,m);
    }
    const nodes=[...cells.values()].sort((a,b)=>pair(a)[1]-pair(b)[1]);
    return nodes.slice(1,26).map((m,i)=>({from:pair(nodes[i]),to:pair(m)}));
  }
  const works=new Map<string,MapMarker[]>();
  for(const m of markers)if(m.slug.startsWith('cine:')){
    const id=m.slug.split(':')[1];works.set(id,[...(works.get(id)??[]),m]);
  }
  return [...routes,...[...works.values()].filter(g=>g.length===2).slice(0,9).map(g=>({from:pair(g[0]),to:pair(g[1])}))];
}
const pi=Math.PI;
export function scaleAt(aspect:number,flat:number,normal:number){
  const k=Math.max(1-flat,.01);
  const fit=Math.min(aspect*k/Math.sin(Math.min(k*pi,pi/2)),k/Math.sin(k*pi/2));
  const scale=normal*(1-flat)+flat*1.13*Math.min(aspect,1);
  return {scale,projection:scale*.4*fit/Math.min(aspect,1)};
}
// COBE v2 uses a curved surface of radius .8 / k during unrolling.
export function flatPoint([lng,lat]:Point,[cx,cy]:Point,w:number,h:number,flat:number,normal:number){
  const k=Math.max(.01,1-flat),tilt=k*cy*pi/180;
  const u=k*lat*pi/180,v=k*((lng-cx+540)%360-180)*pi/180;
  const x=Math.cos(u)*Math.sin(v),y=Math.sin(u),z=Math.cos(u)*Math.cos(v);
  if(Math.sin(tilt)*y+Math.cos(tilt)*z<0)return null;
  const r=scaleAt(w/h,flat,normal).projection*h/k;
  return {x:w/2+x*r,y:h/2-(Math.cos(tilt)*y-Math.sin(tilt)*(z+k-1))*r};
}
