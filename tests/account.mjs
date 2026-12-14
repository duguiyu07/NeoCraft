import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {fileURLToPath} from 'node:url';
import {baseURL} from './local-origin.mjs';

const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
const page=await browser.newPage({baseURL,viewport:{width:1440,height:940}});
page.setDefaultTimeout(12000);
const shot=async name=>{if(process.env.TEST_SCREENSHOTS)await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/'+name+'.png',fullPage:true});};
const username='account'+randomUUID().slice(0,8);
const password=randomUUID();
const errors=[];
page.on('pageerror', e=>errors.push(e.message));
const button=name=>page.getByRole('button',{name,exact:true});
const field=name=>page.locator('[name='+name+']');
try {
  await page.goto('/mine/?view=settings');
  await button('注册').click();
  await field('username').fill(username);
  await field('password').fill(password);
  await field('confirmPassword').fill(password+'1');
  await button('创建账号').click();
  assert.equal(await field('agreementAccepted').evaluate(input=>input.validity.valueMissing),true);
  await field('agreementAccepted').check();
  await button('创建账号').click();
  await page.getByText('两次输入的密码不一致').waitFor();
  await shot('signup');
  await field('confirmPassword').fill(password);
  await button('创建账号').click();
  await page.getByRole('progressbar').waitFor();
  assert.equal(await page.getByText(/移除头像|隐私与权限|保存最近约/).count(),0);
  await field('country').selectOption({label:'中国'});
  await field('region').selectOption({label:'浙江'});
  await field('birthday').fill('1996-05-20');
  await field('gender').selectOption({label:'女'});
  await page.getByLabel('更换头像').setInputFiles(fileURLToPath(new URL('../frontend/components/site/neocraft-logo.png',import.meta.url)));
  await page.locator('.avatar-crop input').fill('1.5');
  await shot('crop');
  await button('确认裁剪').click();
  await page.getByText('裁剪完成，保存设置后生效').waitFor();
  await button('保存设置').click();
  await page.getByText('设置已保存').waitFor();
  const profile=await (await page.request.get('/api/account/profile')).json();
  assert.equal(profile.birthday,'1996-05-20');
  assert.equal(profile.region,'浙江');
  assert.match(profile.avatarUrl,/\.webp$/);
  assert.equal((await page.request.get(profile.avatarUrl)).headers()['content-type'],'image/webp');
  await page.reload();
  await page.locator('.profile-upload img').waitFor();
  await shot('settings');
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('progressbar').waitFor();
  await shot('settings-mobile');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if (process.env.TEST_ADMIN_USER && process.env.TEST_ADMIN_PASSWORD) {
    for (let i=0;i<2;i++) {
      const turn=await page.request.post('/api/guide/chat',{headers:{Origin:baseURL},data:{
        id:randomUUID(),session:randomUUID(),messages:[{role:'user',content:'你好'}],
      }});
      assert.equal(turn.status(),200,await turn.text());
    }
    const admin=await browser.newPage({baseURL});
    admin.setDefaultTimeout(9000);
    const login=await admin.request.post('/api/account/admin-login',{headers:{Origin:baseURL},
      data:{username:process.env.TEST_ADMIN_USER,password:process.env.TEST_ADMIN_PASSWORD}});
    assert.equal(login.status(),200);
    await admin.goto('/admin/chats/');
    const row=admin.locator('.guide-admin-conversations li button').filter({hasText:username});
    await row.click();
    assert.match(await row.innerText(),/2 轮/);
    await admin.locator('.guide-admin-turns li').nth(1).waitFor();
    await admin.goto('/admin/members/');
    await admin.locator('tr').filter({hasText:username}).getByText('重置密码').click();
    const next=randomUUID();
    await admin.locator('input[name=password]').fill(next);
    await admin.locator('input[name=confirmPassword]').fill(next);
    await admin.getByText('确认重置').click();
    await admin.getByText(/原登录已失效/).waitFor();
    assert.equal((await page.request.get('/api/account/profile')).status(),401);
    const relog=await page.request.post('/api/account/login',{headers:{Origin:baseURL},data:{username,password:next}});
    assert.equal(relog.status(),200);
    console.log('PASS admin grouped history and password reset');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS account, avatar, agreement, quota, responsive layout');
} catch(e){await shot('failed');throw e;}
finally {await browser.close();}
