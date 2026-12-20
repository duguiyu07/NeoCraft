import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const data = JSON.parse(await readFile(new URL('../frontend/public/data/cine-v1.json',import.meta.url)));
const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE});
const base = '/api/account/agent-permissions';
const headers = {Origin:baseURL};
const accounts = [];
async function expect(promise,code=200) {
  const r = await promise;
  assert.equal(r.status(),code,r.url()+' returned '+r.status());
  if (code!==200) return;
  assert.match(r.headers()['cache-control'],/no-store/);
  return r.json();
}
async function student(interest) {
  const ctx = await browser.newContext({baseURL});
  const api = ctx.request;
  await expect(api.get(base+'/matches?member=1&revision=1&passportRevision=1'),401);
  const password = randomUUID();
  const r = await api.post('/api/account/register',{headers,data:{username:'织友'+randomUUID().slice(0,6),
    password,confirmPassword:password,agreementAccepted:true}});
  assert.equal(r.status(),200);
  const member = (await r.json()).user.id;
  const read = () => expect(api.get(base));
  const save = (revision,topic) => expect(api.put('/api/account/passport',{headers,data:{member,revision,
    preferences:{languages:['私密语言'],interests:[topic,'隐私标记'],skills:['私密技能'],mode:'sync',minutes:137,goal:'保密心愿'}}}));
  const grant = async (matching,level='L1',fields=['interests'],code=200) =>
    expect(api.put(base,{headers,data:{...await read(),matching,level,fields}}),code);
  const matches = async (code=200,p) => {
    const {member,revision,passportRevision} = p ?? await read();
    const result = await expect(api.get(base+'/matches',{params:{member,revision,passportRevision}}),code);
    if (result) {
      assert.doesNotMatch(JSON.stringify(result),/私密|隐私标记|保密心愿|interests|minutes|skills|languages|passportRevision|goal/);
      assert(result.every(item=>item.id!==member));
    }
    return result;
  };
  const account = {api,ctx,member,read,save,grant,matches};
  accounts.push(account);
  await save(0,interest);
  return account;
}

const ids = list => list.map(x=>x.id);
const button = (page,name) => page.getByRole('button',{name,exact:true});
async function shot(page,name) {
  if (process.env.TEST_SCREENSHOTS) await page.getByRole('region',{name:'跨文化匹配'})
    .screenshot({path:process.env.TEST_SCREENSHOTS+'/'+name+'.png'});
}
try {
  for (const topic of ['蓝印花布','南通蓝印花布','ＫＡＴＡＺＯＭＥ','Dabu','Batik','剪纸','型染','日本型染'])
    await student(topic);
  const [a,same,japan,india,wax,unknown,hidden,extra] = accounts;
  await a.matches(403);
  await a.grant(true,'L0',[],400);
  await a.grant(true,'L2',['skills'],400);
  await hidden.grant(false,'L3',['interests','skills']);
  await hidden.matches(403);
  for (const s of [same,japan,india,wax,unknown,extra]) await s.grant(true);
  assert.deepEqual(await unknown.matches(),[]);
  assert(!ids(await japan.matches()).includes(a.member));
  console.log('PASS anonymous 401, L0 403, invalid consent 400, L3 without opt-in 403, no fabricated unknown links');
  const page = await a.ctx.newPage();
  page.setDefaultTimeout(12000);
  await page.setViewportSize({width:1440,height:980});
  await page.goto('/mine/');
  await button(page,'智能体授权').click();
  await page.getByRole('button',{name:/L1.*发现机会/}).click();
  const opt = page.getByLabel('加入双向匹配');
  assert(!await opt.isChecked());
  await opt.check();
  await button(page,'保存授权').click();
  await button(page,'寻找合作伙伴').click();
  const region = page.getByRole('region',{name:'跨文化匹配'});
  await region.locator('article').nth(4).waitFor();
  const stamp = await a.read();
  const first = await a.matches();
  assert.deepEqual(ids(first),[japan,india,wax,extra,same].map(x=>x.member));
  assert.deepEqual(first,await a.matches());
  assert.deepEqual(first.map(x=>x.priority),[2,2,2,2,1]);
  assert.deepEqual(ids(await japan.matches()).includes(a.member),true);
  for (const [i,key] of ['katazome','dabu','batik','katazome'].entries()) {
    const link = data.comparisons.find(x=>x.a==='nantong'&&x.b===key);
    assert.equal(first[i].reason,link.common);
    assert.equal(first[i].contrast,link.difference);
    assert(first[i].idea.includes(link.question));
    assert((await region.locator('article').nth(i).innerText()).includes(link.common));
  }
  assert.equal(first[4].first,'南通蓝印花布');
  assert.equal(first[4].second,null);
  console.log('PASS stable order, no self, reciprocal, public evidence and ideas',JSON.stringify(first.map(({priority,first,second})=>[priority,first,second])));
  await a.matches(409,await japan.read());
  await expect(a.api.get(base+'/shared/'+japan.member),403);
  await expect(japan.api.get(base+'/shared/'+a.member),403);
  await shot(page,'matches-desktop');
  await hidden.grant(true);
  assert.deepEqual(ids(await a.matches()),[japan,india,wax,hidden,extra].map(x=>x.member));
  await hidden.grant(false);
  await extra.grant(false);
  await same.grant(false);
  await wax.grant(false);
  await page.setViewportSize({width:360,height:820});
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await region.locator('article').nth(2).waitFor({state:'detached'});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot(page,'matches-mobile');
  console.log('PASS 5-result cap, opt-out, forged member 409, raw sharing denied both ways, mobile fit');
  await japan.grant(false,'L0',[]);
  assert.deepEqual(ids(await a.matches()),[india.member]);
  await region.locator('article').nth(1).waitFor({state:'detached'});
  assert(!(await region.innerText()).includes(first[0].nickname));
  await india.grant(false,'L2',['minutes']);
  assert.deepEqual(await a.matches(),[]);
  await india.grant(true);
  assert.deepEqual(ids(await a.matches()),[india.member]);
  await india.save(1,'Dabu');
  assert.deepEqual(await a.matches(),[]);
  assert.equal((await india.read()).matching,false);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await region.getByText(/暂无可推荐/).waitFor();
  await shot(page,'matches-empty');
  await button(page,'撤销全部授权').click();
  await page.getByText('已撤销全部授权',{exact:true}).waitFor();
  await a.matches(403,stamp);
  await a.matches(403);
  assert.equal(await region.count(),0);
  console.log('PASS peer revoke and open-page refresh, field withdrawal, passport invalidation, own revoke and stale stamp 403');
} finally {
  await Promise.all(accounts.map(s=>s.grant(false,'L0',[])));
  await browser.close();
}
