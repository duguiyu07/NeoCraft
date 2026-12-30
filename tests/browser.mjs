import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {baseURL as base} from './local-origin.mjs';

const lib = process.env.PLAYWRIGHT_MODULE ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href : 'playwright-core';
const {chromium} = await import(lib);
const screenshots = process.env.TEST_SCREENSHOTS ? resolve(process.env.TEST_SCREENSHOTS) : null;
if (screenshots) await mkdir(screenshots, {recursive: true});

function launch(extra = []) {
  return chromium.launch({
    headless: true, executablePath: process.env.BROWSER_EXECUTABLE || undefined,
    args: ['--no-first-run', '--disable-background-networking', ...extra],
  });
}

async function checkComposerPictures(page) {
  const file = path => fileURLToPath(new URL('../frontend/' + path, import.meta.url));
  await page.locator('.compose-add input').setInputFiles([file('components/site/neocraft-logo.png'), file('public/neo.webp')]);
  const thumbs = page.locator('.compose-thumb');
  await thumbs.nth(1).waitFor();
  const first = await thumbs.first().locator('img').getAttribute('src');
  async function dragTo(target) {
    const add = await page.locator('.compose-add').boundingBox();
    await thumbs.first().hover();
    await page.mouse.down();
    const origin = await thumbs.first().boundingBox();
    await page.mouse.move(origin.x + 12, origin.y + 12);
    await page.locator('.compose-trash').waitFor();
    assert.equal(await page.locator('.compose-add').count(), 0);
    assert.deepEqual(await page.locator('.compose-trash').boundingBox(), add);
    await target.hover();
    await page.mouse.up();
    await page.locator('.compose-add').waitFor();
  }
  await dragTo(thumbs.nth(1));
  await page.waitForFunction(src => document.querySelectorAll('.compose-thumb img')[1]?.getAttribute('src') === src, first);
  await thumbs.nth(1).click();
  await page.getByRole('dialog', {name: '配图预览'}).getByRole('button', {name: '删除'}).click();
  await thumbs.nth(1).waitFor({state: 'detached'});
  await dragTo(page.locator('.compose-trash'));
  await thumbs.first().waitFor({state: 'detached'});
  assert.equal(await page.locator('.compose-preview[open]').count(), 0);
}

async function signInReader(page) {
  const password=randomUUID();
  const result=await page.request.post(base+'/api/account/register',{headers:{Origin:new URL(base).origin},
    data:{username:'reader'+randomUUID().slice(0,8),password,confirmPassword:password}});
  assert.equal(result.status(),200);
}

async function pictures() {
  const browser = await launch(['--disable-webgl']);
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    page.setDefaultTimeout(10000);
    const headers = {Origin:new URL(base).origin};
    const signupPassword=randomUUID();
    const registration = await page.request.post(base+'/api/account/register', {headers,
      data:{username:'配图'+randomUUID().slice(0,8),password:signupPassword,confirmPassword:signupPassword}});
    assert.equal(registration.status(),200);
    await page.goto(base+'/publish/');
    await checkComposerPictures(page);
    const file = path => fileURLToPath(new URL('../frontend/'+path,import.meta.url));
    await page.locator('.compose-add input').setInputFiles([
      file('components/site/neocraft-logo.png'), file('public/neo.webp'),
    ]);
    const thumbs = page.locator('.compose-thumb');
    await thumbs.nth(1).waitFor();
    const before = await thumbs.locator('img').evaluateAll(images=>images.map(img=>img.getAttribute('src')));
    const client = await page.context().newCDPSession(page);
    const touch = (type,touchPoints) => client.send('Input.dispatchTouchEvent',{type,touchPoints});
    const center = ({x,y,width,height}) => ({x:x+width/2,y:y+height/2});
    async function swipe(target, cancel=false) {
      const start = center(await thumbs.first().boundingBox());
      await touch('touchStart',[start]);
      await touch('touchMove',[{...start,x:start.x+18}]);
      await page.locator('.compose-trash').waitFor();
      await touch('touchMove',[center(await target.boundingBox())]);
      await touch(cancel?'touchCancel':'touchEnd',[]);
      await page.locator('.compose-add').waitFor();
    }
    await swipe(page.locator('.compose-trash'),true);
    assert.equal(await thumbs.count(),2);
    await swipe(thumbs.nth(1));
    await page.waitForFunction(src=>document.querySelector('.compose-thumb img')?.getAttribute('src')===src,before[1]);
    await swipe(page.locator('.compose-trash'));
    assert.equal(await thumbs.count(),1);
    assert.equal(await thumbs.first().locator('img').getAttribute('src'),before[0]);
    assert.equal(await page.locator('.compose-preview[open]').count(),0);
    // Fill the grid without repeatedly uploading the same file to the test media store.
    await page.route('**/api/posts/media', route=>route.fulfill({json:{src:before[1]}}));
    await page.locator('.compose-add input').setInputFiles(Array(11).fill(file('public/neo.webp')));
    await thumbs.nth(11).waitFor();
    assert.equal(await page.locator('.compose-add').count(),0);
    await swipe(page.locator('.compose-trash'));
    assert.equal(await thumbs.count(),11);
    assert.equal(await thumbs.first().locator('img').getAttribute('src'),before[1]);
    console.log('PASS: mouse and touch drag, in-place trash, cancellation, preview and deletion');
  } finally { await browser.close(); }
}

