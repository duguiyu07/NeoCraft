import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx = await browser.newContext({baseURL, viewport:{width:1440,height:900}, hasTouch:true, reducedMotion:"no-preference"});
const page = await ctx.newPage();
page.setDefaultTimeout(15000);
const errors=[];
page.on('pageerror', e=>errors.push(e.message));
const button = name => page.getByRole('button',{name,exact:true});
const shot = async name => {
  if(!process.env.TEST_SCREENSHOTS)return;
  await page.waitForTimeout(520);
  await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/'+name+'.png'});
};
try {
  const password = randomUUID();
  const res = await ctx.request.post('/api/account/register',{headers:{Origin:baseURL},data:{
    username:'纸艺'+randomUUID().slice(0,6),password,confirmPassword:password}});
  assert(res.ok(),await res.text());
  await page.addInitScript(()=>localStorage.setItem('neocraft-theme','day'));
  await page.goto('/');
  const feature=page.locator('.craft-feature');
  const ask=feature.locator('.craft-question');
  await ask.waitFor();
  await page.locator('.community-globe-canvas').waitFor();
  await page.waitForFunction(()=>!!document.querySelector('.community-globe-canvas')?.width);
  const fit=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const nav=page.locator('.community-topbar');
  const glass=await nav.evaluate(el=>{
    const style=getComputedStyle(el);
    return parseFloat(style.borderRadius)>0&&style.backdropFilter.includes('blur')&&el.getBoundingClientRect().top>0;
  });
  assert(glass);
  assert.equal(await feature.locator('.paper-card').evaluate(el=>getComputedStyle(el).borderRadius),'3px');
  await shot('home');
  const first=await ask.innerText();
  await button('下一篇工艺').click();
  assert.notEqual(first,await ask.innerText());
  await button('下一篇工艺').press('ArrowLeft');
  assert.equal(first,await ask.innerText());
  await button('切换深色模式').click();
  await shot('night');
  await button('切换浅色模式').click();
  await page.evaluate(()=>{
    // Pause at a reproducible intermediate frame, even on slow software rendering.
    const thread=document.querySelector('.neo-thread');
    const observer=new MutationObserver(()=>{
      const overlay=thread.querySelector('.neo-recommendations[data-fading=true]');
      const fade=overlay?.getAnimations().find(a=>a.animationName==='neo-fade-out');
      if(!fade)return;
      observer.disconnect();
      fade.pause();
      fade.currentTime=fade.effect.getTiming().duration/2;
      window.fade=fade;
      window.frame={opacity:Number(getComputedStyle(overlay).opacity),
        sent:!!thread.querySelector('.chat-bubble[data-role=user]'),inert:overlay.inert};
    });
    observer.observe(thread,{subtree:true,attributes:true,attributeFilter:['data-fading']});
  });
  const input=page.getByLabel('发给Neo的消息');
  const question='B 树的查找是怎么做的？';
  await page.route('**/api/guide/chat',route=>route.fulfill({json:{
    text:'先在当前节点中查找目标值。如果没有找到，就沿相应的子树继续查找。要看代码示例吗？'
  }}));
  await input.fill(question);
  await input.press('Enter');
  const log=page.getByRole('log',{name:'对话消息'});
  const frame=await page.evaluate(()=>window.frame);
  assert(frame?.sent&&frame.inert&&frame.opacity>0&&frame.opacity<1,JSON.stringify(frame));
  if(process.env.TEST_SCREENSHOTS)await page.locator('#neocraft-guide').screenshot({path:process.env.TEST_SCREENSHOTS+'/fade.png'});
  await page.evaluate(()=>window.fade.play());
  await log.getByText(question,{exact:false}).waitFor();
  await page.locator('.bubble-typing').waitFor({state:'hidden'});
  await feature.waitFor({state:'detached'});
  await page.route('**/api/guide/chat',route=>route.fulfill({json:{
    text:'查找时，从根节点开始，沿着对应的子树向下走。\n\n'+
      'int find_key(const Node *node, int key) {\n    int i = 0;\n    while (i < node->n && key > node->keys[i]) {\n        i++;\n    }\n    return i;\n}\n\n'+
      '下面是查找过程。先确定第一个不小于目标值的位置，再判断是否命中。'
  }}));
  await input.fill('继续');await input.press('Enter');
  await log.getByText(/下面是查找过程/).waitFor();
  assert.equal(await log.locator('[data-role=user]').count(),2);
  assert((await log.innerText()).includes(question));
  assert.equal(await page.locator('.paper-deck,.craft-return').count(),0);
  assert(await log.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await shot('conversation');
  await button('切换深色模式').click();
  await shot('conversation-night');
  if(process.env.TEST_SCREENSHOTS)await page.locator('#neocraft-guide').screenshot({path:process.env.TEST_SCREENSHOTS+'/bubbles.png'});
  await button('切换浅色模式').click();
  await page.route('**/api/guide/chat',r=>r.fulfill({json:{text:'示例标识符 '+ 'a'.repeat(140)}}));
  await input.fill('再举个例子');await input.press('Enter');
  await log.getByText(/示例标识符/).waitFor();
  assert.equal(await log.locator('[data-role=user]').count(),3);
  assert(await log.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await log.evaluate(el=>el.scrollTop=0);
  await log.getByText(question,{exact:false}).waitFor();
  await button('全屏').click();
  await shot('fullscreen');
  await button('退出全屏').click();
  await button('开始新对话').click();
  for(const [width,height] of [[1024,600],[1280,720],[390,844],[360,760]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(320);
    if(width<1024&&!(await feature.isVisible()))await page.locator('.guide-orb').click();
    await feature.waitFor();
    await fit();
    await shot('card-'+width);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  const before=await ask.innerText();
  await feature.locator('.paper-stage').evaluate(el=>{
    for(const [type,x] of [['touchstart',220],['touchend',60]]){
      const touch=new Touch({identifier:1,target:el,clientX:x,clientY:100});
      el.dispatchEvent(new TouchEvent(type,{touches:type==='touchstart'?[touch]:[],changedTouches:[touch],bubbles:true}));
    }
  });
  assert.notEqual(await ask.innerText(),before);
  assert.equal(await feature.locator('.paper-card').evaluate(el=>getComputedStyle(el).animationName),'none');
  await ask.tap();
  await log.waitFor();
  await log.locator('[data-role=assistant]').first().waitFor();
  const answer=await log.locator('[data-role=assistant]').first().boundingBox();
  const bounds=await log.boundingBox();
  assert(answer.y<bounds.y+bounds.height);
  await shot('mobile-chat');
  await button('收起陪读').click();
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  await button('地球外观').click();
  for(const tab of ['效果','预设','自定义']){
    await button(tab).click();
    await shot('globe-'+tab);
  }
  await button('关闭外观').click();
  await page.locator('#interests').evaluate(el=>el.scrollIntoView({behavior:'instant'}));
  await shot('featured');
  await button('最新').click();
  await page.locator('.community-card').first().waitFor();
  await shot('latest');
  await page.locator('.community-card a').first().click();
  await button('关闭阅读').waitFor();
  await shot('reader');
  await button('关闭阅读').click();
  assert.deepEqual(errors,[]);
  console.log('PASS glass navigation, empty recommendations and continuous bubbles, keyboard, swipe, reduced motion, layouts and reader');
} catch(e) {
  await shot('failure');
  console.log(errors);
  throw e;
} finally {await browser.close();}
