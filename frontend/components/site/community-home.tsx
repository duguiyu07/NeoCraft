"use client";

import Link from 'next/link';
import {useCallback, useEffect, useRef, useState} from 'react';
import {ArrowDown, ArrowUp, ChevronLeft, ChevronRight, LocateFixed, MapPin, Maximize2, Minimize2} from 'lucide-react';
import {articleHref} from '@/lib/content';
import {communityRequest, type Feed} from '@/lib/community';
import {useAtlas} from './atlas-frame';
import {useMember} from './member-session';
import {FieldSelection, FieldCredits} from './craft-field';
import CommunityCards from './community-cards';
import s from './cine-publication.module.css';

const sections=['精选','最新','共创'] as const;
const sitePages=['about','privacy'];
const initialFeed: Feed = {items: [], nextCursor: null};
const scrollBehavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';

export function PostFeed({query}: {query?: string}) {
  const {gallery: {works: visible, page, more, goTo, loading, failed}, markPosts} = useAtlas();
  const discover = query !== undefined;
  const [section,choose]=useState<typeof sections[number]>('精选');
  const list=discover||section==='最新';
  const gallery=discover||section==='共创';
  const endpoint = discover ? '/api/posts/discover?q=' + encodeURIComponent(query) : '/api/posts/feed?';
  const {postsChanged} = useMember();
  const [feed, setFeed] = useState(initialFeed);
  const items=discover?feed.items:feed.items.filter(post=>!sitePages.includes(post.id));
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
    if (!list || !feed.nextCursor || busy || error || !sentinel.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) load(feed.nextCursor);
    }, {rootMargin: '0px 0px 240px'});
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [busy, error, feed.nextCursor, load, list]);

  return <section id={discover ? 'results' : 'interests'} className="community-interest" aria-label={discover ? '发现贴文' : '帖子'}>
    <header className="community-interest-bar">
      <h2>{discover ? (query ? '搜索结果' : '近期公开贴文') : '手艺现场'}</h2>
      {!discover && <div className="field-controls" role="group" aria-label="手艺现场分类">
        {sections.map(name=><button type="button" key={name} aria-pressed={section===name}
          onClick={()=>choose(name)}>{name}</button>)}
        <Link href="/discover/" title="探索更多" aria-label="探索更多"><ArrowUp size={20}/></Link>
      </div>}
    </header>
    {!discover && section==='精选' && <FieldSelection/>}
    {gallery && loading && <p role="status">正在读取共创作品…</p>}
    {gallery && failed && <p role="alert">暂时无法读取共创作品，请稍后重试。</p>}
    {!discover && gallery && !loading && !failed && !visible.length && <p className="community-feed-status">暂无公开的跨文化共创成果。</p>}
    {gallery && visible.length>0 && <section className={s.gallery} aria-label="跨文化共创">
      <header><h3>跨文化共创</h3>
        <button title="查看全部地图标记" aria-label="查看全部地图标记" onClick={()=>markPosts([])}><LocateFixed size={18}/></button>
      </header>
      {visible.map(w=><section key={w.id}>
        <Link href={'/cine/works/'+w.id+'/'}>{w.title}</Link>
        <p>{w.authors.join(' × ')}</p>
        {w.crafts.map((c,i)=><button key={c.name} aria-label={'定位工艺 · '+c.region} onClick={()=>markPosts(['cine:'+w.id+':'+i])}>
          <MapPin size={16}/>{c.region}</button>)}
      </section>)}
    </section>}
    {gallery && (page > 0 || more) && <nav aria-label="共创作品分页">
      <button className="community-quiet" disabled={!page} onClick={()=>goTo(page-1)} aria-label="上一页"><ChevronLeft size={18}/></button>
      <span>{page+1}</span>
      <button className="community-quiet" disabled={!more} onClick={()=>goTo(page+1)} aria-label="下一页"><ChevronRight size={18}/></button>
    </nav>}
    {list && <>
    {loaded && items.length === 0 && !feed.nextCursor && !error && (!discover||(!loading&&!failed&&!visible.length)) && <div className="community-empty" data-empty-discovery={discover||undefined}>
      <p>{discover ? (query ? '没有找到相关贴文，试试其他关键词。' : '还没有公开贴文。') : '还没有帖子。'}</p>
      <Link className="community-primary" href="/publish/">发布贴文</Link>
    </div>}
    <CommunityCards items={items.map(post => {
      const cover=discover?post.images?.[0]:post.images?.find(img=>!img.src.endsWith('.svg'))??post.images?.[0];
      return {
      type: 'post', id: post.id, title: post.title, summary: post.summary, author: post.author,
      coverUrl: cover?.src ?? null, coverAlt: cover?.alt ?? null,
      publishedAt: post.publishedAt, privateAt: post.privateAt,
      };
    })}/>
    {error ? <div className="community-empty" role="status"><p>{error}</p>
      <button className="community-quiet" type="button" onClick={() => load(retryCursor.current)}>重试</button>
    </div> : busy && <p className="community-feed-status" role="status">正在加载贴文…</p>}
    <div ref={sentinel} aria-hidden="true" className="community-feed-sentinel"/>
    </>}
  </section>;
}

export default function CommunityHome() {
  const {setCraftSlot, map, province, provinces, navigate, worldView, entries, openDetail, expanded, setExpanded} = useAtlas();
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
    <div id="craft-inline" ref={setCraftSlot}/>
    <PostFeed/>
    <button type="button" className="community-quiet community-return-top" data-visible={returnVisible}
      aria-label="返回顶部" inert={!returnVisible} onClick={() => {
      returning.current = true;
      setShowReturn(false);
      document.getElementById('home-map')?.focus({preventScroll: true});
      window.scrollTo({top: 0, behavior: scrollBehavior()});
    }}><ArrowUp size={20} aria-hidden="true"/></button>
    <footer className="community-site-footer">
      <nav aria-label="站点信息">
      {entries.filter(item => sitePages.includes(item.slug)).sort((a,b)=>sitePages.indexOf(a.slug)-sitePages.indexOf(b.slug)).map(item => {
        const selection = {kind: item.type, id: item.slug};
        return <a href={articleHref(selection)} key={item.slug} onClick={event => {
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            event.preventDefault(); openDetail(selection, event.currentTarget);
          }
        }}>{item.title}</a>;
      })}
      </nav>
      <FieldCredits/>
    </footer>
  </main>;
}
