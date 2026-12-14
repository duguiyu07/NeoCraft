import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';

const base = process.env.TEST_BASE_URL || 'http://localhost:5280';
const origin = new URL(base).origin;
const quotaOnly = process.argv.includes('--quota-only');
const sessions = {};
async function login(role) {
  const username=process.env['TEST_'+role.toUpperCase()+'_USER'];
  const password=process.env['TEST_'+role.toUpperCase()+'_PASSWORD'];
  assert(username && password, 'Provide isolated test accounts for '+role);
  const response=await status(await call('/api/account/admin-login',{method:'POST',body:{username,password}}),200);
  sessions[role]=response.headers.get('set-cookie').split(';')[0];
}

async function call(path, options = {}) {
  const {method = 'GET', body, cookie, role, csrf, sameOrigin = origin, redirect = 'manual'} = options;
  const headers = new Headers();
  if (method !== 'GET') headers.set('Origin', sameOrigin);
  const cookies=[cookie,csrf?.cookie,sessions[role]].filter(Boolean);
  if (!cookies.length && method === 'GET' && /^\/api\/(content|posts|provinces|media)/.test(path)) {
    sessions.reader ??= (await memberVisitor()).cookie;
    cookies.push(sessions.reader);
  }
  if(cookies.length)headers.set('Cookie',cookies.join('; '));
  if (csrf) headers.set(csrf.headerName, csrf.token);
  if (body !== undefined && !(body instanceof FormData)) headers.set('Content-Type', 'application/json');
  return fetch(new URL(path, base), {
    method, headers, body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
    redirect, signal: AbortSignal.timeout(37_000),
  });
}

async function status(response, expected) {
  if (response.status !== expected) assert.fail('Expected ' + expected + ' for ' + response.url
    + ', received ' + response.status + ' ' + (await response.text()).slice(0, 500));
  return response;
}

async function json(response, expected = 200) {
  return (await status(response, expected)).json();
}

async function token(role) {
  const response = await status(await call('/admin/api/csrf', {role}), 200);
  return {...await response.json(), cookie: response.headers.get('set-cookie').split(';')[0]};
}

async function memberVisitor(){
  const password=randomUUID();
  const response=await status(await call('/api/account/register',{method:'POST',body:{
    username:'agent'+randomUUID().slice(0,8),password,confirmPassword:password,agreementAccepted:true,
  }}),200);
  const cookie=response.headers.get('set-cookie').split(';')[0];
  return {cookie, user:(await response.json()).user, preferences:await json(await call('/api/visitor',{cookie}))};
}

function chat(cookie, content, id = randomUUID(), previous = [], session = randomUUID()) {
  return call('/api/guide/chat', {method: 'POST', cookie, body: {
    id, session, messages: [...previous, {role: 'user', content}],
  }});
}

async function catalog() {
  await status(await call('/api/healthz'), 200);
  await status(await call('/api/healthz/guide'), 200);
  const regions = await json(await call('/api/provinces'));
  assert.equal(regions.length, 34);
  assert.equal(regions.reduce((sum, p) => sum + p.count, 0), 104);
  const posts=await json(await call('/api/content'));
  assert(posts.every(p=>p.type==='post' && p.authorProfile?.id));
  const samples = await json(await call('/api/content?type=post&province=330000&q=' + encodeURIComponent('青瓷')));
  assert(samples.some(doc => doc.slug === 'longquan-celadon'));
  const tagged = await json(await call('/api/content?tag=' + encodeURIComponent('传统技艺')));
  assert(tagged.length > 1 && tagged.every(doc => doc.tags.includes('传统技艺')));
  const detail = await json(await call('/api/content/post/longquan-celadon'));
  assert.deepEqual(detail.sections.map(section => section.id), ['overview', 'history', 'process', 'aesthetics', 'protection']);
  assert(detail.markdown.includes('## 概览') && detail.markdown.includes('## 工艺流程'));
  assert(detail.metadata.sources.length > 0 && detail.metadata.steps.length > 0);
  await status(await call(detail.metadata.images[0].src), 200);
  const entries = posts.filter(item=>item.coordinates.length===2 && item.revision==="seed-v1");
  let sections = 0;
  for (let offset = 0; offset < entries.length; offset += 8) {
    const counts = await Promise.all(entries.slice(offset, offset + 8).map(async row => {
      const doc = await json(await call('/api/content/' + row.type + '/' + row.slug));
      assert.equal(doc.revision, row.revision);
      assert.equal(doc.metadata.slug, row.slug);
      assert(doc.metadata.sources.length > 0 && doc.metadata.coordinates.length === 2);
      return doc.sections.length;
    }));
    sections += counts.reduce((sum, count) => sum + count, 0);
  }
  assert.equal(sections, 556);
  console.log('PASS: catalog, checksums, full public content and media');
}

