import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
try {
  const page=await browser.newPage({baseURL,hasTouch:true,viewport:{width:1440,height:900}});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const api=page.request;
  const post=(path,data)=>api.post(path,{data,headers:{Origin:baseURL}});
  assert((await (await api.get('/api/visitor')).json()).policy.endsWith('|mock'));
  const signupPassword=randomUUID();
  assert((await post('/api/account/register',{username:'visit'+randomUUID().slice(0,9),password:signupPassword,confirmPassword:signupPassword,agreementAccepted:true})).ok());

  await page.goto('/');
  const input=page.getByLabel('发给Neo的消息');
  const idle=()=>page.locator('.bubble-typing').waitFor({state:'hidden'});
  async function send(q) {
    await idle();
    await input.fill(q);
    const result=page.waitForResponse(r=>r.url().endsWith('/api/guide/chat')&&r.request().method()==='POST');
    await input.press('Enter');
    const response=await result;
    const data=await response.json();
    console.log(q,response.status(),data.text?.slice(0,35));
    assert(response.ok(),data.error);
    await idle();
    return data;
  }
  const list=await send('找找刺绣');
  assert.equal(list.sources.length,3);
  await page.getByRole('link',{name:'查看原文：'+list.sources[1].title,exact:true}).waitFor();
  const selection=await send('打开第二篇');
  assert.equal(selection.action.id,list.sources[1].id);
  await page.waitForURL('**/content/post/'+selection.action.id+'/**');
  await page.locator('.reading-dialog h1').first().waitFor();
  await send('带我逛逛茶文化');
  const first=await send('走吧');
  await page.waitForURL('**/content/post/'+first.action.id+'/**');
  await page.locator('.reading-dialog h1').first().waitFor();
  const question=await send('解释一下这篇');
  assert(!question.action);
  assert(page.url().includes(first.action.id));
  await page.setViewportSize({width:390,height:844});
  await page.locator('.guide-orb').tap();
  const second=await send('下一站');
  assert.notEqual(second.action.id,first.action.id);
  await page.waitForURL('**/content/post/'+second.action.id+'/**');
  await page.locator('.reading-dialog h1').first().waitFor();
  if (!await input.isVisible())await page.locator('.guide-orb').tap();
  const compare=await send('和上一篇有什么区别？');
  assert.deepEqual(compare.sources.map(s=>s.id),[second.action.id,first.action.id]);
  await send('开启长期记忆');
  await page.getByRole('button',{name:'同意开启长期记忆'}).tap();
  await page.locator('.chat-bubble').filter({hasText:'猜错了就告诉我'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: real chat UI, ordinal, trip, follow-up, mobile comparison and opt-in');
} finally {await browser.close();}
