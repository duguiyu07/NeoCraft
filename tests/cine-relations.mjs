import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {request} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const {samples,comparisons} = JSON.parse(await readFile(new URL('../frontend/public/data/cine-v1.json',import.meta.url)));
const name = id => samples.find(s=>s.id===id).name;
const base = '/api/account/agent-permissions';
async function json(response) {
  const r = await response;
  assert.equal(r.status(),200,r.url());
  return r.json();
}
async function create() {
  const api = await request.newContext({baseURL,extraHTTPHeaders:{Origin:baseURL}});
  const password = randomUUID();
  const {user} = await json(api.post('/api/account/register',{data:{username:'对读'+randomUUID().slice(0,6),
    password,confirmPassword:password,agreementAccepted:true}}));
  const member = user.id;
  const current = () => json(api.get(base));
  const set = async matching => json(api.put(base,{data:{...await current(),matching,
    level:matching?'L1':'L0',fields:matching?['interests']:[]}}));
  return {
    member,
    async select(topic) {
      await json(api.put('/api/account/passport',{data:{member,revision:(await current()).passportRevision,
        preferences:{languages:['中文'],interests:[topic],skills:['设计'],minutes:30,mode:'async',goal:''}}}));
      await set(true);
    },
    async find(peer) {
      const {revision,passportRevision} = await current();
      const list = await json(api.get(base+'/matches',{params:{member,revision,passportRevision}}));
      return list.find(row=>row.id===peer.member);
    },
    async close() {
      try {if ((await current()).matching) await set(false);} finally {await api.dispose();}
    },
  };
}
const a = await create(), b = await create();
try {
  for (const edge of comparisons) {
    await a.select(name(edge.a));
    await b.select(name(edge.b));
    for (const [me,peer] of [[a,b],[b,a]]) {
      const match = await me.find(peer);
      assert.equal(match.priority,2);
      assert.equal(match.first,name(edge.a));
      assert.equal(match.second,name(edge.b));
      assert.equal(match.reason,edge.common);
      assert.equal(match.contrast,edge.difference);
      assert(match.idea.includes(edge.question));
    }
    console.log('PASS both directions',edge.a,edge.b,edge.question);
  }
  await a.select('蜡染');
  await b.select('蜡染');
  assert.equal((await a.find(b)).priority,1);
  await b.select('剪纸');
  assert.equal(await a.find(b),undefined);
  console.log('PASS broad identical tags remain shared, unsupported topic excluded');
} finally {await Promise.all([a.close(),b.close()]);}
