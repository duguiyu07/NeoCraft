import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const endpoint = '/api/account/passport';
const browser = await chromium.launch({headless:true, executablePath:process.env.BROWSER_EXECUTABLE});
const headers = {Origin:baseURL};
async function student(width) {
  const ctx = await browser.newContext({baseURL, viewport:{width, height:width===360?800:950}, hasTouch:width===360});
  const api = ctx.request;
  assert.equal((await api.get(endpoint)).status(),401);
  const password = randomUUID();
  const result = await api.post('/api/account/register', {headers, data:{
    username:'手艺人'+randomUUID().slice(0,7),password,confirmPassword:password,agreementAccepted:true,
  }});
  assert.equal(result.status(),200);
  const member = (await result.json()).user.id;
  const read = async (query='') => {
    const r = await api.get(endpoint+query);
    assert.equal(r.status(),200);
    assert.match(r.headers()['cache-control'],/no-store/);
    return r.json();
  };
  const put = data => api.put(endpoint,{headers,data});
  assert.deepEqual(await read(),{member,revision:0,preferences:null});
  return {ctx,api,member,read,put};
}

try {
  const [a,b,c] = await Promise.all([student(1440),student(360),student(390)]);
  for (const [student,language,interest,skill,minutes,goal] of [
    [a,'中文','蓝印花布','设计',30,'用蓝印花布做一张双语贺卡'],
    [b,'印尼语','蜡染','摄影',15,'记录蜡染图案背后的故事'],
  ]) {
    const page = await student.ctx.newPage();
    page.setDefaultTimeout(15000);
    await page.goto('/mine/');
    const button = name => page.getByRole('button',{name,exact:true});
    await button('文化护照').click();
    assert.equal(await page.getByRole('link',{name:/浏览跨文化样本库/}).getAttribute('href'),'/cine/');
    for(const tag of [language,'英语',interest,skill,'分时完成']) await button(tag).click();
    if (student === b) {
      await button('自定义能为伙伴做什么').click();
      await page.getByLabel('自定义能为伙伴做什么',{exact:true}).fill('纹样采集');
      await button('添加能为伙伴做什么').click();
      await button('都可以').click();
    }
    await page.getByLabel('每天可用时间',{exact:true}).fill(String(minutes));
    await page.getByLabel('合作心愿').fill(goal);
    await button('保存护照').click();
    const saved = () => page.getByText('已保存 · 第 1 版').waitFor();
    await saved();
    await page.reload();
    await saved();
    assert.equal(await page.getByLabel('合作心愿').inputValue(),goal);
    assert.equal(await button(interest).getAttribute('aria-pressed'),'true');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    const record = await student.read();
    assert.deepEqual(record.preferences,{languages:[language,'英语'], interests:[interest], skills:student===b?[skill,'纹样采集']:[skill], minutes, mode:student===b?'either':'async',goal});
    if(process.env.TEST_SCREENSHOTS) {
      const file = process.env.TEST_SCREENSHOTS+'/passport-'+page.viewportSize().width;
      await page.screenshot({path:file+'.png',fullPage:true});
      if(student===b){
        await page.getByRole('heading',{name:'文化护照'}).evaluate(el=>el.parentElement.scrollIntoView());
        await page.waitForTimeout(500);
        await page.screenshot({path:file+'-top.png'});
        await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
        await page.waitForTimeout(500);
        await page.screenshot({path:file+'-end.png'});
      }
    }
  }
  console.log('PASS two owners, UI save, refresh, exact fields and 360px width');
  const first = await a.read();
  for(const other of [b,c]){
    assert.deepEqual(await other.read('?member='+a.member),await other.read());
    const profile = await other.api.get('/api/profiles/'+a.member);
    assert.equal(profile.status(),200);
    const text = await profile.text();
    assert(!text.includes(first.preferences.goal) && !text.includes('蓝印花布'));
    assert.equal((await other.put(first)).status(),409);
  }
  assert.equal((await c.read()).preferences,null);
  assert.equal((await a.api.put(endpoint,{headers:{Origin:'https://example.invalid'},data:first})).status(),403);
  for(const bad of [{minutes:0},{minutes:1441},{languages:[]},{mode:'other'},{skills:[' ']},{goal:'x'.repeat(121)}]){
    assert.equal((await a.put({...first,preferences:{...first.preferences,...bad}})).status(),400);
  }
  assert.deepEqual(await a.read(),first);
  console.log('PASS anonymous, public profile, wrong owner, origin, validation and no unintended writes');
  const update = minutes => a.put({...first,preferences:{...first.preferences,minutes}});
  const pair = await Promise.all([update(5), update(10)]);
  assert.deepEqual(pair.map(r=>r.status()).sort(),[200,409]);
  assert.deepEqual(await a.read(),await pair.find(r=>r.ok()).json());
  assert.equal((await b.read()).preferences.minutes,15);
  console.log('PASS stale save rejected, independent minutes and winning revision retained');
} finally {
  await browser.close();
}
