import {expect,it} from 'vitest';
import {
  appendMessage,bubbles,mergeExchanges,parseTranscript,removeTrip,
  type Exchange,type Saved,type Transcript,
} from './neo-transcript';

const user:Saved={role:'user',id:'a',content:'suggestions: ["原文"]',at:1,scope:'post:7'};
const reply:Saved={role:'assistant',id:'a-reply',content:'一\n\n二\n\n三\n\n四\n\n五',at:2,scope:user.scope};
const empty:Transcript={items:[],unread:0};

it('recovers legacy replies without filtering user text or retrying a different post',()=>{
  const items=[
    user,{...reply,content:'Neo暂时无法回复，请稍后重试。'},
    {...user,id:'b'},{...reply,id:'b-reply',scope:'other:1',content:'暂时连不上，稍后再试试吧。'},
    {...reply,id:'c',content:'回答。suggestions:["隐藏"]'},
    {...reply,id:'d',link:'https://invalid.example'},
  ];
  const result=parseTranscript(JSON.stringify({items,unread:120}));
  expect(result.unread).toBe(100);
  expect(result.items).toEqual([{...user,failed:true},{...user,id:'b'},{...reply,id:'c',content:'回答。'}]);
  expect(parseTranscript('{')).toEqual(empty);
  expect(parseTranscript(null)).toEqual(empty);
});

it('counts displayed bubbles and drops whole turns only from local history',()=>{
  expect(bubbles(reply.content)).toEqual(['一','二','三','四\n\n五']);
  const middle=Array.from({length:95},(_,i)=>({...user,id:String(i)}));
  const history={items:[reply,...middle],unread:99};
  const next={...reply,id:'next'};
  expect(appendMessage(history,next,false)).toEqual({items:[...middle,next],unread:100});
  expect(appendMessage(history,next,true).items).toEqual([...history.items,next]);
});

it('inserts a retry next to its original question without mutating earlier state',()=>{
  const later={...user,id:'b',at:3};
  const previous={items:[{...user,failed:true},later],unread:0};
  const result=appendMessage(previous,reply,true,user.id);
  expect(result.items).toEqual([{...user,failed:false},reply,later]);
  expect(result.unread).toBe(4);
  expect(previous.items[0].failed).toBe(true);
});

it('reconciles pending messages with polls and prepends overlapping older pages once',()=>{
  const row:Exchange={seq:2,id:'b',at:2,question:'继续',refs:[]};
  const pending=mergeExchanges(empty,[row],false);
  const completed={...row,answer:{text:'已回复',postId:'tea',skipped:['gone']}};
  const result=mergeExchanges(pending,[completed],false);
  expect(result.items[1]).toMatchObject({scope:'tea:saved',content:'已回复\n部分引用已不可用。'});
  expect(mergeExchanges(result,[completed],false)).toBe(result);
  const older=mergeExchanges(result,[{...row,seq:1,id:'a',at:1},completed],true);
  expect(older.items.map(m=>m.id)).toEqual(['a','b','b-reply']);
});

it('shows the same deletion notice locally and on another device',()=>{
  const run={id:'trip',skill:'trip',status:'done' as const,summary:'杭州',updatedAt:2};
  const row:Exchange={seq:1,id:'a',at:1,question:'去杭州',refs:[],answer:{text:'已完成',run,suggestions:['继续']}};
  const local=removeTrip(mergeExchanges(empty,[row],false),run.id);
  const cloud=mergeExchanges(empty,[{...row,answer:{text:'',deletedRun:true}}],false);
  expect(local.items[1]).toMatchObject({run:undefined,suggestions:[],content:'该行程已删除。'});
  expect(local.items[1].content).toBe(cloud.items[1].content);
});
