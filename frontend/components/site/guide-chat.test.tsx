import type {Key} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,expect,it,vi} from 'vitest';

const state={
  skill:'trip' as 'trip'|'chat',
  draftText:'继续规划',
  restored:false,article:true,
  rows:[] as Array<{seq:number;id:string;question:string;refs:string[];at:number;answer?:{
    text:string;postId?:string;run?:{id:string;status:string;summary:string;updatedAt:number;options?:Record<string,string>};
    sources?:{id:string;title:string;revision:number}[];suggestions?:string[]}}>,
  submitted:null as null|((e:{preventDefault:()=>void})=>void),
};

vi.mock('react/jsx-dev-runtime',async(importOriginal)=>{
  const actual=await importOriginal<typeof import('react/jsx-dev-runtime')>();
  return {
    ...actual,
    jsxDEV(type:unknown,props:Record<string,unknown>,key?:Key,isStaticChildren=false,source?:unknown,self?:unknown){
      if(type==='form'&&typeof props?.onSubmit==='function')state.submitted=props.onSubmit as (e:{preventDefault:()=>void})=>void;
      return actual.jsxDEV(type as never,props,key,isStaticChildren,source as never,self);
    },
  };
});

vi.mock('react/jsx-runtime',async(importOriginal)=>{
  const actual=await importOriginal<typeof import('react/jsx-runtime')>();
  return {
    ...actual,
    jsx(type:unknown,props:Record<string,unknown>,key?:Key){
      if(type==='form'&&typeof props?.onSubmit==='function')state.submitted=props.onSubmit as (e:{preventDefault:()=>void})=>void;
      return actual.jsx(type as never,props,key);
    },
    jsxs(type:unknown,props:Record<string,unknown>,key?:Key){
      if(type==='form'&&typeof props?.onSubmit==='function')state.submitted=props.onSubmit as (e:{preventDefault:()=>void})=>void;
      return actual.jsxs(type as never,props,key);
    },
  };
});

vi.mock('@/lib/guide-actions',async()=>await import('../../lib/guide-actions'));
vi.mock('@/lib/content',async()=>await import('../../lib/content'));
vi.mock('next/navigation',()=>({usePathname:()=>'/guide/',useSearchParams:()=>new URLSearchParams()}));
vi.mock('next/link',()=>({default:({href,children}:{href:string;children?:unknown})=><a href={href}>{children as never}</a>}));
vi.mock('./guide-orb',()=>({default:()=>null}));
vi.mock('./companion',()=>({default:()=>null,CompanionMemory:class{pause(){}}}));
vi.mock('./trips',()=>({
  BriefCard:({run}:{run:{id:string;status:string}})=><div data-brief={run.id}>{run.status}</div>,
  refreshTrips:()=>{},
}));
vi.mock('./neo-tools',()=>({PostPicker:()=>null}));
vi.mock('./member-session',()=>({useMember:()=>({user:{id:'member-1'},checking:false})}));
vi.mock('./visitor-privacy',()=>({useVisitorPrivacy:()=>({preferences:{ai:true,enabled:true},record:()=>{},refreshPreferences:()=>{}})}));
vi.mock('./atlas-frame',()=>({useAtlas:()=>({
  article:{postRevision:7,restricted:false,metadata:{slug:'eastern-style',title:'做东方题材越久，越觉得真正的中式感'}},
  selection:state.article?{id:'eastern-style'}:null,
  quote:'真正的中式感',
  setQuote:()=>{},
  showGuide:true,
  showReaderGuide:()=>{},
  neoFull:false,
  navigate:()=>{},
  zoomMap:()=>{},
  markPosts:()=>{},
  openDetail:()=>{},
  setWorldView:()=>{},
  entries:[{slug:'eastern-style',title:'做东方题材越久，越觉得真正的中式感',provinceCode:'330000',city:'杭州',tags:[],aliases:[],coordinates:[]}],
  provinces:[],
  province:'',
})}));

vi.mock('./neo-history',()=>({
  HistoryNav:()=>null,

  readDraft:()=>({text:state.draftText,refs:[]}),
  storeDraft:()=>{},
  useCloud:(_uid:string,restore:(rows:typeof state.rows,older:boolean)=>void)=>{
    if(state.rows.length&&!state.restored){state.restored=true;restore(state.rows,false);}
    return {
      current:{id:'conv-1',title:'对话',skill:state.skill,updatedAt:100},
      list:[],
      pending:false,
      error:'',
      cursor:undefined,
      busy:()=>{},
      unlink:()=>{},
      prepare:async()=>{},
      accepted:()=>{},
      start:()=>{},
      open:()=>{},
      load:async()=>{},
      cancelOpening:()=>{},reopen:async()=>{},
      resumeTrip:async()=>{},
    };
  },
}));

