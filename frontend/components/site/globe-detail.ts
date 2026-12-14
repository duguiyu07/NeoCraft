import type {Point} from '@/lib/content';
import type {GlobePaintData} from './globe-paint';
import {viewBounds, type GeoBounds} from './globe-tiles';

export type TerrainRequest = {id: number; tier: number; view: GeoBounds; maxSize: number};
export type TerrainResult = {id: number; tier: number; view?: GeoBounds; image?: ImageBitmap};
export type TerrainMessage = {data: GlobePaintData} | TerrainRequest;

const radians = Math.PI / 180;
const halfFov = 17.5 * radians;

function terrainView(center: Point, distance: number, aspect: number) {
  const [lng, lat] = center;
  const altitude = distance - 1;
  if (altitude > .34 || lng < 68 || lng > 142 || lat < 12 || lat > 57) return null;
  const angularRadius = (fov: number) => {
    const apparent = distance * Math.sin(fov);
    return (apparent < 1 ? Math.asin(apparent) - fov : Math.acos(1 / distance)) / radians;
  };
  const vertical = angularRadius(halfFov);
  const horizontal = angularRadius(Math.atan(aspect * Math.tan(halfFov))) / Math.max(.45, Math.cos(lat * radians));
  const view = viewBounds(center, horizontal * 1.42, vertical * 1.42);
  const tier = altitude <= .045 ? 9 : altitude <= .15 ? 8 : 6;
  return {view, tier};
}

function sameView(previous: TerrainRequest, next: Pick<TerrainRequest, 'view' | 'tier'>) {
  const {view: a} = previous, {view: b} = next;
  const width = a.east - a.west, height = a.north - a.south;
  return previous.tier === next.tier
    && Math.abs(b.east - a.east) < width * .17 && Math.abs(b.west - a.west) < width * .17
    && Math.abs(b.north - a.north) < height * .17 && Math.abs(b.south - a.south) < height * .17;
}

export function globeDetail(data: GlobePaintData, maxSize: number, invalidate: () => void) {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  let worker: Worker | undefined;
  let current: TerrainRequest | undefined;
  let ready: TerrainResult | undefined;
  let serial = 0, disabled = false, sent = false;
  let timer: number | undefined;

  function clearSchedule() {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  }

  function stop() {
    disabled = true;
    clearSchedule();
    worker?.terminate();
    ready?.image?.close();
    ready = undefined;
  }

  function start() {
    try {
      worker = new Worker(new URL('./globe-detail.worker.ts', import.meta.url));
      worker.onmessage = ({data: result}: MessageEvent<TerrainResult>) => {
        if (disabled || result.id !== current?.id) {result.image?.close(); return;}
        ready?.image?.close();
        ready = result;
        invalidate();
      };
      worker.onerror = stop;
      worker.postMessage({data} satisfies TerrainMessage);
    } catch {stop();}
  }

  return {
    update(center: Point, distance: number, aspect: number, moving: boolean) {
      if (disabled) return;
      if (moving) {clearSchedule(); return;}
      const next = terrainView(center, distance, aspect);
      if (!next) {clearSchedule(); return;}
      if (!current || !sameView(current, next)) {
        clearSchedule();
        ready?.image?.close();
        ready = undefined;
        current = {...next, id: ++serial, maxSize};
        sent = false;
      }
      if (!sent && timer === undefined) {
        const request = current;
        timer = window.setTimeout(() => {
          timer = undefined;
          if (!worker) start();
          if (disabled || !worker || request !== current) return;
          sent = true;
          worker.postMessage(request);
        }, 170);
      }
      if (ready) {
        const result = ready;
        ready = undefined;
        return result;
      }
    },
    dispose: stop,
  };
}
