import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';

const baseURL = process.env.TEST_BASE_URL;
assert(baseURL, 'Set TEST_BASE_URL to an isolated test instance');
const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
async function write(ctx,path,data,method='POST') {
  const res=await ctx.request.fetch(path,{method,data,headers:{Origin:baseURL}});
  assert.equal(res.status(),200,path);
  return res.json();
}
async function member(name){
  const ctx=await browser.newContext({baseURL});
  const signupPassword=randomUUID();
  const {user}=await write(ctx,'/api/account/register',{username:name+randomUUID().slice(0,8),password:signupPassword,confirmPassword:signupPassword,agreementAccepted:true});
  return {ctx,...user};
}
let page;
try{
  const a=await member('手作'), b=await member('访客'), c=await member('同好');
  const post=await write(a.ctx,'/api/posts',{requestId:randomUUID(),title:'木雕手记',markdown:'分享我的木雕手作。'});
  const root='/api/interactions/post/'+post.id;
  await write(b.ctx,root+'/comments',{requestId:randomUUID(),body:'这是什么木料？'});
  await write(b.ctx,root+'/like',{liked:true},'PUT');
  await write(b.ctx,root+'/bookmark',{saved:true},'PUT');
  await write(b.ctx,'/api/profiles/'+a.id+'/follow',{following:true},'PUT');
  page=await a.ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const show=async sel=>page.locator(sel).first().waitFor();
  const fits=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.goto('/messages/');
  await show('.notice-copy');
  await fits();
  if(process.env.TEST_SCREENSHOTS)await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/inbox.png'});
  await page.locator('[aria-label="点赞评论"]').click();
  await show('[aria-label="点赞评论"][aria-pressed="true"]');
  await page.locator('.notice-buttons button').first().click();
  await page.locator('.mention-input textarea').fill('试了一下黄杨木 @'+c.id);
  await page.locator('.mention-options button').filter({hasText:c.username}).click();
  await page.locator('.inbox-row button[type="submit"]').click();
  await page.getByText('回复已发送').waitFor();
  for(const [person,event] of [[b,'reply'],[c,'mention']]){
    const data=await (await person.ctx.request.get('/api/messages?section=comments')).json();
    assert.deepEqual(data.items.map(m=>m.event),[event]);
  }
  await page.setViewportSize({width:375,height:812});
  for(const [tab,label,n] of [['赞和收藏','收藏了你的帖子',2],['新增关注','关注了你',1],['评论和@','评论了你的帖子',1]]){
    await page.locator('.inbox nav button').filter({hasText:tab}).click();
    await page.locator('.notice-copy').filter({hasText:label}).waitFor();
    assert.equal(await page.locator('.inbox-row').count(),n);
    const rows = await page.locator('.inbox-row').evaluateAll(elements=>elements.map(e=>e.getBoundingClientRect().toJSON()));
    assert(rows.every((row,i)=>row.width>300 && (!i||rows[i-1].bottom<=row.top)));
    await fits();
  }
  await page.locator('.notice-copy').click();
  await show('.thread-row[data-focus=true]');
  await show('.thread-row[data-child=true] a[href="/profile/'+c.id+'/"]');
  await fits();
  if(process.env.TEST_SCREENSHOTS)await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/thread.png'});
  const current = await (await a.ctx.request.get(root)).json();
  const [top,reply] = current.comments;
  const nested = await write(c.ctx,root+'/comments',{requestId:randomUUID(),parentId:reply.id,body:'谢谢分享'});
  const target=nested.comments.at(-1);
  assert.equal(target.rootId,top.id);
  assert.equal(target.replyUid,a.id);
  for(const liked of [true,false]){
    const state=await write(b.ctx,root+'/comments/'+target.id+'/like',{liked},'PUT');
    assert.equal(state.count,Number(liked));
  }
  for(let i=0;i<21;i++)await write(a.ctx,root+'/comments',{requestId:randomUUID(),body:'补充说明 '+i});
  const first=await (await a.ctx.request.get(root)).json();
  assert(first.nextCursor&&!first.comments.some(row=>row.id===target.id));
  await page.goto('/messages/');
  await page.locator('.notice-copy').filter({hasText:'谢谢分享'}).click();
  const focused=page.locator('#comment-'+target.id+'[data-focus=true]');
  await focused.waitFor();
  await page.waitForFunction(id=>{
    const box=document.getElementById('comment-'+id)?.getBoundingClientRect();
    return box && box.top>0 && box.bottom<innerHeight;
  },target.id);
  assert((await focused.innerText()).includes(a.username));
  const officialId = process.env.TEST_OFFICIAL_UID ||
    (await (await a.ctx.request.get('/api/content')).json()).find(p=>p.authorProfile?.official)?.authorProfile.id;
  assert(officialId,'Provide TEST_OFFICIAL_UID or an official catalog author');
  await page.goto('/profile/'+officialId+'/');
  await show('.official-badge');
  await fits();
  assert.deepEqual(errors,[]);
  console.log('PASS: desktop and mobile inbox, quick like, reply, third-party mention, nested replies, deep link beyond first page, badge');
}catch(error){
  if(page)console.error(page.url(),(await page.locator('body').innerText()).slice(-400));
  throw error;
}finally{await browser.close();}
