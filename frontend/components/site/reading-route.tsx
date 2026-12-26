"use client";

import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {usePathname, useSearchParams} from 'next/navigation';
import {MessageCircle, Maximize2, Minimize2, Share2, X} from 'lucide-react';
import {selectionOf, type ContentDetail} from '@/lib/content';
import type {ContentCard} from '@/lib/community';
import {pictureAddress} from './reading-media';
import {readDetail} from './reading-request';
import {useAtlas} from './atlas-frame';
import {useLayoutSession} from './layout-session';
import ReadingArticle from './reading-article';
import {useShare} from './use-share';

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function animateReading(layer: HTMLElement, origin: DOMRectReadOnly | null, closing: boolean) {
  const pane = layer.querySelector<HTMLElement>('.reading-window');
  if (!pane) return null;
  const backdrop = layer.querySelector<HTMLElement>('.reading-backdrop');
  const far: Keyframe = {opacity: 1, transform: 'none'};
  const current = closing ? getComputedStyle(pane) : null;
  const start = current ? {opacity: current.opacity, transform: current.transform} : far;
  const backdropOpacity = closing && backdrop ? getComputedStyle(backdrop).opacity : 1;
  if (closing) {
    pane.getAnimations().forEach(animation => animation.cancel());
    backdrop?.getAnimations().forEach(animation => animation.cancel());
  }
  const frame = pane.getBoundingClientRect();
  const near: Keyframe = {opacity: 0, transform: 'none'};
  if (origin?.width && origin.height && frame.width && frame.height) {
    const scale = Math.min(.92, origin.width / frame.width, origin.height / frame.height);
    const dx = origin.left + origin.width / 2 - frame.left - frame.width / 2;
    const dy = origin.top + origin.height / 2 - frame.top - frame.height / 2;
    near.transform = 'translate(' + dx + 'px, ' + dy + 'px) scale(' + scale + ')';
  }
  const timing: KeyframeAnimationOptions = {duration: closing ? 140 : 175, easing: 'cubic-bezier(.22,.62,.27,1)', fill: closing ? 'forwards' : 'none'};
  backdrop?.animate(closing ? [{opacity: backdropOpacity}, {opacity: 0}] : [{opacity: 0}, {opacity: 1}], timing);
  return pane.animate(closing ? [start, near] : [near, far], timing);
}

function exitOnHistory(layer: HTMLElement, origin: DOMRectReadOnly | null) {
  const workspace = layer.closest('.community-shell');
  if (!workspace) return;
  const copy = layer.cloneNode(true) as HTMLElement;
  copy.classList.add('reading-transition-copy');
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  copy.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  workspace.append(copy);
  const selectors = '.reading-scroll, .reading-spread';
  const original = layer.querySelectorAll(selectors);
  copy.querySelectorAll(selectors).forEach((node, index) => {
    node.scrollTop = original[index].scrollTop;
    node.scrollLeft = original[index].scrollLeft;
  });
  const motion = animateReading(copy, origin, true);
  if (motion) void motion.finished.then(() => copy.remove(), () => copy.remove());
  else copy.remove();
}