async function opened(page, mode, title) {
  const reader = page.locator('.reading-dialog[data-mode="' + mode + '"]');
  await reader.getByRole('heading', {name: title, level: 1}).waitFor();
  return reader;
}

function trackReadingMotion() {
  const animate = Element.prototype.animate;
  window.readingMotions = [];
  Element.prototype.animate = function (frames, timing) {
    if (this.matches('.reading-window') && Array.isArray(frames)) {
      const faded = frames.find(frame => frame.opacity === 0);
      if (faded) {
        const rect = this.getBoundingClientRect();
        const transform = faded.transform && faded.transform !== 'none' ? new DOMMatrix(faded.transform) : new DOMMatrix();
        window.readingMotions.push({opens: faded === frames[0], scale: transform.a,
          x: rect.left + rect.width / 2 + transform.e, y: rect.top + rect.height / 2 + transform.f});
      }
    }
    return animate.call(this, frames, timing);
  };
}

async function checkReadingMotion(page, index, opens, source) {
  await page.waitForFunction(index => window.readingMotions.length > index, index);
  const motion = await page.evaluate(index => window.readingMotions[index], index);
  assert.equal(motion.opens, opens);
  assert(motion.scale > 0 && motion.scale < 1, JSON.stringify(motion));
  if (source) {
    assert(Math.hypot(motion.x - source.x - source.width / 2, motion.y - source.y - source.height / 2) < 10,
      JSON.stringify({motion, source}));
  }
}

async function desktop() {
  const browser = await launch(['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'});
    page.setDefaultTimeout(25_000);
    await signInReader(page);
    await page.goto(base + '/', {waitUntil: 'domcontentloaded'});
    await page.getByRole('region', {name: '地球视图'}).waitFor();
    assert.equal(await page.title(), 'NeoCraft');
    await page.getByRole('navigation',{name:'站点信息'}).waitFor();
    await page.locator('.field-credits summary').waitFor();
    if (process.env.TEST_REQUIRE_WEBGL === '1') {
      await page.locator('.community-globe-canvas').waitFor({state: 'visible'});
    }
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'home.png')});
    await page.setViewportSize({width: 2520, height: 1400});
    await page.waitForFunction(() => {
      const [bar, map, feed, agent] = ['.community-topbar', '.community-globe-frame', '#interests', '#neocraft-guide']
        .map(selector => document.querySelector(selector).getBoundingClientRect());
      return Math.abs(bar.left - map.left) < 2 && Math.abs(bar.right - map.right) < 2
        && Math.abs(feed.left - map.left) < 2 && Math.abs(feed.right - map.right) < 2
        && Math.abs(map.left - (agent.left - map.right)) < 2
        && Math.abs(map.height - 720) < 2 && feed.top < innerHeight;
    });
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'neocraft-ultrawide.png')});
    await page.setViewportSize({width: 1440, height: 900});
    const chatInput = page.getByLabel('发给Neo的消息');
    await chatInput.fill('带我去浙江');
    await chatInput.press('Enter');
    await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('province') === '330000');
    await chatInput.fill('搜索青瓷');
    await chatInput.press('Enter');
    const trigger = page.getByRole('link', {name: /查看原文：.*龙泉青瓷烧制技艺/});
    await trigger.waitFor();
    await page.getByLabel('全屏',{exact:true}).click();
    await trigger.click();
    const modal = await opened(page, 'popup', '龙泉青瓷烧制技艺');
    assert.equal(await page.locator('#neocraft-guide').getAttribute('data-full'),'false');
    assert.equal(await page.title(), 'NeoCraft');
    await page.waitForFunction(() => {
      const frame = document.querySelector('.reading-gallery-frame');
      const picture = frame?.querySelector('[data-current] img');
      if (!picture?.naturalWidth || !picture.naturalHeight) return false;
      const gallery = frame.parentElement;
      const dialog = frame.closest('.reading-dialog');
      const layer = dialog.closest('.reading-layer');
      const column = dialog.querySelector('.reading-column');
      const {paddingLeft, paddingRight} = getComputedStyle(layer);
      const available = layer.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) - column.offsetWidth;
      const {clientWidth: width, clientHeight: height} = frame;
      return width > 0 && height > 0
        && Math.abs(width - Math.min(available, height * picture.naturalWidth / picture.naturalHeight)) <= 2
        && width === gallery.clientWidth && height === gallery.clientHeight && height === dialog.clientHeight
        && frame.scrollWidth <= width && frame.scrollHeight <= height
        && getComputedStyle(picture).objectFit === 'contain';
    });
    const frame = modal.locator('.reading-gallery-frame');
    const coverSize = await frame.evaluate(node => [node.clientWidth, node.clientHeight]);
    const columnWidth = await modal.locator('.reading-column').evaluate(node => node.offsetWidth);
    assert(columnWidth <= 420);
    const toolbar = page.locator('.reading-window > .reading-toolbar');
    assert(await toolbar.evaluate(node => {
      const panel = node.parentElement.querySelector('.reading-dialog').getBoundingClientRect();
      const buttons = Array.from(node.querySelectorAll('button'), button => button.getBoundingClientRect());
      return buttons.every((button, index) => button.right <= panel.left
        && (index === 0 || button.top > buttons[index - 1].bottom));
    }));
    assert.equal((await toolbar.getByRole('button', {name: '全屏阅读'}).textContent()).trim(), '');
    const article = page.locator('.reading-dialog article[data-revision]');
    const revision = await article.getAttribute('data-revision');
    assert.equal(await modal.getByRole('navigation', {name: '文章目录'}).count(), 0);
    await modal.getByRole('heading', {name: '参考资料'}).waitFor();
    const nextImage = modal.getByRole('button', {name: '下一张配图'});
    await page.mouse.move(3, 3);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.reading-gallery-next')).opacity === '0');
    await frame.hover();
    await nextImage.click();
    const current = frame.locator('[data-current] img');
    await current.waitFor();
    const fit = await current.evaluate(node => getComputedStyle(node).objectFit);
    assert.equal(fit, 'contain');
    assert.deepEqual(await frame.evaluate(node => [node.clientWidth, node.clientHeight]), coverSize);
    await frame.getByRole('button', {name: '全屏查看配图'}).click();
    const viewer = page.getByRole('dialog', {name: '图片查看器'});
    await viewer.waitFor();
    assert.match(await page.locator('.reading-lightbox-backdrop').evaluate(node => getComputedStyle(node).backdropFilter), /blur/);
    await page.keyboard.press('Escape');
    await viewer.waitFor({state: 'hidden'});
    assert(await modal.isVisible());
    const slide = await modal.locator('figcaption').textContent();
    await page.getByRole('button', {name: '全屏阅读'}).click();
    await page.waitForURL(url => url.searchParams.get('mode') === 'full');
    await opened(page, 'full', '龙泉青瓷烧制技艺');
    assert.equal(await toolbar.getByRole('button', {name: '返回浮窗'}).textContent(), '返回浮窗');
    assert.equal(await toolbar.evaluate(node => getComputedStyle(node).flexDirection), 'row');
    assert.equal(await page.locator('.reading-gallery figcaption').textContent(), slide);
    assert.equal(await article.getAttribute('data-revision'), revision);
    await page.getByRole('button', {name: '返回浮窗'}).click();
    await page.waitForURL(url => !url.searchParams.has('mode'));
    await page.keyboard.press('Escape');
    await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('province') === '330000');
    await chatInput.waitFor();
    await page.goForward();
    await opened(page, 'popup', '龙泉青瓷烧制技艺');
    await page.reload();
    await opened(page, 'popup', '龙泉青瓷烧制技艺');
    assert.equal(await page.locator('.reading-dialog article').getAttribute('data-revision'), revision);
    await page.locator('.reading-bookmark').waitFor();
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'reading-popup.png')});
    const agent = page.getByRole('complementary', {name: 'Neo'});
    await agent.getByLabel('发给Neo的消息').waitFor();
    await opened(page, 'popup', '龙泉青瓷烧制技艺');
    await page.locator('.reading-backdrop').click({position: {x: 3, y: 3}});
    await page.locator('.reading-dialog').waitFor({state: 'hidden'});
    await page.goto(base + '/content/post/longquan-celadon/?mode=full#atlas-longquan-celadon-overview');
    await opened(page, 'full', '龙泉青瓷烧制技艺');
    assert.equal(new URL(page.url()).pathname, '/content/post/longquan-celadon/');
    assert.equal(new URL(page.url()).hash, '#atlas-longquan-celadon-overview');
    await page.goto(base + '/content/post/longquan-celadon/?province=330000#source');
    await opened(page, 'popup', '龙泉青瓷烧制技艺');
    assert.equal(new URL(page.url()).hash, '#source');
    await page.goto(base + '/experience/#longquan-celadon');
    assert.equal(new URL(page.url()).pathname, '/');
    await page.goto(base + '/province/510000/');
    await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('province') === '510000');
    console.log('PASS: desktop maps, post URLs, mode and hash, focus, history, bookmarks and gallery');
  } finally { await browser.close(); }
}

