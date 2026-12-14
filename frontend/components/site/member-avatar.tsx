"use client";

import {Zap} from 'lucide-react';
import Link from 'next/link';
import {useEffect, useState} from 'react';
import {communityRequest, profilePath, type Author, type Profile} from '@/lib/community';
import {useMember} from './member-session';

export function MemberAvatar({author, className = ''}: {
  author: Pick<Author, 'nickname' | 'avatarUrl' | 'official'>; className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = author.avatarUrl;
  return <span className={'member-avatar ' + className} aria-hidden="true">
    {src && src !== failed
      ? <img src={src} alt="" onError={() => setFailed(src)}/>
      : Array.from(author.nickname.trim())[0]?.toUpperCase() ?? '•'}
    {author.official && <i className="official-badge" title="官方"><Zap size="72%" fill="currentColor" strokeWidth={2.6}/></i>}
  </span>;
}

export function MemberLink({author}: {author: Author}) {
  return <Link className="member-link" href={profilePath(author.id)}>
    <MemberAvatar author={author}/>
    <span>{author.nickname}</span>
  </Link>;
}

export function FollowButton({author, profile, onChange}: {
  author: Author; profile?: Profile; onChange?: (profile: Profile) => void;
}) {
  const {user, checking, socialChanged, notifySocialChanged} = useMember();
  const [remote, setRemote] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endpoint = '/api/profiles/' + author.id;
  const current = profile ?? remote;

  useEffect(() => {
    if (profile || !user || user.id === author.id) return;
    const controller = new AbortController();
    void communityRequest<Profile>(endpoint, {signal: controller.signal}).then(result => {
      if (!controller.signal.aborted) {setRemote(result); setError('');}
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [author.id, endpoint, profile, socialChanged, user]);

  if (checking || user?.id === author.id) return null;
  if (current && !current.canBeFollowed && !current.following) return null;
  if (!user) return <Link className="community-quiet member-follow" href="/mine/">关注</Link>;

  async function toggle() {
    if (!current || busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await communityRequest<Profile>(endpoint + '/follow', {
        method: 'PUT', body: JSON.stringify({following: !current.following}),
      });
      setRemote(updated);
      onChange?.(updated);
      notifySocialChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '关注操作失败');
    } finally {
      setBusy(false);
    }
  }

  return <span className="member-follow-control">
    <button type="button" className="community-quiet member-follow" disabled={!current || busy}
      aria-pressed={current?.following ?? false} onClick={() => void toggle()}>
      {current?.following ? current.followsViewer ? '互相关注' : '已关注' : '关注'}
    </button>
    {error && <small role="alert">{error}</small>}
  </span>;
}
