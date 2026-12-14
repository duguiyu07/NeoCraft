import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {request} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const api=await request.newContext({baseURL,extraHTTPHeaders:{Origin:baseURL}});
const post=async(path,data)=>{
  const response=await api.post(path,{data});
  const raw=await response.text();
  assert.ok(response.ok(),path+' '+response.status()+' '+raw.slice(0,150));
  return raw?JSON.parse(raw):{};
};
const session=randomUUID();
let explorationId=randomUUID();
const ask=async content=>{
  const r=await post('/api/guide/chat',{session,explorationId,id:randomUUID(),messages:[{role:'user',content}]});
  console.log(content, r.text.slice(0,68), r.sources?.map(x=>x.id)??'');
  return r;
};
const visit=(postId,revision=1,engaged=false)=>post('/api/guide/visit',{explorationId,postId,revision,engaged});
try {
  const settings=await (await api.get('/api/visitor')).json();
  assert(settings.policy.endsWith('|mock'));
  const signupPassword=randomUUID();
  await post('/api/account/register',{username:'trip'+randomUUID().slice(0,10),password:signupPassword,confirmPassword:signupPassword,agreementAccepted:true});

  assert.match((await ask('查看记忆')).text,/没开启/);
  const generic=await ask('给我推荐帖子');
  assert.equal(generic.local,true);
  assert.equal(generic.sources.length,3);
  assert(generic.sources.every(x=>generic.text.includes(x.title)));
  assert.equal((await ask('打开第一篇')).action.id,generic.sources[0].id);
  assert.match((await ask('帮我记住我喜欢青瓷')).text,/还没开/);
  const list=await ask('找几篇关于刺绣的贴文');
  assert.equal(list.sources.length,3);
  assert(!list.action);
  assert(!((await ask('第二篇在哪儿？')).action));
  assert.deepEqual((await ask('标出来')).highlight,[list.sources[1].id]);
  assert.equal((await ask('打开吧')).action.id,list.sources[1].id);
  const more=await ask('换一批');
  assert(!more.sources?.some(x=>list.sources.some(y=>y.id===x.id)));
  await visit('longquan-celadon');
  await visit('jingdezhen');
  assert.deepEqual((await ask('跟上一篇比有什么区别？')).sources.map(x=>x.id),['jingdezhen','longquan-celadon']);
  const trip=await ask('带我逛逛茶文化');
  assert(!trip.action);
  const first=await ask('走吧');
  await visit(first.action.id,first.sources[0].revision);
  assert(!(await ask('再讲讲这篇')).action);
  const next=await ask('下一站');
  assert.notEqual(first.action.id,next.action.id);
  await ask('结束旅行');
  assert(!(await ask('下一站')).action);
  await ask('开启长期记忆');
  await ask('同意开启长期记忆');
  await ask('帮我记住，我特别喜欢青瓷');
  explorationId=randomUUID();
  assert.match((await ask('你记得什么？')).text,/青瓷/);
  await ask('我不喜欢青瓷，我更喜欢刺绣');
  assert.match((await ask('查看记忆')).text,/喜欢刺绣/);
  explorationId=randomUUID();
  assert.match((await ask('你还记得我喜欢什么吗？')).text,/喜欢刺绣/);
  const picks=await ask('给我推荐一些我可能感兴趣的贴文');
  assert.equal(picks.local,true);
  assert.match(picks.sources[0].title,/绣/);
  await ask('我喜欢剪纸吗？');
  assert.doesNotMatch((await ask('查看记忆')).text,/剪纸/);
  await ask('忘掉刺绣');
  assert.doesNotMatch((await ask('查看记忆')).text,/刺绣/);
  await ask('清空长期记忆');
  await ask('确认清空长期记忆');
  await visit('shu-embroidery',1,true);
  assert.doesNotMatch((await ask('查看记忆')).text,/刺绣/);
  await visit('han-embroidery',1,true);
  assert.match((await ask('查看记忆')).text,/刺绣/);
  await ask('关闭长期记忆');
  assert.match((await ask('查看记忆')).text,/没开启/);
  const id=randomUUID();
  const title='染布手记'+id.slice(0,8);
  const draft={requestId:id,title,markdown:'我的第一件蓝色小方巾，蓝色染料在布面上留下了一点小小的云纹。',tags:['手作'],images:[],location:null};
  const published=await post('/api/posts',draft);
  const path='/api/posts/'+published.id;
  try {
    const initial=await ask('搜索'+title);
    assert.equal(initial.sources[0].id,published.id);
    assert(!(await ask('标出第一篇的位置，标出来')).highlight);
    const change=await api.put(path+'/visibility',{data:{privatePost:true}});
    assert(change.ok());
    const stale=await api.post('/api/guide/chat',{data:{id:randomUUID(),session,explorationId,
      messages:[{role:'user',content:'打开第一篇'}]}});
    assert.equal(stale.status(),409);
    assert(!(await stale.text()).includes(title));
    const hidden=await ask('搜索'+title);
    assert(!hidden.sources?.some(s=>s.id===published.id));
    assert(!hidden.text.includes(title));
  } finally {
    await api.delete(path);
  }
  console.log('Exploration OK');
} finally {await api.dispose();}
