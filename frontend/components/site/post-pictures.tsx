"use client";

import {useEffect, useRef, useState, type PointerEvent} from 'react';
import {ImagePlus, Trash2, X} from 'lucide-react';
import type {Picture} from '@/lib/content';

type Props = {
  pictures: Picture[];
  onChange: (pictures: Picture[]) => void;
  upload: (file: File) => Promise<string>;
  busy: boolean;
  onBusy: (value: boolean) => void;
};

export default function PostPictures({pictures, onChange, upload, busy, onBusy}: Props) {
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [drag, setDrag] = useState<{index: number; x: number; y: number; target: string} | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const dragging = useRef(false);
  const start = useRef({x: 0, y: 0});
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function add(files: File[]) {
    if (!files.length || busy) return;
    if (files.length + pictures.length > 12) {setError('最多添加 12 张配图'); return;}
    onBusy(true);
    setError('');
    const next = [...pictures];
    try {
      for (const file of files) next.push({src: await upload(file), alt: ''});
    } catch (error) {
      setError(error instanceof Error ? error.message : '上传失败，请重试');
    } finally {
      onChange(next);
      onBusy(false);
    }
  }

  function remove(index: number) {
    onChange(pictures.filter((_, i) => i !== index));
    dialog.current?.close();
    setError('');
  }

  function move(index: number, target: number) {
    if (target < 0 || target >= pictures.length || index === target) return;
    const next = [...pictures];
    next.splice(target, 0, ...next.splice(index, 1));
    onChange(next);
  }

  function begin(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (!event.isPrimary || event.button !== 0) return;
    dragging.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    const {clientX: x, clientY: y} = event;
    start.current = {x, y};
    timer.current = window.setTimeout(() => {
      dragging.current = true;
      setDrag({index, x, y, target: String(index)});
    }, 320);
  }

  function targetAt(event: PointerEvent) {
    return document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? '';
  }

  function finish(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (!event.isPrimary) return;
    window.clearTimeout(timer.current);
    if (dragging.current && event.type === 'pointerup') {
      const target = targetAt(event);
      if (target === 'trash') remove(index);
      else if (target !== '') move(index, Number(target));
    }
    setDrag(null);
  }

  return <div className="compose-images">
    <div className="compose-strip">
      {pictures.map((picture, index) => <button key={index} type="button" disabled={busy} data-drop={index}
        className="compose-thumb" aria-label={'预览配图 ' + (index + 1)} data-over={drag?.target === String(index)}
        data-dragging={drag?.index === index}
        onContextMenu={event => event.preventDefault()} onPointerDown={event => begin(event, index)}
        onPointerMove={event => {
          if (!event.isPrimary || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const {clientX: x, clientY: y} = event;
          if (!dragging.current) {
            if (Math.hypot(x - start.current.x, y - start.current.y) < 6) return;
            window.clearTimeout(timer.current);
            dragging.current = true;
          }
          setDrag({index, x, y, target: targetAt(event)});
        }}
        onPointerUp={event => finish(event, index)} onPointerCancel={event => finish(event, index)}
        onLostPointerCapture={event => finish(event, index)}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft') move(index, index - 1);
          if (event.key === 'ArrowRight') move(index, index + 1);
        }}
        onClick={event => {
          if (dragging.current && event.detail) return;
          setPreview(index);
          dialog.current?.showModal();
        }}>
        <img src={picture.src} alt={picture.alt} draggable={false} referrerPolicy="no-referrer"/><span>{index + 1}</span>
      </button>)}
      {drag ? <div className="compose-trash" data-drop="trash" data-over={drag.target === 'trash'}>
        <Trash2 size={23}/>{drag.target === 'trash' ? '松开删除' : '拖到此处删除'}
      </div> : pictures.length < 12 && <label className="compose-add" data-drop="trash">
        <ImagePlus size={23}/>{busy ? '上传中…' : '添加配图'}
        <input type="file" accept="image/apng,image/jpeg,image/png,image/gif,image/webp" multiple disabled={busy} onChange={event => {
          void add(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}/>
      </label>}
    </div>
    {drag && <img className="compose-drag" src={pictures[drag.index].src} alt="" referrerPolicy="no-referrer"
      style={{left: drag.x, top: drag.y}}/>}
    {error && <p role="alert" className="community-error">{error}</p>}
    <dialog ref={dialog} aria-label="配图预览" className="compose-preview" onClose={() => setPreview(null)}>
      {preview !== null && pictures[preview] && <>
        <button type="button" aria-label="关闭预览" onClick={() => dialog.current?.close()}><X/></button>
        <img src={pictures[preview].src} alt={pictures[preview].alt} referrerPolicy="no-referrer"/>
        <button type="button" className="community-quiet community-danger" onClick={() => remove(preview)}><Trash2 size={18}/>删除</button>
      </>}
    </dialog>
  </div>;
}
