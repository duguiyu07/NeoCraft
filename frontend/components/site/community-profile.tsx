"use client";

import Image from 'next/image';
import {useRouter, useSearchParams} from 'next/navigation';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import CulturalPassport from './cultural-passport';
import AgentPermissions, {SharedPassport} from './agent-permissions';
import {ShieldCheck, BookOpen, Shield, CircleUserRound, Ellipsis, LayoutGrid, LogOut, Settings, X} from 'lucide-react';
import {communityRequest, type ActivityPage, type PeoplePage, type Profile} from '@/lib/community';
import {useMember} from './member-session';
import {FollowButton, MemberAvatar, MemberLink} from './member-avatar';
import {MyNeo} from './trips';
import CommunityCards from './community-cards';

const tabs = [
  {id: 'published', mine: '我发布的', label: '发布'},
  {id: 'liked', mine: '我喜欢的', label: '喜欢'},
  {id: 'bookmarked', mine: '我收藏的', label: '收藏'},
] as const;
type Tab = typeof tabs[number]['id'];
type List = 'following' | 'followers';

function ProfileCards({path, tab}: {path: string; tab: Tab}) {
  const {postsChanged, socialChanged} = useMember();
  const [page, setPage] = useState<ActivityPage | null>(null);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [reload, setReload] = useState(0);
  const endpoint = path + '/activity/' + tab;
  useEffect(() => {
    const controller = new AbortController();
    void communityRequest<ActivityPage>(endpoint, {signal: controller.signal}).then(result => {
      if (!controller.signal.aborted) {setPage(result); setError('');}
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [endpoint, postsChanged, socialChanged, reload]);

  async function more() {
    if (!page?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const result = await communityRequest<ActivityPage>(endpoint + '?before=' + encodeURIComponent(page.nextCursor));
      setPage(current => {
        if (!current || current.nextCursor !== page.nextCursor) return current;
        const keys = new Set(current.items.map(item => item.type + '/' + item.id));
        return {...result, items: [...current.items, ...result.items.filter(item => !keys.has(item.type + '/' + item.id))]};
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : '暂时无法加载');
    } finally {
      setLoadingMore(false);
    }
  }

  return <>
    {error && <p role="alert" className="community-error">{error} <button className="community-quiet" type="button"
      onClick={() => setReload(value => value + 1)}>重试</button></p>}
    {!page && !error && <p className="community-empty" role="status">正在加载…</p>}
    {page?.items.length === 0 && <p className="community-empty">暂无{tabs.find(entry => entry.id === tab)?.label}内容。</p>}
    {page && <CommunityCards items={page.items}/>}
    {page?.nextCursor && <button className="community-quiet" type="button" disabled={loadingMore}
      onClick={() => void more()}>{loadingMore ? '正在加载…' : '加载更多'}</button>}
  </>;
}

function PeopleList({path, list, close}: {path: string; list: List; close: () => void}) {
  const [page, setPage] = useState<PeoplePage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const {socialChanged} = useMember();
  const endpoint = path + '/' + list;

  useEffect(() => {
    const controller = new AbortController();
    void communityRequest<PeoplePage>(endpoint, {signal: controller.signal}).then(result => {
      if (!controller.signal.aborted) {setPage(result); setError('');}
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [endpoint, socialChanged]);

  async function more() {
    if (!page?.nextCursor || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await communityRequest<PeoplePage>(endpoint + '?after=' + encodeURIComponent(page.nextCursor));
      setPage(current => current && current.nextCursor === page.nextCursor
        ? {...result, items: [...current.items, ...result.items]} : current);
    } catch (error) {
      setError(error instanceof Error ? error.message : '暂时无法加载');
    } finally {setBusy(false);}
  }

  return <section className="community-people" aria-label={list === 'following' ? '关注列表' : '粉丝列表'}>
    <header><h2>{list === 'following' ? '关注' : '粉丝'}</h2>
      <button type="button" className="community-quiet" aria-label="关闭用户列表" onClick={close}><X size={17}/></button>
    </header>
    {error && <p className="community-error" role="alert">{error}</p>}
    {!error && !page && <p role="status">正在加载…</p>}
    {page?.items.length === 0 && <p>暂无用户。</p>}
    {page && <ul>{page.items.map(author => <li key={author.id}><MemberLink author={author}/></li>)}</ul>}
    {page?.nextCursor && <button className="community-quiet" type="button" disabled={busy}
      onClick={() => void more()}>加载更多</button>}
  </section>;
}

function MobileProfileActions({children}: {children: ReactNode}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const details = menu.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);

  function close() {
    if (menu.current) menu.current.open = false;
    trigger.current?.focus();
  }

  return <details ref={menu} className="profile-mobile-actions" onKeyDown={event => {
    if (event.key === 'Escape' && event.currentTarget.open) {
      event.preventDefault();
      close();
    }
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }}>
    <summary ref={trigger} aria-label="更多操作"><Ellipsis size={23} aria-hidden="true"/></summary>
    <div className="community-profile-nav profile-mobile-menu" onClick={event => {
      if (event.target instanceof Element && event.target.closest('button:not(:disabled)')) close();
    }}>{children}</div>
  </details>;
}

type OwnerTools = {
  posts: ReactNode;
  settings: ReactNode;
  logout: () => void;
  loggingOut: boolean;
  notice: string;
};

export default function CommunityProfile({id, tools}: {id: string; tools?: OwnerTools}) {
  const {user, socialChanged, backend} = useMember();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const view = useSearchParams().get('view') ?? 'profile';
  const router = useRouter();
  function setView(next: 'profile' | 'posts' | 'settings' | 'neo' | 'passport' | 'permissions') {
    router.push(next === 'profile' ? '/mine/' : '/mine/?view=' + next);
  }
  const [tab, setTab] = useState<Tab>('published');
  const [people, setPeople] = useState<List | null>(null);
  const path = '/api/profiles/' + id;
  const mine = user?.id === id && Boolean(tools);

  useEffect(() => {
    const controller = new AbortController();
    void communityRequest<Profile>(path, {signal: controller.signal}).then(result => {
      if (!controller.signal.aborted) {setProfile(result); setError('');}
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [path, user?.id, socialChanged, retry]);

  if (!profile) return <main className="community-page">
    {error ? <div className="community-empty" role="alert">{error} <button type="button" className="community-quiet"
      onClick={() => setRetry(value => value + 1)}>重试</button></div> : <p className="community-empty" role="status">正在加载主页…</p>}
  </main>;

  const owner = mine && tools ? tools : null;
  const author = profile.author;
  const actions = owner && <>
    <button type="button" aria-pressed={view === 'settings'} onClick={() => setView('settings')}><Settings size={18}/> 设置</button>
    <button type="button" disabled={owner.loggingOut} onClick={owner.logout}><LogOut size={18}/> 退出登录</button>
  </>;
  const shownTabs = tabs.filter(candidate => mine || candidate.id === 'published'
    || (candidate.id === 'liked' ? profile.publicLikes : profile.publicBookmarks));
  const shownTab = shownTabs.some(candidate => candidate.id === tab) ? tab : 'published';

  return <main className="community-page community-profile-page">
    <aside className="community-profile-sidebar">
      <div className="community-profile-identity">
        <MemberAvatar author={author} className="community-profile-avatar"/>
        <h1>{author.nickname}</h1><small className="profile-uid">UID {author.id}</small>
        {owner && <MobileProfileActions>{actions}</MobileProfileActions>}
        <div className="community-profile-counts">
          <button type="button" aria-expanded={people === 'following'} onClick={() => setPeople(people === 'following' ? null : 'following')}>
            <strong>{profile.followingCount}</strong> 关注
          </button>
          <button type="button" aria-expanded={people === 'followers'} onClick={() => setPeople(people === 'followers' ? null : 'followers')}>
            <strong>{profile.followerCount}</strong> 粉丝
          </button>
        </div>
        {profile.bio && <p className="community-profile-bio">{profile.bio}</p>}
        {!mine && <FollowButton author={author} profile={profile} onChange={setProfile}/>}
      </div>
      {owner && <>
        <nav className="community-profile-nav" aria-label="个人中心">
          <button type="button" aria-pressed={view === 'profile'} onClick={() => setView('profile')}><CircleUserRound size={18}/> 个人主页</button>
          <button type="button" aria-pressed={view === 'posts'} onClick={() => setView('posts')}><LayoutGrid size={18}/> 贴文管理</button>
          <button type="button" aria-pressed={view==='neo'} onClick={()=>setView('neo')}><Image src="/neo.webp" alt="" width="23" height="23"/> 我的 Neo</button>
          <button type="button" aria-pressed={view === 'passport'} onClick={() => setView('passport')}><BookOpen size={18}/> 文化护照</button>
          <button type="button" aria-pressed={view === 'permissions'} onClick={() => setView('permissions')}><ShieldCheck size={18}/> 智能体授权</button>
          {backend && <a href="/admin/"><Shield size={18}/>管理后台</a>}
        </nav>
        <div className="community-profile-nav community-profile-nav-bottom">{actions}</div>
        {owner.notice && <p className="community-error community-profile-notice" role="alert">{owner.notice}</p>}
      </>}
      {people && <PeopleList key={people} path={path} list={people} close={() => setPeople(null)}/>}
    </aside>
    <section className="community-profile-content" aria-label="主页内容">
      {error && <p className="community-error" role="alert">{error}</p>}
      {!owner && user && user.id !== id && <SharedPassport key={user.id + '-' + id} owner={id}/>}
      {owner && view === 'permissions' ? <AgentPermissions key={id} member={id}/> : owner && view === 'passport' ? <CulturalPassport key={id} member={id} author={author}/> : owner && view === 'neo' ? <MyNeo key={id}/> : owner && view === 'posts' ? owner.posts : owner && view === 'settings' ? owner.settings : <>
        <div className="community-segmented community-profile-tabs" aria-label="主页内容筛选">
          {shownTabs.map(entry => <button type="button" key={entry.id} aria-pressed={shownTab === entry.id}
            onClick={() => setTab(entry.id)}>{mine ? entry.mine : entry.label}</button>)}
        </div>
        <ProfileCards key={shownTab} path={path} tab={shownTab}/>
      </>}
    </section>
  </main>;
}
