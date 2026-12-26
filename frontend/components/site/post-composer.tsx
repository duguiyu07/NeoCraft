"use client";

import {prepareImage} from './upload-image';
import Link from 'next/link';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {MapPin} from 'lucide-react';
import {useLayoutSession} from './layout-session';
import {articleHref, type Picture} from '@/lib/content';
import {clientId, CommunityError, communityRequest, type Place, type Post} from '@/lib/community';
import {useMember} from './member-session';
import {AccountLoading, SignIn} from './account-gate';
import PostLocation from './post-location';
import PostPictures from './post-pictures';

export default function PostComposer({editId}: {editId?: string}) {
  const {user, checking, error: sessionError, retry, notifyPostsChanged} = useMember();
  const router = useRouter();
  const desktop = useLayoutSession();
  const [picking, setPicking] = useState(false);
  const [title, setTitle] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [place, setPlace] = useState<Place | null>(null);
  const [original, setOriginal] = useState<Post | null>(null);
  const [loadedOwner, setLoadedOwner] = useState('');
  const [loadError, setLoadError] = useState('');
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const requestId = useRef('');
  const owner = user?.id;

  useEffect(() => {
    if (!editId || !owner || original?.id === editId && loadedOwner === owner) return;
    const controller = new AbortController();
    void communityRequest<Post>('/api/posts/mine/' + editId, {signal: controller.signal}).then(post => {
      if (controller.signal.aborted) return;
      setOriginal(post);
      setLoadedOwner(owner);
      setTitle(post.title);
      setMarkdown(post.markdown ?? '');
      setPictures(post.images ?? []);
      setPlace(post.location);
      setLoadError('');
    }).catch(error => {if (!controller.signal.aborted) setLoadError(error.message);});
    return () => controller.abort();
  }, [editId, owner, loadedOwner, original?.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || uploading) return;
    setFailure('');
    setSaving(true);
    if (!requestId.current) requestId.current = clientId();
    try {
      const saved = await communityRequest<Post>(editId ? '/api/posts/' + editId : '/api/posts', {
        method: editId ? 'PUT' : 'POST',
        body: JSON.stringify({requestId: requestId.current, title, markdown, location: place, revision: original?.revision,
          images: pictures.map((image, index) => image.alt ? image : {...image, alt: title.trim() + ' · 配图 ' + (index + 1)})}),
      });
      notifyPostsChanged();
      router.replace(articleHref({kind: 'post', id: saved.id}));
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '提交失败，请重试');
      if (error instanceof CommunityError && error.status === 401) retry();
      setSaving(false);
    }
  }

  async function upload(file: File) {
    const form = new FormData();
    form.append('file', await prepareImage(file));
    const {src} = await communityRequest<{src: string}>('/api/posts/media', {method: 'POST', body: form});
    return src;
  }

  return <main className="community-page community-composer">
    <h1>{editId ? '编辑贴文' : '发布贴文'}</h1>
    {checking || sessionError ? <AccountLoading checking={checking} error={sessionError} retry={retry}/>
      : !user ? <SignIn/>
      : !user.canPost ? <p className="community-empty" role="status">当前用户组不允许发帖。</p>
      : editId && (!original || loadedOwner !== user.id || original.withdrawnAt) ? <div className="community-empty" role="status">
        <p>{loadedOwner === user.id && original?.withdrawnAt ? '这篇贴文已撤回。' : loadError || '正在读取贴文…'}</p>
        {(loadError || loadedOwner === user.id && original?.withdrawnAt) && <Link href="/mine/" className="community-quiet">返回我的贴文</Link>}
      </div> : <form onSubmit={submit} className="compose-grid">
        <section className="community-form-panel compose-content" hidden={picking && !desktop}>
          <PostPictures pictures={pictures} onChange={setPictures} upload={upload} busy={uploading} onBusy={setUploading}/>
          <input name="title" aria-label="标题" placeholder="添加标题" required maxLength={120} value={title}
            onChange={event => setTitle(event.target.value)}/>
          <textarea name="markdown" aria-label="正文" rows={10} required maxLength={60_000} placeholder="支持 Markdown 格式"
            value={markdown} onChange={event => setMarkdown(event.target.value)}/>
        </section>
        <aside className="community-form-panel compose-place">
          {desktop || picking ? <PostLocation place={place} setPlace={setPlace}/> :
            <button type="button" className="community-quiet" onClick={() => setPicking(true)}>
              <MapPin size={17}/>标记地点{place && ' · ' + place.name}
            </button>}
          <p className="community-hint">设置地点后，大家能在地球上看到这篇帖子</p>
          {!desktop && picking && <button type="button" className="community-primary" disabled={Boolean(place && !place.name.trim())}
            onClick={() => setPicking(false)}>完成</button>}
        </aside>
        {failure && <p className="community-error" role="alert">{failure}</p>}
        <div className="community-form-actions" hidden={picking && !desktop}><Link href={editId ? '/mine/' : '/'} className="community-quiet">取消</Link>
          <button className="community-primary" type="submit" disabled={saving || uploading}>
            {saving ? '正在提交…' : editId ? '保存修改' : '发布'}
          </button>
        </div>
      </form>}
  </main>;
}