export default function ReadingRoute({initial, initialFull, card}: {card?: ContentCard; initial: ContentDetail | null; initialFull: boolean}) {
  const selected = selectionOf(usePathname());
  const params = useSearchParams();
  const id = selected ? selected.kind + '/' + selected.id : '';
  const postId = selected?.kind === 'post' ? selected.id : null;
  const desktop = useLayoutSession();
  const full = desktop === false || (params ? params.get('mode') === 'full' : initialFull);
  const parallel = desktop === true && !full;
  const {closeDetail, openDetail, readingOrigin, entries, setArticle, showReaderGuide, showGuide, setQuote} = useAtlas();
  const [loaded, setLoaded] = useState<ContentDetail | null>(null);
  const [failure, setFailure] = useState('');
  const article = loaded?.metadata.id === id ? loaded : initial?.metadata.id === id ? initial : null;
  const {metadata: meta} = article ?? {};
  const slug = meta?.slug ?? '';
  const closeButton = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const exit = useRef<Animation | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const spread = useRef<HTMLDivElement>(null);
  const restore = useRef<{top: number; index: number; offset: number} | null>(null);
  const {notice, share} = useShare();
  const waitingOnCard = article?.cardPending === true;
  const missing = !article;
  const [passage,setPassage]=useState('');
  useEffect(()=>{
    setArticle(article);
    return ()=>setArticle(null);
  },[article,setArticle]);

  useEffect(()=>{
    function change(){
      const selected=window.getSelection();
      const value=selected?.toString().trim().slice(0,400)??'';
      const body=spread.current?.querySelector('.reading-body');
      setPassage(value && body?.contains(selected?.anchorNode??null) && body.contains(selected?.focusNode??null)
        && article?.markdown.includes(value) ? value : '');
    }
    change();
    document.addEventListener('selectionchange',change);
    return ()=>document.removeEventListener('selectionchange',change);
  },[article]);

  useLayoutEffect(() => {
    const frame = layer.current;
    if (!postId || !frame || reduceMotion()) return;
    let playedExit = false;
    const onHistory = () => {
      const destination = selectionOf(location.pathname);
      if (playedExit || exit.current || !frame.isConnected || reduceMotion()
        || destination?.kind === 'post' && destination.id === postId) return;
      playedExit = true;
      exitOnHistory(frame, readingOrigin(postId, true));
    };
    window.addEventListener('popstate', onHistory, true);
    const motion = animateReading(frame, readingOrigin(postId, false), false);
    return () => {
      window.removeEventListener('popstate', onHistory, true);
      onHistory();
      motion?.cancel();
      exit.current?.cancel();
      exit.current = null;
      frame.removeAttribute('data-closing');
    };
  }, [postId, readingOrigin]);

  const requestClose = useCallback(() => {
    if (exit.current) return;
    const frame = layer.current;
    if (!postId || !frame || reduceMotion()) {closeDetail(); return;}
    const motion = animateReading(frame, readingOrigin(postId, true), true);
    if (!motion) {closeDetail(); return;}
    exit.current = motion;
    frame.setAttribute('data-closing', '');
    void motion.finished.then(closeDetail, () => {});
  }, [closeDetail, postId, readingOrigin]);

  useEffect(() => {
    if (!id || (!missing && !waitingOnCard)) return;
    const selected = selectionOf('/content/' + id + '/');
    if (!selected) return;
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const load = async () => {
      try {
        const result = await readDetail(selected, request.signal);
        if (request.signal.aborted) return;
        setLoaded(result);
        setFailure('');
        if (result.cardPending && ++attempts < 20) timer = setTimeout(load, 2300);
      } catch {
        if (!request.signal.aborted && missing) setFailure(id);
        else if (!request.signal.aborted && ++attempts < 20) timer = setTimeout(load, 2300);
      }
    };
    if (missing) void load();
    else timer = setTimeout(load, 1600);
    return () => {request.abort(); clearTimeout(timer);};
  }, [id, missing, waitingOnCard]);

  const position = useCallback((raw: string, focus = false) => {
    let value: string;
    try {value = decodeURIComponent(raw);} catch {return;}
    const anchor = value.replace('atlas-' + slug + '-', '');
    const target = Array.from(spread.current?.querySelectorAll<HTMLElement>('[id]') ?? [])
      .find(node => node.id === (anchor === 'event-file' ? 'reading-guide' : anchor));
    if (!target) return;
    target.scrollIntoView({block: 'start'});
    if (focus) target.focus({preventScroll: true});
  }, [slug]);

  useEffect(() => {
    if (!id || missing) return;
    const readHash = () => {
      if (location.hash) position(location.hash.slice(1));
    };
    const frame = requestAnimationFrame(readHash);
    window.addEventListener('hashchange', readHash);
    return () => {cancelAnimationFrame(frame); window.removeEventListener('hashchange', readHash);};
  }, [id, missing, position]);

  useEffect(() => {if (id) closeButton.current?.focus({preventScroll: true});}, [id]);
  useEffect(() => {
    if (!id) return;
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (event.key !== 'Escape' || event.defaultPrevented || target instanceof HTMLElement
          && target.closest('#neocraft-guide, .reading-lightbox')) return;
      event.preventDefault();
      requestClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id, requestClose]);

  useLayoutEffect(() => {
    const saved = restore.current;
    const viewport = desktop === false ? spread.current : scroll.current;
    if (!saved || !viewport) return;
    restore.current = null;
    viewport.scrollTop = saved.top;
    const section = spread.current?.querySelectorAll('.reading-body > *')[saved.index];
    if (section) viewport.scrollTop += section.getBoundingClientRect().top - viewport.getBoundingClientRect().top - saved.offset;
  }, [desktop, full]);

  function goTo(section: string) {
    const next = new URL(location.href);
    next.hash = section;
    history.replaceState({atlasFromMap: history.state?.atlasFromMap === true}, '', next);
    position(section, true);
  }

  function toggleMode() {
    const viewport = scroll.current;
    if (viewport) {
      const top = viewport.getBoundingClientRect().top;
      const nodes = Array.from(spread.current?.querySelectorAll('.reading-body > *') ?? []);
      const index = nodes.findIndex(node => node.getBoundingClientRect().top <= top + 12 && node.getBoundingClientRect().bottom > top);
      restore.current = {top: viewport.scrollTop, index, offset: index < 0 ? 0 : nodes[index].getBoundingClientRect().top - top};
    }
    const next = new URL(location.href);
    if (full) next.searchParams.delete('mode');
    else next.searchParams.set('mode', 'full');
    history.replaceState({atlasFromMap: history.state?.atlasFromMap === true}, '', next);
  }

  if (!selected) return null;
  const cover = card?.id===selected.id && card.coverUrl ? pictureAddress(card.coverUrl) : '';
  const title = card?.id===selected.id ? card.title : entries.find(item=>item.slug===selected.id)?.title;
  return <div ref={layer} className="reading-layer" data-mode={full ? 'full' : 'popup'} data-parallel={parallel} data-post={Boolean(postId)}>
    {!full && <div className="reading-backdrop" aria-hidden="true" onClick={requestClose}/>}
    <section className="reading-window" role="dialog" aria-modal={(!parallel && !showGuide) || undefined} aria-label={meta?.title ?? '贴文阅读'}>
      <div className="reading-toolbar" aria-label="阅读操作">
        <div className="reading-actions">
          <button type="button" ref={closeButton} onClick={requestClose} aria-label="关闭阅读" title="关闭"><X size={20}/></button>
          {desktop === true && <button type="button" onClick={toggleMode} aria-label={full ? '返回浮窗' : '全屏阅读'}
            title={full ? undefined : '全屏阅读'}>
            {full ? <><Minimize2 size={18}/><span>返回浮窗</span></> : <Maximize2 size={18}/>}
          </button>}
        </div>
        <div className="reading-actions">
          {desktop&&article&&!article.restricted&&<button type="button" aria-label="问Neo" title="问Neo"
            onClick={()=>{
              if(!showGuide)window.dispatchEvent(new Event('neo-reopen'));
              showReaderGuide(true);
            }}><MessageCircle size={18}/></button>}
          {meta && <button type="button" onClick={() => void share(meta.title, meta.summary)} aria-label="分享" title="分享"><Share2 size={17}/></button>}
        </div>
      </div>
      <div className="reading-dialog" data-mode={full ? 'full' : 'popup'}>
        {article ? <ReadingArticle key={id} data={article} entries={entries} scrollRef={scroll} spreadRef={spread}
          onSection={goTo} onArticle={openDetail}/> : <div className="reading-placeholder" role="status">
          {failure === id ? '暂时无法打开这篇文章' : <>
            {cover && <img src={cover} alt="" referrerPolicy="no-referrer"/>}
            <strong>{title ?? '正在读取文章…'}</strong>
          </>}
        </div>}
      </div>
      {passage&&!article?.restricted&&<button className="companion-quote" onPointerDown={e=>e.preventDefault()}
        onClick={()=>{setQuote(passage);showReaderGuide(true);setPassage('');window.getSelection()?.removeAllRanges();}}>
        选文问Neo</button>}
      {notice && <p className="reading-notice" role="status">{notice}</p>}
    </section>
  </div>;
}

