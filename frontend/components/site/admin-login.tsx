"use client";

import Link from 'next/link';
import {useState, type FormEvent} from 'react';
import {Agreement} from './agreement';
import {CommunityError, communityRequest, type MemberSession} from '@/lib/community';

export default function AdminLogin() {
  const [renew, setRenew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await communityRequest<MemberSession>('/api/account/admin-login', {
        method: 'POST',
        body: JSON.stringify({username: data.get('username'), password: data.get('password'), agreementAccepted: data.has('agreementAccepted')}),
      });
      window.location.replace('/admin/');
    } catch (failure) {
      if (failure instanceof CommunityError && failure.status === 428) setRenew(true);
      setError(failure instanceof Error ? failure.message : '暂时无法登录，请重试。');
      setBusy(false);
      const password = form.elements.namedItem('password');
      if (password instanceof HTMLInputElement) password.select();
    }
  }

  return <main className="guide-admin admin-login">
    <section className="guide-admin-card admin-login-card">
      <Link href="/" className="admin-site-name">NeoCraft</Link>
      <h1>后台登录</h1>
      <form method="post" onSubmit={signIn}>
        <label>用户名<input name="username" autoComplete="username" required maxLength={90}/></label>
        <label>密码<input name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
        {renew && <Agreement/>}
        {error && <p className="guide-error" role="alert">{error}</p>}
        <button type="submit" className="guide-primary" disabled={busy}>{busy ? '正在登录…' : '登录'}</button>
      </form>
      <Link href="/" className="admin-back-link">返回网站</Link>
    </section>
  </main>;
}
