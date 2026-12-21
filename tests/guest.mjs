import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

// Use a local instance with the mock planner and the official test snapshot.
const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  for(const width of [1440,390]){
    const ctx=await browser.newContext({baseURL,viewport:{width,height:844},reducedMotion:'reduce',hasTouch:width<500});
    const page=await ctx.newPage();
    page.setDefaultTimeout(15000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto('/guide/');
    const input=page.getByLabel('发给Neo的消息');
    await input.waitFor();
    assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'),'NewCraft');
    const manifest=await (await ctx.request.get('/manifest.webmanifest')).json();
    assert.equal(manifest.name,'NewCraft');
    assert.equal(manifest.display,'standalone');
    for(const src of ['/apple-icon.png',...manifest.icons.map(icon=>icon.src)]){
      assert.equal((await ctx.request.get(src)).headers()['content-type'],'image/png');
    }
    await input.fill('你好，介绍一下非遗');
    const response=page.waitForResponse(r=>r.url().endsWith('/api/guide/chat')&&r.request().method()==='POST');
    await input.press('Enter');
    await page.getByText('同意并发送',{exact:true}).click();
    const reply=await response;
    assert.ok(reply.ok(),await reply.text());
    assert.equal((await reply.json()).limit,20000);
    await page.locator('.chat-bubble[data-role="assistant"]').first().waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(process.env.TEST_SCREENSHOTS)await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/guest-'+width+'.png'});
    const api=ctx.request;
    const session=randomUUID();
    const chat=(content,fields={})=>api.post('/api/guide/chat',{headers:{Origin:baseURL,'X-Neo-Mode':'guest'},
      data:{id:randomUUID(),session,skill:'trip',messages:[{role:'user',content}],...fields}});
    const first=await chat('从上海出发去杭州，三天，两个人，预算3000元，日期待定，直接生成旅行简报');
    assert.ok(first.ok(),await first.text());
    const {run,temporaryTrip}=await first.json();
    assert.equal(temporaryTrip.items.at(-1).day,3);
    const edit={runId:run.id,runVersion:run.updatedAt};
    assert.equal((await chat('把第二天改成海边',{...edit,session:randomUUID()})).status(),409);
    const changed=await chat('把第二天改成海边',edit);
    assert.ok(changed.ok(),await changed.text());
    assert.deepEqual((await changed.json()).temporaryTrip.items.filter(x=>x.day!==2),temporaryTrip.items.filter(x=>x.day!==2));
    assert.equal((await api.get('/api/guide/runs')).status(),401);
    assert.equal((await api.get('/api/guide/conversations')).status(),401);
    await page.goto('/content/post/jingju/');
    await page.getByText('京剧',{exact:true}).first().waitFor({state:'attached'});
    await page.goto('/mine/');
    await page.getByRole('button',{name:'注册',exact:true}).first().waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS guest chat, temporary trip editing and isolation, public reader, login and manifest at',width);
    await ctx.close();
  }
} finally {await browser.close();}