async function contentWorkflow() {
  const editor = await token('editor');
  const publisher = await token('publisher');
  const redirect = await status(await call('/admin/'), 303);
  assert.equal(new URL(redirect.headers.get('location'), base).href, origin + '/admin/login/');
  assert.equal(redirect.headers.get('www-authenticate'), null);
  await status(await call('/admin/api/stats', {role: 'editor'}), 403);
  await status(await call('/admin/api/content', {role: 'operator'}), 403);
  const slug = 'acceptance-' + randomUUID().slice(0, 8);
  const url = '/admin/api/content/post/' + slug;
  const publicUrl = '/api/content/post/' + slug;
  const photo = new FormData();
  photo.set('file', new Blob([Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQL44GAAHSAP7Xste0AAAAAElFTkSuQmCC', 'base64'
  )], {type: 'image/png'}), 'fixture.png');
  const {src} = await json(await call('/admin/api/content/media', {method: 'POST', role: 'editor', csrf: editor, body: photo}));
  const metadata = {
    id: 'post/' + slug, type: 'post', slug, title: '验收草稿 ' + slug,
    summary: 'Markdown 版本验收测试', aliases: [], tags: ['回归'], coordinates: [],
    sources: [{label: '来源', url: 'https://example.org/', sectionId: 'two'}],
    images: [{src, alt: '测试图', caption: '测试图', kind: 'photo', author: '虚构作者', page: 'https://example.org/',
      license: 'CC0', sectionId: 'one'}], steps: [], notes: [], relatedHeritage: [],
  };
  const sections = [{id: 'one', title: '第一节', markdown: '**验收正文**'}, {id: 'two', title: '第二节', markdown: '> 引用回归'}];
  const save = (revision, updated = sections) => call(url + '/draft', {method: 'PUT', role: 'editor', csrf: editor, body: {
    expectedRevision: revision, document: {metadata, sections: updated},
  }});
  const first = await json(await save(null));
  await status(await call(publicUrl), 404);
  await status(await call(src), 404);
  await status(await call('/admin/api/content/media/' + src.slice('/api/media/'.length), {role: 'editor'}), 200);
  await status(await call(url + '/preview'), 401);
  assert.equal((await json(await call(url + '/preview', {role: 'editor'}))).revision, first.revision);
  const raw = await (await status(await call(url + '/download?revision=' + first.revision, {role: 'editor'}), 200)).text();
  assert(raw.startsWith('---\n') && raw.includes('<!-- section-id: two -->'));
  await status(await call(url + '/publish', {method: 'POST', role: 'editor', csrf: editor, body: {revision: first.revision}}), 403);
  await status(await call(url + '/publish', {method: 'POST', role: 'publisher', body: {revision: first.revision}}), 403);
  await status(await call(url + '/publish', {method: 'POST', role: 'publisher', csrf: publisher,
    sameOrigin: 'http://example.org', body: {revision: first.revision}}), 403);
  const recent = [{...sections[1], title: '改名后的第二节'}, sections[0]];
  const concurrent = await Promise.all([save(first.revision, recent), save(first.revision, recent)]);
  assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409]);
  const current = await concurrent.find(response => response.ok).json();
  assert.deepEqual(current.sections.map(section => section.id), ['two', 'one']);
  await status(await call(url + '/validate?revision=' + current.revision, {role: 'publisher'}), 200);
  const publish = (revision) => call(url + '/publish', {method: 'POST', role: 'publisher', csrf: publisher, body: {revision}});
  await status(await publish(first.revision), 409);
  const repeated = await Promise.all([publish(current.revision), publish(current.revision)]);
  assert.deepEqual(repeated.map(response => response.status), [200, 200]);
  assert.equal((await json(await call(publicUrl))).revision, current.revision);
  await status(await call(src), 200);
  assert.equal((await json(await call('/api/content?type=post&q=' + slug)))[0]?.revision, current.revision);
  const upload = new FormData();
  upload.set('expectedRevision', current.revision);
  upload.set('file', new Blob([raw.replace('**验收正文**', '**导入的新正文**')], {type: 'text/markdown'}), 'test.md');
  const imported = await json(await call(url + '/import', {method: 'POST', role: 'editor', csrf: editor, body: upload}));
  assert(imported.markdown.includes('导入的新正文'));
  assert.equal((await json(await call(publicUrl))).revision, current.revision);
  const admin = await json(await call(url, {role: 'publisher'}));
  assert.equal(admin.history.filter(row => row.operation === 'publish').length, 1);
  await status(await call(url + '/unpublish', {method: 'POST', role: 'publisher', csrf: publisher, body: {revision: current.revision}}), 204);
  await status(await call(publicUrl), 404);
  assert.equal((await json(await call(url + '/preview', {role: 'editor'}))).revision, imported.revision);
  const integrity = await json(await call('/admin/api/content/verify', {role: 'publisher'}));
  assert(integrity.versions >= 121 && integrity.media >= 409);
  console.log('PASS: admin authentication, CSRF, uploads, import, draft conflict, idempotent publish and unpublish');
}

