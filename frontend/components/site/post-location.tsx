"use client";

import {useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction} from 'react';
import dynamic from 'next/dynamic';
import {LocateFixed, MapPin, Search} from 'lucide-react';
import type {Point, Province} from '@/lib/content';
import {communityRequest, type Place, type PlaceSearch} from '@/lib/community';
import AtlasMapFallback, {type GlobeFocus} from './atlas-map-fallback';
import {useAtlas} from './atlas-frame';

const Globe = dynamic(() => import('./globe-atlas').catch(() => AtlasMapFallback), {ssr: false});
const globeTarget = (place: Place): GlobeFocus => ({point: [place.longitude, place.latitude], distance: 1.09});

export default function PostLocation({place, setPlace}: {place: Place | null; setPlace: Dispatch<SetStateAction<Place | null>>}) {
  const {night, provinces} = useAtlas();
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<PlaceSearch | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [focus, setFocus] = useState(() => place ? globeTarget(place) : undefined);
  const pending = useRef<AbortController | null>(null);
  const reverse = useRef<AbortController | null>(null);
  const longitude = place?.longitude, latitude = place?.latitude;
  const selected = useMemo<Point | null>(() => longitude === undefined || latitude === undefined ? null : [longitude, latitude],
    [longitude, latitude]);
  useEffect(() => () => {pending.current?.abort(); reverse.current?.abort();}, []);

  async function search() {
    const term = query.trim();
    if (!term || searching) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setSearchError('');
    setMatches(null);
    setSearching(true);
    try {
      const found = await communityRequest<PlaceSearch>('/api/places?q=' + encodeURIComponent(term), {signal: controller.signal});
      if (!controller.signal.aborted) setMatches(found);
    } catch (error) {
      if (!controller.signal.aborted) setSearchError(error instanceof Error ? error.message : '地点搜索暂不可用');
    } finally {
      if (pending.current === controller && !controller.signal.aborted) setSearching(false);
    }
  }

  function choose(location: Place) {
    reverse.current?.abort();
    setPlace(location);
    setMatches(null);
    setFocus(globeTarget(location));
  }

  function pick([lon, lat]: Point, province?: Province) {
    reverse.current?.abort();
    const name = province?.name ?? lon.toFixed(4) + '，' + lat.toFixed(4);
    setMatches(null);
    setPlace({name, longitude: lon, latitude: lat,
      region: {country: province ? 'cn' : '', province: province?.name ?? '', city: '', district: ''}});
    const controller = new AbortController();
    reverse.current = controller;
    void communityRequest<Place>('/api/places/reverse?lon=' + lon + '&lat=' + lat, {signal: controller.signal}).then(result => {
      if (controller.signal.aborted) return;
      setPlace(current => current?.longitude === lon && current.latitude === lat ? {
        ...current,
        name: current.name === name ? result.name || current.name : current.name,
        region: {
          country: result.region.country || current.region.country,
          province: result.region.province || current.region.province,
          city: result.region.city || current.region.city,
          district: result.region.district || current.region.district,
        },
      } : current);
    }).catch(() => {});
  }

  return <fieldset className="community-place">
    <legend>标记地点</legend>
    <div className="community-place-search">
      <input type="search" aria-label="搜索地点" placeholder="搜索城市、地址或场馆" value={query} maxLength={100}
        onChange={event => {
          pending.current?.abort(); setSearching(false); setQuery(event.target.value); setMatches(null); setSearchError('');
        }}
        onKeyDown={event => {if (event.key === 'Enter') {event.preventDefault(); void search();}}}/>
      <button className="community-quiet" type="button" disabled={searching || !query.trim()} onClick={() => void search()}>
        <Search size={17}/> {searching ? '正在搜索…' : '搜索'}
      </button>
    </div>
    {searchError && <p className="community-error" role="alert">{searchError}</p>}
    {matches && <div className="community-place-results" aria-label="地点搜索结果">
      {matches.items.length ? <ul>{matches.items.map(location => <li key={location.longitude + ':' + location.latitude}>
        <button type="button" onClick={() => choose(location)}><MapPin size={16}/>{location.name}</button>
      </li>)}</ul> : <p role="status">{matches.online ? '暂无匹配地点，可以在地球上点选。' : '在线地点服务暂不可用，可以在地球上点选。'}</p>}
      {matches.online && <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>}
    </div>}
    <div className="community-picker">
      <Globe provinces={provinces} focus={focus} picked={selected} night={night} onPick={pick}/>
    </div>
    {place ? <div className="community-chosen-location">
      <label>地点名称<input required maxLength={160} value={place.name} onChange={event => {
        const name = event.target.value; setPlace(current => current ? {...current, name} : current);
      }}/></label>
      <button type="button" className="community-quiet" aria-label="查看已选点位" onClick={() => setFocus(globeTarget(place))}>
        <LocateFixed size={18}/> 查看点位
      </button>
      <button type="button" className="community-quiet" onClick={() => {reverse.current?.abort(); setPlace(null); setFocus(undefined);}}>清除地点</button>
    </div> : null}
  </fieldset>;
}
