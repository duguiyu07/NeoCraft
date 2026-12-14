"use client";

import {useCallback, useLayoutEffect, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, Download, ExternalLink, ImageOff, Maximize, RotateCw, X, ZoomIn, ZoomOut} from 'lucide-react';
import {DialogClose, DialogContent, DialogTitle} from '@/components/ui/dialog';
import type {Image} from '@/lib/content';

type ViewerProps = {image: Image; src: string; index: number; count: number; turn: (offset: number) => void; close: () => void};
type Size = {width: number; height: number};
type Point = {x: number; y: number};
const centered: Point = {x: 0, y: 0};
const constrain = (value: number, limit: number) => Math.max(-limit, Math.min(value, limit));

export default function ReadingLightbox(props: ViewerProps) {
  return <DialogContent className="reading-lightbox" overlayClassName="reading-lightbox-backdrop"
    showCloseButton={false} aria-describedby={undefined}>
    <DialogTitle className="sr-only">图片查看器</DialogTitle>
    <LightboxView {...props}/>
  </DialogContent>;
}

function LightboxView({image, src, index, count, turn, close}: ViewerProps) {
  const stage = useRef<HTMLDivElement>(null);
  const pointer = useRef<{id: number; start: Point; pan: Point; backdrop: boolean} | null>(null);
  const [viewport, setViewport] = useState<Size>({width: 0, height: 0});
  const [natural, setNatural] = useState<(Size & {src: string})>();
  const [failed, setFailed] = useState('');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState(centered);
  const measure = useCallback((element: HTMLImageElement | null) => {
    if (element?.naturalWidth && element.naturalHeight) {
      setNatural(previous => previous?.src === src && previous.width === element.naturalWidth && previous.height === element.naturalHeight
        ? previous : {src, width: element.naturalWidth, height: element.naturalHeight});
    }
  }, [src]);

  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const {width, height} = entry.contentRect;
      setViewport(previous => previous.width === width && previous.height === height ? previous : {width, height});
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const width = natural?.src === src ? natural.width : image.width ?? 0;
  const height = natural?.src === src ? natural.height : image.height ?? 0;
  const quarterTurn = rotation % 2 !== 0;
  const rotatedWidth = quarterTurn ? height : width;
  const rotatedHeight = quarterTurn ? width : height;
  const measurable = !!(width && height && viewport.width && viewport.height);
  const fit = measurable ? Math.min(1, viewport.width / rotatedWidth, viewport.height / rotatedHeight) : 1;
  const scale = fit * zoom;
  const extraX = Math.max(0, (rotatedWidth * scale - viewport.width) / 2);
  const extraY = Math.max(0, (rotatedHeight * scale - viewport.height) / 2);
  const x = constrain(pan.x, extraX), y = constrain(pan.y, extraY);
  const canPan = measurable && (extraX > 1 || extraY > 1);
  const visible = Boolean(src && src !== failed);
  const local = src.startsWith('/');

  function resetFit() {setZoom(1); setPan(centered);}
  function navigate(offset: number) {
    if (count < 2) return;
    resetFit();
    setRotation(0);
    turn(offset);
  }
  function nudgeZoom(factor: number) {
    setZoom(previous => Math.max(.5, Math.min(5, previous * factor)));
    setPan({x, y});
  }

  return <div className="reading-lightbox-layout" onKeyDown={event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'ArrowLeft': navigate(-1); break;
      case 'ArrowRight': navigate(1); break;
      case '+': case '=': nudgeZoom(1.25); break;
      case '-': nudgeZoom(.8); break;
      case '0': resetFit(); break;
      default: return;
    }
    event.preventDefault();
  }}>
    <DialogClose asChild>
      <button type="button" className="reading-lightbox-close" aria-label="关闭图片查看器"><X size={22}/></button>
    </DialogClose>
    <div ref={stage} className="reading-lightbox-stage" data-pannable={canPan}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        const backdrop = event.target === event.currentTarget;
        pointer.current = {id: event.pointerId, start: {x:event.clientX, y:event.clientY}, pan: {x, y}, backdrop};
        if (!backdrop) event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const start = pointer.current;
        if (!start || start.id !== event.pointerId || start.backdrop || !canPan) return;
        setPan({x: constrain(start.pan.x + event.clientX - start.start.x, extraX),
          y: constrain(start.pan.y + event.clientY - start.start.y, extraY)});
      }}
      onPointerCancel={() => {pointer.current = null;}}
      onPointerUp={event => {
        const start = pointer.current;
        pointer.current = null;
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.start.x, dy = event.clientY - start.start.y;
        if (start.backdrop && Math.hypot(dx, dy) < 6) close();
        else if (!canPan && event.pointerType === 'touch' && Math.abs(dx) > Math.max(48, Math.abs(dy))) navigate(dx < 0 ? 1 : -1);
      }}>
      {visible ? <img key={src} ref={measure} src={src} alt={image.alt} draggable={false} referrerPolicy="no-referrer"
        onLoad={event => measure(event.currentTarget)} onError={() => setFailed(src)}
        style={{width: measurable ? width * scale : undefined, height: measurable ? height * scale : undefined,
          transform: 'translate(' + x + 'px,' + y + 'px) rotate(' + rotation * 90 + 'deg)'}}/>
        : <span className="reading-lightbox-unavailable"><ImageOff size={23}/>图片暂不可用</span>}
    </div>
    <div className="reading-lightbox-tools" role="group" aria-label="图片查看工具">
      {count > 1 && <div className="reading-lightbox-nav">
        <button type="button" aria-label="上一张图片" onClick={() => navigate(-1)}><ChevronLeft size={20}/></button>
        <span aria-live="polite">{index + 1} / {count}</span>
        <button type="button" aria-label="下一张图片" onClick={() => navigate(1)}><ChevronRight size={20}/></button>
      </div>}
      <div className="reading-lightbox-zoom">
        <button type="button" aria-label="缩小图片" disabled={!visible || zoom <= .5} onClick={() => nudgeZoom(.8)}><ZoomOut size={20}/></button>
        <span>{Math.round(scale * 100)}%</span>
        <button type="button" aria-label="放大图片" disabled={!visible || zoom >= 5} onClick={() => nudgeZoom(1.25)}><ZoomIn size={20}/></button>
        <button type="button" aria-label="适应窗口" disabled={!visible} onClick={resetFit}><Maximize size={18}/></button>
      </div>
      <div className="reading-lightbox-actions">
        <button type="button" aria-label="旋转图片" disabled={!visible} onClick={() => {
          resetFit();
          setRotation(previous => (previous + 1) % 4);
        }}><RotateCw size={18}/></button>
        {visible && <a href={src} download={local || undefined} target={local ? undefined : '_blank'} rel="noreferrer"
          aria-label={local ? '下载图片' : '打开原图'}>{local ? <Download size={19}/> : <ExternalLink size={18}/>}</a>}
      </div>
    </div>
  </div>;
}
