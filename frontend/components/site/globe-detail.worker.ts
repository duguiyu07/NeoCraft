import {paintGlobe, type GlobePaintData} from './globe-paint';
import type {TerrainMessage, TerrainRequest, TerrainResult} from './globe-detail';
import {TERRAIN_ASSETS, tilesInView, type GeoBounds} from './globe-tiles';

const tileLimit = 24;
const cacheLimit = 64;
const indexes = new Map<number, Set<string>>();
const images = new Map<string, ImageBitmap>();
const port = self as unknown as {postMessage: (data: TerrainResult, transfer?: Transferable[]) => void};
let map: GlobePaintData | undefined;
let active: AbortController | undefined;

async function read(path: string, signal: AbortSignal) {
  const response = await fetch(TERRAIN_ASSETS + path, {signal: AbortSignal.any([signal, AbortSignal.timeout(5000)])});
  if (!response.ok) throw Error('近景地形暂不可用');
  return response;
}

async function available(level: number, signal: AbortSignal) {
  let index = indexes.get(level);
  if (!index) {
    index = new Set<string>(await (await read('/tiles-' + level + '.json', signal)).json());
    indexes.set(level, index);
  }
  return index;
}

async function bitmap(key: string, signal: AbortSignal) {
  let image = images.get(key);
  if (image) images.delete(key);
  else image = await createImageBitmap(await (await read('/' + key + '.webp', signal)).blob());
  if (signal.aborted) {image.close(); throw signal.reason;}
  images.set(key, image);
  if (images.size > cacheLimit) {
    const oldest = images.entries().next().value;
    if (oldest) {oldest[1].close(); images.delete(oldest[0]);}
  }
  return image;
}

async function render(request: TerrainRequest, data: GlobePaintData, signal: AbortSignal) {
  const {id, view, maxSize} = request;
  const longitude = view.east - view.west, latitude = view.north - view.south;
  const scale = maxSize / Math.max(longitude, latitude);
  const width = Math.max(1, Math.round(longitude * scale));
  const height = Math.max(1, Math.round(latitude * scale));
  for (const tier of [9, 8, 6]) {
    if (tier > request.tier) continue;
    const index = await available(tier, signal).catch(() => null);
    if (signal.aborted) return;
    if (!index) continue;
    const candidates = tilesInView(view, tier).filter(tile => index.has(tile.key));
    if (!candidates.length || candidates.length > tileLimit) continue;
    const tiles = (await Promise.all(candidates.map(async tile => {
      const image = await bitmap(tier + '/' + tile.key, signal).catch(() => null);
      return image ? {image, bounds: tile.bounds} : null;
    }))).filter(item => item !== null);
    if (signal.aborted) return;
    if (!tiles.length) continue;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) break;
    function rectangle(bounds: GeoBounds): [number, number, number, number] {
      return [(bounds.west - view.west) * width / longitude, (view.north - bounds.north) * height / latitude,
        (bounds.east - bounds.west) * width / longitude, (bounds.north - bounds.south) * height / latitude];
    }
    context.beginPath();
    for (const {bounds} of tiles) context.rect(...rectangle(bounds));
    context.clip();
    paintGlobe(context, data, view);
    context.globalCompositeOperation = 'multiply';
    context.globalAlpha = .84;
    for (const {image, bounds} of tiles) context.drawImage(image, ...rectangle(bounds));
    const image = canvas.transferToImageBitmap();
    port.postMessage({id, tier, view, image}, [image]);
    return;
  }
  if (!signal.aborted) port.postMessage({id, tier: 0});
}

self.addEventListener('message', (event: MessageEvent<TerrainMessage>) => {
  if ('data' in event.data) {map = event.data.data; return;}
  if (!map) return;
  active?.abort();
  active = new AbortController();
  const {signal} = active;
  const request = event.data;
  void render(request, map, signal).catch(() => {
    if (!signal.aborted) port.postMessage({id: request.id, tier: 0});
  });
});
