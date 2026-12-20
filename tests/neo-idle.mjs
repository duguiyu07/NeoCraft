import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
const page=await browser.newPage({baseURL,viewport:{width:1440,height:900},hasTouch:true,reducedMotion:'reduce'});
page.setDefaultTimeout(12000);
const snap=async name=>{if(process.env.TEST_SCREENSHOTS)await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/neo-'+name+'.png'});};
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const headers={Origin:baseURL};
async function register(api){
  const password=randomUUID();
  const res=await api.post('/api/account/register',{headers,data:{username:'neo'+password.slice(0,8),password,confirmPassword:password,agreementAccepted:true}});
  assert(res.ok(),await res.text());
}
try{
  assert((await (await page.request.get('/api/visitor')).json()).policy.endsWith('|mock'));
  await register(page.request);
  await page.addInitScript(()=>localStorage.setItem('neocraft-theme','day'));
  const panel=page.locator('#neocraft-guide');
  const input=page.getByLabel('发给Neo的消息');
  const send=async q=>{
    const response=page.waitForResponse(r=>r.url().endsWith('/api/guide/chat')&&r.request().method()==='POST');
    await input.fill(q);await input.press('Enter');
    const r=await response;
    assert(r.ok(),await r.text());
    await page.locator('.bubble-typing').waitFor({state:'hidden'});
  };
  await page.goto('/content/post/jingdezhen/');
  await page.getByLabel('开始新对话').click();
  await send('我们聊聊陶瓷吧');
  const last=panel.locator('.chat-bubble[data-role=user]').filter({hasText:'我们聊聊陶瓷吧'});
  await last.waitFor();
  const reopen=async minutes=>{
    await page.getByLabel('隐藏Neo').click();
    await page.evaluate(minutes=>{
      window.realNow??=Date.now;
      Date.now=()=>window.realNow()+minutes*60000;
    },minutes);
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/messages')),page.getByRole('button',{name:'问Neo',exact:true}).click()]);
  };
  await reopen(119);
  await last.waitFor();
  await input.fill('尚未发送的需求');
  await reopen(180);
  await last.waitFor();
  assert.equal(await input.inputValue(),'尚未发送的需求');
  await input.fill('');
  await reopen(180);
  await last.waitFor({state:'detached'});
  await page.getByLabel('展开历史对话').click();
  await page.getByTitle('我们聊聊陶瓷吧').click();
  await last.waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS sidebar idle protection, draft and history');
}catch(error){await snap('idle-failure');console.log(errors);throw error;}
finally{await browser.close();}
