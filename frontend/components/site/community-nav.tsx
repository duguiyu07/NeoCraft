"use client";

import Image from 'next/image';
import Link from 'next/link';
import {useEffect, useState} from 'react';
import {Bell, Moon, Sun, House, LogOut, Sparkles, Plus, Search, UserRound} from 'lucide-react';
import {communityRequest, type Member, type Profile} from '@/lib/community';
import {useMember} from './member-session';
import {MemberAvatar} from './member-avatar';
import {useUnread} from './use-unread';
import logo from './neocraft-logo.png';

export type ThemeMode = 'auto' | 'day' | 'night';
const primaryLinks = [
  {path: '/', label: '首页'},
  {path: '/discover/', label: '发现'},
  {path: '/game/', label: '游历'},
];

const mobileLinks = [
  {...primaryLinks[0], icon: House},
  {path: '/guide/', label: 'Neo', icon: Sparkles},
  {path: '/publish/', label: '投稿', icon: Plus, iconOnly: true},
  {path: '/messages/', label: '消息', icon: Bell},
  {path: '/mine/', label: '我的', icon: UserRound},
];

function AvatarMenu({user}: {user: Member}) {
  const {socialChanged, setUser} = useMember();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void communityRequest<Profile>('/api/profiles/' + user.id, {signal: request.signal})
      .then(setProfile).catch(() => { /* The username still links to the account. */ });
    return () => request.abort();
  }, [user, socialChanged]);

  async function logout() {
    try {
      await communityRequest('/api/account/logout', {method: 'POST'});
      setUser(null);
    } catch { setError('退出失败，请重试'); }
  }

  return <div className="account-menu" onKeyDown={event => {
    if (event.key === 'Escape') (event.target as HTMLElement).blur();
  }}>
    <Link href="/mine/" aria-label="我的" className="account-avatar">
      <MemberAvatar author={profile?.author ?? {nickname: user.username, avatarUrl: null, official:user?.official}}/>
    </Link>
    <div className="account-popover" onClick={() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }}>
      <strong>{profile?.author.nickname ?? user.username}</strong>
      {profile && <div className="account-counts"><span>关注 {profile.followingCount}</span><span>粉丝 {profile.followerCount}</span></div>}
      <Link href="/mine/">个人中心</Link>
      <Link href="/mine/?view=posts">帖子管理</Link>
      <Link href="/mine/?view=settings">主题设置</Link>
      <button type="button" onClick={logout}><LogOut size={16}/>退出登录</button>
      {error && <p role="alert">{error}</p>}
    </div>
  </div>;
}

export default function CommunityNav({pathname, blocked, themeToggle}: {
  pathname: string; blocked: boolean; themeToggle?: {night: boolean; changeTheme: (mode: ThemeMode) => void}
}) {
  const {user} = useMember();
  const counts=useUnread(user?.id);
  const total=counts.likes+counts.comments+counts.followers;
  const badge=total>0 ? <b className="unread-badge">{total>99?'99+':total}</b> : null;
  return <>
    <header className="community-topbar" data-mobile-header={primaryLinks.some(({path})=>path===pathname)} inert={blocked}>
      <Link className="community-brand" href="/" aria-label="新造物 / NeoCraft 首页">
        <Image className="community-brand-logo" src={logo} alt="" loading="eager"/>
      </Link>
      <nav className="community-primary-nav" aria-label="主导航">
        {primaryLinks.map(({path, label}) => <Link key={path} href={path} prefetch={path === '/game/' ? false : null}
          aria-current={pathname === path ? 'page' : undefined}>{label}</Link>)}
      </nav>
      {themeToggle && <button type="button" className="nav-tool home-theme"
        aria-label={themeToggle.night ? '切换浅色模式' : '切换深色模式'}
        onClick={() => themeToggle.changeTheme(themeToggle.night ? 'day' : 'night')}>
        {themeToggle.night ? <Sun size={19}/> : <Moon size={19}/>}
      </button>}
      <div className="community-topbar-actions">
        {user ? <AvatarMenu key={user.id} user={user}/> :
          <Link className="account-avatar" aria-label="我的" href="/mine/"><UserRound size={21}/></Link>}
        <Link className="nav-tool" href="/messages/" aria-label="消息"><Bell size={20}/>{badge}</Link>
        <Link className="nav-tool" href="/discover/?search=1" aria-label="搜索"><Search size={21}/></Link>
        <Link className="community-primary" href="/publish/" aria-label="发帖" title="发帖"><Plus size={20}/></Link>
      </div>
    </header>
    <nav className="community-bottom-nav" aria-label="手机底部导航" inert={blocked}>
      {mobileLinks.map(({path, label, icon: Icon, iconOnly}) => <Link key={path} href={path}
        className={iconOnly ? 'mobile-publish' : undefined} aria-label={iconOnly ? label : undefined}
        aria-current={pathname === path ? 'page' : undefined}>
        <span><Icon size={iconOnly ? 25 : 21} aria-hidden="true"/>{label==='消息'&&badge}</span>
        {!iconOnly && label}
      </Link>)}
    </nav>
  </>;
}
