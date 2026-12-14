"use client";

import {createContext, useContext, useEffect, useState, type ReactNode} from 'react';
import {communityRequest, type Member, type MemberSession} from '@/lib/community';

type AccountState = {
  user: Member | null;
  backend: boolean;
  checking: boolean;
  error: string;
  retry: () => void;
  setUser: (user: Member | null) => void;
  postsChanged: number;
  notifyPostsChanged: () => void;
  socialChanged: number;
  notifySocialChanged: () => void;
};
const Accounts = createContext<AccountState | null>(null);

export function useMember() {
  const value = useContext(Accounts);
  if (!value) throw Error('Member session unavailable');
  return value;
}

export default function MemberProvider({children}: {children: ReactNode}) {
  const [user, setUser] = useState<Member | null>(null);
  const [backend, setBackend] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const [check, setCheck] = useState(0);
  const [postsChanged, setPostsChanged] = useState(0);
  const [socialChanged, setSocialChanged] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    void communityRequest<MemberSession>('/api/account', {signal: abort.signal}).then(session => {
      setUser(session.user);
      setBackend(session.backend);
      setError('');
    }).catch(error => {
      if (!abort.signal.aborted) setError(error.message || '暂时无法读取登录状态');
    }).finally(() => {
      if (!abort.signal.aborted) setChecking(false);
    });
    return () => abort.abort();
  }, [check]);

  return <Accounts.Provider value={{user, backend, checking, error,
    retry: () => {setChecking(true); setCheck(value => value + 1);},
    setUser: value => {setUser(value); setBackend(false); setError(''); setCheck(count => count + 1);},
    postsChanged, notifyPostsChanged: () => setPostsChanged(value => value + 1),
    socialChanged, notifySocialChanged: () => setSocialChanged(value => value + 1),
  }}>{children}</Accounts.Provider>;
}
