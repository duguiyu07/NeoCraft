import {expect,it,vi} from 'vitest';
import {readDraft,shouldRenew} from './neo-history';

vi.mock('./community-account',()=>({NeoQuota:()=>null}));

it('ignores malformed local drafts without breaking the conversation',()=>{
  try{
    for(const raw of ['null','{}','{"text":"hello","refs":[null],"options":{}}']){
      vi.stubGlobal('localStorage',{getItem:()=>raw});
      expect(readDraft('member','chat')).toEqual({text:'',refs:[]});
    }
  }finally{vi.unstubAllGlobals();}
});

it('uses a strict five-minute boundary on reopen',()=>{
  const at=123456;
  expect(shouldRenew(at,at+299999)).toBe(false);
  expect(shouldRenew(at,at+300000)).toBe(false);
  expect(shouldRenew(at,at+300001)).toBe(true);
});

it('keeps text and references from drafts created with the former travel panel',()=>{
  try{
    const draft={text:'未发出的消息',refs:[{id:'post',title:'贴文'}]};
    vi.stubGlobal('localStorage',{getItem:()=>JSON.stringify({...draft,options:{city:'杭州'},dirty:true})});
    expect(readDraft('member','chat')).toEqual(draft);
  }finally{vi.unstubAllGlobals();}
});
