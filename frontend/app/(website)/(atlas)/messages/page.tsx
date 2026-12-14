"use client";

import Link from 'next/link';
import {useEffect, useRef, useState} from 'react';
import {Bell, Heart, MessageCircle} from 'lucide-react';
import {clientId, communityRequest, profilePath, type Author} from '@/lib/community';
import {useMember} from '@/components/site/member-session';
import {MemberAvatar} from '@/components/site/member-avatar';
import {MentionInput, emptyDraft} from '@/components/site/mention-input';
import {useUnread} from '@/components/site/use-unread';
import DisplayTime from '@/components/site/display-time';

const tabs = {comments:'评论和@',likes:'赞和收藏',followers:'新增关注'};
const verbs = {comment:'评论了你的帖子',reply:'回复了你的评论',mention:'在评论中提到了你',like:'赞了你的帖子',
  bookmark:'收藏了你的帖子',comment_like:'赞了你的评论',follow:'关注了你'};
type Notice = {id:string;actor:Author;event:keyof typeof verbs;createdAt:number;seen:boolean;
  postId:string|null;title:string|null;image:string|null;commentId:string|null;body:string|null;
  quote:string|null;liked:boolean;author:boolean};
type Page = {items:Notice[];nextCursor:string|null};

function Row({item,mark}: {item:Notice;mark:()=>void}) {
  const {user}=useMember();
  const [reply,setReply]=useState(false);
  const [draft,setDraft]=useState(emptyDraft);
  const [liked,setLiked]=useState(item.liked);
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState('');
  const key=useRef('');
  const profile=profilePath(item.actor.id);
  const post='/content/post/'+item.postId+'/';
  const href=item.event==='follow'?profile:item.postId?post+(item.commentId?'?comment='+item.commentId:''):null;
  const endpoint='/api/interactions/post/'+item.postId+'/comments';
  async function act(send:boolean) {
    if(busy)return;
    setBusy(true);setResult('');mark();
    try {
      if(send){
        key.current ||= clientId();
        await communityRequest(endpoint,{method:'POST',body:JSON.stringify({...draft,parentId:item.commentId,requestId:key.current})});
        setDraft(emptyDraft);setReply(false);key.current='';setResult('回复已发送');
      } else {
        const state=await communityRequest<{mine:boolean}>(endpoint+'/'+item.commentId+'/like',
          {method:'PUT',body:JSON.stringify({liked:!liked})});
        setLiked(state.mine);
      }
    }catch(e){setResult((e as Error).message);}
    finally{setBusy(false);}
  }
  return <article className="inbox-row" data-unread={!item.seen}>
    <Link className="notice-face" href={profile} onClick={mark} aria-label={item.actor.nickname}><MemberAvatar author={item.actor}/></Link>
    <div className="notice-body">
      <Link className="notice-name" href={profile} onClick={mark}>{item.actor.nickname}</Link>
      {item.author&&<small className="post-owner">作者</small>}
      {href?<Link className="notice-copy" href={href} onClick={mark}>
        <div>{verbs[item.event]} <DisplayTime timestamp={item.createdAt}/></div>
        {item.body&&<p>{item.body}</p>}
        {(item.quote||item.title)&&<blockquote>{item.quote||item.title}</blockquote>}
      </Link>:<button className="notice-copy" onClick={mark}>内容已删除或暂不可见 <DisplayTime timestamp={item.createdAt}/></button>}
      {item.commentId&&item.event!=='comment_like'&&<div className="notice-buttons">
        {user?.canComment&&<button type="button" onClick={()=>{mark();setReply(!reply);}}><MessageCircle size={17}/>回复</button>}
        <button type="button" aria-label="点赞评论" aria-pressed={liked} disabled={busy} onClick={()=>void act(false)}>
          <Heart size={18} fill={liked?'currentColor':'none'}/></button>
      </div>}
      {reply&&<form onSubmit={e=>{e.preventDefault();void act(true);}}>
        <MentionInput placeholder={'回复 '+item.actor.nickname+'…'} draft={draft} cancel={()=>setReply(false)}
          onChange={next=>{key.current='';setDraft(next);}}/>
        <div className="notice-buttons"><button type="submit" disabled={busy||!draft.body.trim()}>发送</button>
          <button type="button" onClick={()=>setReply(false)}>取消</button></div>
      </form>}
      {result&&<small role="status">{result}</small>}
    </div>
    {item.postId&&<Link href={post} onClick={mark} className="notice-cover" aria-label={'打开帖子 '+item.title}>
      {item.image?<img src={item.image} alt=""/>:<span>{item.title}</span>}
    </Link>}
  </article>;
}

function Timeline({section}:{section:keyof typeof tabs}) {
  const [page,setPage]=useState<Page|null>(null);
  const [error,setError]=useState('');
  const [cursor,setCursor]=useState('');
  const [revision,reload]=useState(0);
  const [busy,setBusy]=useState(true);
  useEffect(()=>{
    const controller=new AbortController();
    communityRequest<Page>('/api/messages?section='+section+(cursor?'&before='+cursor:''),{signal:controller.signal})
      .then(next=>{if(!controller.signal.aborted)setPage(old=>cursor&&old?{...next,items:[...old.items,...next.items.filter(row=>!old.items.some(m=>m.id===row.id))]}:next);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[section,cursor,revision]);
  async function mark(item:Notice) {
    if(item.seen)return;
    try{
      await communityRequest('/api/messages/'+item.id+'/read',{method:'PUT',keepalive:true});
      setPage(old=>old&&{...old,items:old.items.map(row=>row.id===item.id?{...row,seen:true}:row)});
      window.dispatchEvent(new Event('inbox-change'));
    }catch{setError('暂时无法更新已读状态');}
  }
  return <section aria-label={tabs[section]}>
    {page?.items.map(item=><Row key={item.id} item={item} mark={()=>void mark(item)}/>)}
    {!page?.items.length&&!busy&&!error&&<div className="community-empty"><Bell size={28}/><p>还没有{tabs[section]}消息</p></div>}
    {busy?<p role="status">正在加载…</p>:error?<p role="alert">{error} <button onClick={()=>{setError('');setBusy(true);reload(v=>v+1);}}>重试</button></p>
      :page?.nextCursor&&<button className="community-quiet" onClick={()=>{setBusy(true);setCursor(page.nextCursor!);}}>更多消息</button>}
  </section>;
}

export default function MessagesPage() {
  const {user,checking}=useMember();
  const [section,choose]=useState<keyof typeof tabs>('comments');
  const counts=useUnread(user?.id);
  return <main className="community-page inbox">
    <h1 className="sr-only">消息</h1>
    <nav aria-label="消息分栏">{(Object.keys(tabs) as (keyof typeof tabs)[]).map(key=>
      <button key={key} aria-pressed={key===section} onClick={()=>choose(key)}>{tabs[key]}
        {counts[key]>0&&<b>{counts[key]}</b>}</button>)}</nav>
    {user?<Timeline key={user.id+section} section={section}/>:<div className="community-empty">
      {checking?'正在加载…':<Link className="community-primary" href="/mine/">登录后查看消息</Link>}</div>}
  </main>;
}
