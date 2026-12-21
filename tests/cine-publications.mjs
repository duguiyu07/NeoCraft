import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {student,browser,expect,headers,sample} from './cine-fixture.mjs';
import {baseURL} from './local-origin.mjs';

const out=process.env.TEST_SCREENSHOTS;
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true});
const shot=async(p,n)=>{if(out)await p.screenshot({path:out+'/'+n+'.png',animations:'disabled'});};
async function enter(person){
  const page=await person.ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.goto('/mine/');
  for(const n of ['智能体授权','协商或查看提案','打开合作工作空间'])await btn(page,n).click();
  const area=page.getByRole('region',{name:'共创成果发布'});
  await area.waitFor();
  return {page,area};
}
async function download(page,area,format,prefix){
  const event=page.waitForEvent('download');
  await btn(area,'导出 '+format).click();
  const item=await event;
  const bytes=await readFile(await item.path());
  assert(bytes.length>10000);
  if(format==='PDF') assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
  else assert.equal(bytes.readUInt32BE(16),1600);
  if(out)await item.saveAs(out+'/'+prefix+'.'+format.toLowerCase());
  return bytes;
}
async function click(w,name){
  const result=w.page.waitForResponse(r=>r.url().includes('/cine-publications/')&&r.request().method()==='POST');
  await btn(w.area,name).click();
  return expect(result);
}
async function publish(w){
  assert(await btn(w.area,'确认公开发布').isDisabled());
  await w.area.getByRole('checkbox').check();
  return click(w,'确认公开发布');
}
let participant;
try{
  const info={languages:['英语'],minutes:30,mode:'async'};
  const a=await student(1440,{...info,interests:['蓝印花布'],skills:['摄影']});
  const b=await student(360,{...info,interests:['日本型染'],skills:['设计']});
  participant=b;
  const c=await student(1200,{...info,interests:['剪纸'],skills:['写作']});
  const anonymous=await browser.newContext({baseURL});
  const guest=c.ctx;
  const home=await guest.newPage();
  home.setDefaultTimeout(20000);
  const img=await sample(home);
  const list=()=>expect(guest.request.get('/api/cine-works'));
  const has=async id=>(await list()).some(x=>x.id===id);
  async function setup(){
    await a.share(b);await b.share(a);
    const plan=await a.create(b);
    await a.vote(b,plan,true);
    const id=(await b.vote(a,plan,true)).projectId;
    const qa=await a.stamp(b),qb=await b.stamp(a),qc=await c.stamp(a);
    const path='/api/account/cine-publications/'+id;
    const act=(person,params,action,key,code=200,edition=3,confirmed=true)=>expect(person.api.post(path,{
      params,headers,data:{action,id:key,edition,confirmed}}),code);
    const save=(person,params,action,edition,extra={})=>expect(person.api.post('/api/account/cine-workspace/'+id,
      {params,headers,multipart:{action,edition:String(edition),...extra}}));
    await act(a,qa,'generate',null,409,1);
    await save(a,qa,'submit',1,{content:'花版与留白 · 将镂空处的图案转移到棉布上。配图为自绘波纹示意。',file:img});
    await save(b,qb,'submit',2,{content:'型纸与米糊 · 保护局部布面，让白色波纹浮现在靛蓝底上。'});
    await save(a,qa,'approve',3);
    await act(a,qa,'generate',null,409);
    await save(b,qb,'approve',3);
    return {act,qa,qb,qc,path};
  }
  const {act,qa,qb,qc,path}=await setup();
  await expect(anonymous.request.get(path,{params:qa}),401);
  await expect(anonymous.request.get('/api/cine-works'));
  await act(c,qc,'generate',null,403);
  await act(c,qa,'generate',null,409);
  const x=await enter(a);
  const draft=await click(x,'生成双语对照卡');
  const id=draft.id,url='/api/cine-works/'+id;
  assert.equal(draft.state,'draft');
  assert.equal((await act(b,qb,'generate',null)).id,id);
  assert.equal(draft.card.edition,3);
  assert.deepEqual(draft.card.crafts.map(c=>c.english),['Nantong blue calico','Japanese katazome']);
  assert.deepEqual(draft.card.credits.map(c=>c.englishRole),['Photography and image selection','Layout design']);
  assert.equal(new Set(draft.card.credits.map(c=>c.name)).size,2);
  assert(draft.card.crafts.every(c=>c.sources.length));
  await act(a,qa,'publish',randomUUID(),409);
  await act(a,qa,'publish',id,409,2);
  await act(a,qa,'publish',id,400,3,false);
  await act(c,qc,'publish',id,403);
  await expect(a.api.post(path,{params:qa,headers:{Origin:'https://example.invalid'},
    data:{action:'publish',id,edition:3,confirmed:true}}),403);
  const privatePng=await download(x.page,x.area,'PNG','cine-card');
  await download(x.page,x.area,'PDF','cine-card');
  console.log('PASS locked only, bilingual titles, co-author names and roles, sources, PNG/PDF private downloads, incorrect signer, origin, version and id rejected');
  const single=await publish(x);
  assert(single.mine && !single.partner && single.state==='draft');
  await act(a,qa,'publish',id,409);
  assert(!await has(id));
  await expect(guest.request.get(url),404);
  await expect(guest.request.get(url+'/picture/0'),404);
  const y=await enter(b);
  await y.area.getByText('伙伴已同意，等待你确认').waitFor();
  assert(await y.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await y.area.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await shot(y.page,'publication-mobile');
  const published=await publish(y);
  assert(published.partner && published.mine && published.state==='public');
  assert(await has(id));
  const listing=await guest.request.get('/api/cine-works?q=KATAZOME');
  assert.equal(listing.headers()['x-has-more'],'false');
  assert((await listing.json()).some(item=>item.id===id));
  assert.deepEqual(await expect(guest.request.get('/api/cine-works?page=1&q=KATAZOME')),[]);
  await expect(guest.request.get('/api/cine-works?page=-1'),400);
  assert.deepEqual(await expect(anonymous.request.get(url)),await expect(guest.request.get(url)));
  assert.equal((await anonymous.request.get(url+'/picture/0')).status(),200);
  const work=await expect(guest.request.get(url));
  assert.deepEqual(work.card,draft.card);
  assert.doesNotMatch(JSON.stringify(work),/私密|member|passport|projectId|feedback|goal|minutes|revision/);
  assert.equal((await guest.request.get(url+'/picture/0')).status(),200);
  await expect(guest.request.get(url+'/picture/1'),404);
  await act(c,qc,'withdraw',id,403);
  console.log('PASS first signature private, second publishes identical snapshot, public projection and image, outsider withdrawal denied');
  await home.goto('/');
  await btn(home,'共创').click();
  const gallery=home.getByRole('region',{name:'跨文化共创'});
  const link=gallery.getByRole('link',{name:work.card.title,exact:true});
  await link.waitFor();
  await link.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await shot(home,'community-cine');
  const page=await guest.newPage();
  page.setDefaultTimeout(16000);
  await page.goto('/discover/?q=Katazome');
  await page.getByRole('region',{name:'跨文化共创'}).getByRole('link',{name:work.card.title}).click();
  await page.waitForURL('**/cine/works/'+id+'/');
  const publicPng=await download(page,page,'PNG','public-card');
  assert.deepEqual(publicPng,privatePng);
  await download(page,page,'PDF','public-card');
  await shot(page,'public-preview');
  for(const craft of work.card.crafts){
    await btn(gallery,'定位工艺 · '+craft.region).click();
    const marker=home.locator('.community-map').getByText(work.card.title+' · '+craft.region,{exact:true})
      .or(home.locator('.community-map').getByRole('button',{name:work.card.title+' · '+craft.region,exact:true}));
    await marker.waitFor();
    await home.waitForTimeout(850);
    await shot(home,'map-'+craft.english.split(' ')[0]);
    console.log('PASS map',craft.region,await marker.evaluate(el=>el.tagName));
    if(craft===work.card.crafts.at(-1)){
      await marker.click();
      await home.waitForURL('**/cine/works/'+id+'/');
    }
  }
  console.log('PASS community and search, both craft locations, marker opens public work, same PNG, visitor PDF');
  await btn(x.area,'撤回作品').click();
  const removed=await click(x,'确认撤回');
  assert.equal(removed.state,'withdrawn');
  assert(!await has(id));
  await expect(guest.request.get(url),404);
  await expect(guest.request.get(url+'/picture/0'),404);
  await act(b,qb,'publish',id,409);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.getByText('作品未公开或已撤回').waitFor();
  assert.equal(await btn(page,'导出 PNG').count(),0);
  await home.goto('/');
  await btn(home,'共创').click();
  await home.getByText('暂无公开的跨文化共创成果。').waitFor();
  await gallery.waitFor({state:'detached'});
  assert.equal(await home.locator('[aria-label*="南通蓝印花布 × 日本型染"]').count(),0);
  console.log('PASS withdrawal hides gallery, map, open detail, image and export, replay denied');
  await x.page.close();await y.page.close();
  const next=await setup();
  const fresh=await next.act(a,next.qa,'generate',null);
  const votes=await Promise.all([next.act(a,next.qa,'publish',fresh.id),next.act(b,next.qb,'publish',fresh.id)]);
  assert.equal(votes.filter(v=>v.state==='public').length,1);
  assert(await has(fresh.id));
  await b.set('L0',[]);
  participant=undefined;
  assert(!await has(fresh.id));
  await expect(guest.request.get('/api/cine-works/'+fresh.id),404);
  await expect(guest.request.get('/api/cine-works/'+fresh.id+'/picture/0'),404);
  await expect(a.api.get(next.path,{params:next.qa}),403);
  console.log('PASS parallel signatures publish once, revocation blocks public and private reads');
} finally {
  try {if(participant)await participant.set('L0',[]);}
  finally {await browser.close();}
}
