import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {clusterLevel, groupMarkers, minDistance, placeGroups} from '../frontend/components/site/globe-clusters.ts';

const geoPoint = (slug, longitude, district) => ({
  type: 'post', slug, title: slug, location: {
    name: slug, longitude, latitude: 29, region: {country: 'cn', province: '浙江', city: '杭州', district},
  },
});
const points = [geoPoint('near-a', 119, '西湖'), geoPoint('near-b', 119.11, '上城'), geoPoint('far', 128, '西湖')];
const atCityLevel = groupMarkers(points, clusterLevel(1.2));
assert.deepEqual(atCityLevel.map(group => group.items.length), [1, 2]);
assert.deepEqual(groupMarkers([...points].reverse(), clusterLevel(1.2)), atCityLevel);
assert.deepEqual(groupMarkers(points, clusterLevel(1.1)).map(group => group.items.length), [1, 1, 1]);
const overlap = [geoPoint('a', 119, '西湖'), geoPoint('b', 119, '西湖')];
assert.equal(groupMarkers(overlap, clusterLevel(1.08)).length, 1);
const separated = placeGroups(groupMarkers(overlap, clusterLevel(minDistance)).map(group => ({...group, x: 100, y: 100})), 200, 200);
assert.equal(separated.length, 2);
assert.notEqual(separated[1].x + ':' + separated[1].y, separated[0].x + ':' + separated[0].y);
assert(separated.every(group => group.anchorX === 100 && group.anchorY === 100));

const base = new URL(process.env.TEST_BASE_URL || 'http://localhost:5280').origin;
const titlePrefix = '社区验收 ' + randomUUID().slice(0, 8);
const password = 'Test-neocraft-2026';
const suffix = randomUUID().slice(0, 8);

async function call(path, {method = 'GET', body, cookie, status = 200} = {}) {
  const headers = {};
  if (method !== 'GET') headers.Origin = base;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  else if (method === 'GET' && status !== 401) headers.Cookie = viewer.cookie;
  const response = await fetch(base + path, {method, headers, body: body instanceof FormData ? body : body && JSON.stringify(body)});
  const data = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ' ' + JSON.stringify(data));
  return {data, response};
}

async function register(name) {
  const username = name + suffix;
  const {data, response} = await call('/api/account/register', {method: 'POST', body: {username, password, confirmPassword: password, agreementAccepted: true}});
  assert.equal(data.user.username, username);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  return {id: data.user.id, username, cookie: cookie.split(';')[0]};
}

const viewer = await register('浏览测试');
const catalog = (await call('/api/content')).data;
assert(catalog.length >= 118);
assert(catalog.every(item => item.author === (item.authorProfile?.nickname ?? '官方') && item.type === 'post'));
const {data: article} = await call('/api/content/post/longquan-celadon');
assert.equal(article.metadata.author, article.metadata.authorProfile?.nickname ?? '官方');
assert.equal(article.metadata.type, 'post');
assert((await call('/api/posts/globe')).data.some(marker=>marker.slug==='longquan-celadon'));