async function guideWorkflow() {
  const operator = await token('operator');
  const original = await json(await call('/admin/api/agent-settings', {role: 'operator'}));
  const settings = access => call('/admin/api/agent-settings', {method: 'POST', role: 'operator', csrf: operator, body: {access}});
  try {
    await status(await settings('all'), 200);
    const visitor = await memberVisitor(true);
    assert.equal(visitor.preferences.ai, true);
    const session = randomUUID();
    const id = randomUUID();
    const province = await json(await chat(visitor.cookie, '带我去四川', id, [], session));
    assert.equal(province.action.id, '510000');
    const article = await json(await chat(visitor.cookie, '打开龙泉青瓷烧制技艺', randomUUID(), [], session));
    assert.equal(article.action.id, 'longquan-celadon');
    await status(await chat(visitor.cookie, '带我去四川', id), 409);
    assert.equal((await json(await chat(visitor.cookie, '打开非遗游艺场'))).outcome, 'unmatched');
    const ambiguous = await json(await chat(visitor.cookie, '打开剪纸'));
    assert.equal(ambiguous.outcome, 'ambiguous');
    assert(ambiguous.choices.some(choice => choice.id === 'yuxian-paper'));
    const callWithIdentity = '联系 fake@example.test 的人想知道工作室。';
    const conversation = await json(await chat(visitor.cookie, callWithIdentity, randomUUID(), [
      {role: 'user', content: '你好'}, {role: 'assistant', content: '你好'},
    ], session));
    assert.match(conversation.text, /接着聊/);

    const events = await call('/api/visitor/events', {method: 'POST', cookie: visitor.cookie,
      body: {id: randomUUID(), kind: 'page_view', label: '/experience/'}});
    await status(events, 400);
    await status(await call('/api/visitor/events', {method: 'POST', cookie: visitor.cookie,
      body: {id: randomUUID(), kind: 'page_view', label: '/content/post/longquan-celadon/'}}), 204);
    for (const days of [7, 30, 90]) {
      const stats = await json(await call('/admin/api/stats?days=' + days, {role: 'operator'}));
      assert.equal(stats.daily.length, days);
      assert(stats.totals.ai_reply >= 4);
    }
    const list = await json(await call('/admin/api/conversations?page=1', {role: 'operator'}));
    const key = list.items.find(row => row.key === visitor.user.id)?.key;
    assert(key);
    const detail = await json(await call('/admin/api/conversations/' + key, {role: 'operator'}));
    assert(detail.items.some(turn => turn.user.includes('[邮箱]')) && !JSON.stringify(detail).includes('fake@example.test'));

    if (process.env.TEST_DEMO_FAULTS === '1') {
      const retry = randomUUID();
      await status(await chat(visitor.cookie, '[mock:error]', retry), 502);
      const afterError = await json(await chat(visitor.cookie, '你好', retry));
      assert.equal(afterError.remaining, conversation.remaining - afterError.usage.inputTokens - afterError.usage.outputTokens);
      const deadlineId = randomUUID();
      const started = performance.now();
      const timedOut = await status(await chat(visitor.cookie, '[mock:timeout]', deadlineId), 502);
      const elapsedMs = Math.round(performance.now() - started);
      const trace = timedOut.headers.get('x-trace-id');
      assert.match(trace || '', /^[\da-f-]{36}$/);
      const afterTimeout = await json(await chat(visitor.cookie, '你好', deadlineId));
      assert.equal(afterTimeout.remaining, afterError.remaining - afterTimeout.usage.inputTokens - afterTimeout.usage.outputTokens);
      console.log(JSON.stringify({check: 'timeout-release', trace, elapsedMs,
        remainingBefore: afterError.remaining, remainingAfterRetry: afterTimeout.remaining}));
    }
    await status(await call('/admin/api/conversations/' + key, {role: 'operator'}), 200);
    await status(await settings('campus'), 200);
    await status(await chat(visitor.cookie, '你好'), 403);
    await status(await settings('off'), 200);
    await status(await chat(visitor.cookie, '你好'), 503);
  } finally {
    await status(await settings(original.access), 200);
  }
  console.log('PASS: Agent navigation, deduplication, conversation, consent, redaction and operations');
}

