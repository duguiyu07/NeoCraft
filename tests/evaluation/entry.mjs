// Cold, anonymous desktop entry. A separate context and disabled cache per visit.
import {chromium} from 'playwright-core';
import {open} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

const [target, path] = process.argv.slice(2);
const live = target === '--live';
if (!live && !/^\d{1,5}$/.test(target)) throw Error('Expected --live or a local port');
const origin = live ? 'https://cr.salmon-isle.com' : new URL('http://127.0.0.1:' + target).origin;
const file = await open(path, 'wx');
const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
try {
  for (let visit = 1; visit <= 3; visit++) {
    if (visit > 1 && live) await delay(10000);
    const page = await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
    const failures = [];
    let blocked = 0;
    await page.route('**/*', route => {
      const req = route.request();
      if (req.method() === 'GET' && new URL(req.url()).origin === origin) return route.continue();
      blocked++;
      return route.abort();
    });
    page.on('response', r => {if (r.status() >= 400) failures.push(r.status());});
    page.on('requestfailed', () => failures.push('transport'));
    page.on('pageerror', () => failures.push('script'));
    const session = await page.context().newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.setCacheDisabled',{cacheDisabled:true});
    if (!live) await session.send('Network.emulateNetworkConditions', {
      offline:false, latency:0, downloadThroughput:625000, uploadThroughput:-1,
    });
    await page.addInitScript(() => {
      window.lastLcp = null;
      new PerformanceObserver(list => {
        window.lastLcp = list.getEntries().at(-1).startTime;
      }).observe({type:'largest-contentful-paint', buffered:true});
    });
    const utc = new Date().toISOString();
    let metrics = {};
    try {
      const response = await page.goto(origin+'/', {waitUntil:'commit',timeout:15000});
      if (response.status() !== 200 || response.url() !== origin+'/') throw Error('navigation');
      await page.locator('form input[name=username]').waitFor({state:'visible',timeout:12000});
      const formMs = await page.evaluate(() => performance.now());
      await page.waitForLoadState('load',{timeout:12000});
      await delay(1500);
      metrics = await page.evaluate(() => {
        const [nav] = performance.getEntriesByType('navigation');
        const resources = [nav,...performance.getEntriesByType('resource')];
        return {
          ttfbMs:nav.responseStart, loadMs:nav.loadEventEnd, lcpMs:window.lastLcp,
          requests:resources.length,
          transferB:resources.reduce((n,r) => n+r.transferSize,0),
          scriptB:resources.filter(r => new URL(r.name).pathname.endsWith('.js'))
            .reduce((n,r) => n+r.transferSize,0),
        };
      });
      metrics.formMs = formMs;
    } catch (e) {
      failures.push(e.name);
    }
    const pass = !failures.length && !blocked && metrics.formMs <= 4000 &&
      metrics.lcpMs > 0 && metrics.lcpMs <= 3000 && metrics.transferB <= 1250000;
    const row = {utc,origin,visit,chrome:browser.version(),capMbps:live?null:5,
      ...metrics,blocked,failures,pass};
    console.log(row);
    await file.write(JSON.stringify(row)+'\n');
    await page.context().close();
    if (!pass) process.exitCode = 1;
    if (failures.length || blocked || metrics.transferB > 4000000) break;
  }
} finally {
  await browser.close();
  await file.close();
}
