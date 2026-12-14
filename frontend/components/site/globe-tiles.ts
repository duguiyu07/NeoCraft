import type {Point} from '@/lib/content';

export const MAP_ASSETS = '/data/terrain-v023';
export const TERRAIN_ASSETS = '/data/terrain-v022';
export type GeoBounds = {west: number; south: number; east: number; north: number};
export const WORLD: GeoBounds = {west: -180, south: -90, east: 180, north: 90};
const degrees = Math.PI / 180;

export function viewBounds([longitude, latitude]: Point, halfWidth: number, halfHeight: number): GeoBounds {
  return {west: longitude - halfWidth, east: longitude + halfWidth, south: latitude - halfHeight, north: latitude + halfHeight};
}

type Tile = {key: string; bounds: GeoBounds};

export function tilesInView(view: GeoBounds, zoom: number): Tile[] {
  const count = 2 ** zoom;
  const row = (latitude: number) => {
    const radians = Math.max(-85.05113, Math.min(85.05113, latitude)) * degrees;
    return (1 - Math.asinh(Math.tan(radians)) / Math.PI) * count / 2;
  };
  const latitude = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / count))) / degrees;
  const tiles: Tile[] = [];
  const firstY = Math.max(0, Math.floor(row(view.north)));
  const lastY = Math.min(count - 1, Math.ceil(row(view.south)) - 1);
  const firstX = Math.floor((view.west + 180) / 360 * count);
  const lastX = Math.ceil((view.east + 180) / 360 * count) - 1;
  for (let y = firstY; y <= lastY; y++) {
    const north = latitude(y), south = latitude(y + 1);
    for (let x = firstX; x <= lastX; x++) {
      const west = 360 * x / count - 180;
      tiles.push({key: ((x % count + count) % count) + '/' + y, bounds: {west, east: west + 360 / count, north, south}});
    }
  }
  return tiles;
}
