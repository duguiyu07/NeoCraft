import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const browser = await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
const base = '/api/account/agent-permissions';
const passport = '/api/account/passport';
const headers = {Origin:baseURL};
const shot = async (page,name) => {
  if (process.env.TEST_SCREENSHOTS) await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/'+name+'.png',fullPage:true});
};
async function expect(response, status=200) {
  const r = await response;
  assert.equal(r.status(),status,r.url()+' '+r.status()+' '+(await r.text()).slice(0,120));
  if (status===200) {
    assert.match(r.headers()['cache-control'],/no-store/);
    return r.json();
  }
}
async function student(width,interest) {
  const ctx = await browser.newContext({baseURL,viewport:{width,height:850},hasTouch:width===360});
  const api = ctx.request;
  await expect(api.get(base),401);
  const password = randomUUID();
  const r = await api.post('/api/account/register',{headers,data:{
    username:'同学'+randomUUID().slice(0,7),password,confirmPassword:password,agreementAccepted:true,
  }});
  assert.equal(r.status(),200);
  const member = (await r.json()).user.id;
  const read = () => expect(api.get(base));
  const write = data => api.put(base,{headers,data});
  const context = (p,purpose) => api.get(base+'/context/'+purpose,{params:{
    member:p.member,revision:p.revision,passportRevision:p.passportRevision,
  }});
  const share = (p,recipient,confirmed=true) => api.post(base+'/share',{headers,data:{...p,recipient,confirmed}});
  const shared = owner => api.get(base+'/shared/'+owner);
  const save = data => expect(api.put(passport,{headers,data}));
  const preferences = {languages:['中文','英语'],interests:[interest],skills:['摄影'],minutes:30,mode:'async',goal:'不应共享的私人心愿',portrait:{pictures:['li-textile'],learning:['配釉'],text:'私密画像'}};
  const initial = await read();
  assert.equal(initial.level,'L0');
  await expect(write({...initial,level:'L1',fields:['interests']}),400);
  const record = await save({member,revision:0,preferences});
  return {ctx,api,member,read,write,context,share,shared,record,save};
}
const grant = async (s,level,fields) => expect(s.write({...await s.read(),level,fields}));
const button = (page,name) => page.getByRole('button',{name,exact:true});
try {
  const [a,b,c] = await Promise.all([student(360,'蓝印花布'),student(1440,'蜡染'),student(390,'剪纸')]);
  const initial = await a.read();
  await expect(a.context(initial,'discover'),403);
  await expect(a.write({...initial,level:'L1',fields:['minutes']}),400);
  await expect(a.write({...initial,level:'L2',fields:['goal']}),400);
  await expect(a.write({...initial,level:'L2',fields:['portrait']}),400);
  await expect(a.write({...initial,level:'L5',fields:['interests']}),400);
  await expect(a.api.put(base,{headers:{Origin:'https://example.invalid'},data:initial}),403);
  const l1 = await grant(a,'L1',['interests']);
  assert.deepEqual(await expect(a.context(l1,'discover')),{interests:['蓝印花布']});
  await expect(a.context(l1,'negotiate'),403);
  await expect(b.context(l1,'discover'),409);
  await expect(b.write(l1),409);
  await expect(c.shared(a.member),403);
  const l2 = await grant(a,'L2',['minutes']);
  await expect(a.context(l2,'discover'),403);
  await expect(a.context(l1,'discover'),403);
  assert.deepEqual(await expect(a.context(l2,'negotiate')),{minutes:30});
  await expect(a.share(l2,b.member),403);
  console.log('PASS L0 default, origin, account, invalid fields, L1 discover only, L2 removed interests and no partner access');
  const pa = await a.ctx.newPage();
  const pb = await b.ctx.newPage();
  pa.setDefaultTimeout(12000);pb.setDefaultTimeout(12000);
  await pa.goto('/mine/');
  await button(pa,'智能体授权').click();
  await pa.getByRole('button',{name:/L3.*确认后共享/}).click();
  await pa.getByLabel('文化兴趣',{exact:true}).check();
  await button(pa,'保存授权').click();
  await pa.getByText('授权已保存，旧共享已失效').waitFor();
  const l3 = await a.read();
  assert.equal(l3.level,'L3');
  await expect(a.share(l3,b.member,false),403);
  await expect(a.share(l3,a.member),400);
  await expect(b.shared(a.member),403);
  await pa.getByLabel('伙伴 UID').fill(b.member);
  await button(pa,'核对伙伴与资料').click();
  await button(pa,'确认共享给这位伙伴').waitFor();
  assert.equal(await pa.locator('dl').getByText('蓝印花布').count(),1);
  assert(await pa.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await expect(b.shared(a.member),403);
  await shot(pa,'review360');
  await button(pa,'确认共享给这位伙伴').click();
  await pa.getByText('已确认共享',{exact:true}).waitFor();
  const granted = await a.read();
  assert.equal(granted.sharedWith,b.member);
  await expect(a.share(l3,c.member),409);
  assert.deepEqual(await expect(b.shared(a.member)),{minutes:30,interests:['蓝印花布']});
  await expect(c.shared(a.member),403);
  await pb.goto('/profile/'+a.member+'/');
  await button(pb,'查看对方分享给我的资料').click();
  await pb.locator('dl').getByText('蓝印花布').waitFor();
  await shot(pb,'partner');
  console.log('PASS L3 explicit review, recipient only, field minimization, replay rejected, 360px');
  const oldTab = await a.ctx.newPage();
  oldTab.setDefaultTimeout(12000);
  await oldTab.goto('/mine/?view=permissions');
  await oldTab.getByText(/当前生效 · L3/).waitFor();
  const other = await grant(b,'L1',['interests']);
  await button(pa,'撤销全部授权').click();
  await pa.getByText('已撤销全部授权',{exact:true}).waitFor();
  await expect(b.shared(a.member),403);
  await expect(a.context(granted,'negotiate'),403);
  await expect(a.write(granted),409);
  await expect(a.share(granted,b.member),409);
  await pb.getByText('暂无对你生效的共享授权').waitFor();
  assert.equal(await pb.locator('dl').getByText('蓝印花布').count(),0);
  await shot(pb,'revoked');
  await oldTab.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await oldTab.getByText(/当前生效 · L0/).waitFor();
  assert.equal(await button(oldTab,'确认共享给这位伙伴').count(),0);
  console.log('PASS second owner tab refreshes on focus after revocation');
  await pa.reload();
  await pa.getByText(/当前生效 · L0/).waitFor();
  assert.deepEqual(await expect(b.context(other,'discover')),{interests:['蜡染']});
  assert.deepEqual(await expect(a.api.get(passport)),a.record);
  console.log('PASS revoke: partner 403, old preview 403, old writes 409, open page cleared, owner passport and B unchanged');
  const l4 = await grant(a,'L4',['skills']);
  for (const purpose of ['task','send','publish','join']) await expect(a.context(l4,purpose),403);
  await expect(b.shared(a.member),403);
  const p = await expect(a.share(l4,b.member));
  const moved = await expect(a.share(p,c.member));
  await expect(b.shared(a.member),403);
  assert.deepEqual(await expect(c.shared(a.member)),{skills:['摄影']});
  await a.save({...a.record,preferences:{...a.record.preferences,skills:['设计']}});
  assert.equal((await a.read()).level,'L0');
  await expect(c.shared(a.member),403);
  await expect(a.context(moved,'negotiate'),403);
  await expect(a.write(moved),409);
  const state = await a.read();
  const races = await Promise.all(['L1','L2'].map(level=>a.write({...state,level,fields:['interests']})));
  assert.deepEqual(races.map(r=>r.status()).sort(),[200,409]);
  await grant(a,'L0',[]);
  console.log('PASS L4 no task/automatic actions, replacement, passport changes invalidate grants, concurrent save 200/409');
} finally {await browser.close();}
