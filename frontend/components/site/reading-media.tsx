"use client";

import {useCallback, useRef, useState, type CSSProperties} from 'react';
import {ChevronLeft, ChevronRight, ImageOff} from 'lucide-react';
import type {ContentDetail, Image} from '@/lib/content';
import {Dialog, DialogTrigger} from '@/components/ui/dialog';
import ReadingLightbox from './reading-lightbox';

export function pictureAddress(src: string, preview = false) {
  const value = src.startsWith('/api/media/') && preview
    ? src.replace(/^\/api\/media\//, '/admin/api/content/media/') : src;
  if (/^\/(?:admin\/api\/content\/media|api\/media)\/[\w./-]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export default function ReadingMedia({data, preview}: {data: ContentDetail; preview?: boolean}) {
  const images = data.metadata.images;

  if (!images.length) {
    const fallback = (data.metadata.summary?.trim() || data.metadata.title || '未命名草稿').slice(0, 82);
    const text = data.card?.text || fallback;
    const highlights = data.card?.highlights?.length ? data.card.highlights : [text.slice(0, 8)];
    return <div className="reading-media reading-media-text">
      <div className="reading-text-card"><p><Highlighted text={text} words={highlights}/></p></div>
    </div>;
  }

  const coverSrc = pictureAddress(images[0].src, preview);
  return <ReadingGallery key={coverSrc} images={images} coverSrc={coverSrc} preview={preview}/>;
}

function ReadingGallery({images, coverSrc, preview}: {images: Image[]; coverSrc: string; preview?: boolean}) {
  const [slide, setSlide] = useState<{index: number; previous: number | null; direction: number}>({
    index: 0, previous: null, direction: 1,
  });
  const [loaded, setLoaded] = useState(() => new Set<string>());
  const [failed, setFailed] = useState(() => new Set<string>());
  const [coverRatio, setCoverRatio] = useState<number>();
  const [fallbackRatio, setFallbackRatio] = useState<number>();
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const swipeStart = useRef<{id: number; x: number; y: number} | null>(null);
  const swiped = useRef(false);
  const cover = images[0];
  const width = cover.width ?? 0;
  const height = cover.height ?? 0;
  const intrinsicRatio = width > 0 && height > 0 ? width / height : undefined;
  const ratio = coverRatio ?? intrinsicRatio ?? fallbackRatio ?? 1;
  const measureCover = useCallback((element: HTMLImageElement | null) => {
    if (element?.naturalWidth && element.naturalHeight) setCoverRatio(element.naturalWidth / element.naturalHeight);
  }, []);
  const index = slide.index % images.length;
  const previous = slide.previous === null ? null : slide.previous % images.length;
  const image = images[index];
  const src = pictureAddress(image.src, preview);
  const multiple = images.length > 1;
  const unavailable = !src || failed.has(src);
  const changing = previous !== null && previous !== index;
  const waiting = changing && !unavailable && !loaded.has(src);

  function turn(offset: number) {
    if (!multiple) return;
    setSlide(current => ({
      index: (current.index + images.length + offset) % images.length,
      previous: waiting ? current.previous : current.index,
      direction: Math.sign(offset),
    }));
  }

  function renderSlide(position: number) {
    const item = images[position];
    const isCover = position === 0;
    const address = isCover ? coverSrc : pictureAddress(item.src, preview);
    const current = position === index;
    const outgoing = changing && position === previous;
    const animated = changing && !waiting && (current || outgoing);
    const motion = animated ? (current ? 'enter' : 'leave') : undefined;
    return <div key={position} className="reading-gallery-slide" data-current={current ? '' : undefined} data-motion={motion}
      hidden={current ? waiting : !outgoing} aria-hidden={!current || waiting || undefined}
      onAnimationEnd={motion === 'enter' ? () => {
        setSlide(value => value === slide ? {...value, previous: null} : value);
      } : undefined}>
      {!address || failed.has(address) ? <div className="reading-gallery-unavailable"><ImageOff size={23}/>图片暂不可用</div>
        : <img key={address} src={address} alt={item.alt} draggable={false}
          width={item.width ?? undefined} height={item.height ?? undefined} ref={isCover ? measureCover : undefined}
          referrerPolicy="no-referrer" onError={() => setFailed(previous => new Set(previous).add(address))}
          onLoad={event => {
            const element = event.currentTarget;
            setLoaded(previous => previous.has(address) ? previous : new Set(previous).add(address));
            if (isCover) measureCover(element);
            else if (!coverRatio && !intrinsicRatio && element.naturalWidth && element.naturalHeight) {
              const measured = element.naturalWidth / element.naturalHeight;
              setFallbackRatio(previous => previous ?? measured);
            }
          }}/>}
    </div>;
  }

  const visible = new Set([0, index]);
  if (changing && previous !== null) visible.add(previous);
  return <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
    <figure className="reading-media reading-gallery" aria-label="贴文配图" tabIndex={multiple ? 0 : undefined}
    style={{'--reading-gallery-ratio': ratio, '--reading-slide-offset': (slide.direction * 100) + '%'} as CSSProperties}
    onKeyDown={event => {
      if (!multiple || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      event.preventDefault();
      turn(event.key === 'ArrowRight' ? 1 : -1);
    }}>
    <div className="reading-gallery-frame"
      onPointerDown={event => {
        if (!event.isPrimary) return;
        swiped.current = false;
        swipeStart.current = multiple && event.pointerType === 'touch'
          ? {id: event.pointerId, x: event.clientX, y: event.clientY} : null;
      }}
      onPointerCancel={event => {
        if (swipeStart.current?.id === event.pointerId) swipeStart.current = null;
      }}
      onPointerUp={event => {
        const start = swipeStart.current;
        if (!start || start.id !== event.pointerId) return;
        swipeStart.current = null;
        const dx = event.clientX - start.x;
        if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(event.clientY - start.y) * 1.25) {
          swiped.current = true;
          turn(dx < 0 ? 1 : -1);
        }
      }}
      onClickCapture={event => {
        if (!swiped.current || event.detail === 0) return;
        swiped.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}>
      {Array.from(visible, renderSlide)}
      {!unavailable && !waiting && <DialogTrigger asChild>
        <button type="button" className="reading-gallery-open" aria-label="全屏查看配图"/>
      </DialogTrigger>}
    </div>
    {multiple && <>
      <button className="reading-gallery-prev" type="button" aria-label="上一张配图" onClick={() => turn(-1)}><ChevronLeft size={21}/></button>
      <button className="reading-gallery-next" type="button" aria-label="下一张配图" onClick={() => turn(1)}><ChevronRight size={21}/></button>
      <figcaption aria-live="polite">{index + 1} / {images.length}</figcaption>
    </>}
    </figure>
    <ReadingLightbox image={image} src={unavailable ? '' : src} index={index} count={images.length}
      turn={turn} close={() => setLightboxOpen(false)}/>
  </Dialog>;
}

function Highlighted({text, words}: {text: string; words: string[]}) {
  const ranges = words.filter(Boolean).map(word => ({start: text.indexOf(word), word}))
    .filter(item => item.start >= 0).sort((left, right) => left.start - right.start);
  let offset = 0;
  const parts = [];
  for (const {start, word} of ranges) {
    if (start < offset) continue;
    parts.push(text.slice(offset, start), <mark key={start}><strong>{word}</strong></mark>);
    offset = start + word.length;
  }
  return <>{parts}{text.slice(offset)}</>;
}
