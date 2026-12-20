import {expect,it,vi} from 'vitest';
import {readDraft,shouldRenew} from './neo-history';

vi.mock('./community-account',()=>({NeoQuota:()=>null}));

it('ignores malformed local drafts without breaking the conversation',()=>{
  try{
    for(const raw of ['null','{}','{"text":"hello","refs":[null],"options":{}}']){
      vi.stubGlobal('localStorage',{getItem:()=>raw});
      expect(readDraft('member','chat')).toEqual({text:'',refs:[],options:{}});
    }
  }finally{vi.unstubAllGlobals();}
});

it('renews only an idle ordinary conversation on reopen',()=>{
  const minute=60000;
  expect(shouldRenew(0,119*minute,false,false)).toBe(false);
  expect(shouldRenew(0,120*minute,false,false)).toBe(true);
  expect(shouldRenew(0,180*minute,true,false)).toBe(false);
  expect(shouldRenew(0,180*minute,false,true)).toBe(false);
});
