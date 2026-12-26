import type {Action,Design,Save} from '../core/model';
import {replay,type Attempt} from '../core/paper';

// Each game owns its own snapshot. No browser storage or account writes.
export function guestQuest(state:Save,action:Action,design?:Design):Save {
  const next={...state,revision:state.revision+1};
  const {stage,cotton}=state;
  if(action==='accept'&&stage==='new')return {...next,stage:'accepted'};
  if(action==='collect'&&!cotton&&(stage==='accepted'||stage==='done'))
    return {...next,stage:stage==='done'?'done':'supplied',cotton:1};
  if(action==='learn'&&stage==='supplied'&&cotton)return {...next,stage:'taught'};
  if(action==='craft'&&design&&cotton&&(stage==='taught'||stage==='done')){
    const cloth={revision:next.revision,design,createdAt:Date.now()};
    return {...next,stage:stage==='done'?'done':'crafted',cotton:0,collected:true,
      count:state.count+1,creations:[cloth,...state.creations]};
  }
  if(action==='complete'&&stage==='crafted')return {...next,stage:'done',xp:state.xp+100};
  throw Error('请先完成上一步任务');
}

export function guestPaper(state:Save,{level,moves,palette}:Attempt):Save {
  const board=state.levels[level-1];
  if(!board||level>state.paper.length+1||moves.length>board.limit||
     moves.some(i=>!Number.isInteger(i)||i<0||i>=board.petals)||replay(board,moves)!==board.goal)
    throw Error('窗花还未完成');
  const prior=state.paper.find(p=>p.level===level);
  const work={level,palette,best:Math.min(prior?.best??Infinity,moves.length)};
  return {...state,revision:state.revision+1,xp:state.xp+(prior?0:level*20),
    paper:[work,...state.paper.filter(p=>p.level!==level)]};
}
