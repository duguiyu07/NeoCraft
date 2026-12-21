import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
try{
  const page=await browser.newPage({baseURL,viewport:{width:1440,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const calls=[],errors=[];
  const unavailable='Neo暂时无法回复，请稍后重试。';
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/account',r=>r.fulfill({json:{user:{id:'fixture',username:'体验者'},backend:false}}));
  await page.route('**/api/visitor',r=>r.fulfill({json:{ai:true,enabled:true,chosen:true,analytics:false,policy:'test'}}));
  await page.route('**/api/guide/conversations**',r=>r.fulfill({json:[]}));
  await page.route('**/api/guide/chat',async r=>{
    calls.push(r.request().postDataJSON());
    if(calls.length===1)return r.fulfill({status:502,json:{error:unavailable}});
    if(calls.length===2)return r.fulfill({json:{text:'["我常逛小红书","我主要看技术文章"]'}});
    if(calls.length===3)return r.abort();
    return r.fulfill({json:{text:'一起看看汉绣吧。\n\nsuggestions:["我想看看","换一篇"]'}});
  });
  await page.goto('/');
  const input=page.getByLabel('发给Neo的消息');
  const retry=page.getByRole('button',{name:'重试发送'});
  const users=page.locator('.chat-bubble[data-role=user]');
  const log=page.locator('.bubble-log');
  await input.fill('给我推荐一些我可能感兴趣的贴文');
  await input.press('Enter');
  await retry.waitFor();
  assert.equal(await input.inputValue(),'');
  await input.fill('留在输入框里的话');
  const box=await retry.boundingBox(),msg=await users.boundingBox();
  assert(box.x+box.width<msg.x&&box.x>=0&&box.width===box.height);
  assert.deepEqual(await retry.evaluate(el=>{
    const css=getComputedStyle(el);
    return [css.backgroundColor,css.borderRadius];
  }),['rgb(233, 117, 37)','50%']);
  if(process.env.TEST_SCREENSHOTS)await log.screenshot({path:process.env.TEST_SCREENSHOTS+'/retry.png'});
  for(let i=0;i<3;i++){
    await retry.click();
    await page.locator('.bubble-typing').waitFor({state:'hidden'});
  }
  await retry.waitFor({state:'detached'});
  assert.equal(await users.count(),1);
  assert.equal(await input.inputValue(),'留在输入框里的话');
  assert.equal(new Set(calls.map(c=>c.id)).size,1);
  for(const call of calls)assert.deepEqual(call.messages,calls[0].messages);
  assert.match(await log.innerText(),/一起看看汉绣吧/);
  assert.doesNotMatch(await log.innerText(),/suggest|小红书|暂时无法回复/);
  await page.evaluate(failure=>{
    const items=['老问题','以前的回答\n\nsuggestions:["一","二"]','再问一次',failure,'第三问','["甲","乙"]']
      .map((content,i)=>({role:i%2?'assistant':'user',content,at:Date.now(),scope:'globe',id:String(i)}));
    localStorage.setItem('neocraft:chat:v1:fixture',JSON.stringify({items,unread:0}));
  },unavailable);
  await page.reload();
  await page.getByLabel('展开历史对话').click();
  await page.getByText('查看本机旧记录').click();
  const previous=page.getByLabel('上一轮对话'),next=page.getByLabel('下一轮对话');
  await retry.waitFor();
  assert.match(await users.innerText(),/第三问/);
  assert.doesNotMatch(await log.innerText(),/suggest|甲|暂时无法回复/);
  await previous.click();
  assert.match(await users.innerText(),/再问一次/);
  await retry.click();
  await log.getByText(/一起看看汉绣吧/).waitFor();
  assert.equal(await retry.count(),0);
  await previous.click();
  assert.match(await users.innerText(),/老问题/);
  assert.doesNotMatch(await log.innerText(),/suggest/);
  await next.click();
  await next.click();
  assert.equal(await retry.count(),1);
  assert.deepEqual(calls.at(-1).messages.map(m=>m.content),['再问一次']);
  assert.deepEqual(errors,[]);
  console.log('PASS: retry position, provider failure, empty speech, network error, draft, history recovery');
} finally {await browser.close();}
