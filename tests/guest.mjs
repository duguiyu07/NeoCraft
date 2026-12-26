import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE});
try{
  for(const width of [1440,390]){
    const page=await browser.newPage({baseURL,viewport:{width,height:850},hasTouch:width<600});
    const errors=[],writes=[];
    let loads=0;
    page.setDefaultTimeout(16000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',req=>{
      const path=new URL(req.url()).pathname;
      if(path==='/api/posts/discover')loads++;
      if(path.startsWith('/api/')&&req.method()!=='GET'&&path!=='/api/guide/chat')writes.push(path);
    });
    const shot=async name=>{
      if(process.env.TEST_SCREENSHOTS)await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/guest-'+width+'-'+name+'.png'});
    };
    await page.goto('/discover/?q=');
    const ctx=page.context();
    assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'),'NewCraft');
    const manifest=await (await ctx.request.get('/manifest.webmanifest')).json();
    assert.equal(manifest.name,'NewCraft');
    assert.equal(manifest.display,'standalone');
    for(const src of ['/apple-icon.png',...manifest.icons.map(icon=>icon.src)]){
      assert.equal((await ctx.request.get(src)).headers()['content-type'],'image/png');
    }
    assert.equal((await ctx.request.get('/api/guide/runs')).status(),401);
    assert.equal((await ctx.request.get('/api/guide/conversations')).status(),401);
    const cards=page.locator('.community-card');
    assert.equal(await page.getByText('隐私政策').count(),0);
    const card=cards.nth(7);
    await card.evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.waitForTimeout(750);
    await shot('discover');
    assert.equal(await card.locator('.member-avatar').count(),1);
    const style=await card.evaluate(c=>[getComputedStyle(c).borderRadius,getComputedStyle(c).borderWidth]);
    assert.deepEqual(style,['3px','0px']);
    const count=loads;
    await card.evaluate(el=>{
      window.feed=document.querySelector('.discover-page');
      el.addEventListener('click',()=>{window.scrollBefore=scrollY;},{capture:true,once:true});
    });
    await card.locator('a').click();
    await page.locator('.reading-body').waitFor();
    assert.equal(await page.locator('.community-home-slot:visible').count(),0);
    await page.waitForTimeout(250);
    await shot('detail');
    await page.getByRole('button',{name:'关闭阅读'}).click();
    await page.waitForURL('**/discover/**');
    await page.goForward();
    await page.locator('.reading-body').waitFor();
    await page.goBack();
    await page.waitForTimeout(400);
    const restored=await page.evaluate(()=>({
      same:window.feed===document.querySelector('.discover-page'),before:window.scrollBefore,after:scrollY,
    }));
    assert(restored.same&&Math.abs(restored.after-restored.before)<3,JSON.stringify(restored));
    assert.equal(count,loads);
    if(width>1000){
      const grip=page.locator('.neo-resize');
      const box=await grip.boundingBox();
      await page.mouse.move(box.x+6,box.y+100);
      await page.mouse.down();
      await page.mouse.move(box.x-95,box.y+100,{steps:8});
      await page.mouse.up();
      assert((await grip.boundingBox()).x<box.x-80);
      await grip.press('End');
      assert(await page.locator('.community-topbar').evaluate(nav=>
        nav.scrollWidth<=nav.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth));
      await grip.dblclick();
    }else await page.locator('.guide-orb').click();
    const input=page.getByLabel('发给Neo的消息');
    async function send(q){
      const response=page.waitForResponse(r=>r.url().endsWith('/api/guide/chat')&&r.request().method()==='POST');
      await input.fill(q);await input.press('Enter');
      const r=await response;
      assert(r.ok(),await r.text());
      assert(!r.request().postDataJSON().conversationId);
      await page.locator('.bubble-typing').waitFor({state:'hidden'});
      return r.json();
    }
    const greeting=await send('你好');
    assert(greeting.text);
    assert.equal(greeting.limit,20000);
    assert((await send('继续聊聊')).text);
    await page.locator('.neo-plan-start').click();
    const draft=await send('从上海出发，两个人去杭州玩两天，人均1500元，日期待定');
    assert(draft.run?.guestTrip,JSON.stringify(draft));
    const next=await send('生成旅行简报');
    assert.equal(next.run.guestTrip.params.city,'杭州');
    await shot('trip');
    const revised=await send('把第二天改成海边');
    assert(revised.run.guestTrip.items.some(i=>i.day===2&&i.title.includes('海边')));
    await page.locator('.neo-brief').filter({hasText:'海边'}).waitFor();
    assert.equal(await page.locator('.neo-brief').count(),1);
    assert.deepEqual(await page.evaluate(()=>[Object.keys(localStorage),Object.keys(sessionStorage)]),[[],[]]);
    await page.reload();await cards.first().waitFor();
    assert.equal(await page.locator('.chat-bubble').count(),0);
    await page.goto('/');
    await page.getByRole('link',{name:'隐私政策'}).waitFor();
    assert.equal(await page.getByText('隐私政策').count(),1);
    await page.goto('/game/');
    await page.locator('.mission').waitFor();
    await page.locator('[data-spot]').filter({hasText:'布商阿伯'}).click();
    await page.getByRole('button',{name:'接下委托'}).click();
    await page.getByText('去布摊取一方白布').waitFor();
    await page.reload();
    await page.getByText('找布商阿伯聊聊').waitFor();
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS guest',width);
  }
}finally{await browser.close();}