async function mobile() {
  const browser = await launch(['--disable-webgl']);
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, reducedMotion: 'reduce'});
    page.setDefaultTimeout(25_000);
    await signInReader(page);
    await page.goto(base + '/', {waitUntil: 'domcontentloaded'});
    await page.getByRole('region', {name: '地球视图'}).waitFor();
    await page.getByText('此设备暂时无法显示三维地球。', {exact: false}).waitFor();
    const top = page.locator('.community-topbar');
    const primary = top.getByRole('navigation', {name: '主导航'});
    const tabs = page.getByRole('navigation', {name: '手机底部导航'});
    await top.getByRole('link', {name: '新造物 / NeoCraft 首页'}).waitFor();
    assert.deepEqual(await primary.getByRole('link').allTextContents(), ['首页', '发现', '游历']);
    assert.deepEqual(await tabs.getByRole('link').evaluateAll(items => items.map(item =>
      item.getAttribute('aria-label') ?? item.textContent.trim())), ['首页', 'Neo', '投稿', '消息', '我的']);
    assert.equal(await tabs.getByRole('link', {name: '投稿'}).textContent(), '');
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'mobile-navigation-home.png')});
    await page.getByRole('navigation', {name: '主导航'}).getByRole('link', {name: '发现'}).click();
    await page.getByRole('searchbox', {name: '搜索贴文'}).waitFor();
    await top.waitFor();
    assert.equal(await primary.getByRole('link',{name:'发现'}).getAttribute('aria-current'),'page');
    if (screenshots) {
      await page.locator('#results .community-card, #results .community-empty').first().waitFor();
      await page.screenshot({path: resolve(screenshots, 'mobile-navigation-discover.png')});
    }
    await tabs.getByRole('link', {name: '投稿'}).click();
    await page.waitForURL('**/publish/');
    await top.waitFor({state: 'hidden'});
    await tabs.getByRole('link', {name: '消息'}).click();
    await page.waitForURL('**/messages/');
    await tabs.getByRole('link', {name: '我的'}).click();
    await page.waitForURL('**/mine/');
    await top.waitFor({state: 'hidden'});
    await page.goto(base + '/mine/?view=settings');
    await page.getByLabel('主题', {exact: true}).waitFor();
    await tabs.getByRole('link', {name: '首页'}).click();
    await page.waitForURL(url => url.pathname === '/');
    await top.waitFor();
    await page.locator('.guide-orb').click();
    const mobileChat = page.getByLabel('发给Neo的消息');
    await mobileChat.fill('搜索新加坡');
    await mobileChat.press('Enter');
    await page.getByRole('link', {name: /查看原文：.*新加坡/}).first().click();
    const article = page.locator('.reading-dialog[data-mode="full"] article');
    await article.waitFor();
    const gallery = await page.locator('.reading-gallery').boundingBox();
    assert(gallery && gallery.height > 0 && gallery.y + gallery.height <= (await article.boundingBox()).y + 2);
    assert.equal(await page.getByRole('button', {name: /全屏阅读|返回浮窗/}).count(), 0);
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'reading-mobile-full.png')});
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    await page.goto(base + '/content/post/singapore-tea-2025/#source');
    await page.locator('.reading-dialog #source').waitFor();
    assert.equal(new URL(page.url()).hash, '#source');
    await page.getByRole('button', {name: '关闭阅读'}).click();
    await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('view') === 'world');
    await page.goto(base + '/about/#overview');
    await opened(page, 'full', /^关于(东方新象| NeoCraft 新造物)$/);
    await page.goto(base + '/privacy/?mode=full#analytics');
    await page.locator('#privacy').waitFor();
    await page.reload();
    await page.locator('#privacy').waitFor();
    console.log('PASS: mobile, no-WebGL fallback, location posts, short links and direct full-page refresh');
  } finally { await browser.close(); }
}

