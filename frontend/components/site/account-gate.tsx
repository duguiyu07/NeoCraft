'use client';

import {useState, type FormEvent, type ReactNode} from 'react';
import {CommunityError, communityRequest, type MemberSession} from '@/lib/community';
import VisitorPrivacy from './visitor-privacy';
import {Agreement} from './agreement';
import {useMember} from './member-session';

export function AccountGate({children, allowGuest = false}: {children: ReactNode; allowGuest?: boolean}) {
  const {user, checking, error, retry} = useMember();
  if (user || (allowGuest && !checking)) return <VisitorPrivacy key={user?.id ?? "guest"}>{children}</VisitorPrivacy>;
  return <main className="community-page account-entry">
    <div><h1>NeoCraft</h1>
      {checking || error ? <AccountLoading checking={checking} error={error} retry={retry}/> : <SignIn/>}
    </div>
  </main>;
}

export function SignIn() {
  const [renew, setRenew] = useState(false);
  const [register, setRegister] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working) return;
    const form = new FormData(event.currentTarget);
    if (register && form.get('confirmPassword') !== form.get('password')) {
      setError('两次输入的密码不一致');
      return;
    }
    setWorking(true);
    setError('');
    try {
      await communityRequest<MemberSession>('/api/account/' + (register ? 'register' : 'login'), {
        method: 'POST', body: JSON.stringify({username: form.get('username'), password: form.get('password'),
          confirmPassword: form.get('confirmPassword'), agreementAccepted: form.has('agreementAccepted')}),
      });
      window.location.reload();
    } catch (error) {
      if (error instanceof CommunityError && error.status === 428) setRenew(true);
      setError(error instanceof Error ? error.message : '账号操作失败');
    } finally {
      setWorking(false);
    }
  }

  return <div className="community-form-panel community-sign-in">
    <div className="community-segmented" aria-label="账号操作">
      <button type="button" aria-pressed={!register} disabled={working} onClick={() => {setRegister(false); setError('');}}>登录</button>
      <button type="button" aria-pressed={register} disabled={working} onClick={() => {setRegister(true); setError('');}}>注册</button>
    </div>
    <form onSubmit={submit}>
      <label>用户名<input name="username" required minLength={register ? 3 : undefined} maxLength={30} autoComplete="username"/></label>
      <label>密码<input name="password" type="password" required maxLength={128} minLength={register ? 8 : undefined}
        autoComplete={register ? 'new-password' : 'current-password'}/></label>
      {register && <label>确认密码<input type="password" name="confirmPassword" autoComplete="new-password" required minLength={8} maxLength={128}/></label>}
      {register && <p className="community-hint">使用 3–30 个字母、汉字、数字、下划线或短横线。密码至少 8 个字符。</p>}
      {(register || renew) && <Agreement/>}
      {error && <p className="community-error" role="alert">{error}</p>}
      <button type="submit" className="community-primary" disabled={working}>{working ? '正在提交…' : register ? '创建账号' : '登录'}</button>
    </form>
  </div>;
}

export function AccountLoading({checking, error, retry}: {checking: boolean; error: string; retry: () => void}) {
  return <div className="community-empty" role="status">
    <p>{checking ? '正在检查登录状态…' : error}</p>
    {!checking && <button type="button" className="community-quiet" onClick={retry}>重试</button>}
  </div>;
}

