import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {request} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const options={baseURL,extraHTTPHeaders:{Origin:baseURL}};
const api=await request.newContext(options);
const outsider=await request.newContext(options);
async function ok(response){
  const text=await response.text();
  assert(response.ok(),response.url()+' '+response.status()+' '+text.slice(0,200));
  return text?JSON.parse(text):undefined;
}
async function signup(client){
  const password=randomUUID();
  await ok(await client.post('/api/account/register',{data:{
    username:'neo'+password.slice(0,8),password,confirmPassword:password,
  }}));
}
const base='/api/guide/';
const id=randomUUID(),session=randomUUID(),explorationId=randomUUID();
const lists=base+'reference-posts?source=';
const threads=base+'conversations';
const messages=threads+'/'+id+'/messages';
const post=(path,data)=>api.post(base+path,{data});
const ask=(content,references=[])=>({id:randomUUID(),session,conversationId:id,explorationId,references,messages:[{role:'user',content}]});
try{
  assert((await ok(await api.get('/api/visitor'))).policy.endsWith('|mock'));
  await signup(api);
  await signup(outsider);
  await ok(await post('conversations',{id,skill:'chat'}));
  assert.deepEqual(await ok(await api.get(threads)),[]);
  const references=['ansai-drum','bai-tie-dye','bunun-weaving','cantonese-opera','changbai-paper','changsha-huagu',
    'chaozhou-wood','chengdu-lacquer','chu-opera','longjing-tea'];
  for(const postId of references)await ok(await post('visit',{postId,revision:1,explorationId,engaged:false}));
  for(const tab of ['bookmarked','liked','published','history']){
    const rows=await ok(await api.get(lists+tab));
    assert.equal(rows.length,tab==='history'?10:0);
  }
  const published=await ok(await api.post('/api/posts',{data:{
    requestId:randomUUID(),title:'龙泉体验'+randomUUID().slice(0,8),markdown:'一段手作体验与观察。',tags:['陶艺'],
    location:{name:'龙泉',longitude:119.14,latitude:28.08,region:{country:'cn',province:'浙江',city:'丽水',district:'龙泉'}},
  }}));
  const target='/api/interactions/post/longjing-tea';
  await ok(await api.put(target+'/like',{data:{liked:true}}));
  await ok(await api.put(target+'/bookmark',{data:{saved:true}}));
  const history=await ok(await api.get(lists+'history'));
  const title=history.find(x=>x.id==='longjing-tea').title;
  for(const tab of ['bookmarked','liked','published','history']){
    const own=tab==='published';
    const rows=await ok(await api.get(lists+tab+'&q='+encodeURIComponent(own?published.title:title)));
    assert.equal(rows[0]?.id,own?published.id:'longjing-tea');
    assert.deepEqual(await ok(await api.get(lists+tab+'&page=1')),[]);
  }
  const data=ask('比较这些贴文的非遗技艺',references);
  assert.equal((await post('chat',ask('过多引用',[...references,'jingdezhen']))).status(),400);
  const first=await ok(await post('chat',data));
  assert.deepEqual(first.sources.map(s=>s.id),references);
  const replay=await ok(await post('chat',data));
  assert.equal(replay.text,first.text);
  assert.deepEqual(replay.sources,first.sources);
  assert.equal(replay.outcome,first.outcome);
  const second=await request.newContext({...options,storageState:await api.storageState()});
  assert.equal((await ok(await second.get(messages))).length,1);
  assert.equal((await outsider.get(messages)).status(),404);
  await ok(await outsider.delete(threads+'/'+id));
  assert.deepEqual(await ok(await outsider.get(lists+'history')),[]);
  await ok(await api.delete(base+'visits'));
  assert.deepEqual(await ok(await second.get(lists+'history')),[]);
  const follow=await ok(await second.post(base+'chat',{data:ask('刚才引用的贴文有哪些特点？')}));
  assert.deepEqual(follow.sources.map(s=>s.id),references);
  assert.equal((await ok(await api.get(messages))).length,2);
  const navigate=ask('放大地球');
  const matched=await ok(await post('chat',navigate));
  assert.equal(matched.action?.id,'zoom-in');
  assert.deepEqual((await ok(await post('chat',navigate))).action,matched.action);
  await ok(await post('chat',ask(' '.repeat(1200)+'联系 reader@example.test')));
  assert.equal((await ok(await second.get(messages)))[0].question,'联系 [邮箱]');
  await ok(await second.delete(threads+'/'+id));
  assert.equal((await api.get(messages)).status(),404);
  const tripId=randomUUID();
  await ok(await post('conversations',{id:tripId,skill:'trip'}));
  const tripData={...ask('从上海出发去杭州，三天，两个人，预算3000元，日期待定，直接生成旅行简报'),conversationId:tripId,skill:'trip'};
  const made=await ok(await post('chat',tripData));
  assert.equal((await ok(await post('chat',tripData))).run.id,made.run.id);
  const path=base+'runs/'+made.run.id;
  const details=await ok(await api.get(path));
  assert.equal(details.trip.items.at(-1).day,3);
  assert.equal(details.run.updatedAt,made.run.updatedAt);
  const stale={...ask('把第二天改成海边'),skill:'trip',conversationId:tripId,runId:made.run.id,runVersion:made.run.updatedAt};
  const change=await ok(await post('chat',stale));
  assert.equal(change.run.id,made.run.id);
  assert.equal((await second.post(base+'chat',{data:{...stale,id:randomUUID()}})).status(),409);
  const newer=await ok(await second.get(path));
  assert.deepEqual(newer.trip.items.filter(i=>i.day!==2),details.trip.items.filter(i=>i.day!==2));
  assert.equal((await ok(await second.get(threads+'/for-run/'+made.run.id))).id,tripId);
  const lookup=await ok(await post('chat',{...stale,id:randomUUID(),runVersion:change.run.updatedAt,
    messages:[{role:'user',content:'明天杭州天气怎么样？'}]}));
  assert.equal(lookup.outcome,'lookup');
  assert(!lookup.run);
  assert.deepEqual(await ok(await second.get(path)),newer);
  const cancel=await ok(await post('chat',{...stale,id:randomUUID(),runVersion:change.run.updatedAt,
    messages:[{role:'user',content:'取消规划'}]}));
  assert.equal(cancel.run.status,'cancelled');
  assert.deepEqual((await ok(await second.get(path))).trip,newer.trip);
  assert.deepEqual((await ok(await second.get(base+'runs'))).map(r=>r.id),[made.run.id]);
  await ok(await api.delete(path));
  const detached=await ok(await second.get(threads+'/'+tripId+'/messages'));
  assert(detached.length===4&&detached.every(row=>!row.answer.run));
  assert.equal(detached.filter(row=>row.answer.deletedRun).length,2);
  await second.dispose();
  console.log('PASS: 10 distinct sources, replay, visits, cross-device follow-up, isolation and deletion');
}finally{
  await api.dispose();await outsider.dispose();
}