async function admin() {
  const browser = await launch(['--disable-webgl']);
  try {
    const settings = {viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'};
    const username = process.env.TEST_ADMIN_USER;
    const password = process.env.TEST_ADMIN_PASSWORD;
    assert(username && password, 'Set TEST_ADMIN_USER and TEST_ADMIN_PASSWORD for an administrator on the test instance');
    const page = await (await browser.newContext(settings)).newPage();
    page.setDefaultTimeout(25_000);
    await page.goto(base + '/admin/content/');
    await page.waitForURL('**/admin/login/');
    await page.getByLabel('用户名').fill(username);
    await page.getByLabel('密码').fill('incorrect-' + randomUUID());
    await page.getByRole('button', {name: '登录', exact: true}).click();
    await page.getByRole('alert').getByText('用户名或密码不正确').waitFor();
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'admin-login-error.png')});
    await page.getByLabel('密码').fill(password);
    await page.getByRole('button', {name: '登录', exact: true}).click();
    await page.waitForURL('**/admin/');
    await page.getByRole('link', {name: '贴文管理'}).click();
    // The admin landing page can show the same button before the route changes.
    await page.waitForURL('**/admin/content/');
    await page.getByRole('button', {name: '新建帖子'}).click();
    const slug = 'browser-test-' + randomUUID().slice(0, 8);
    const title = '阅读验收 ' + slug;
    await page.getByLabel(/^网址标识/).fill(slug);
    await page.getByLabel('文章标题').fill(title);
    await page.getByLabel('摘要').fill('可从浮窗或全屏阅读。');
    assert.equal(await page.getByLabel('小节标题').count(), 0);
    await page.getByLabel('Markdown 正文', {exact: true}).fill('## 普通 Markdown 标题\n\n**验收正文**\n\n- 列表\n\n<script>document.body.dataset.scriptRan = "yes"</script>');
    await page.getByRole('button', {name: '保存草稿'}).click();
    await page.getByText('已保存新的 Markdown 草稿。').waitFor();
    await page.getByRole('button', {name: '预览浮窗'}).click();
    const preview = await opened(page, 'popup', title);
    await preview.locator('strong', {hasText: '验收正文'}).waitFor();
    assert.equal(await page.locator('body').getAttribute('data-script-ran'), null);
    await preview.getByRole('button', {name: '全屏预览'}).click();
    await opened(page, 'full', title);
    await page.getByRole('button', {name: '关闭预览'}).click();
    const publish = page.getByRole('button', {name: '发布当前草稿'});
    const editing = page.locator('#markdown-editor .admin-chapter textarea');
    const changes = [];
    page.on('request', request => {
      if (request.url().endsWith('/'+slug+'/draft') || request.url().endsWith('/'+slug+'/publish')) {
        changes.push(request.method());
      }
    });
    const edited = (await editing.inputValue()) + '\n\n未手动保存的段落';
    await editing.fill(edited);
    await page.getByLabel('经度、纬度').fill('123');
    await publish.click();
    await page.getByText('请填写有效的经度、纬度。').waitFor();
    assert.deepEqual(changes,[]);
    assert.equal(await editing.inputValue(),edited);
    await page.getByLabel('经度、纬度').fill('');
    await page.route('**/admin/api/content/post/'+slug+'/draft',route=>route.fulfill({
      status:409,json:{error:'草稿已更新，请重新载入后编辑'},
    }),{times:1});
    await publish.click();
    await page.getByText(/草稿已更新/).waitFor();
    assert.deepEqual(changes.splice(0),['PUT']);
    assert.equal(await editing.inputValue(),edited);
    await page.getByLabel('摘要').fill('');
    await publish.click();
    await page.getByText('发布需要摘要').waitFor();
    assert.deepEqual(changes,['PUT','POST']);
    assert.equal(await editing.inputValue(),edited);
    await page.getByLabel('摘要').fill('更新后的摘要');
    await publish.click();
    await page.getByText('已发布，公开目录和阅读地址已更新。').waitFor();
    assert.deepEqual(changes,['PUT','POST','PUT','POST']);
    const sheet = await (await page.request.get(base+'/admin/api/content/post/'+slug)).json();
    assert.equal(sheet.draft.revision,sheet.publishedRevision);
    assert.equal(sheet.draft.metadata.summary,'更新后的摘要');
    const visitor = await browser.newPage(settings);
    await signInReader(visitor);
    await visitor.goto(base + '/content/post/' + slug + '/?mode=full#overview');
    const full = await opened(visitor, 'full', title);
    await full.getByText('未手动保存的段落').waitFor();
    await full.getByRole('heading', {name: '普通 Markdown 标题'}).waitFor();
    await page.getByRole('button', {name: '下架公开版本'}).click();
    await page.getByText('已下架，草稿和历史版本仍可查看。').waitFor();
    const unpublished = await visitor.request.get(base + '/api/content/post/' + slug);
    assert.equal(unpublished.status(), 404);

    await page.getByRole('button',{name:'返回列表'}).click();
    await page.getByRole('button',{name:'新建帖子'}).click();
    const direct = slug+'-direct';
    await page.getByLabel(/^网址标识/).fill(direct);
    await page.getByLabel('文章标题').fill('直接发布');
    await page.getByLabel('摘要').fill('首版');
    await editing.fill('首次保存并发布');
    await publish.click();
    await page.getByText('已发布，公开目录和阅读地址已更新。').waitFor();
    const saved = await (await visitor.request.get(base+'/api/posts/'+direct)).json();
    assert.equal(saved.markdown.trim(),'首次保存并发布');
    await page.getByRole('button', {name:'下架公开版本'}).click();
    await page.getByText('已下架，草稿和历史版本仍可查看。').waitFor();

    const ops = await page.context().newPage();
    await ops.goto(base + '/admin/operations/');
    await ops.getByText('最近 7 天', {exact: true}).waitFor({state: 'attached'});
    await ops.getByLabel('日期范围').selectOption('90');
    await ops.getByRole('link', {name: '脱敏会话'}).click();
    await ops.getByRole('link', {name: 'Agent 设置'}).click();
    await ops.getByLabel('开放范围').waitFor();
    await ops.getByRole('button', {name: '退出登录'}).click();
    await ops.waitForURL('**/admin/login/');
    await page.reload();
    await page.waitForURL('**/admin/login/');
    console.log('PASS: admin sign-in and retry, content draft, previews, publication, operations and logout');
  } finally { await browser.close(); }
}

