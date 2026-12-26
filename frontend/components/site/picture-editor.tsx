"use client";

import {useId, useState} from 'react';
import {ArrowDown, ArrowUp, Link2, Trash2, Upload} from 'lucide-react';
import type {Picture} from '@/lib/content';

export default function PictureEditor({pictures, onChange, upload, library, onBusy, previewAddress, limit = 12, altLimit = 300}: {
  pictures: Picture[]; onChange: (pictures: Picture[]) => void;
  upload: (file: File) => Promise<string | undefined>; library?: string[];
  onBusy?: (busy: boolean) => void; previewAddress?: (src: string) => string; limit?: number; altLimit?: number;
}) {
  const listId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function update(index: number, patch: Partial<Picture>) {
    onChange(pictures.map((picture, i) => i === index ? {...picture, ...patch} : picture));
  }

  function move(index: number, offset: number) {
    const next = [...pictures];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  async function attach(file: File) {
    setBusy(true);
    onBusy?.(true);
    setError('');
    try {
      const src = await upload(file);
      if (src) onChange([...pictures, {src, alt: ''}]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '配图上传失败，请重试');
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  }

  return <fieldset className="post-pictures" disabled={busy}>
    <legend>总配图</legend>
    {library && <datalist id={listId}>{library.map(src => <option key={src} value={src}/>)}</datalist>}
    {pictures.map(({src, alt}, index) => <div className="post-picture" key={index}>
      {isPictureAddress(src) && <img key={src} src={previewAddress?.(src) ?? src} alt={alt}
        loading="lazy" referrerPolicy="no-referrer"/>}
      <div className="post-picture-fields">
        <label>图片地址<input required list={library ? listId : undefined} value={src} maxLength={2000}
          onChange={event => update(index, {src: event.target.value.trim()})}/></label>
        <label>替代文本<input value={alt} maxLength={altLimit}
          onChange={event => update(index, {alt: event.target.value})}/></label>
      </div>
      <div className="post-picture-actions" aria-label={'第 ' + (index + 1) + ' 张配图'}>
        <button type="button" aria-label="上移配图" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16}/></button>
        <button type="button" aria-label="下移配图" disabled={index === pictures.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16}/></button>
        <button type="button" aria-label="移除配图" onClick={() => onChange(pictures.filter((_, i) => i !== index))}><Trash2 size={16}/></button>
      </div>
    </div>)}
    <div className="post-picture-actions">
      <label className="admin-file-button"><Upload size={16}/>{busy ? '正在上传…' : '上传图片'}
        <input type="file" accept="image/apng,image/jpeg,image/png,image/gif,image/webp" disabled={pictures.length >= limit}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void attach(file);
          }}/></label>
      <button type="button" disabled={pictures.length >= limit}
        onClick={() => onChange([...pictures, {src: '', alt: ''}])}><Link2 size={16}/>添加图片网址</button>
    </div>
    {error && <p className="community-error" role="alert">{error}</p>}
  </fieldset>;
}

function isPictureAddress(src: string) {
  if (src.startsWith('/api/media/')) return true;
  try {
    const url = new URL(src);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}
