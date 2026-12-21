"use client";

import {AccountLoading, SignIn} from './account-gate';
import type {ThemeMode} from './community-nav';
import Link from 'next/link';
import {useEffect, useState, type FormEvent} from 'react';
import {PenLine, Plus} from 'lucide-react';
import {articleHref} from '@/lib/content';
import {communityRequest, type Feed, type MemberSession, type Post} from '@/lib/community';
import {useMember} from './member-session';
import {useAtlas} from './atlas-frame';
import CommunityProfile from './community-profile';
import ProfileSettings from './profile-settings';

function PasswordForm() {
  const {setUser} = useMember();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const session = await communityRequest<MemberSession>('/api/account/password', {
        method: 'POST', body: JSON.stringify({previous: data.get('previous'), password: data.get('password')}),
      });
      setUser(session.user);
      form.reset();
      setStatus('密码已更新');
    } catch (error) {
      setError(error instanceof Error ? error.message : '无法修改密码');
    } finally {setBusy(false);}
  }
  return <details className="community-password">
    <summary>修改密码</summary>
    <form onSubmit={change}>
      <label>当前密码<input name="previous" type="password" autoComplete="current-password" required maxLength={128}/></label>
      <label>新密码<input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128}/></label>
      {error && <p className="community-error" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      <button type="submit" className="community-primary" disabled={busy}>{busy ? '正在保存…' : '保存密码'}</button>
    </form>
  </details>;
}

function MyPosts() {
  const {openDetail} = useAtlas();
  const {notifyPostsChanged, retry} = useMember();
  const [feed, setFeed] = useState<Feed>({items: [], nextCursor: null});
  const [loading, setLoading] = useState(true);
  const [op, setOp] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void communityRequest<Feed>('/api/posts/mine', {signal: controller.signal}).then(setFeed).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    }).finally(() => {if (!controller.signal.aborted) setLoading(false);});
    return () => controller.abort();
  }, [attempt]);

  async function more() {
    if (!feed.nextCursor || op) return;
    setError('');
    setOp('more');
    try {
      const page = await communityRequest<Feed>('/api/posts/mine?before=' + encodeURIComponent(feed.nextCursor));
      setFeed(current => ({items: [...current.items, ...page.items], nextCursor: page.nextCursor}));
    } catch (error) {
      setError(error instanceof Error ? error.message : '无法继续加载');
    } finally {setOp('');}
  }

  async function change(post: Post, operation: 'visibility' | 'delete') {
    if (op) return;
    setOp(post.id);
    setError('');
    const path = '/api/posts/' + post.id;
    try {
      if (operation === 'delete') {
        await communityRequest<{deleted: boolean}>(path, {method: 'DELETE'});
        setFeed(current => ({...current, items: current.items.filter(item => item.id !== post.id)}));
      } else {
        const updated = await communityRequest<Post>(path + '/visibility', {
          method: 'PUT', body: JSON.stringify({privatePost: !post.privateAt}),
        });
        setFeed(current => ({...current, items: current.items.map(item => item.id === post.id ? updated : item)}));
      }
      setConfirm('');
      notifyPostsChanged();
    } catch (error) {
      setError(error instanceof Error ? error.message : '暂时无法更新这篇贴文');
      if (error && typeof error === 'object' && 'status' in error && error.status === 401) retry();
    } finally {setOp('');}
  }

  return <section className="community-mine-posts" aria-labelledby="my-posts">
    <div className="community-page-heading"><h2 id="my-posts">我的贴文</h2>
      <Link className="community-primary" href="/publish/"><Plus size={17}/> 发布贴文</Link>
    </div>
    {error && <div className="community-error" role="alert">{error}{feed.items.length === 0 && <button type="button" className="community-quiet"
      onClick={() => {setError(''); setLoading(true); setAttempt(value => value + 1);}}>重试</button>}</div>}
    {loading ? <p role="status">正在加载贴文…</p> : !error && !feed.items.length && <p className="community-empty">你还没有发布贴文。</p>}
    <ul className="community-owned-list">
      {feed.items.map(post => {
        const selection = {kind: 'post' as const, id: post.id};
        const withdrawn = Boolean(post.withdrawnAt);
        return <li key={post.id}>
          <div className="community-owned-copy">
            {withdrawn ? <strong>{post.title}</strong> : <a href={articleHref(selection)} onClick={event => {
              if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
                event.preventDefault(); openDetail(selection, event.currentTarget);
              }
            }}>{post.title}</a>}
            <p>{withdrawn ? ' · 已撤回' : post.privateAt ? ' · 私密' : ''}{post.hiddenAt ? ' · 已下架' : ''}{post.location ? ' · ' + post.location.name : ''}</p>
          </div>
          <div className="community-owned-actions">
            {confirm === post.id ? <>
              <button type="button" className="community-quiet community-danger" disabled={Boolean(op)}
                onClick={() => void change(post, 'delete')}>{op === post.id ? '正在删除…' : '确认删除'}</button>
              <button type="button" className="community-quiet" disabled={Boolean(op)} onClick={() => setConfirm('')}>取消</button>
            </> : <>
              {!withdrawn && <>
                <Link className="community-quiet" href={'/publish/?edit=' + post.id}><PenLine size={15}/> 编辑</Link>
                <button type="button" className="community-quiet" disabled={Boolean(op)}
                  onClick={() => void change(post, 'visibility')}>{post.privateAt ? '恢复公开' : '设为私密'}</button>
              </>}
              <button type="button" className="community-quiet" disabled={Boolean(op)} onClick={() => setConfirm(post.id)}>删除</button>
            </>}
          </div>
        </li>;
      })}
    </ul>
    {feed.nextCursor && <button type="button" className="community-quiet" disabled={Boolean(op)} onClick={() => void more()}>
      {op === 'more' ? '正在加载…' : '加载更多'}
    </button>}
  </section>;
}

