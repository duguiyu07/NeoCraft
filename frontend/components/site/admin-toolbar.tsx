"use client";

import Link from 'next/link';
import {createContext, useContext, useEffect, useState, type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {adminData, type AdminPermissions} from '@/lib/admin-client';
import {FileText, Users, ShieldCheck, ChartColumn, MessagesSquare, Bot, Menu, ArrowUpRight} from 'lucide-react';
import {LogOut} from 'lucide-react';
import {communityRequest} from '@/lib/community';

const Access = createContext<AdminPermissions | null>(null);

export function useAccess() {
  const access = useContext(Access);
  if (!access) throw new Error('管理权限尚未加载');
  return access;
}

export function sections(p: AdminPermissions) {
  return [
    {section: '发布', title: '贴文管理', path: 'content', icon: FileText, show: p.canModerate || p.canEdit || p.canPublish},
    {section: '账号与权限', title: '用户管理', path: 'members', icon: Users, show: p.canManageUsers},
    {section: '账号与权限', title: '用户组权限', path: 'groups', icon: ShieldCheck, show: p.canManageGroups},
    {section: '运营', title: '访问统计', path: 'operations', icon: ChartColumn, show: p.canReadStats},
    {section: '运营', title: '脱敏会话', path: 'chats', icon: MessagesSquare, show: p.canReadChats},
    {section: '运营', title: 'Agent 设置', path: 'agent', icon: Bot, show: p.canManageAgent},
  ].filter(item => item.show);
}

export default function AdminToolbar({children}: {children: ReactNode}) {
  const [access, setAccess] = useState<AdminPermissions | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const items = access ? sections(access) : [];
  const path = usePathname().split('/')[2] || items[0]?.path;
  useEffect(() => {
    const request = new AbortController();
    void adminData<AdminPermissions>('session', {signal: request.signal}).then(setAccess, error => {
      if (!request.signal.aborted) setError(error.message);
    });
    return () => request.abort();
  }, []);

  const [busy, setBusy] = useState(false);

  // A browser history snapshot can contain data from before the session ended.
  useEffect(() => {
    const refresh = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', refresh);
    return () => window.removeEventListener('pageshow', refresh);
  }, []);

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await communityRequest('/api/account/logout', {method: 'POST'});
      window.location.replace('/admin/login/');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '暂时无法退出，请重试。');
      setBusy(false);
    }
  }

  return <div className="admin-workspace">
    <aside className="manage-sidebar">
      <div className="manage-brand"><button aria-label="管理菜单" aria-expanded={open} onClick={() => setOpen(!open)}><Menu size={20}/></button>
        <strong>NeoCraft</strong> 管理后台</div>
      <nav aria-label="后台管理" data-open={open}>
        {items.map(({path: slug, icon: Icon, title, section}, i) => <div key={slug}>
          {items[i-1]?.section !== section && <h2>{section}</h2>}
          <Link href={'/admin/' + slug + '/'} prefetch={false} onClick={() => setOpen(false)}
            aria-current={slug === path ? 'page' : undefined}><Icon size={16}/>{title}</Link>
        </div>)}
      </nav>
      <footer><Link href="/"><ArrowUpRight size={16}/>返回网站</Link>
        <button type="button" onClick={logout} disabled={busy}><LogOut size={16}/>{busy ? '正在退出…' : '退出登录'}</button></footer>
    </aside>
    <div className="manage-work">
      {error && <p className="guide-error" role="alert">{error}</p>}
      {access ? <Access.Provider value={access}>{children}</Access.Provider>
        : !error && <p role="status">正在载入权限…</p>}
    </div>
  </div>;
}
