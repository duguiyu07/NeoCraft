"use client";

import {showTrips} from './trips';
import {useState} from 'react';
import {articleHref, type Point, type Province, type Selection} from '@/lib/content';
import type {MapMarker} from '@/lib/community';

export type GlobeFocus = {point: Point; distance: number};
export type AtlasMapProps = {
  markers?: MapMarker[];
  provinces: Province[];
  focus?: GlobeFocus;
  adjustment?: {factor:number};
  picked?: Point | null;
  night?: boolean;
  expanded?: boolean;
  onOpen?: (selection: Selection, trigger: HTMLElement) => void;
  onPick?: (point: Point, province?: Province) => void;
};

export default function AtlasMapFallback({markers = [], onOpen, onPick}: AtlasMapProps) {
  const [filter, setFilter] = useState('');
  const [longitude, setLongitude] = useState('');
  const [latitude, setLatitude] = useState('');
  const valid = longitude.trim() !== '' && latitude.trim() !== ''
    && Math.abs(Number(longitude)) <= 180 && Math.abs(Number(latitude)) <= 90;
  return <div className="community-map-fallback">
    <p>此设备暂时无法显示三维地球。</p>
    {onPick ? <div role="group" aria-label="输入坐标">
      <label>经度<input type="number" value={longitude} onChange={event => setLongitude(event.target.value)} min="-180" max="180" step="any"/></label>
      <label>纬度<input type="number" value={latitude} onChange={event => setLatitude(event.target.value)} min="-90" max="90" step="any"/></label>
      <button type="button" disabled={!valid} onClick={() => onPick([Number(longitude), Number(latitude)])}>选定坐标</button>
    </div> : <>
      <input type="search" aria-label="查找地图贴文" placeholder="查找地图贴文" value={filter} onChange={event => setFilter(event.target.value)}/>
      <ul>{markers.filter(marker => (marker.title + ' ' + marker.location.name).toLowerCase().includes(filter.trim().toLowerCase()))
        .map(marker => {
          if(marker.trips)return <li key={marker.slug}><button onClick={()=>showTrips(marker.trips!)}>我的行程 · {marker.title}</button></li>;
          const selection: Selection = {kind: marker.type, id: marker.slug};
          const href=marker.slug.startsWith('cine:') ? '/cine/works/'+marker.slug.split(':')[1]+'/' : articleHref(selection);
          return <li key={marker.type + '/' + marker.slug}><a href={href} onClick={event => {
            if (onOpen && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
              event.preventDefault();
              onOpen(selection, event.currentTarget);
            }
          }}>{marker.title}</a></li>;
        })}</ul>
    </>}
  </div>;
}

