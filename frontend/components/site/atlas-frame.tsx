"use client";

import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {usePathname, useRouter, useSearchParams} from 'next/navigation';
import dynamic from 'next/dynamic';
import {MessageCircle, X, Maximize2, Minimize2} from 'lucide-react';
import {projectsOf, type ContentDetail, type Catalog, type Entry, type Project, type Province, type Selection} from '@/lib/content';
import type {ContentCard, MapMarker} from '@/lib/community';
import {useCineWorks} from './use-cine-works';
import {mapAddress, readAtlasState, readingAddress} from './atlas-state';
import AtlasMapFallback, {type GlobeFocus} from './atlas-map-fallback';
import {useLayoutSession} from './layout-session';
import {useVisitorPrivacy} from './visitor-privacy';
import {useMember} from './member-session';
import {TripDialog,useTripMarkers} from './trips';
import {SheetHeader} from './guide-orb';
import './home-edition.css';
import ReadingRoute from './reading-route';
import {warmReading} from './reading-request';
import NeoResize from './neo-resize';
import CommunityNav, {type ThemeMode} from './community-nav';

const Globe = dynamic(() => import('./globe-atlas').catch(() => AtlasMapFallback), {ssr: false});
type AtlasContextValue = {
  gallery: ReturnType<typeof useCineWorks>;
  craftSlot: HTMLDivElement | null;
  setCraftSlot: (node: HTMLDivElement | null) => void;
  article: ContentDetail | null; setArticle: (value: ContentDetail | null) => void;
  zoomMap: (factor:number)=>void;
  markPosts:(ids:string[],reveal?:boolean)=>void;
  neoFull:boolean; showGuide: boolean; showReaderGuide: (open:boolean) => void;
  quote: string; setQuote: (value:string) => void;
  province: string | null; navigate: (id: string | null) => void; worldView: boolean; setWorldView: (active: boolean) => void;
  selection: Selection | null; openDetail: (selection: Selection, trigger?: HTMLElement, card?: ContentCard) => void; closeDetail: () => void;
  readingOrigin: (post: string, current: boolean) => DOMRectReadOnly | null;
  mode: ThemeMode; changeTheme: (mode: ThemeMode) => void;
  map: ReactNode; night: boolean; refreshCatalog: () => void;
  expanded: boolean; setExpanded: (expanded: boolean) => void;
  entries: Entry[]; provinces: Province[]; projects: Project[];
};
const AtlasContext = createContext<AtlasContextValue | null>(null);

export function useAtlas() {
  const value = useContext(AtlasContext);
  if (!value) throw Error('Atlas context unavailable');
  return value;
}

const isNight = () => {
  const hour = new Date().getHours();
  return hour < 6 || hour >= 19;
};
const subscribeTheme = (update: () => void) => {
  window.addEventListener('focus', update);
  window.addEventListener('storage', update);
  const timer = window.setInterval(update, 30_000);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', update);
    window.removeEventListener('storage', update);
  };
};
const themeSnapshot = () => {
  let saved: string | null = null;
  try {saved = localStorage.getItem('neocraft-theme');} catch { /* A theme can still be set for this visit. */ }
  return (saved === 'day' || saved === 'night' ? saved : 'auto') + ':' + Number(isNight());
};
const serverTheme = () => 'auto:0';

