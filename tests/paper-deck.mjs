import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx = await browser.newContext({baseURL, viewport:{width:1440,height:900}, hasTouch:true});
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
    username:'纸艺'+randomUUID().slice(0,6),password,confirmPassword:password,agreementAccepted:true}});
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
  await ask.click();
  const log=page.getByRole('log',{name:'对话消息'});
  await log.getByText(first,{exact:false}).waitFor();
  await page.locator('.bubble-typing').waitFor({state:'hidden'});
  await button('今日一艺').click();
  await button('下一篇工艺').click();
  const second=await ask.innerText();
  await ask.click();
  await page.locator('.bubble-typing').waitFor({state:'hidden'});
  await shot('conversation');
  await button('上一轮对话').click();
  assert((await log.innerText()).includes(first));
  await button('下一轮对话').click();
  assert((await log.innerText()).includes(second));
  await button('全屏').click();
  await shot('fullscreen');
  await button('退出全屏').click();
  await button('今日一艺').click();
  for(const [width,height] of [[1024,600],[1280,720],[390,844],[360,760]]) {
    await page.setViewportSize({width,height});
    await page.waitForSelector(width<1024?'#craft-inline .paper-card':'#neocraft-guide .paper-card');
    await fit();
    if(width>=1024) {
      const box=await ask.boundingBox();
      assert(box.y+box.height<height);
      await shot('desktop-'+width);
    }else{
      await page.evaluate(()=>scrollTo(0,0));
      await page.locator('.guide-orb').waitFor();
      await shot('mobile-'+width);
      await feature.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await page.locator('.guide-orb').waitFor({state:'hidden'});
      await shot('card-'+width);
    }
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
  console.log('PASS glass navigation, craft and dialogue cards, keyboard, swipe, reduced motion, layouts and reader');
} catch(e) {
  await shot('failure');
  console.log(errors);
  throw e;
} finally {await browser.close();}
