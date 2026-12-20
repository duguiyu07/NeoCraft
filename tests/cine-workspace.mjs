import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {student,browser,expect,headers,sample} from './cine-fixture.mjs';

const btn = (scope,name) => scope.getByRole('button',{name,exact:true});
async function open(account) {
  const page = await account.ctx.newPage();
  page.setDefaultTimeout(13000);
  await page.goto('/mine/');
  await btn(page,'智能体授权').click();
  await btn(page,'协商或查看提案').click();
  await btn(page,'打开合作工作空间').click();
  const area = page.getByRole('region',{name:'合作工作空间'});
  await area.getByRole('progressbar').waitFor();
  return {page,area};
}
async function refresh(w) { await w.page.evaluate(()=>window.dispatchEvent(new Event('focus'))); }
async function shot({page,area},name,preview=false) {
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const el = preview ? area.getByRole('region',{name:'成果预览'}) : area;
  await el.evaluate(node=>window.scrollTo({top:node.getBoundingClientRect().top+scrollY-90,behavior:'instant'}));
  if(process.env.TEST_SCREENSHOTS) await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/'+name+'.png'});
}
async function click(w,name) {
  const response = w.page.waitForResponse(r=>r.url().includes('/cine-workspace/') && r.request().method()==='POST');
  await btn(w.area,name).click();
  return expect(response);
}
async function approve(w) {
  assert(await btn(w.area,'验收此版成果').isDisabled());
  await w.area.getByLabel(/我已核对第/).check();
  return click(w,'验收此版成果');
}
try {
  const defaults={languages:['英语'],minutes:30,mode:'async'};
  const a=await student(1440,{...defaults,interests:['蓝印花布'],skills:['摄影']});
  const b=await student(360,{...defaults,interests:['日本型染'],skills:['设计']});
  const c=await student(390,{...defaults,interests:['蓝印花布'],skills:['写作']});
  await a.share(b);await b.share(a);
  const plan=await a.create(b);
  await a.vote(b,plan,true);
  const root='/api/account/cine-workspace/';
  const qa=await a.stamp(b),qb=await b.stamp(a),qc=await c.stamp(a);
  await expect(a.api.get(root+randomUUID(),{params:qa}),403);
  const active=await b.vote(a,plan,true);
  const url=root+active.projectId;
  const read=(who,params,code=200)=>expect(who.api.get(url,{params}),code);
  const post=(who,params,action,edition,more={},code=200)=>expect(who.api.post(url,
    {params,headers,multipart:{action,edition:String(edition),...more}}),code);
  const pic=(who,params,edition)=>who.api.get(url+'/picture',{params:{...params,owner:a.member,edition}});
  const first=await read(a,qa);
  assert.deepEqual(first.tasks.map(t=>[t.owner,t.role,t.status]),[
    [a.member,plan.plan.firstRole,'todo'],[b.member,plan.plan.secondRole,'todo']]);
  assert.equal(first.progress,0);
  assert.doesNotMatch(JSON.stringify(first),/私密|goal|languages|skills|interests/);
  const guest=await browser.newContext({baseURL:new URL((await a.api.get(url,{params:qa})).url()).origin});
  assert.equal((await guest.request.get(url,{params:qa})).status(),401);
  await read(c,qc,403);await read(c,qa,409);
  await post(c,qc,'start',1,{},403);
  await post(b,qa,'start',1,{},409);
  await post(a,qa,'approve',1,{},409);
  await expect(a.api.post(url,{params:qa,headers:{Origin:'https://example.invalid'},multipart:{action:'start',edition:'1'}}),403);
  console.log('PASS confirmed roles, no project after one vote, guest 401, third party 403, impersonation 409, premature approval 409, wrong origin 403');
  const x=await open(a),y=await open(b);
  const start=await click(x,'开始我的任务');
  assert.equal(start.tasks[0].status,'working');
  assert.equal(start.tasks[1].status,'todo');
  await post(a,qa,'submit',start.edition,{content:'   '},400);
  await post(a,qa,'submit',start.edition,{content:'测试',file:{name:'fake.png',mimeType:'image/png',buffer:Buffer.from('invalid')}},400);
  assert.deepEqual(await read(a,qa),start);
  const caption='南通蓝印花布 · 观察花版留白。配图为测试用自绘波纹示意。';
  await x.area.getByLabel('我的图文说明').fill(caption);
  await x.area.getByLabel(/配图（选填）/).setInputFiles(await sample(x.page));
  const half=await click(x,'提交我的素材');
  assert.equal(half.progress,50);
  assert(half.tasks[0].picture);
  await post(b,qb,'start',1,{},409);
  await post(a,qa,'approve',half.edition,{},409);
  const image=await pic(b,qb,half.edition);
  assert.equal(image.status(),200);
  assert.match(image.headers()['content-type'],/image\/webp/);
  assert.match(image.headers()['cache-control'],/no-store/);
  assert.equal((await image.body()).subarray(8,12).toString(),'WEBP');
  assert.equal((await pic(c,qc,half.edition)).status(),403);
  assert.equal((await guest.request.get(image.url())).status(),401);
  await refresh(y);
  await y.area.getByText('提交进度 50%').waitFor();
  await click(y,'开始我的任务');
  await y.area.getByLabel('我的图文说明').fill('日本型染 · 版面初稿');
  const full=await click(y,'提交我的素材');
  assert.equal(full.progress,100);assert.equal(full.complete,false);
  assert.equal((await pic(a,qa,half.edition)).status(),404);
  await refresh(x);
  await x.area.getByText('等待双方验收').waitFor();
  await x.area.getByRole('img').evaluate(img=>img.decode());
  await shot(x,'workspace-draft');
  console.log('PASS 0/50/100, text and PNG to WebP, broken file rejected, private image, stale write and image denied');
  const once=await approve(x);
  assert(once.tasks[0].approved && !once.complete);
  await post(a,qa,'approve',once.edition,{},409);
  await y.area.getByText('伙伴已验收，等待我').waitFor();
  await btn(y.area,'修改我的素材').click();
  await y.area.getByLabel('我的图文说明').fill('日本型染 · 调整说明');
  const updated=await click(y,'提交我的素材');
  assert(!updated.tasks.some(t=>t.approved));
  await post(a,qa,'approve',once.edition,{},409);
  await refresh(x);
  await x.area.getByText('日本型染 · 调整说明').waitFor();
  await approve(x);
  await x.area.locator('summary').click();
  await x.area.getByLabel('修改意见').fill('请补充型纸和米糊如何留白。');
  const returned=await click(x,'退回伙伴任务');
  assert.equal(returned.progress,50);assert(!returned.tasks.some(t=>t.approved));
  await refresh(y);
  await y.area.getByText(/请补充型纸/).waitFor();
  await shot(y,'workspace-feedback');
  const finalText='日本型染 · 米糊通过型纸覆盖布面，染色后显出浅色纹样。';
  await y.area.getByLabel('我的图文说明').fill(finalText);
  const revised=await click(y,'提交我的素材');
  assert.equal(revised.progress,100);assert.equal(revised.tasks[1].feedback,'');
  await refresh(x);
  await x.area.getByText(finalText).waitFor();
  await x.area.getByRole('img').evaluate(img=>img.decode());
  await y.area.getByRole('img').evaluate(img=>img.decode());
  assert.deepEqual(await read(b,qb),revised);
  await shot(y,'workspace-mobile',true);
  const result=await Promise.all([approve(x),approve(y)]);
  assert.equal(result.filter(v=>v.complete).length,1);
  await x.area.getByText('双方已验收，成果已锁定').waitFor();
  await y.area.getByText('双方已验收，成果已锁定').waitFor();
  await shot(x,'workspace-final',true);
  await post(a,qa,'submit',revised.edition,{content:'覆盖'},409);
  await post(b,qb,'revise',revised.edition,{content:'重新修改'},409);
  await post(c,qc,'approve',revised.edition,{},403);
  assert((await read(a,qa)).complete);
  console.log('PASS replacement resets vote, feedback 100->50->100, preview image decoded both screens, simultaneous acceptance, final lock, version',revised.edition);
  await b.set('L0',[]);
  await read(a,qa,403);
  assert.equal((await pic(a,qa,revised.edition)).status(),403);
  await post(a,qa,'approve',revised.edition,{},403);
  await refresh(x);
  await x.area.waitFor({state:'detached'});
  await b.share(a);
  await read(a,qa,403);
  const next=await a.create(b);
  await a.vote(b,next,true);
  const nextId=(await b.vote(a,next,true)).projectId;
  assert.notEqual(nextId,active.projectId);
  const clean=await expect(a.api.get(root+nextId,{params:qa}));
  assert.deepEqual(clean,first);
  assert.equal((await pic(a,qa,revised.edition)).status(),403);
  console.log('PASS revocation clears UI, image and workspace access denied, regrant and new project isolated');
} finally {await browser.close();}

