import {communityRequest, type Post, type Profile} from '@/lib/community';
import {location,save,works,type Action,type Design,type Place,type Save} from '../core/model';
import type {Attempt} from '../core/paper';

const base = '/api/game/';
export const platform = {
  async start(member: string) {
    const [data,profile] = await Promise.all([
      communityRequest(base+'bootstrap'),
      communityRequest<Profile>('/api/profiles/'+member).catch(()=>null),
    ]);
    const state = save.parse(data);
    if (member!==state.member) throw Error('账号已切换，请刷新');
    return {state,author:profile?.author};
  },
  async commit(state:Save, action:Action, design?:Design) {
    const path = action==='craft'?'crafting/complete':'quests/indigo/'+action;
    return save.parse(await communityRequest(base+path,{
      method:'POST', body:JSON.stringify({member:state.member,revision:state.revision,design}),
    }));
  },
  async move(member:string, point:Place) {
    return location.parse(await communityRequest(base+'location',{
      method:'PUT',keepalive:true,body:JSON.stringify({member,location:point}),
    }));
  },
  async older(before:number) {
    return works.parse(await communityRequest(base+'creations?before='+before));
  },
  async paper(state:Save,attempt:Attempt){
    return save.parse(await communityRequest(base+'paper/complete',{
      method:'POST',body:JSON.stringify({...attempt,member:state.member,revision:state.revision}),
    }));
  },
  async article(slug:'bai-tie-dye'|'yuxian-paper') {
    const post = await communityRequest<Post>('/api/posts/'+slug);
    if (post.hiddenAt || post.privateAt || post.withdrawnAt) return null;
    return {title:post.title,summary:post.summary,notes:post.document?.metadata.notes??[],
      text:post.document?.sections?.find(section=>section.id==='overview')?.markdown,
      href:'/content/post/'+slug+'/'};
  },
};
