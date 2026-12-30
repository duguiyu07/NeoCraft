import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

assert.equal(process.env.TEST_LIVE_GUIDE,'1','This local smoke test calls the real model and travel providers.');
const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
const page=await browser.newPage({baseURL,viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'});
page.setDefaultTimeout(35000);
const snap=async name=>{if(process.env.TEST_SCREENSHOTS)await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/neo-'+name+'.png'});};
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const headers={Origin:baseURL};
async function register(api){
  const password=randomUUID();
  const res=await api.post('/api/account/register',{headers,data:{username:'neo'+password.slice(0,8),password,confirmPassword:password}});
  assert(res.ok(),await res.text());
}
try{
  const prefs=await (await page.request.get('/api/visitor')).json();
  assert(prefs.enabled&&!prefs.policy.endsWith('|mock'));
  await register(page.request);
  await page.addInitScript(()=>localStorage.setItem('neocraft-theme','day'));
  await page.goto('/guide/');
  const input=page.getByLabel('发给Neo的消息');
  const send=async(q,bubble=false)=>{
    const response=page.waitForResponse(r=>r.url().endsWith('/api/guide/chat')&&r.request().method()==='POST');
    if(bubble)await page.getByRole('button',{name:q,exact:true}).click();
    else{await input.fill(q);await input.press('Enter');}
    const r=await response,data=await r.json();
    assert(r.ok(),JSON.stringify(data));
    await page.locator('.bubble-typing').waitFor({state:'hidden'});
    return data;
  };
  await input.waitFor();
  const day=new Date(Date.now()+7*86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
  await page.getByRole('button',{name:'旅游规划',exact:true}).click();
  await page.getByLabel('退出旅游规划').waitFor();
  const first=await send('从北京飞成都，'+day+'出发玩三天，两人，预算8000元，想看历史和博物馆');
  assert.equal(first.run.status,'waiting');
  const before=Date.now();
  const result=await send('生成旅行简报',true);
  assert.equal(result.run.id,first.run.id);
  const path='/api/guide/runs/';
  const getTrip=async id=>(await (await page.request.get(path+id)).json()).trip;
  const trip=await getTrip(result.run.id);
  console.log('Live itinerary',Date.now()-before,trip.summary,result.usage,trip.notices);
  assert(result.usage?.inputTokens>0&&result.usage?.outputTokens>0);
  assert.equal(trip.status,'done');
  assert.equal(trip.params.date,day);
  assert.equal(trip.weather.length,3);
  const offers=trip.items.filter(i=>i.cost>0);
  for(const direction of ['去程','返程']){
    const item=offers.find(i=>i.title.startsWith(direction));
    assert.match(item.title,/[A-Z0-9]{2}\d{3,4}/);
    const url=new URL(trip.links[item.source].url);
    assert.equal(url.host,'m.ly.com');
    assert.equal(url.pathname,'/travel/flight/'+(direction==='去程'?'BJS-CTU':'CTU-BJS'));
    if(direction==='去程')assert.equal(url.searchParams.get('date'),day);
  }
  const stay=offers.find(i=>i.title.startsWith('入住'));
  const hotelURL=new URL(trip.links[stay.source].url);
  assert.equal(hotelURL.host,'hk.trip.com');
  assert.equal(hotelURL.searchParams.get('checkin'),day);
  assert.equal(hotelURL.searchParams.get('adult'),'2');
  assert.match(stay.detail,/2 晚含税总价/);
  const amount=offers.reduce((sum,i)=>sum+i.cost,0).toLocaleString('zh-CN');
  await page.locator('.neo-brief .neo-run').click();
  await page.locator('.neo-dialog').getByText('已列费用小计 ¥'+amount).waitFor();
  await page.getByLabel('关闭简报').click();
  assert((await (await page.request.get('/api/guide/trips/markers')).json()).some(m=>m.id===first.run.id));
  await page.goto('/mine/?view=neo');
  await page.locator('.neo-history .neo-run').click();
  await page.getByText('第 3 天',{exact:true}).waitFor();
  assert.equal(await page.locator('.neo-day a').count(),3);
  assert(await page.locator('.neo-stop a[href^="https://api.map.baidu.com/marker"]').count()>=2);
  assert(await page.locator('.neo-stop a[href^="https://api.map.baidu.com/direction"]').count()>=1);
  assert(await page.locator('.neo-trip').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await snap('live');
  await page.getByText('第 2 天',{exact:true}).evaluate(el=>el.scrollIntoView({block:'start'}));
  await snap('live-stops');
  await page.locator('.neo-resume').click();
  await page.locator('.neo-brief').waitFor();
  await page.getByRole('button',{name:'旅游规划',exact:true}).click();
  const update=await send('改成两天');
  assert.equal(update.run.id,first.run.id);
  const revised=await getTrip(update.run.id);
  assert.equal(revised.params.days,'2');
  assert.equal(revised.params.city,'成都');
  assert.equal(revised.status,'done');
  assert.deepEqual(await getTrip(first.run.id),revised);
  assert((await page.request.delete(path+first.run.id,{headers})).ok());
  assert.deepEqual(errors,[]);
  console.log('PASS live model, dated flights, tax-inclusive hotel, weather, map, private history and in-place edit');
}catch(error){await snap('live-failure');throw error;}
finally{await browser.close();}
