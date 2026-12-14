import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

const [phase, fixture] = process.argv.slice(2);
const base = process.env.TEST_BASE_URL || 'http://localhost:5280';
const url = new URL(base);
if (!['localhost', '127.0.0.1'].includes(url.hostname) || !fixture) {
  throw new Error('Pass a fixture path and a localhost test instance.');
}
const origin = url.origin;

async function get(path, headers) {
  return fetch(base + path, {headers, signal: AbortSignal.timeout(6000)});
}

async function send(path, body, cookie) {
  return fetch(base + path, {
    method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json', ...(cookie ? {Cookie: cookie} : {})},
    body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  });
}

function chat(id) {
  return {id, session: randomUUID(), messages: [{role: 'user', content: '你好'}]};
}

async function waitGuide(expected) {
  for (let i = 0; i < 20; i++) {
    const response = await get('/api/healthz/guide');
    if (response.status === expected) return await response.json();
    await delay(350);
  }
  assert.fail('Guide did not reach HTTP ' + expected);
}

switch (phase) {
  case 'prepare': {
    await waitGuide(200);


    const signupPassword=randomUUID();
    const member = await send('/api/account/register', {username:'recover'+randomUUID().slice(0,8),password:signupPassword,confirmPassword:signupPassword,agreementAccepted:true});
    assert.equal(member.status, 200);
    const cookie = member.headers.get('set-cookie').split(';')[0];
    const consent = await get('/api/visitor',{Cookie:cookie});
    assert((await consent.json()).policy.endsWith('|mock'),'Use the local mock provider.');
    const id = randomUUID();
    const reply = await send('/api/guide/chat', chat(id), cookie);
    assert.equal(reply.status, 200);
    const {remaining} = await reply.json();
    await writeFile(fixture, JSON.stringify({cookie, id, remaining}), {encoding: 'utf8', flag: 'wx'});
    console.log('PASS: prepared a completed request and saved its remaining quota');
    break;
  }
  case 'redis-down':
  case 'agent-down': {
    const {cookie} = JSON.parse(await readFile(fixture, 'utf8'));
    const unhealthy = await waitGuide(503);
    assert.equal(unhealthy[phase === 'redis-down' ? 'quotaReady' : 'modelReady'], false);
    assert.equal((await get('/api/healthz')).status, 200);
    assert.equal((await get('/api/content/post/longquan-celadon',{Cookie:cookie})).status, 200);
    const operator = await send('/api/account/admin-login', {
      username:process.env.TEST_OPERATOR_USER,password:process.env.TEST_OPERATOR_PASSWORD,
    });
    assert.equal(operator.status,200,'Configure the isolated operator account');
    assert.equal((await get('/admin/api/stats', {Cookie:operator.headers.get('set-cookie').split(';')[0]})).status,200);
    assert.equal((await send('/api/guide/chat', chat(randomUUID()), cookie)).status, 503);
    console.log('PASS: ' + phase + ', site and operations available while guide fails closed');
    break;
  }
  case 'recovered': {
    const {id, cookie, remaining} = JSON.parse(await readFile(fixture, 'utf8'));
    await waitGuide(200);
    assert.equal((await send('/api/guide/chat', chat(id), cookie)).status, 409);
    const response = await send('/api/guide/chat', chat(randomUUID()), cookie);
    if (response.status !== 200) assert.fail(await response.text());
    const result = await response.json();
    assert.equal(result.remaining, remaining-result.usage.inputTokens-result.usage.outputTokens);
    await writeFile(fixture, JSON.stringify({cookie, id, remaining: result.remaining}), 'utf8');
    console.log('PASS: deduplication and quota preserved through service restart');
    break;
  }
  default:
    throw new Error('Use prepare, agent-down, redis-down or recovered.');
}