import GuideChat from './guide-chat';

beforeEach(()=>{
  state.article=true;
  state.submitted=null;
  state.rows=[];
  state.restored=false;
  state.draftText='继续规划';
});

it('does not reactivate travel mode from a legacy skill flag',async()=>{
  const requests:Array<Record<string,unknown>>=[];
  const fetchMock=vi.fn(async(_url:string,init?:RequestInit)=>{
    requests.push(JSON.parse(String(init?.body??'{}')));
    return new Response(JSON.stringify({text:'已继续规划。',suggestions:[]}),{status:200,headers:{'Content-Type':'application/json'}});
  });
  vi.stubGlobal('fetch',fetchMock);

  state.skill='trip';
  renderToStaticMarkup(<GuideChat/>);
  expect(state.submitted).toBeTypeOf('function');
  await state.submitted!({preventDefault:()=>{}});

  state.skill='chat';
  state.draftText='讲讲这篇';
  state.submitted=null;
  renderToStaticMarkup(<GuideChat/>);
  await state.submitted!({preventDefault:()=>{}});

  expect(requests).toHaveLength(2);
  expect(requests[0].skill).toBeUndefined();
  expect(requests[0]).toHaveProperty('postId');
  expect(requests[0]).toHaveProperty('revision');
  expect(requests[0]).toHaveProperty('focus');

  expect(requests[1].skill).toBeUndefined();
  expect(requests[1].postId).toBe('eastern-style');
  expect(requests[1].revision).toBe(7);
  expect(requests[1].focus).toBe('真正的中式感');
  vi.unstubAllGlobals();
});

it('preserves article dividers in old conversations',()=>{
  state.skill='trip';
  state.rows=[{seq:1,id:'legacy-trip',question:'去杭州',refs:[],at:1700000000000,
    answer:{text:'想玩几天？',postId:'eastern-style'}}];
  const html=renderToStaticMarkup(<GuideChat/>);
  expect(html).toContain('想玩几天？');
  expect(html).toContain('查看原帖');
});

it('shows the latest draft or completed card once per trip, skipping pending turns',()=>{
  state.skill='trip';
  state.rows=['waiting','draft','done','done'].map((status,i)=>({
    seq:i+1,id:'question-'+i,question:'继续',refs:[],at:1700000000000+i,
    answer:{text:'进展',run:{id:i===3?'second':'first',status,summary:'杭州',updatedAt:i}},
  }));
  const html=renderToStaticMarkup(<GuideChat/>);
  expect(html.match(/data-brief="first"/g)).toHaveLength(1);
  expect(html).toContain('data-brief="first">done');
  expect(html).toContain('data-brief="second">done');
});

it('does not inject post divider or原文1 on travel turns without postId/sources, while keeping them on reading turns',()=>{
  state.skill='trip';
  state.draftText='';
  state.rows=[
    {seq:1,id:'req-trip',question:'从北京出发去杭州',refs:['eastern-style'],at:1700000000000,answer:{
      text:'这次想玩几天？',
      run:{id:'run-1',status:'waiting',summary:'杭州',updatedAt:10},
      suggestions:['两天','三天'],
    }},
  ];
  const tripHtml=renderToStaticMarkup(<GuideChat/>);
  expect(tripHtml).not.toContain('查看原帖');
  expect(tripHtml).not.toContain('原文1');

  state.skill='chat';
  state.restored=false;
  state.rows=[
    {seq:2,id:'req-read',question:'讲讲这篇',refs:[],at:1700000001000,answer:{
      text:'往往在旧与慢。',
      postId:'eastern-style',
      sources:[{id:'eastern-style',title:'做东方题材越久，越觉得真正的中式感',revision:7}],
    }},
  ];
  const readHtml=renderToStaticMarkup(<GuideChat/>);
  expect(readHtml).toContain('查看原帖');
  expect(readHtml).toContain('原文1');
});

it('keeps every turn in one bubble log without the recommendation deck',()=>{
  state.article=false;
  state.skill='chat';
  state.rows=['第一问','继续'].map((question,i)=>({seq:i+1,id:'q'+i,at:1000+i,refs:[],question,answer:{text:'回复'+i}}));
  const html=renderToStaticMarkup(<GuideChat/>);
  expect(html).toContain('第一问');
  expect(html).toContain('继续');
  expect(html).not.toContain('paper-deck');
  expect(html).not.toContain('轮对话');
});