async function checkMobileAccountActions(page) {
  await page.goto(base + '/mine/');
  const profile = page.locator('.community-profile-sidebar');
  const more = profile.locator('summary[aria-label="更多操作"]');
  const settings = profile.getByRole('button', {name: '设置', exact: true});
  const logout = profile.getByRole('button', {name: '退出登录', exact: true});
  await page.locator('.community-topbar').waitFor({state: 'hidden'});
  await more.waitFor();
  const cards = page.locator('.community-profile-content');
  const [profileBox, cardsBox] = await Promise.all([profile.boundingBox(), cards.boundingBox()]);
  assert(cardsBox.y - profileBox.y - profileBox.height <= 24);
  assert.equal(await settings.isVisible(), false);
  assert.equal(await logout.isVisible(), false);
  if (screenshots) await page.screenshot({path: resolve(screenshots, 'mobile-profile.png')});
  await more.click();
  await settings.waitFor();
  await logout.waitFor();
  if (screenshots) await page.screenshot({path: resolve(screenshots, 'mobile-profile-menu.png')});
  await more.press('Escape');
  await settings.waitFor({state: 'hidden'});
  await more.click();
  await profile.getByRole('heading', {level: 1}).click();
  await settings.waitFor({state: 'hidden'});
  await more.click();
  await settings.click();
  await page.waitForURL('**/mine/?view=settings');
  await page.getByLabel('主题', {exact: true}).waitFor();
  await settings.waitFor({state: 'hidden'});
  await more.click();
  await logout.click();
  await page.waitForFunction(async () => !(await (await fetch('/api/account')).json()).user);
  await more.waitFor({state: 'hidden'});
}