export default function AtlasFrame({catalog: initial, initialMarkers, home, guide, children}: {
  catalog: Catalog; initialMarkers: MapMarker[]; home: ReactNode; guide: ReactNode; children: ReactNode;
}) {
  const desktop = useLayoutSession();
  const {record} = useVisitorPrivacy();
  const {postsChanged,user} = useMember();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [catalog, setCatalog] = useState(initial);
  const [markers, setMarkers] = useState(initialMarkers);
  const [craftSlot,setCraftSlot] = useState<HTMLDivElement | null>(null);
  const [marked,setMarked]=useState<{ids:string[];owner?:string;query?:string}>({ids:[]});
  const discover = pathname.replace(/\/$/, '') === '/discover';
  const workQuery = discover ? params.get('q')?.trim() ?? '' : marked.query ?? '';
  const gallery = useCineWorks(user?.id, workQuery, discover || pathname === '/' || pathname === '/guide/');
  const {works} = gallery;
  const combined=useMemo<MapMarker[]>(()=>[...markers,...works.flatMap(work=>work.crafts.map((c,i)=>({
    type:'post' as const,slug:'cine:'+work.id+':'+i,title:work.title+' · '+c.region,
    location:{name:c.region,longitude:c.longitude,latitude:c.latitude,
      region:{country:c.region.split(' · ')[0],province:'',city:'',district:''}},
  })))],[markers,works]);
  const withTrips=useTripMarkers(user?.id,combined);
  const highlighted=useMemo(()=>marked.owner===user?.id&&marked.ids.length
    ?combined.filter(m=>marked.ids.includes(m.slug)):[],[marked,combined,user?.id]);
  const guideFocus=useMemo<GlobeFocus|undefined>(()=>{
    const p=highlighted[0]?.location;
    return p?{point:[p.longitude,p.latitude],distance:highlighted.length>1?2.8:1.56}:undefined;
  },[highlighted]);
  const [article,setArticle] = useState<ContentDetail|null>(null);
  const [quote,setQuote] = useState('');
  const [adjustment,adjust]=useState<{factor:number}>();
  const [sheet,setSheet] = useState(false);
  const [maximized,maximize]=useState(false);
  useEffect(()=>{
    try{
      for(const key of Object.keys(localStorage))if(key.startsWith('neocraft:pocket:'))localStorage.removeItem(key);
    }catch{}
  },[]);
  const [guideOpen, setGuideOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [override, setOverride] = useState<ThemeMode | null>(null);
  const refresh = useRef<AbortController | null>(null);
  const agent = useRef<HTMLElement>(null);
  const focus = useRef<HTMLElement | null>(null);
  const postOrigin = useRef<{id: string; rect: DOMRectReadOnly} | null>(null);
  const [source,setSource] = useState('');
  const [preview,setPreview] = useState<ContentCard>();
  const [width,setWidth] = useState<number>();
  const hadDetail = useRef(false);
  const {province, selection, worldView} = readAtlasState(pathname, new URLSearchParams(params), catalog);
  const readingFull = Boolean(selection && (desktop === false || params.get('mode') === 'full'));
  const {entries, provinces} = catalog;
  const projects = useMemo(() => projectsOf(catalog), [catalog]);
  const target = provinces.find(item => item.id === province);
  const globeFocus = useMemo<GlobeFocus | undefined>(() => target ? {point: target.coordinates, distance: 1.56}
    : worldView ? {point: [-15, 17], distance: 3.8} : undefined, [target, worldView]);
  const guideRoute = pathname.replace(/\/$/, '') === '/guide';
  const overlay = readingFull || (desktop===false && !guideRoute);
  const showGuide = overlay ? sheet : desktop ? guideOpen : guideRoute;
  const neoFull=Boolean(desktop&&!overlay&&showGuide&&maximized);
  const showReaderGuide = overlay ? setSheet : setGuideOpen;
  const viewKey=(selection?.id??'')+':'+readingFull;
  const [lastView,setLastView]=useState(viewKey);
  if(lastView!==viewKey){setLastView(viewKey);setSheet(false);setQuote('');}
  // A native history entry retains the underlying Next page, including its feed and scroll position.
  const inlineReader = Boolean(selection && source && window.history.state?.atlasFromMap);
  const background = inlineReader ? source : selection ? '/' : pathname;
  const showHome = background === '/' || (desktop && background === '/guide/');
  const [homeVisited, setHomeVisited] = useState(Boolean(showHome));
  if (showHome && !homeVisited) setHomeVisited(true);
  const [savedMode, clock] = useSyncExternalStore(subscribeTheme, themeSnapshot, serverTheme).split(':');
  const mode = override ?? (user ? savedMode as ThemeMode : 'auto');
  const night = mode === 'auto' ? clock === '1' : mode === 'night';

  useEffect(() => {
    document.documentElement.dataset.neocraftTheme = night ? 'night' : 'day';
    return () => {delete document.documentElement.dataset.neocraftTheme;};
  }, [night]);

  useEffect(() => {
    const panel = agent.current;
    if (!panel || !desktop || !showGuide || !expanded) return;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || !(event.target instanceof Element) || event.target.closest('.bubble-log,.neo-panel')) return;
      const content = panel?.querySelector<HTMLElement>('.bubble-log');
      if (!content) return;
      event.preventDefault();
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? content.clientHeight : 1;
      content.scrollTop += units * event.deltaY;
    }
    panel.addEventListener('wheel', wheel, {passive: false});
    return () => panel.removeEventListener('wheel', wheel);
  }, [desktop, showGuide, expanded]);

  function changeTheme(next: ThemeMode) {
    setOverride(next);
    try {if(user)localStorage.setItem('neocraft-theme', next);} catch { /* Keep the choice for this visit. */ }
  }

  const refreshCatalog = useCallback(() => {
    if (refresh.current) return;
    const request = new AbortController();
    refresh.current = request;
    void Promise.all(['/api/provinces', '/api/content', '/api/posts/globe'].map(async endpoint => {
      const response = await fetch(endpoint, {cache: 'no-store', signal: request.signal});
      if (!response.ok) throw Error('目录暂不可用');
      return response.json();
    })).then(([freshProvinces, freshEntries, freshMarkers]) => {
      setCatalog(current => JSON.stringify(current.provinces) === JSON.stringify(freshProvinces)
        && JSON.stringify(current.entries) === JSON.stringify(freshEntries) ? current : {provinces: freshProvinces, entries: freshEntries});
      setMarkers(current => JSON.stringify(current) === JSON.stringify(freshMarkers) ? current : freshMarkers);
    }).catch(() => {}).finally(() => { if (refresh.current === request) refresh.current = null; });
  }, []);

  useEffect(() => {
    const update = () => { if (!document.hidden) refreshCatalog(); };
    const timer = window.setInterval(update, 30_000);
    window.addEventListener('focus', update);
    return () => {
      window.removeEventListener('focus', update);
      window.clearInterval(timer);
      refresh.current?.abort();
      refresh.current = null;
    };
  }, [refreshCatalog]);

  useEffect(() => {
    if (!postsChanged) return;
    refresh.current?.abort();
    refresh.current = null;
    refreshCatalog();
  }, [postsChanged, refreshCatalog]);

  useEffect(() => {
    if (selection) {
      hadDetail.current = true;
      return;
    }
    if (!hadDetail.current) return;
    hadDetail.current = false;
    const frame = requestAnimationFrame(() => {
      const trigger = focus.current;
      const label = trigger?.getAttribute('aria-label');
      const restoredLabel = label ? Array.from(document.querySelectorAll<HTMLElement>('.globe-project-label'))
        .find(element => element.getAttribute('aria-label') === label) : null;
      const restore = trigger?.isConnected ? trigger : restoredLabel ?? document.querySelector<HTMLElement>('#home-map');
      restore?.focus({preventScroll: true});
      focus.current = null;
      postOrigin.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, selection?.kind, selection?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function moveTo(id: string | null, world: boolean) {
    maximize(false);
    const address = mapAddress(id, world, new URL(location.href));
    refreshCatalog();
    if (pathname === '/') history.pushState(null, '', address);
    else router.push(address);
    if (pathname === '/') requestAnimationFrame(() => document.getElementById('home-map')?.scrollIntoView({
      block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    }));
  }

  function navigate(id: string | null) {
    if (id && !provinces.some(item => item.id === id)) return;
    setMarked({ids:[]});
    moveTo(id, false);
    record('map_action', id ? '/province/' + id + '/' : '/');
  }

  function setWorldView(active: boolean) { setMarked({ids:[]});moveTo(null, active); }

  function markPosts(ids:string[],reveal=true) {
    // Keep the selected discovery page available while the map opens.
    setMarked({ids,owner:user?.id,query:ids.some(id=>id.startsWith('cine:')) ? workQuery : undefined});
    if(ids.length&&reveal)moveTo(null,false);
  }

  function openDetail(next: Selection, trigger?: HTMLElement, card?: ContentCard) {
    maximize(false);
    setSheet(false);
    if(next.id.startsWith('cine:')) {
      router.push('/cine/works/'+next.id.split(':')[1]+'/');
      return;
    }
    setPreview(card);
    warmReading(next);
    const address = readingAddress(next, {province, worldView}, new URL(location.href));
    if (selection) {
      history.replaceState({atlasFromMap: history.state?.atlasFromMap === true}, '', address);
    } else {
      const active = document.activeElement;
      focus.current = trigger ?? (active instanceof HTMLElement ? active : null);
      postOrigin.current = next.kind === 'post' && trigger ? {id: next.id, rect: trigger.getBoundingClientRect()} : null;
      setSource(pathname);
      history.pushState({atlasFromMap:true}, '', address);
    }
  }

  const readingOrigin = useCallback((post: string, current: boolean) => {
    const origin = postOrigin.current;
    if (!origin || origin.id !== post) return null;
    if (!current) return origin.rect;
    const trigger = focus.current;
    const group = trigger?.dataset.groupId;
    const source = trigger?.isConnected ? trigger : group
      ? Array.from(document.querySelectorAll<HTMLElement>('.globe-project-label')).find(node => node.dataset.groupId === group) : null;
    if (!source || getComputedStyle(source).visibility !== 'visible') return null;
    const box = source.getBoundingClientRect();
    return box.width && box.height && box.right > 0 && box.left < innerWidth && box.bottom > 0 && box.top < innerHeight ? box : null;
  }, []);

  const closeDetail = useCallback(() => {
    if (history.state?.atlasFromMap) router.back();
    else router.replace(mapAddress(province, worldView, new URL(location.href)), {scroll: false});
  }, [province, router, worldView]);

  function zoomMap(factor:number) {
    maximize(false);
    if(pathname!=='/')moveTo(province,worldView);
    adjust({factor});
  }

  const map = <div className="community-map" role="group" aria-label="贴文地球">
    <Globe adjustment={pathname==='/'?adjustment:undefined} focus={guideFocus??globeFocus} markers={highlighted.length?highlighted:withTrips} provinces={provinces} night={night} expanded={expanded} onOpen={openDetail}/>
  </div>;

  return <AtlasContext.Provider value={{
    gallery, craftSlot, setCraftSlot,
    article: article?.metadata.slug===selection?.id ? article : null, setArticle, quote, setQuote, neoFull, showGuide, showReaderGuide, zoomMap, markPosts,
    province, navigate, worldView, setWorldView, selection, openDetail, closeDetail, readingOrigin, map, mode, changeTheme, night, expanded, setExpanded,
    entries, provinces, projects, refreshCatalog,
  }}>
    <div className="community-shell" style={width ? {'--neo-width':width+'px'} as React.CSSProperties : undefined} data-edition={background === '/' || undefined} data-guide-open={Boolean(desktop && showGuide && !readingFull)}>
      <TripDialog/>
      <CommunityNav themeToggle={pathname === '/' && !selection ? {night, changeTheme} : undefined} pathname={background} blocked={Boolean(selection)}/>
      <div className="community-workspace">
        <div className="community-main" inert={neoFull}>
          {homeVisited && <div className="community-home-slot" hidden={!showHome} inert={Boolean(selection)}>{home}</div>}
          <div className="community-route" inert={inlineReader}>{children}</div>
          {inlineReader && <ReadingRoute initial={null} initialFull={false} card={preview}/>}
        </div>
        <aside ref={agent} id="neocraft-guide" data-full={neoFull} className="community-agent" hidden={!showGuide}
          data-sheet={overlay} data-standalone={guideRoute&&!desktop} aria-label="Neo" onKeyDown={e=>{if(overlay&&e.key==='Escape'&&!(e.target as HTMLElement).closest('dialog')){e.preventDefault();setSheet(false);}}}>
          {desktop&&showGuide&&!overlay&&!neoFull&&<NeoResize resize={setWidth}/>}
          {overlay&&showGuide&&<SheetHeader close={()=>setSheet(false)}/>}
          {guide}
        </aside>
      </div>
      {desktop&&showGuide&&!overlay&&<button type="button" className="community-guide-toggle neo-max" aria-expanded="true"
        aria-label={neoFull?'退出全屏':'全屏'} title={neoFull?'退出全屏':'全屏'} onClick={()=>maximize(v=>!v)}>
        {neoFull?<Minimize2 size={17}/>:<Maximize2 size={17}/>}
      </button>}
      <button type="button" className="community-guide-toggle neo-close" aria-expanded={Boolean(showGuide)}
        inert={readingFull}
        aria-controls="neocraft-guide" aria-label={showGuide ? '隐藏Neo' : '显示Neo'}
        onClick={() => {
          if(!guideOpen)window.dispatchEvent(new Event('neo-reopen'));
          maximize(false);setGuideOpen(open=>!open);
        }}>
        {showGuide ? <X size={17}/> : <MessageCircle size={21}/>}{!showGuide&&<span>Neo</span>}
      </button>
    </div>
  </AtlasContext.Provider>;
}
