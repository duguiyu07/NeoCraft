import {guestQuest,guestPaper} from '../bridge/guest';
import {describe,expect,it} from 'vitest';
import {scenes,walkable} from '../config/scenes';
import {objective,save,toggleKnot} from './model';
import {cutMask, replay,solve} from './paper';
import {heading,walkFrame} from './gait';

const board={id:1,name:'六瓣迎春',petals:6,offsets:[-1,0,1],goal:63,par:2,limit:4};

const initial=save.parse({member:'1',revision:0,xp:0,location:{scene:'town',x:800,y:680,version:0},
  stage:'new',cotton:0,collected:false,count:0,creations:[],levels:[board],paper:[]});

it('uses all eight poses in a distance-based loop, switching directions on both axes',()=>{
  expect(Array.from({length:9},(_,i)=>walkFrame(i*24))).toEqual([0,1,2,3,4,5,6,7,0]);
  expect([[1,0],[-1,0],[1,4],[-1,-4]].map(([x,y])=>heading({x:0,y:0},{x,y}))).toEqual(['right','left','front','back']);
});
it('wraps the edge and computes a shortest continuation for every reachable mask',()=>{
  expect(cutMask(board,0)).toBe(35);
  expect(solve(board,0)).toEqual([0,3]);
  // Tapping twice cancels, so all shortest solutions are subsets of the six taps.
  const shortest=new Map<number,number>();
  for(let subset=0;subset<64;subset++){
    const taps=[0,1,2,3,4,5].filter(i=>subset & (1<<i));
    const start=board.goal^replay(board,taps);
    shortest.set(start,Math.min(shortest.get(start)??Infinity,taps.length));
  }
  for(let i=0;i<64;i++){
    const path=solve(board,i);
    expect(path?.length??null).toBe(shortest.get(i)??null);
    if(path)expect(i^replay(board,path)).toBe(board.goal);
  }
});

it('handles the full 16-bit board and a goal reached on the last discovery',()=>{
  const large={...board,petals:16,offsets:[0],goal:65535};
  expect(solve(large,0)).toEqual(Array.from({length:16},(_,i)=>i));
  expect(solve(large,large.goal)).toEqual([]);
});

for(const id of ['town','studio','paper'] as const){
  describe(id,()=>{
    const {floor,spots,spawn}=scenes[id];
    it('keeps spawn and all interaction stops within the convex walking area',()=>{
      for(const p of [spawn,...spots.map(s=>s.stop)])expect(walkable(id,p)).toEqual(p);
      for(const [x,y] of floor)expect(walkable(id,{x,y})).toEqual({x,y});
      for(const p of [{x:-5,y:20},{x:1700,y:902}]){
        const clamped=walkable(id,p);
        expect(clamped).not.toEqual(p);
        expect(walkable(id,clamped).x).toBeCloseTo(clamped.x);
        expect(walkable(id,clamped).y).toBeCloseTo(clamped.y);
      }
    });
    it('offers a reachable objective at every quest stage',()=>{
      for(const stage of ['new','accepted','supplied','taught','crafted','done'] as const){
        for(const cotton of [0,1]){
          const [target]=objective({...initial,stage,cotton},id);
          expect(spots.map(s=>s.id)).toContain(target);
        }
      }
    });
  });
}

it('supports undoing a knot without changing the other positions',()=>{
  const previous=[4,8,12];
  expect(toggleKnot(previous,8)).toEqual([4,12]);
  expect(toggleKnot(previous,24)).toEqual([4,8,12,24]);
  expect(previous).toEqual([4,8,12]);
});

it('keeps visitor crafts in memory without duplicating rewards or touching the original save',()=>{
  const guest={...initial,member:'guest'};
  const taught=guestQuest(guestQuest(guestQuest(guest,'accept'),'collect'),'learn');
  const crafted=guestQuest(taught,'craft',{pattern:'flower',dips:1,knots:[3]});
  const done=guestQuest(crafted,'complete');
  expect(done.xp).toBe(100);
  expect(done.creations).toHaveLength(1);
  expect(()=>guestQuest(done,'complete')).toThrow();
  const cut=guestPaper(done,{level:1,moves:[0,3],palette:'jade'});
  const replayed=guestPaper(cut,{level:1,moves:[0,3],palette:'plum'});
  expect(replayed.xp).toBe(120);
  expect(replayed.paper).toEqual([{level:1,best:2,palette:'plum'}]);
  expect(guest).toMatchObject({stage:'new',xp:0,paper:[],creations:[]});
});
