import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {baseURL} from './local-origin.mjs';

const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE});
const grant = '/api/account/agent-permissions';
const path = '/api/account/cine-proposal';
const headers = {Origin:baseURL};
const fields = ['interests','skills','languages','minutes','mode'];

async function expect(promise,status=200) {
  const response = await promise;
  if (response.status()!==status) assert.fail(response.url()+' '+response.status()+' '+(await response.text()).slice(0,100));
  if (status !== 200) return;
  assert.match(response.headers()['cache-control'],/no-store/);
  const data = await response.json();
  if (response.url().includes(path)) assert.doesNotMatch(JSON.stringify(data),/私密|goal|interests|skills|languages|preferences/);
  return data;
}
async function student(width,values) {
  const ctx = await browser.newContext({baseURL,viewport:{width,height:1050},hasTouch:width===360});
  const api = ctx.request;
  await expect(api.get(path+'?member=1&partner=2&revision=1'),401);
  const password = randomUUID();
  const r = await api.post('/api/account/register',{headers,data:{
    username:'协作'+randomUUID().slice(0,7),password,confirmPassword:password,agreementAccepted:true}});
  assert.equal(r.status(),200);
  const member = (await r.json()).user.id;
  const read = () => expect(api.get(grant));
  const save = async (extra={}) => expect(api.put('/api/account/passport',{headers,data:{
    member,revision:(await read()).passportRevision,preferences:{...values,goal:'私密心愿',...extra}}}));
  await save();
  const set = async (level,selected) => expect(api.put(grant,{headers,data:{...await read(),level,fields:selected}}));
  const share = async (peer,selected=fields) => {
    const g = await set('L3',selected);
    return expect(api.post(grant+'/share',{headers,data:{...g,recipient:peer.member,confirmed:true}}));
  };
  const stamp = async peer => ({member,partner:peer.member,revision:(await read()).revision});
  const get = async (peer,status=200) => expect(api.get(path,{params:await stamp(peer)}),status);
  const create = async (peer,status=200) => expect(api.post(path,{headers,data:await stamp(peer)}),status);
  const vote = async (peer,view,confirmed,status=200) => expect(api.post(path+'/decision',
    {headers,data:{...await stamp(peer),proposalId:view.id,confirmed}}),status);
  return {member,read,api,ctx,set,save,share,stamp,get,create,vote};
}
export {student,browser,expect,grant,headers};
export async function sample(page) {
  // Synthetic test swatch, not a historic textile.
  const encoded = await page.evaluate(()=>{
    const c = document.createElement('canvas');
    c.width=640;c.height=320;
    const g=c.getContext('2d');
    g.fillStyle='#193964';g.fillRect(0,0,640,320);
    g.strokeStyle='#f9f1d9';g.lineWidth=4;
    for(let j=0;j<6;j++) for(let i=-1;i<9;i++) for(let r=6;r<42;r+=10){
      g.beginPath();g.arc(80*i+(j%2)*40,64*j,r,Math.PI,2*Math.PI);g.stroke();
    }
    return c.toDataURL().split(',')[1];
  });
  return {name:'sample.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')};
}

