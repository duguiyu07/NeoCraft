import {z} from 'zod';

export const level=z.object({
  id:z.number().int().positive(), name:z.string(), petals:z.number().int().min(3).max(16),
  offsets:z.array(z.number().int()), goal:z.number().int().positive(), par:z.number().int().positive(),
  limit:z.number().int().positive(),
});
export const palettes={
  peony:{name:'牡丹红',colors:['#b32a24','#eb6336','#ffcf53','#9b1e27']},
  jade:{name:'碧水青',colors:['#154e57','#279889','#e2bf4b','#12646b']},
  plum:{name:'紫藤春',colors:['#783558','#ce5271','#fcad68','#6b2b48']},
};
export const paperWork=z.object({level:z.number().int(),best:z.number().int(),palette:z.enum(['peony','jade','plum'])});
export type Level=z.infer<typeof level>;
export type PaperWork=z.infer<typeof paperWork>;
export type Palette=PaperWork['palette'];
export type Attempt={level:number;moves:number[];palette:Palette};

export function cutMask(board:Level,tap:number) {
  return board.offsets.reduce((mask,d)=>mask^(1<<((tap+d+board.petals)%board.petals)),0);
}
export function replay(board:Level,moves:number[]) {
  return moves.reduce((mask,tap)=>mask^cutMask(board,tap),0);
}

// XOR is reversible. Store only the incoming tap for each visited mask.
export function solve(board:Level,current:number) {
  if(current === board.goal) return [];
  const size = 1 << board.petals;
  const effects = Array.from({length:board.petals}, (_,i)=>cutMask(board,i));
  const incoming = new Int8Array(size).fill(-1);
  const queue = new Uint16Array(size);
  queue[0] = current;
  incoming[current] = 0;
  let tail = 1;
  for(let head = 0; head < tail; head++) {
    const mask = queue[head];
    for(let tap = 0; tap < effects.length; tap++) {
      const next = mask ^ effects[tap];
      if(incoming[next] !== -1) continue;
      incoming[next] = tap;
      if(next === board.goal) {
        const path:number[] = [];
        for(let state = next; state !== current; state ^= effects[incoming[state]]) {
          path.push(incoming[state]);
        }
        return path.reverse();
      }
      queue[tail++] = next;
    }
  }
  return null;
}
