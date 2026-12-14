import {z} from 'zod';
import town from './town.json';
import studio from './studio.json';
import paper from './paper.json';
import type {Point,SceneId,Target} from '../core/model';

export type Hotspot = {
  id:Target; name:string; x:number; y:number; stop:Point;
  hit:[number,number,number,number];
  actor?:{frame:number;x:number;y:number};
};

type MapData = {name:string; background:string; spawn:Point; floor:[number,number][]; spots:Hotspot[]};
const point=z.object({x:z.number(),y:z.number()});
const mapObject=point.extend({name:z.string(),width:z.number(),height:z.number(),polygon:z.array(point).optional()});
const labels = {vendor:'布商阿伯',stall:'布摊',door:'扎染工坊',exit:'回小镇',teacher:'阿蓝师傅',vat:'染缸',
  shop:'窗花铺',artist:'剪纸师傅',bench:'剪纸台'};
const actors:Partial<Record<Target,number>>={vendor:1,teacher:2,artist:3};

// Tiled objects are in native image pixels. The engine and cloud saves use a fixed 1600 × 900 world.
function loadMap(name:string, data:typeof town, targets:Target[]):MapData {
  const background=z.string().regex(/^\.\.\/\.\.\/public\/game\/[a-z-]+\.webp$/).parse(
    data.layers.find(layer=>layer.name==='background')?.image).replace('../../public','');
  const objects=z.array(mapObject).parse(data.layers.find(layer=>layer.name==='game')?.objects);
  function get(key:string){
    const obj=objects.find(o=>o.name===key);
    if(!obj)throw Error('缺少地图对象 '+name+' / '+key);
    return obj;
  }
  const x=(n:number)=>Math.round(n*1600/data.width);
  const y=(n:number)=>Math.round(n*900/data.height);
  function pos(key:string){const o=get(key);return {x:x(o.x),y:y(o.y)};}
  const area=get('floor');
  if(!area.polygon || area.polygon.length<3)throw Error('缺少可行走区域');
  return {
    name, background, spawn:pos('spawn'), floor:area.polygon.map(p=>[x(area.x+p.x),y(area.y+p.y)]),
    spots:targets.map(id=>{
      const hit=get(id+'.hit');
      const actor=actors[id]?{frame:actors[id],...pos(id+'.actor')}:undefined;
      return {id,name:labels[id],...pos(id),actor,stop:pos(id+'.stop'),
        hit:[x(hit.x),y(hit.y),x(hit.width),y(hit.height)]};
    }),
  };
}

export const scenes:Record<SceneId,MapData>={
  town:loadMap('百艺镇',town,['vendor','stall','door','shop']),
  studio:loadMap('扎染工坊',studio,['exit','teacher','vat']),
  paper:loadMap('窗花铺',paper,['exit','artist','bench']),
};

export function walkable(scene:SceneId, p:Point):Point {
  const floor=scenes[scene].floor;
  let inside=true, distance=Infinity, best=p;
  floor.forEach(([x,y],i)=>{
    const [bx,by]=floor[(i+1)%floor.length];
    const dx=bx-x,dy=by-y;
    if (dx*(p.y-y)-dy*(p.x-x)<0) inside=false;
    const t=Math.max(0,Math.min(1,((p.x-x)*dx+(p.y-y)*dy)/(dx*dx+dy*dy)));
    const q={x:x+t*dx,y:y+t*dy};
    const d=Math.hypot(q.x-p.x,q.y-p.y);
    if(d<distance){distance=d;best=q;}
  });
  return inside?p:best;
}
