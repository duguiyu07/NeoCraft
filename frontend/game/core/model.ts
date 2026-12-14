import {z} from 'zod';
import {level,paperWork} from './paper';

export const patterns = {flower:'团花', ring:'铜钱', star:'八角星'};
const design = z.object({
  pattern:z.enum(['flower','ring','star']),
  knots:z.array(z.number().int().min(0).max(24)).min(1).max(25),
  dips:z.number().int().min(1).max(5),
});
const cloth = z.object({revision:z.number(), design, createdAt:z.number()});
export const works = z.array(cloth);
export const location = z.object({
  scene:z.enum(['town','studio','paper']), x:z.number(), y:z.number(), version:z.number(),
});
export const save = z.object({
  member:z.string(), revision:z.number(), xp:z.number(), location,
  stage:z.enum(['new','accepted','supplied','taught','crafted','done']),
  cotton:z.number(), collected:z.boolean(), count:z.number(), creations:works,
  levels:z.array(level).min(1),paper:z.array(paperWork),
});
export type Save = z.infer<typeof save>;
export type Design = z.infer<typeof design>;
export type Cloth = z.infer<typeof cloth>;
export type Place = z.infer<typeof location>;
export type SceneId = Place['scene'];
export type Point = Pick<Place,'x'|'y'>;
export type Action = 'accept'|'collect'|'learn'|'craft'|'complete';
export type Target = 'vendor'|'stall'|'door'|'exit'|'teacher'|'vat'|'shop'|'artist'|'bench';

export function title(s:Save) {
  if(s.paper.length===s.levels.length)return '窗花巧手';
  return s.xp?'见习学徒':'初来乍到';
}

export function objective(s: Save, scene: SceneId): [Target, string] {
  if(scene==='paper'){
    if(!s.paper.length)return ['artist','找剪纸师傅学艺'];
    if(s.paper.length<s.levels.length)return ['bench','挑战第 '+(s.paper.length+1)+' 幅窗花'];
    return ['exit','返回百艺镇'];
  }
  if(s.stage==='done'&&!s.cotton&&s.paper.length<s.levels.length&&scene==='town')return ['shop','去窗花铺挑战剪纸'];
  switch(s.stage) {
    case 'new': return [scene==='town'?'vendor':'exit','找布商阿伯聊聊'];
    case 'accepted': return [scene==='town'?'stall':'exit','去布摊取一方白布'];
    case 'supplied': return scene==='town'?['door','带白布去扎染工坊']:['teacher','向阿蓝师傅学艺'];
    case 'taught': return scene==='town'?['door','回扎染工坊']:['vat','到染缸边动手扎染'];
    case 'crafted': return [scene==='town'?'vendor':'exit','回去给阿伯看看作品'];
    case 'done':
      if (s.cotton) return scene==='town'?['door','去工坊自由创作']:['vat','再染一方花布'];
      return [scene==='town'?'stall':'exit','到布摊取布，再染一方'];
  }
}

export function toggleKnot(knots:number[], id:number) {
  return knots.includes(id) ? knots.filter(k=>k!==id) : [...knots,id];
}