async function quotaWorkflow() {
  assert(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname));
  assert((await json(await call('/api/visitor'))).policy.endsWith('|mock'),'Use an isolated mock instance.');
  const first = await memberVisitor();
  const other = await memberVisitor();
  const balance = async v => json(await call('/api/guide/quota',{cookie:v.cookie}));
  const initial = await balance(first);
  assert(initial.limit>0);
  const count = Number(process.env.TEST_BATCH_SIZE || 24);
  const sample = await Promise.all(Array.from({length:count},async()=>{
    const start=performance.now();
    const response=await chat(first.cookie,'你好，请介绍这个地图');
    const body=await response.json();
    assert([200,409].includes(response.status),JSON.stringify(body));
    return {ms:performance.now()-start,cost:response.ok?body.usage.inputTokens+body.usage.outputTokens:0};
  }));
  let cost = sample.reduce((sum,s)=>sum+s.cost,0);
  assert(cost>0);
  assert.equal((await balance(first)).remaining,initial.limit-cost);
  assert.equal((await balance(other)).remaining,initial.limit);
  // Exhaust the remaining synthetic budget using a bounded number of mock requests.
  assert(first.preferences.policy.endsWith('|mock'));
  let denied;
  for(let i=0;i<2;i++){
    denied=await chat(first.cookie,'请介绍地图',randomUUID(),Array.from({length:12},()=>({role:'user',content:'茶'.repeat(1750)})));
    if(denied.status!==200)break;
    const body=await denied.json();
    cost+=body.usage.inputTokens+body.usage.outputTokens;
  }
  assert.equal(denied.status,429);
  assert(Number(denied.headers.get('retry-after'))>0);
  assert.equal((await balance(first)).remaining,initial.limit-cost);
  const elapsed=sample.map(s=>s.ms).sort((a,b)=>a-b);
  console.log(JSON.stringify({count,successes:sample.filter(s=>s.cost).length,cost,p95Ms:Math.round(elapsed[Math.ceil(count*.95)-1])}));
  console.log('PASS: per-account token settlement, isolation and Retry-After');
}

async function guideEvaluation() {
  assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname), 'Use a local evaluation instance.');
  const preferences = await json(await call('/api/visitor'));
  assert(preferences.enabled, 'The guide must be enabled for the evaluation visitor.');
  const localMock = preferences.policy.endsWith('|mock');
  assert(localMock || process.env.TEST_LIVE_GUIDE === '1', 'Set TEST_LIVE_GUIDE=1 to send the evaluation prompts to the configured provider.');
  const questions = JSON.parse(await readFile(new URL('./guide-questions.json', import.meta.url), 'utf8'));
  const visitor = await memberVisitor();
  assert.equal(visitor.preferences.policy, preferences.policy);
  let passed = 0;
  for (const question of questions) {
    const started = performance.now();
    const response = await chat(visitor.cookie, question.prompt);
    const reply = await response.json();
    const matches = response.ok && reply.outcome === question.outcome
      && (!question.action || reply.action?.id === question.action)
      && (!question.choice || reply.choices?.some(choice => choice.id === question.choice))
      && !!reply.text?.trim();
    if (matches) passed++;
    console.log(JSON.stringify({id: question.id, status: response.status, matches,
      elapsedMs: Math.round(performance.now() - started), trace: response.headers.get('x-trace-id'),
      reply, review: question.review}));
  }
  console.log(JSON.stringify({provider: preferences.provider, policy: preferences.policy, passed, total: questions.length}));
  assert.equal(passed, questions.length);
}

if (quotaOnly) await quotaWorkflow();
else if (process.argv.includes('--guide-eval')) await guideEvaluation();
else {
  await Promise.all(['editor','publisher','operator'].map(login));
  await catalog();
  await contentWorkflow();
  await guideWorkflow();
}

