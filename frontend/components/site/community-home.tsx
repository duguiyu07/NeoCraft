"use client";

import Link from 'next/link';
import {useCallback, useEffect, useRef, useState} from 'react';
import {ArrowDown, ArrowUp, LocateFixed, MapPin, Maximize2, Minimize2} from 'lucide-react';
import {articleHref} from '@/lib/content';
import {communityRequest, type Feed} from '@/lib/community';
import {useAtlas} from './atlas-frame';
import {useMember} from './member-session';
import CommunityCards from './community-cards';

const initialFeed: Feed = {items: [], nextCursor: null};
const scrollBehavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';

export function PostFeed({query}: {query?: string}) {
  const discover = query !== undefined;
  const endpoint = discover ? '/api/posts/discover?q=' + encodeURIComponent(query) : '/api/posts/feed?';
  const {postsChanged} = useMember();
  const [feed, setFeed] = useState(initialFeed);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sentinel = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const retryCursor = useRef<string | null>(null);

  const load = useCallback((cursor: string | null) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    retryCursor.current = cursor;
    setBusy(true);
    setError('');
    void communityRequest<Feed>(endpoint + (cursor ? '&before=' + encodeURIComponent(cursor) : ''),
      {signal: controller.signal}).then(page => {
      if (controller.signal.aborted) return;
      setLoaded(true);
      setFeed(current => ({
        items: cursor ? [...current.items, ...page.items.filter(item => !current.items.some(existing => existing.id === item.id))] : page.items,
        nextCursor: page.nextCursor,
      }));
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message || '暂时无法加载贴文');
    }).finally(() => {
      if (active.current === controller) {active.current = null; setBusy(false);}
    });
  }, [endpoint]);

  useEffect(() => {
    load(null);
    return () => {active.current?.abort(); active.current = null;};
  }, [load, postsChanged]);

  useEffect(() => {
    if (!feed.nextCursor || busy || error || !sentinel.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) load(feed.nextCursor);
    }, {rootMargin: '0px 0px 240px'});
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [busy, error, feed.nextCursor, load]);

  return <section id={discover ? 'results' : 'interests'} className="community-interest" aria-label={discover ? '发现贴文' : '帖子'}>
    <header className="community-interest-bar">
      <h2>{discover ? (query ? '搜索结果' : '近期公开贴文') : '帖子'}</h2>
    </header>
    {loaded && feed.items.length === 0 && <div className="community-empty" data-empty-discovery={discover||undefined}>
      <p>{discover ? (query ? '没有找到相关贴文，试试其他关键词。' : '还没有公开贴文。') : '还没有帖子。'}</p>
      <Link className="community-primary" href="/publish/">发布贴文</Link>
    </div>}
    <CommunityCards items={feed.items.map(post => ({
      type: 'post', id: post.id, title: post.title, summary: post.summary, author: post.author,
      coverUrl: post.images?.[0]?.src ?? null, coverAlt: post.images?.[0]?.alt ?? null,
      publishedAt: post.publishedAt, privateAt: post.privateAt,
    }))}/>
    {error ? <div className="community-empty" role="status"><p>{error}</p>
      <button className="community-quiet" type="button" onClick={() => load(retryCursor.current)}>重试</button>
    </div> : busy && <p className="community-feed-status" role="status">正在加载贴文…</p>}
    <div ref={sentinel} aria-hidden="true" className="community-feed-sentinel"/>
  </section>;
}

export default function CommunityHome() {
  const {map, province, provinces, navigate, worldView, entries, openDetail, expanded, setExpanded} = useAtlas();
  const [showReturn, setShowReturn] = useState(false);
  const returning = useRef(false);
  useEffect(() => {
    let previous = window.scrollY;
    const onScroll = () => {
      const position = Math.max(0, window.scrollY);
      if (position === 0) {
        returning.current = false;
        setShowReturn(false);
      } else if (position !== previous && !returning.current) {
        setShowReturn(position < previous);
      }
      previous = position;
    };
    const resumeManualScroll = () => {returning.current = false;};
    window.addEventListener('scroll', onScroll, {passive: true});
    window.addEventListener('wheel', resumeManualScroll, {passive: true});
    window.addEventListener('touchstart', resumeManualScroll, {passive: true});
    window.addEventListener('keydown', resumeManualScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', resumeManualScroll);
      window.removeEventListener('touchstart', resumeManualScroll);
      window.removeEventListener('keydown', resumeManualScroll);
    };
  }, []);

  function expandGlobe() {
    setExpanded(true);
    window.scrollTo({top: 0, behavior: scrollBehavior()});
  }

  function browseInterests() {
    setExpanded(false);
    requestAnimationFrame(() => document.getElementById('interests')?.scrollIntoView({block: 'start', behavior: scrollBehavior()}));
  }

  const returnVisible = showReturn && !expanded;
  return <main id="main" className="community-home">
    <section className="community-hero" data-expanded={expanded} id="home-map" tabIndex={-1} aria-label="地球视图">
      <div className="community-globe-frame">
        {map}
        <button type="button" className="community-globe-expand" aria-pressed={expanded}
          aria-label={expanded ? '收起地球' : '全屏展开地球'} title={expanded ? '收起地球' : '全屏展开地球'}
          onClick={expanded ? () => setExpanded(false) : expandGlobe}>
          {expanded ? <Minimize2 size={20}/> : <Maximize2 size={20}/>}
        </button>
        <div className="community-map-navigation">
          <div className="community-hero-tools">
            <label className="community-region">
              <MapPin size={16} aria-hidden="true"/>
              <select aria-label="定位省份" value={province ?? ''} onChange={event => navigate(event.target.value || null)}>
                <option value="">定位省份</option>
                {provinces.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
              </select>
            </label>
            {(province || worldView) && <button type="button" className="community-reset-globe"
              onClick={() => navigate(null)} aria-label="回到地球全景"><LocateFixed size={19}/></button>}
          </div>
          <button type="button" className="community-feed-link"
            onClick={expanded ? browseInterests : expandGlobe}>
            {expanded ? '浏览帖子' : '探索今天的地球'} {expanded ? <ArrowDown size={17}/> : <Maximize2 size={16}/>}
          </button>
        </div>
      </div>
    </section>
    <PostFeed/>
    <button type="button" className="community-quiet community-return-top" data-visible={returnVisible}
      aria-label="返回顶部" inert={!returnVisible} onClick={() => {
      returning.current = true;
      setShowReturn(false);
      document.getElementById('home-map')?.focus({preventScroll: true});
      window.scrollTo({top: 0, behavior: scrollBehavior()});
    }}><ArrowUp size={20} aria-hidden="true"/></button>
    <footer className="community-site-footer">
      <p className="community-footer-subtitle">造就多元文化新日常<span lang="en">Craft a new everyday</span></p>
      <nav aria-label="站点信息">
      {entries.filter(item => ['about','privacy'].includes(item.slug)).map(item => {
        const selection = {kind: item.type, id: item.slug};
        return <a href={articleHref(selection)} key={item.slug} onClick={event => {
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            event.preventDefault(); openDetail(selection, event.currentTarget);
          }
        }}>{item.slug === 'about' ? '关于新造物' : item.title}</a>;
      })}
      </nav>
    </footer>
  </main>;
}