const reader = await register('验收作者');
const visitor = await register('验收读者');
const author = reader.cookie;
const draft = {
  requestId: randomUUID(), title: titlePrefix, markdown: '## 体验\n\n**手作体验**与观察。', tags: ['陶艺'],
  location: {name: '龙泉', longitude: 119.14, latitude: 28.08, region: {country: 'cn', province: '浙江', city: '丽水', district: '龙泉'}},
};
const discovery = '/api/posts/discover?q=' + encodeURIComponent(titlePrefix);
const created = [];
try {
  await call('/api/posts', {method: 'POST', status: 401, body: draft});

  await call('/api/posts', {method: 'POST', status: 400, cookie: author, body: {...draft, location: {name: '坐标缺失'}}});
  await call('/api/posts', {method: 'POST', status: 400, cookie: author, body: {...draft, markdown: '![图](https://example.invalid/p.png)'}});
  const {data: published} = await call('/api/posts', {method: 'POST', cookie: author, body: draft});
  created.push(published.id);
  assert.equal((await call(discovery)).data.items[0].id, published.id);
  assert.equal(published.author, reader.username);
  const indexed = (await call('/api/content?q='+encodeURIComponent(titlePrefix))).data;
  assert.equal(indexed.filter(item=>item.slug===published.id && item.authorProfile.id===reader.id).length,1);
  assert.equal((await call('/api/posts', {method: 'POST', cookie: author, body: draft})).data.id, published.id);
  const detailPath = '/api/posts/' + published.id;
  const readerProfile = '/api/profiles/' + reader.id;
  const visitorProfile = '/api/profiles/' + visitor.id;
  const profile = (await call(readerProfile)).data;
  assert.equal(profile.author.nickname, reader.username);
  assert.equal(profile.publicLikes, true);
  assert.equal(profile.publicBookmarks, true);
  await call(readerProfile + '/follow', {method: 'PUT', status: 401, body: {following: true}});
  await call(readerProfile + '/follow', {method: 'PUT', status: 400, cookie: author, body: {following: true}});
  for (let attempt = 0; attempt < 2; attempt++) {
    const followed = (await call(readerProfile + '/follow', {method: 'PUT', cookie: visitor.cookie,
      body: {following: true}})).data;
    assert.equal(followed.following, true);
    assert.equal(followed.followerCount, 1);
  }
  const mutual = (await call(visitorProfile + '/follow', {method: 'PUT', cookie: author, body: {following: true}})).data;
  assert.equal(mutual.followsViewer && mutual.following, true);
  assert.equal((await call(readerProfile + '/followers')).data.items[0].id, visitor.id);
  assert.equal((await call(visitorProfile + '/following')).data.items[0].id, reader.id);
  await call(readerProfile + '/follow', {method: 'PUT', cookie: visitor.cookie, body: {following: false}});
  assert.equal((await call(readerProfile)).data.followerCount, 0);
  const settingsPath = '/api/account/profile';
  await call(settingsPath, {status: 401});
  const settings = (await call(settingsPath, {cookie: visitor.cookie})).data;
  const privateDetails = {...settings, email: 'dev@example.test', phone: '+1 555 0100', publicLikes: false};
  await call(settingsPath, {method: 'PUT', cookie: visitor.cookie, body: privateDetails});
  assert.equal((await call(settingsPath, {cookie: visitor.cookie})).data.email, privateDetails.email);
  const visitorPublic = (await call(visitorProfile)).data;
  assert.equal(visitorPublic.publicLikes, false);
  assert.equal(visitorPublic.publicBookmarks, true);
  assert.equal(Object.hasOwn(visitorPublic, 'email') || Object.hasOwn(visitorPublic, 'phone'), false);
  await call(visitorProfile + '/activity/liked', {cookie: author, status: 404});
  await call(visitorProfile + '/activity/liked', {cookie: visitor.cookie});
  await call(settingsPath, {method: 'PUT', cookie: visitor.cookie, body: {...privateDetails, publicLikes: true}});
  assert.equal((await call(detailPath)).data.markdown, draft.markdown);
  assert.equal((await call('/api/posts/globe')).data.find(marker => marker.slug === published.id).location.name, '龙泉');
  await call(detailPath, {method: 'PUT', status: 404, cookie: visitor.cookie, body: {...draft, revision: 1}});
  const {data: changed} = await call(detailPath, {method: 'PUT', cookie: author,
    body: {...draft, revision: 1, location: {...draft.location, name: '景德镇', longitude: 117.18, latitude: 29.27}}});
  assert.equal(changed.revision, 2);
  assert.equal((await call('/api/posts/globe')).data.find(marker => marker.slug === published.id).location.longitude, 117.18);
  await call(detailPath, {method: 'PUT', status: 409, cookie: author, body: {...draft, revision: 1}});

  let generated;
  for (let tries = 0; tries < 30; tries++) {
    generated = (await call(detailPath)).data;
    if (!generated.cardPending) break;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert.match(generated.card?.text ?? '', /社区验收/);
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')], {type: 'image/gif'}), 'pixel.gif');
  const {data: {src}} = await call('/api/posts/media', {method: 'POST', cookie: author, body: form});
  assert.match(src, /^\/api\/media\/uploads\//);
  assert.equal((await fetch(base + src, {headers: {Cookie: viewer.cookie}})).status, 404);
  assert.equal((await fetch(base + src, {headers: {Cookie: author}})).status, 200);
  const pics = [{src, alt: '透明像素'}, {src: 'https://example.invalid/photo.jpg', alt: '外链测试'}];
  await call('/api/posts', {method: 'POST', status: 400, cookie: visitor.cookie, body: {...draft, requestId: randomUUID(), images: pics}});
  const imageEdit = (await call(detailPath, {method: 'PUT', cookie: author,
    body: {...draft, revision: 2, images: pics}})).data;
  assert.deepEqual(imageEdit.images, pics);
  assert.equal(imageEdit.card, null);
  assert.equal(imageEdit.cardPending, false);
  assert.equal((await fetch(base + src, {headers: {Cookie: viewer.cookie}})).status, 200);

  const interaction = '/api/interactions/post/' + published.id;
  await call(interaction + '/like', {method: 'PUT', status: 401, body: {liked: true}});
  for (let i = 0; i < 2; i++) {
    const liked = (await call(interaction + '/like', {method: 'PUT', cookie: author, body: {liked: true}})).data;
    assert.deepEqual(liked, {count: 1, mine: true});
  }
  const comment = {requestId: randomUUID(), body: '双账号评论验收'};
  for (let i = 0; i < 2; i++) {
    const discussion = (await call(interaction + '/comments', {method: 'POST', cookie: visitor.cookie, body: comment})).data;
    assert.equal(discussion.commentCount, 1);
  }
  const publicDiscussion = (await call(interaction)).data;
  assert.deepEqual(publicDiscussion.likes, {count: 1, mine: false});
  assert.equal(publicDiscussion.comments[0].author, visitor.username);
  assert.equal(publicDiscussion.comments[0].body, comment.body);
  assert.deepEqual((await call(interaction + '/like', {method: 'PUT', cookie: author, body: {liked: false}})).data, {count: 0, mine: false});
  const root = publicDiscussion.comments[0].id;
  const reactions = interaction + '/comments/' + root + '/like';
  for (let i=0;i<2;i++) {
    assert.deepEqual((await call(reactions,{method:'PUT',cookie:author,body:{liked:true}})).data,{count:1,mine:true});
  }
  const selected=(await call('/api/messages/people?q='+visitor.id,{cookie:author})).data[0];
  assert.equal(selected.id,visitor.id);
  const reply={requestId:randomUUID(),body:'@'+selected.nickname+' 收到了',parentId:root,
    mentions:[{id:visitor.id,name:selected.nickname,start:0}]};
  for(let i=0;i<2;i++){
    const thread=(await call(interaction+'/comments',{method:'POST',cookie:author,body:reply})).data;
    assert.equal(thread.commentCount,2);
    assert.equal(thread.comments[1].rootId,root);
    assert.equal(thread.comments[1].postAuthor,true);
  }
  const inbox=async(cookie,section)=>(await call('/api/messages?section='+section,{cookie})).data.items;
  const messages=await inbox(visitor.cookie,'comments');
  assert.deepEqual(messages.map(m=>m.event),['reply']);
  assert.equal(messages[0].quote,comment.body);
  assert.equal(messages[0].actor.id,reader.id);
  assert.deepEqual((await inbox(visitor.cookie,'likes')).map(m=>m.event),['comment_like']);
  const mark='/api/messages/'+messages[0].id+'/read';
  await call(mark,{method:'PUT',cookie:author});
  assert.equal((await call('/api/messages/unread',{cookie:visitor.cookie})).data.comments,1);
  await call(mark,{method:'PUT',cookie:visitor.cookie});
  assert.equal((await call('/api/messages/unread',{cookie:visitor.cookie})).data.comments,0);
  assert.deepEqual((await call(reactions,{method:'PUT',cookie:author,body:{liked:false}})).data,{count:0,mine:false});
  await call('/api/interactions/post/jingju/comments',{method:'POST',cookie:author,body:reply,status:400});
  assert.equal((await inbox(author,'followers')).length,1);
  const officialInteraction = '/api/interactions/post/longquan-celadon';
  assert.equal((await call(officialInteraction)).data.likes.mine, false);
  await call(interaction + '/like', {method: 'PUT', cookie: visitor.cookie, body: {liked: true}});
  await call(officialInteraction + '/like', {method: 'PUT', cookie: visitor.cookie, body: {liked: true}});
  for (const target of [interaction, officialInteraction]) {
    const first = (await call(target + '/bookmark', {method: 'PUT', cookie: visitor.cookie, body: {saved: true}})).data;
    const repeated = (await call(target + '/bookmark', {method: 'PUT', cookie: visitor.cookie, body: {saved: true}})).data;
    assert.deepEqual(repeated, first);
    assert.equal(first.mine, true);
  }
  assert.deepEqual((await inbox(author,'likes')).map(m=>m.event),['bookmark','like']);
  const activityPath = visitorProfile + '/activity/';
  for (const tab of ['liked', 'bookmarked']) {
    const items = (await call(activityPath + tab)).data.items;
    assert(items.some(item => item.type === 'post' && item.id === published.id));
    assert(items.some(item => item.type === 'post' && item.id === 'longquan-celadon'));
  }
  await call(detailPath + '/visibility', {method: 'PUT', cookie: visitor.cookie, status: 404, body: {privatePost: true}});
  await call(detailPath + '/visibility', {method: 'PUT', cookie: author, body: {privatePost: true}});
  await call(detailPath, {cookie: visitor.cookie, status: 404});
  assert.equal((await inbox(visitor.cookie,'comments'))[0].body,null);
  assert((await call(detailPath, {cookie: author})).data.privateAt);
  assert.equal((await call(discovery, {cookie: author})).data.items.length, 0);
  await call(interaction, {cookie: visitor.cookie, status: 404});
  assert.deepEqual((await call(discovery)).data.items, []);
  assert(!(await call('/api/posts/globe')).data.some(marker => marker.slug === published.id));
  assert.equal((await fetch(base + src, {headers: {Cookie: viewer.cookie}})).status, 404);
  const visibleToVisitor = (await call(readerProfile + '/activity/published')).data.items;
  assert(!visibleToVisitor.some(item => item.id === published.id));
  for (const tab of ['liked', 'bookmarked']) {
    const items = (await call(activityPath + tab)).data.items;
    assert(!items.some(item => item.id === published.id));
  }
  await call(detailPath + '/visibility', {method: 'PUT', cookie: author, body: {privatePost: false}});
  const restored = (await call(interaction, {cookie: visitor.cookie})).data;
  assert.equal(restored.likes.mine && restored.bookmarks.mine, true);
  for (const tab of ['liked', 'bookmarked']) {
    assert((await call(activityPath + tab)).data.items.some(item => item.id === published.id));
  }
  await call(interaction + '/bookmark', {method: 'PUT', cookie: visitor.cookie, body: {saved: false}});
  assert(!(await call(activityPath + 'bookmarked')).data.items.some(item => item.id === published.id));
  await call(officialInteraction + '/bookmark', {method: 'PUT', cookie: visitor.cookie, body: {saved: false}});
  await call(officialInteraction + '/like', {method: 'PUT', cookie: visitor.cookie, body: {liked: false}});

  const search = (await call('/api/places?q=' + encodeURIComponent('龙泉青瓷'), {cookie: author})).data;
  assert(search.items.some(item => Number.isFinite(item.longitude) && Number.isFinite(item.latitude)));
  for (const name of ['第一篇', '第二篇']) {
    const {data: interest} = await call('/api/posts', {method: 'POST', cookie: author,
      body: {...draft, requestId: randomUUID(), title: titlePrefix + name, location: null}});
    created.push(interest.id);
    assert.equal(interest.location, null);
  }
  const recent = (await call(discovery + '&limit=2')).data;
  assert.deepEqual(recent.items.map(post => post.id), [created[2], created[1]]);
  assert.deepEqual((await call(discovery + '&before=' + recent.nextCursor)).data.items.map(post => post.id), [published.id]);
  const edited = (await call(detailPath, {method: 'PUT', cookie: author, body: {
    revision: imageEdit.revision, title: draft.title, markdown: draft.markdown, location: draft.location,
  }})).data;
  assert.deepEqual(edited.tags, draft.tags);
  assert.deepEqual(edited.images, pics);
  const {data: first} = await call('/api/posts/feed?limit=1');
  assert.equal(first.items[0].id, created[2]);
  assert.equal(first.items[0].markdown, null);
  const {data: next} = await call('/api/posts/feed?limit=1&before=' + first.nextCursor);
  assert.equal(next.items[0].id, created[1]);
  await call(detailPath + '/withdraw', {method: 'POST', status: 404, cookie: visitor.cookie});
  await call('/api/posts/' + created[2], {method: 'DELETE', cookie: author});
  await call('/api/posts/' + created[2], {status: 404, cookie: author});
  const removed = created.pop();
  assert(!(await call('/api/posts/mine', {cookie: author})).data.items.some(post => post.id === removed));
  for (const id of created) {
    await call('/api/posts/' + id + '/withdraw', {method: 'POST', cookie: author});
    await call('/api/posts/' + id, {status: 404});
  }
  assert(!(await call('/api/posts/globe')).data.some(marker => marker.slug === published.id));
  await call(interaction, {status: 404});
  assert.deepEqual((await call(discovery)).data.items, []);
  assert.equal((await fetch(base + src, {headers: {Cookie: viewer.cookie}})).status, 404);
  assert(!(await call('/api/posts/feed')).data.items.some(post => created.includes(post.id)));
  assert((await call('/api/posts/mine', {cookie: author})).data.items.every(post => post.withdrawnAt));
  await call('/api/account/logout', {method: 'POST', cookie: author});
  assert.equal((await call('/api/account', {cookie: author})).data.user, null);
  const {data: login} = await call('/api/account/login', {method: 'POST', body: {username: reader.username, password}});
  assert.equal(login.user.username, reader.username);
} finally {
  for (const id of created) {
    await call('/api/posts/' + id + '/withdraw', {method: 'POST', cookie: author}).catch(() => {});
  }
}

console.log('PASS: globe clusters, accounts, profile privacy, follow, bookmarks, visibility restoration, publication, media, comments and withdrawal');
