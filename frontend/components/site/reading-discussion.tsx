"use client";

import Link from 'next/link';
import {useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref} from 'react';
import {Heart, Star, MessageCircle} from 'lucide-react';
import {clientId, profilePath, CommunityError, communityRequest, type Author} from '@/lib/community';
import type {Selection} from '@/lib/content';
import {useMember} from './member-session';
import {MentionInput, MentionText, emptyDraft, type Draft} from './mention-input';
import DisplayTime from './display-time';
import {MemberAvatar} from './member-avatar';

type Likes = {count: number; mine: boolean};
type Comment = {id: string; author: string; body: string; createdAt: number; authorProfile: Author; rootId: string | null; parentId: string | null; replyName:string; replyUid:string; likes: Likes; postAuthor:boolean; mentions:Draft["mentions"]};
type Discussion = {likes: Likes; bookmarks: Likes | null; commentCount: number; comments: Comment[]; nextCursor: string | null};

export default function ReadingDiscussion({selection, children, scrollRef}: {
  selection: Selection; title: string; restricted?: boolean; children: ReactNode; scrollRef?: Ref<HTMLDivElement>;
}) {
  const {user, retry, notifySocialChanged} = useMember();
  const [data, setData] = useState<Discussion | null>(null);
  const [error, setError] = useState('');
  const [draft,setDraft] = useState(emptyDraft);
  const [reply,setReply] = useState<Comment | null>(null);
  const [focus,setFocus] = useState('');
  const body=draft.body;
  const [expanded, setExpanded] = useState(false);
  const [working, setWorking] = useState(false);
  const [reload, setReload] = useState(0);

  const trigger = useRef<HTMLButtonElement>(null);
  const comments = useRef<HTMLElement>(null);
  const id = useRef('');
  const member = user?.id;
  const endpoint = '/api/interactions/' + selection.kind + '/' + selection.id;

  useEffect(() => {
    const controller = new AbortController();
    const target=new URLSearchParams(location.search).get('comment');
    const selected=target && /^[1-9][0-9]*$/.test(target) ? target : '';
    void communityRequest<Discussion>(endpoint+(selected?'?focus='+selected:''), {signal: controller.signal}).then(result => {
      if (!controller.signal.aborted) {setData(result); setFocus(selected); setError('');}
    }).catch(failure => {if (!controller.signal.aborted) setError(failure.message);});
    return () => controller.abort();
  }, [endpoint, member, reload]);

  useEffect(() => {
    if (!focus) return;
    const timer=setTimeout(()=>document.getElementById('comment-'+focus)?.scrollIntoView({block:'center'}),180);
    return ()=>clearTimeout(timer);
  },[focus]);

  function react(comment:Comment) {
    void update(async()=>{
      const likes=await communityRequest<Likes>(endpoint+'/comments/'+comment.id+'/like',{
        method:'PUT',body:JSON.stringify({liked:!comment.likes.mine}),
      });
      setData(current=>current && {...current,comments:current.comments.map(row=>row.id===comment.id?{...row,likes}:row)});
    });
  }

  async function update(work: () => Promise<void>) {
    if (working) return;
    setWorking(true);
    setError('');
    try {await work();}
    catch (failure) {
      if (failure instanceof CommunityError && failure.status === 401) retry();
      setError(failure instanceof Error ? failure.message : '操作失败，请重试');
    } finally {setWorking(false);}
  }

  function like() {
    if (!data || !member) return;
    void update(async () => {
      const likes = await communityRequest<Likes>(endpoint + '/like', {
        method: 'PUT', body: JSON.stringify({liked: !data.likes.mine}),
      });
      setData(current => current && {...current, likes});
      notifySocialChanged();
    });
  }

  function bookmark() {
    if (!data?.bookmarks || !member) return;
    const saved = !data.bookmarks.mine;
    void update(async () => {
      const bookmarks = await communityRequest<Likes>(endpoint + '/bookmark', {
        method: 'PUT', body: JSON.stringify({saved}),
      });
      setData(current => current && {...current, bookmarks});
      notifySocialChanged();
    });
  }

  function collapse() {
    setExpanded(false);
    setDraft(emptyDraft); setReply(null);
    id.current = '';
    requestAnimationFrame(() => trigger.current?.focus({preventScroll: true}));
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!member || !body.trim()) return;
    if (!id.current) id.current = clientId();
    void update(async () => {
      const response = await communityRequest<Discussion>(endpoint + '/comments', {
        method: 'POST', body: JSON.stringify({requestId: id.current, ...draft, parentId:reply?.id}),
      });
      setData(response);
      collapse();
      const added=[...response.comments].reverse().find(c=>c.authorProfile.id===member && c.body===body.trimEnd() && c.parentId===(reply?.id??null));
      if(added)setFocus(added.id);
      else comments.current?.scrollIntoView({block: 'start'});
    });
  }

  function more() {
    if (!data?.nextCursor) return;
    void update(async () => {
      const result = await communityRequest<Discussion>(endpoint + '?before=' + data.nextCursor);
      setData(current => current && {...result, comments: [...current.comments, ...result.comments.filter(row=>!current.comments.some(c=>c.id===row.id))]});
    });
  }

  return <>
    <div className="reading-scroll" ref={scrollRef} tabIndex={0} aria-label="正文与评论">
      {children}
      <section className="reading-comments" ref={comments} id="comments" tabIndex={-1}>
        <h2>评论{data ? <span>{data.commentCount}</span> : null}</h2>
        {data?.comments.length === 0 && <p>还没有评论</p>}
        <ul>{data?.comments.map(comment => <li key={comment.id} id={'comment-'+comment.id}
          className="thread-row" data-child={Boolean(comment.rootId)} data-focus={focus===comment.id}>
          <Link href={profilePath(comment.authorProfile.id)} aria-label={comment.author}><MemberAvatar author={comment.authorProfile}/></Link>
          <div>
            <div className="thread-name"><Link href={profilePath(comment.authorProfile.id)}>{comment.author}</Link>
              {comment.postAuthor && <small className="post-owner">作者</small>}</div>
            <p>{comment.rootId && comment.rootId!==comment.parentId && <>回复 <Link href={profilePath(comment.replyUid)}>{comment.replyName}</Link>：</>}
              <MentionText body={comment.body} mentions={comment.mentions}/></p>
            <DisplayTime timestamp={comment.createdAt}/>
            <div className="thread-buttons">
              <button type="button" aria-label="点赞评论" aria-pressed={comment.likes.mine} disabled={working||!member} onClick={()=>react(comment)}>
                <Heart size={16} fill={comment.likes.mine?'currentColor':'none'}/>{comment.likes.count||'赞'}</button>
              <button type="button" disabled={working||!user?.canComment} onClick={()=>{setReply(comment);setExpanded(true);id.current='';}}>
                <MessageCircle size={16}/>回复 {!comment.rootId && (data.comments.filter(c=>c.rootId===comment.id).length||'')}</button>
            </div>
          </div>
        </li>)}</ul>
        {data?.nextCursor && <button className="reading-quiet" type="button" disabled={working} onClick={more}>更多评论</button>}
        {!data && !error && <p role="status">正在加载评论…</p>}
        {error && <p role="alert">{error} {!data && <button type="button" onClick={() => setReload(value => value + 1)}>重试</button>}</p>}
      </section>
    </div>
    <form className="reading-compose" onSubmit={send} data-expanded={Boolean(member && user?.canComment && expanded)}>
      {member && user?.canComment && expanded && <>
        {reply && <div className="reply-target">回复 {reply.author} · {reply.body}</div>}
        <MentionInput key={reply?.id??'top'} draft={draft} onChange={next=>{setDraft(next);id.current='';}}
          placeholder={reply?'回复 '+reply.author+'…':'写评论，输入 @ 提及用户…'} cancel={collapse}/>
      </>}
      <div className="reading-compose-actions">
        {member && !user?.canComment ? <span>当前用户组不允许评论</span> : member ? expanded ? <div className="reading-submit-actions">
          <button type="submit" className="reading-send" disabled={!body.trim() || working}>发送</button>
          <button type="button" disabled={working} onClick={collapse}>取消</button>
        </div> : <button type="button" className="reading-comment-trigger" ref={trigger} onClick={() => setExpanded(true)}>
          <MemberAvatar author={{nickname: user?.username ?? '', avatarUrl: null, official:user?.official}}/> 写评论…
        </button> : <Link className="reading-sign-in" href="/mine/">登录后互动</Link>}
        <div className="reading-reactions">
          <button type="button" className="reading-like" aria-label="点赞" aria-pressed={data?.likes.mine ?? false}
            disabled={!member || !data || working} onClick={like}>
            <Heart size={19} fill={data?.likes.mine ? 'currentColor' : 'none'}/>{data?.likes.count ?? 0}
          </button>
          {data?.bookmarks && <button type="button" className="reading-bookmark" aria-label="收藏"
            aria-pressed={data.bookmarks.mine} disabled={!member || working} onClick={bookmark}>
            <Star size={19} fill={data.bookmarks.mine ? 'currentColor' : 'none'}/>{data.bookmarks.count}
          </button>}
        </div>
      </div>
    </form>
  </>;
}
