import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const data = JSON.parse(await readFile(new URL('../frontend/public/data/cine-v1.json', import.meta.url)));
const {samples, comparisons} = data;
const ids = new Map(samples.map(item => [item.id,item]));
assert.equal(ids.size,samples.length);
assert.equal(new Set(comparisons.map(({a,b})=>[a,b].sort().join('/'))).size, comparisons.length);
for (const item of samples) {
  assert.match(item.id,/^[a-z-]+$/);
  for (const key of ['name','region','method','process','context']) assert(item[key].trim());
  assert(item.sources.length && comparisons.some(pair => [pair.a,pair.b].includes(item.id)));
  for (const source of item.sources) {
    assert(source.title.trim());
    assert.equal(new URL(source.url).protocol,'https:');
  }
}
for (const {a,b,common,difference,question} of comparisons) {
  assert(ids.has(a) && ids.has(b) && a!==b && common && difference && question);
}
console.log('PASS records, unique connected pairs and source fields',samples.length,comparisons.length);
const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE});
try {
  for (const width of [1440,360]) {
    const page = await browser.newPage({baseURL,viewport:{width,height:900},hasTouch:width===360});
    page.setDefaultTimeout(5000);
    const faults = [];
    page.on('pageerror',err=>faults.push(err.message));
    page.on('request',req=>{
      const url = new URL(req.url());
      if(url.origin!==baseURL || url.pathname.startsWith('/api/') || req.method()!=='GET') faults.push(req.url());
    });
    await page.goto('/cine/');
    const search = page.getByRole('searchbox');
    const button = name => page.getByRole('button',{name,exact:true});
    const entries = page.getByRole('article');
    const matches = async names => assert.deepEqual(await page.locator('article h2').allTextContents(),names);
    const fit = async () => assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await search.fill('ＫＡＴＡＺＯＭＥ  日本');
    await page.locator('aside button').getByText('日本型染').waitFor();
    assert.equal(await page.locator('aside button').count(),1);
    await button('蜡染').click();
    await button('清空筛选').click();
    await matches(['南通蓝印花布','日本型染']);
    await fit();
    if(process.env.TEST_SCREENSHOTS) {
      // The shared mobile layout zooms body. Capture the actual scrollable viewport in CSS pixels.
      const height = await page.evaluate(()=>document.documentElement.scrollHeight);
      await page.screenshot({path:process.env.TEST_SCREENSHOTS+'/cine-'+width+'.png',
        fullPage:true,clip:{x:0,y:0,width,height}});
    }
    for (const method of new Set(samples.map(item=>item.method))) {
      await button(method).click();
      assert.deepEqual(await page.locator('aside button').allTextContents(),samples.filter(x=>x.method===method).map(x=>x.name));
    }
    await button('全部').click();
    for (const pair of comparisons) {
      for (const [x,y] of [[pair.a,pair.b],[pair.b,pair.a]]) {
        const a = ids.get(x), b = ids.get(y);
        await page.locator('aside').getByRole('button',{name:a.name,exact:true}).click();
        await page.getByRole('region',{name:'工艺对读'}).getByRole('button',{name:b.name,exact:true}).click();
        await matches([a.name,b.name]);
        for (const text of [pair.question,pair.common,pair.difference]) assert((await page.locator('section').innerText()).includes(text));
        assert.deepEqual(await entries.locator('a').evaluateAll(links=>links.map(link=>link.href)),[...a.sources,...b.sources].map(s=>s.url));
        await fit();
      }
    }
    const download = page.waitForEvent('download');
    await page.getByRole('link',{name:'下载公开数据'}).click();
    assert.deepEqual(JSON.parse(await readFile(await (await download).path())),data);
    assert.deepEqual(faults,[]);
    console.log('PASS',width,'search, no results, filters, all pairs both directions, references, width, JSON download, no API or external requests');
    await page.close();
  }
} finally {await browser.close();}
