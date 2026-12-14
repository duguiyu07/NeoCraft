import type {Point} from './model';

// A full stride is two steps. Drive the gait from displacement so a slow frame or
// another click changes neither the foot in contact nor the distance per step.
export function heading(from:Point,to:Point) {
  const dx=to.x-from.x,dy=to.y-from.y;
  if(Math.abs(dy)>Math.abs(dx)*1.45) return dy<0?'back':'front';
  return dx<0?'left':'right';
}
export function walkFrame(distance:number) {
  return Math.floor(distance/24)%8;
}