async function community() {
  const browser = await launch(['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}, reducedMotion: 'reduce'});
    page.setDefaultTimeout(25_000);
    const title = '浏览器投稿 ' + randomUUID().slice(0, 8);
    await page.goto(base + '/mine/');
    await page.getByRole('button', {name: '注册', exact: true}).click();
    await page.getByLabel('用户名').fill('网页验收' + randomUUID().slice(0, 8));
    const password = randomUUID();
    await page.getByLabel('密码', {exact: true}).fill(password);
    await page.getByLabel('确认密码').fill(password);
    assert.equal(await page.locator('[name=agreementAccepted]').count(),0);
    await page.getByRole('button', {name: '创建账号'}).click();
    await page.locator('.community-profile-page').waitFor();
    await page.goto(base + '/');

    await page.getByLabel('开始新对话').click();
    const feature = page.getByRole('region', {name: '今日一艺'});
    await feature.getByRole('button', {name: /问问 Neo/}).waitFor();
    assert.equal((await page.request.get(base + '/neo.webp')).status(), 200);
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'neo-home-desktop.png')});
    await page.getByRole('button', {name: '隐藏Neo'}).click();
    await page.getByRole('button', {name: '显示Neo'}).waitFor();
    const number = page.locator('.community-map').getByRole('button', {name: /^\d+ 篇贴文$/}).first();
    const zoomLevel = await page.locator('.community-globe').first().getAttribute('data-zoom-level');
    await number.click();
    await page.waitForFunction(previous => Number(document.querySelector('.community-globe').dataset.zoomLevel)
      > Number(previous), zoomLevel);
    await page.getByRole('link', {name: '我的', exact: true}).click();
    await page.goto(base + '/mine/?view=settings');
    await page.getByLabel('主题', {exact: true}).selectOption('day');
    await page.locator('html[data-neocraft-theme="day"]').waitFor({state: 'attached'});
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'neocraft-day.png')});
    await page.getByLabel('主题', {exact: true}).selectOption('night');
    await page.locator('html[data-neocraft-theme="night"]').waitFor({state: 'attached'});
    if (screenshots) await page.screenshot({path: resolve(screenshots, 'neocraft-night.png')});
    await page.getByRole('link', {name: '首页', exact: true}).click();
    await page.getByLabel('定位省份').selectOption('110000');
    for (let i = 0; i < 8; i++) await page.getByRole('button', {name: '放大地球'}).click();
    const positions = [];
    for (const title of ['京剧', '景泰蓝制作技艺', '京韵大鼓']) {
      const marker = page.getByRole('button', {name: title, exact: true});
      await marker.waitFor();
      const rect = await marker.boundingBox();
      positions.push(rect.x + ':' + rect.y);
      await marker.click();
      await opened(page, 'popup', title);
      await page.getByRole('button', {name: '关闭阅读'}).click();
      await page.locator('.reading-dialog').waitFor({state: 'hidden'});
    }
    assert.equal(new Set(positions).size, 3);
    if (screenshots) {
      await page.waitForTimeout(220);
      await page.screenshot({path: resolve(screenshots, 'neocraft-close-zoom.png')});
    }
    const mobilePage = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, reducedMotion: 'reduce'});
    await signInReader(mobilePage);
    await mobilePage.goto(base + '/');
    await mobilePage.locator('.community-globe-canvas').waitFor();
    assert.equal(await mobilePage.locator('#interests .craft-feature,#craft-inline .craft-feature').count(),0);
    await mobilePage.locator('.guide-orb').click();
    await mobilePage.getByLabel('开始新对话').click();
    await mobilePage.locator('#neocraft-guide .craft-question').waitFor();
    await mobilePage.getByLabel('收起陪读').click();
    if (screenshots) await mobilePage.screenshot({path: resolve(screenshots, 'neo-home-mobile.png')});
    assert(await mobilePage.evaluate(() => {
      const hero = document.querySelector('#home-map').getBoundingClientRect();
      const canvas = document.querySelector('.community-globe-canvas').getBoundingClientRect();
      const map = document.querySelector('.community-globe-frame').getBoundingClientRect();
      const feed = document.querySelector('#interests').getBoundingClientRect();
      const nav = document.querySelector('.community-bottom-nav').getBoundingClientRect();
      return canvas.top > hero.top && canvas.bottom < hero.bottom && map.height <= 560
        && feed.top >= hero.bottom - 2 && nav.top > hero.top;
    }));
    await mobilePage.getByRole('button', {name: '全屏展开地球'}).click();
    await mobilePage.waitForFunction(() => {
      const hero = document.querySelector('#home-map').getBoundingClientRect();
      const canvas = document.querySelector('.community-globe-canvas').getBoundingClientRect();
      return canvas.top <= 2 && hero.top > canvas.top && Math.abs(hero.bottom - canvas.bottom) < 2;
    });
    await mobilePage.getByRole('navigation', {name: '手机底部导航'}).waitFor();
    assert(await mobilePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    assert(await mobilePage.evaluate(() => document.querySelector('#interests').getBoundingClientRect().top
      >= document.querySelector('.community-bottom-nav').getBoundingClientRect().top - 2));
    if (screenshots) await mobilePage.screenshot({path: resolve(screenshots, 'neocraft-mobile.png')});
    await mobilePage.goto(base + '/content/post/longquan-celadon/');
    await opened(mobilePage, 'full', '龙泉青瓷烧制技艺');
    assert.equal(await mobilePage.locator('.reading-dialog[data-mode="popup"]').count(), 0);
    assert.equal(await mobilePage.getByRole('button', {name: /全屏阅读|返回浮窗/}).count(), 0);
    await mobilePage.waitForFunction(() => {
      const {x, y, width, height} = document.querySelector('.reading-window').getBoundingClientRect();
      return x === 0 && y === 0 && width === innerWidth && height === innerHeight;
    });
    await mobilePage.close();

    await page.getByRole('link', {name: '我的', exact: true}).click();
    await page.getByRole('button', {name: '贴文管理', exact: true}).click();
    await page.getByRole('link', {name: '发布贴文'}).click();
    await page.getByLabel('标题', {exact: true}).fill(title);
    await checkComposerPictures(page);
    await page.getByLabel('正文', {exact: true}).fill('**现场记录**\n\n在作坊体验捏塑。 # 龙泉青瓷。\n\n# 小标题\n\n`#代码`');
    await page.getByRole('button', {name: '发布', exact: true}).click();
    const reader = await opened(page, 'popup', title);
    await reader.getByText('现场记录', {exact: true}).waitFor();
    const topic = reader.locator('.reading-body a[href^="/discover/"]');
    assert.equal(await topic.count(), 1);
    assert.equal(await topic.getAttribute('href'), '/discover/?q=' + encodeURIComponent('龙泉青瓷'));
    await reader.locator('.reading-text-card mark').waitFor();
    const like = reader.getByRole('button', {name: '点赞', exact: true});
    await like.click();
    await reader.getByRole('button', {name: '点赞', exact: true, pressed: true}).waitFor();
    await reader.getByRole('button', {name: '写评论…'}).click();
    await reader.getByRole('textbox', {name: '评论内容'}).fill('浮窗评论验收');
    await reader.getByRole('button', {name: '发送', exact: true}).click();
    await reader.getByText('浮窗评论验收', {exact: true}).waitFor();
    const path = new URL(page.url()).pathname;
    const id = path.split('/').filter(Boolean).at(-1);
    try {
      await page.getByRole('button', {name: '全屏阅读'}).click();
      await opened(page, 'full', title);
      await page.getByRole('button', {name: '关闭阅读'}).click();
      await page.getByRole('button', {name: '探索今天的地球'}).click();
      const level = await page.locator('.community-globe').first().getAttribute('data-zoom-level');
      await page.getByRole('button', {name: '浏览帖子'}).click();
      const sections = page.getByRole('group', {name: '手艺现场分类'});
      await sections.getByRole('button', {name: '最新', exact: true}).click();
      await page.waitForFunction(() => scrollY > 10);
      await page.evaluate(trackReadingMotion);
      await page.emulateMedia({reducedMotion: 'no-preference'});
      const card = page.locator('.community-card').filter({has: page.getByRole('heading', {name: title})}).getByRole('link');
      // Measure at click time, after scrolling and any masonry relayout.
      await card.evaluate(link => {
        link.scrollIntoView({block: 'center', behavior: 'instant'});
        link.addEventListener('click', () => {
          window.clickedCard = link.getBoundingClientRect().toJSON();
        }, {once: true});
      });
      await card.click();
      const cardOrigin = await page.evaluate(() => window.clickedCard);
      await opened(page, 'popup', title);
      await checkReadingMotion(page, 0, true, cardOrigin);
      await page.keyboard.press('Escape');
      await checkReadingMotion(page, 1, false, cardOrigin);
      await page.locator('.reading-window').waitFor({state: 'hidden'});
      await page.evaluate(() => window.scrollBy({top: 40, behavior: 'instant'}));
      await page.getByRole('button', {name: '返回顶部'}).waitFor({state: 'hidden'});
      await page.evaluate(() => window.scrollBy({top: -55, behavior: 'instant'}));
      const returnButton = page.getByRole('button', {name: '返回顶部'});
      await returnButton.waitFor();
      assert.equal((await returnButton.textContent()).trim(), '');
      assert.equal(await returnButton.evaluate(node => getComputedStyle(node).borderRadius), '50%');
      await returnButton.click();
      await page.waitForFunction(() => scrollY <= 1);
      assert.equal(await page.locator('#home-map').getAttribute('data-expanded'), 'false');
      assert.equal(await page.locator('.community-globe').first().getAttribute('data-zoom-level'), level);

      await page.emulateMedia({reducedMotion: 'reduce'});
      await page.getByLabel('定位省份').selectOption('440000');
      await page.waitForSelector('.community-globe[data-zoom-level="3"]');
      await page.getByRole('button', {name: '探索今天的地球'}).click();
      await page.waitForFunction(() => {
        const frame = document.querySelector('#home-map .community-globe-canvas').getBoundingClientRect();
        return Math.abs(frame.top) < 2 && Math.abs(frame.bottom - innerHeight) < 2;
      });
      const expandedCanvas = await page.locator('#home-map .community-globe-canvas').boundingBox();
      assert(expandedCanvas);
      await page.mouse.move(expandedCanvas.x + expandedCanvas.width * .44, expandedCanvas.y + expandedCanvas.height * .54);
      await page.mouse.wheel(0, 420);
      await page.waitForFunction(() => Number(document.querySelector('.community-globe').dataset.zoomLevel) < 3);
      await page.mouse.wheel(0, -420);
      await page.waitForFunction(() => Number(document.querySelector('.community-globe').dataset.zoomLevel) >= 3);
      for (let step = 0; step < 5; step++) await page.mouse.wheel(0, -900);
      await page.waitForSelector('.community-globe[data-zoom-level="8"]');
      assert.equal(await page.evaluate(() => scrollY), 0);
      assert.equal(await page.locator('#home-map').getAttribute('data-expanded'), 'true');
      const showNeo = page.getByRole('button', {name: '显示Neo'});
      if (await showNeo.isVisible()) await showNeo.click();
      await page.getByRole('button', {name: '隐藏Neo'}).waitFor();
      const chat = page.getByLabel('发给Neo的消息');
      for (let i = 0; i < 10; i++) {
        await chat.fill('推荐几篇');
        await chat.press('Enter');
        await page.locator('.bubble-typing').waitFor({state:'hidden'});
      }
      const log = page.locator('.bubble-log');
      await log.hover();
      const guideScroll = await log.evaluate(el => el.scrollTop);
      assert(guideScroll > 80);
      await page.mouse.wheel(0, -380);
      await page.waitForFunction(scroll => document.querySelector('.bubble-log').scrollTop < scroll, guideScroll);
      assert.equal(await page.evaluate(() => scrollY), 0);
      assert.equal(await page.locator('#home-map').getAttribute('data-expanded'), 'true');
      await page.getByRole('button', {name: '收起地球'}).click();

      await page.getByRole('link', {name: '我的', exact: true}).click();
      await page.getByRole('button', {name: '贴文管理', exact: true}).click();
      const listItem = page.locator('.community-owned-list li').filter({hasText: title});
      await listItem.getByRole('link', {name: '编辑'}).click();
      await page.getByRole('searchbox', {name: '搜索地点'}).fill('龙泉青瓷');
      await page.getByRole('button', {name: '搜索', exact: true}).click();
      await page.getByLabel('地点搜索结果').getByRole('button').first().click();
      await page.getByRole('button', {name: '查看已选点位'}).waitFor();
      const globe = page.locator('.community-picker canvas');
      const pin = page.locator('.community-picker').getByRole('img', {name: '选定的位置'});
      await pin.waitFor();
      const geometry = await globe.boundingBox();
      const pinBox = await pin.boundingBox();
      assert(geometry && pinBox);
      assert(pinBox.x >= geometry.x && pinBox.x + pinBox.width <= geometry.x + geometry.width);
      assert(pinBox.y >= geometry.y && pinBox.y + pinBox.height <= geometry.y + geometry.height);
      await globe.click({position: {x: geometry.width / 2, y: geometry.height / 2}});
      await pin.waitFor();
      await page.getByLabel('地点名称').fill('龙泉验收点');
      await page.locator('.compose-add input[type="file"]').setInputFiles({name: 'fixture.gif', mimeType: 'image/gif',
        buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')});
      await page.getByRole('button', {name: '预览配图 1'}).waitFor();
      await page.getByRole('button', {name: '保存修改'}).click();
      const updated = await opened(page, 'popup', title);
      await updated.getByRole('img', {name: title + ' · 配图 1'}).waitFor();
      assert.equal(new URL(page.url()).pathname, path);
      const markers = await (await page.request.get(base + '/api/posts/globe')).json();
      const globePost = markers.find(point => point.type === 'post' && point.slug === id && point.location.name === '龙泉验收点');
      assert(globePost);
      await page.getByRole('button', {name: '关闭阅读'}).click();
      const provinces = await (await page.request.get(base + '/api/provinces')).json();
      const [longitude, latitude] = provinces.find(province => province.id === '330000').coordinates;
      await page.route('**/api/posts/globe', route => route.fulfill({json: [{...globePost,
        location: {...globePost.location, longitude, latitude}}]}));
      await page.getByRole('link', {name: '首页', exact: true}).click();
      await page.getByLabel('定位省份').selectOption('330000');
      const point = page.getByRole('button', {name: title, exact: true});
      await point.waitFor();
      await page.waitForFunction(() => {
        const point = document.querySelector('.community-map-point[data-visible]');
        const frame = document.querySelector('#home-map .community-globe-canvas').getBoundingClientRect();
        const box = point?.getBoundingClientRect();
        return box && Math.abs(box.left + box.width / 2 - frame.left - frame.width / 2) < 4
          && Math.abs(box.top + box.height / 2 - frame.top - frame.height / 2) < 4;
      });
      const markerOrigin = await point.boundingBox();
      await page.emulateMedia({reducedMotion: 'no-preference'});
      const markerOpen = await page.evaluate(() => window.readingMotions.length);
      await point.click();
      await opened(page, 'popup', title);
      await checkReadingMotion(page, markerOpen, true, markerOrigin);
      const markerClose = await page.evaluate(() => window.readingMotions.length);
      await page.goBack();
      await checkReadingMotion(page, markerClose, false, markerOrigin);
      await page.locator('.reading-transition-copy').waitFor({state: 'detached'});
      await page.unroute('**/api/posts/globe');
      await page.getByRole('link', {name: '我的', exact: true}).click();
      await page.getByRole('button', {name: '贴文管理', exact: true}).click();
      await listItem.getByRole('button', {name: '删除', exact: true}).click();
      await listItem.getByRole('button', {name: '确认删除'}).click();
      await listItem.waitFor({state: 'detached'});
      assert.equal((await page.request.get(base + '/api/posts/' + id)).status(), 404);
      await page.getByRole('link', {name: '消息', exact: true}).click();
      await page.getByText('还没有评论和@消息').waitFor();
    } finally {
      await page.request.delete(base + '/api/posts/' + id, {headers: {Origin: new URL(base).origin}});
    }
    await page.setViewportSize({width: 390, height: 844});
    await checkMobileAccountActions(page);
    console.log('PASS: community publishing, reading, map selection, messages and mobile profile actions');
  } finally { await browser.close(); }
}

for (const check of [desktop,mobile,admin,community,pictures]) {
  if (!process.env.BROWSER_CASES || process.env.BROWSER_CASES.split(',').includes(check.name)) await check();
}
