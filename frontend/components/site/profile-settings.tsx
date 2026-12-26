"use client";

import {useEffect, useState, type FormEvent, type ReactNode} from 'react';
import {communityRequest, type ProfileSettingsData} from '@/lib/community';
import {MemberAvatar} from './member-avatar';
import {useMember} from './member-session';

import {animatedUpload,prepareImage} from './upload-image';
import AvatarCrop from './avatar-crop';
import {ProfileFields, readProfile, type ProfileOptions} from './profile-fields';
import {Camera} from 'lucide-react';

export default function ProfileSettings({password}: {password: ReactNode}) {
  const {user, notifySocialChanged, notifyPostsChanged} = useMember();
  const [value, setValue] = useState<ProfileSettingsData | null>(null);
  const [options, setOptions] = useState<ProfileOptions>();
  const [crop, setCrop] = useState<File>();
  const [working, setWorking] = useState<'upload' | 'save' | ''>('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const path = '/api/account/profile';

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([communityRequest<ProfileSettingsData>(path, {signal: controller.signal}),
      communityRequest<ProfileOptions>(path+'-options', {signal: controller.signal})]).then(([result, choices]) => {
      if (!controller.signal.aborted) setOptions(choices);
      if (!controller.signal.aborted) {setValue(result); setError('');}
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [attempt]);

  async function upload(file: File) {
    setCrop(undefined);
    const data = new FormData();
    setWorking('upload');
    setError('');
    setNotice('');
    try {
      data.append('file',await prepareImage(file));
      const image = await communityRequest<{src: string}>('/api/posts/media', {method: 'POST', body: data});
      setNotice("头像已上传，保存设置后生效");
      setValue(current => current && {...current, avatarUrl: image.src});
    } catch (error) {
      setError(error instanceof Error ? error.message : '头像上传失败');
    } finally {setWorking('');}
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!value || working) return;
    const input = readProfile(event.currentTarget, value);
    setWorking('save');
    setNotice('');
    setError('');
    try {
      const saved = await communityRequest<ProfileSettingsData>(path, {method: 'PUT', body: JSON.stringify(input)});
      setValue(saved);
      setNotice('设置已保存');
      notifySocialChanged();
      notifyPostsChanged();
    } catch (error) {
      setError(error instanceof Error ? error.message : '暂时无法保存');
    } finally {setWorking('');}
  }

  return <>
    {crop && <AvatarCrop file={crop} cancel={() => setCrop(undefined)} upload={upload}/>}
    {!value && <p className={error ? 'community-error' : ''} role={error ? 'alert' : 'status'}>
      {error || '正在加载设置…'} {error && <button type="button" className="community-quiet"
        onClick={() => {setError(''); setAttempt(n => n + 1);}}>重试</button>}
    </p>}
    {value && options && <form className="community-form-panel profile-settings-form" onSubmit={save}>
      <fieldset disabled={Boolean(working)}>
        <h3>个人资料</h3>
        <div className="profile-settings-avatar">
          <label className="profile-upload">
            <MemberAvatar author={{nickname: value.nickname || user?.username || '', avatarUrl: value.avatarUrl, official:user?.official}}/>
            <span><Camera size={16}/></span>
            <input type="file" aria-label="更换头像" accept="image/apng,image/png,image/jpeg,image/webp,image/gif" onChange={async event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              try {
                if(await animatedUpload(file))await upload(file);
                else setCrop(file);
              } catch {setError('图片读取失败，请重新选择');}
            }}/>
          </label>
          <div>点击头像更换<small>静态图可裁剪，动图保留动画。保存设置后生效</small></div>
        </div>
        <ProfileFields profile={value} options={options}/>
      </fieldset>
      <fieldset className="profile-settings-privacy">
        <legend>个人主页展示</legend>
        <label><input type="checkbox" checked={value.publicLikes} disabled={Boolean(working)}
          onChange={event => setValue({...value, publicLikes: event.target.checked})}/> 公开喜欢</label>
        <label><input type="checkbox" checked={value.publicBookmarks} disabled={Boolean(working)}
          onChange={event => setValue({...value, publicBookmarks: event.target.checked})}/> 公开收藏</label><small>仅控制主页列表。点赞或收藏时，作者仍会收到带有你头像和昵称的通知。</small>
      </fieldset>

      {error && <p className="community-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button className="community-primary" type="submit" disabled={Boolean(working)}>
        {working === 'save' ? '正在保存…' : working === 'upload' ? '正在上传…' : '保存设置'}
      </button>
    </form>}
    <section className="community-form-panel">{password}</section>
  </>;
}
