"use client";

import {useEffect, useRef, useState} from 'react';
import {Dialog, DialogContent, DialogTitle} from '@/components/ui/dialog';

export default function AvatarCrop({file, cancel, upload}: {file: File; cancel: () => void; upload: (file: File) => void}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({x: .5, y: .5});
  const start = useRef<{x:number; y:number; left:number; top:number} | null>(null);

  useEffect(() => {
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImage(img);
    img.onerror = () => setError('图片无法读取，请重新选择。');
    img.src = src;
    return () => {img.onload = img.onerror = null; URL.revokeObjectURL(src);};
  }, [file]);

  const side = image ? Math.min(image.naturalWidth, image.naturalHeight) / zoom : 0;
  const dx = (image?.naturalWidth ?? 0) - side;
  const dy = (image?.naturalHeight ?? 0) - side;
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !image) return;
    ctx.clearRect(0, 0, 512, 512);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, dx * position.x, dy * position.y, side, side, 0, 0, 512, 512);
  }, [image, position, dx, dy, side]);

  function confirm() {
    canvas.current?.toBlob(blob => {
      if (blob) upload(new File([blob], 'avatar.png', {type: 'image/png'}));
      else setError('裁剪失败，请换一张图片。');
    }, 'image/png');
  }
  const clamp = (n:number) => Math.max(0, Math.min(n, 1));
  return <Dialog open onOpenChange={open => {if (!open) cancel();}}>
    <DialogContent className="avatar-crop" aria-describedby="crop-help">
      <DialogTitle>裁剪头像</DialogTitle>
      <p id="crop-help">拖动图片或使用方向键调整位置</p>
      {error && <p className="community-error" role="alert">{error}</p>}
      <canvas ref={canvas} width={512} height={512} tabIndex={0} aria-label="头像预览"
        onKeyDown={e => {
          if (!e.key.startsWith('Arrow')) return;
          e.preventDefault();
          setPosition({x: clamp(position.x + (e.key==='ArrowLeft' ? .04 : e.key==='ArrowRight' ? -.04 : 0)),
            y: clamp(position.y + (e.key==='ArrowUp' ? .04 : e.key==='ArrowDown' ? -.04 : 0))});
        }}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = {x:e.clientX, y:e.clientY, left:position.x, top:position.y};
        }}
        onLostPointerCapture={() => {start.current = null;}}
        onPointerMove={e => {
          const origin = start.current;
          if (!origin || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const ratio = side / e.currentTarget.getBoundingClientRect().width;
          setPosition({x: dx ? clamp(origin.left - (e.clientX-origin.x)*ratio/dx) : .5,
            y: dy ? clamp(origin.top - (e.clientY-origin.y)*ratio/dy) : .5});
        }}/>
      <label>缩放<input type="range" min="1" max="4" step=".01" value={zoom} onChange={e => setZoom(+e.target.value)}/></label>
      <div><button type="button" className="community-quiet" onClick={cancel}>取消</button>
        <button type="button" className="community-primary" disabled={!image} onClick={confirm}>确认裁剪</button></div>
    </DialogContent>
  </Dialog>;
}