export function NeoQuota() {
  const [quota,setQuota]=useState<{remaining:number;limit:number;usage?:{inputTokens:number;outputTokens:number;requests:number}}|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    const refresh=()=>{
      void fetch('/api/guide/quota',{cache:'no-store',signal:controller.signal})
        .then(r=>r.ok?r.json():null).then(setQuota).catch(()=>{});
    };
    const frame=requestAnimationFrame(refresh);
    window.addEventListener('guide-balance',refresh);
    return ()=>{cancelAnimationFrame(frame);controller.abort();window.removeEventListener('guide-balance',refresh);};
  },[]);
  const percent = quota && quota.limit > 0 ? Math.min(100,Math.max(0,quota.remaining / quota.limit * 100)) : 0;
  return <section className="companion-settings">
    {quota ? <>
      <div className="quota-heading"><span>今日剩余额度</span><strong>{quota.limit ? percent.toFixed(1)+'%' : '已暂停'}</strong></div>
      <progress aria-label="今日剩余额度" max={100} value={percent}/>
      <small>{quota.remaining.toLocaleString()} / {quota.limit.toLocaleString()} Token · 北京时间零点重置</small>
      {quota.usage && <small>今日模型对话 {quota.usage.requests.toLocaleString()} 次 · 输入 {quota.usage.inputTokens.toLocaleString()} · 输出 {quota.usage.outputTokens.toLocaleString()} Token</small>}
    </> : <small>暂未获取今日额度</small>}
  </section>;
}

function CompanionSettings(){
  const [cleared,setCleared]=useState(false);
  return <section className="companion-settings">
    <h3>Neo</h3><NeoQuota/>
    <button type="button" className="community-quiet" onClick={()=>{
      if(!confirm('清空本机旧对话？云端历史和「我的 Neo」行程会保留。'))return;
      window.dispatchEvent(new Event('guide-clear'));setCleared(true);
    }}>{cleared?'本机旧对话已清空':'清空本机旧对话'}</button>
  </section>;
}

function Preferences() {
  const {user}=useMember();
  const {mode, changeTheme} = useAtlas();
  return <section className="account-preferences community-form-panel">
    <h3>外观</h3>
    <label>主题<select aria-label="主题" value={mode} onChange={event => changeTheme(event.target.value as ThemeMode)}>
      <option value="auto">跟随时间</option><option value="day">白天</option><option value="night">夜晚</option>
    </select></label>
    {user&&<CompanionSettings key={user.id}/>}
  </section>;
}

export default function CommunityAccount({profileId}: {profileId?: string} = {}) {
  const {user, checking, error, retry, setUser} = useMember();
  const [loggingOut, setLoggingOut] = useState(false);
  const [notice, setNotice] = useState('');
  async function logout() {
    setLoggingOut(true);
    setNotice('');
    try {
      await communityRequest<MemberSession>('/api/account/logout', {method: 'POST'});
      setUser(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '暂时无法退出');
    } finally {setLoggingOut(false);}
  }
  if (profileId && profileId !== user?.id) return <CommunityProfile key={profileId} id={profileId}/>;
  if (!checking && !error && user) return <CommunityProfile key={user.id} id={user.id} tools={{
    posts: <MyPosts/>, settings: <div className="settings-stack"><h2>设置</h2><ProfileSettings password={<PasswordForm/>}/><Preferences/></div>, logout: () => void logout(), loggingOut, notice,
  }}/>;
  if (!checking && !error) return <main className="community-page account-entry"><div><h1>登录或注册</h1><SignIn/></div></main>;
  return <AccountLoading checking={checking} error={error} retry={retry}/>;
}
