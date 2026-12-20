import type {MapMarker, Region} from '@/lib/community';
import type {Point} from '@/lib/content';

export type GeoGroup = {id: string; items: MapMarker[]; point: Point};
export type MarkerGroup = Omit<GeoGroup, 'point'> & {x: number; y: number};
export type PlacedGroup = MarkerGroup & {anchorX: number; anchorY: number};
type Unit = [number, number, number];
const degrees = Math.PI / 180;
const regionLevels: (keyof Region)[] = ['country', 'province', 'city', 'district'];
const individualDistance = 1.042;
const tiers = [
  {distance: 3.30, depth: 1, radius: 8.5},
  {distance: 2.40, depth: 1, radius: 6},
  {distance: 1.75, depth: 2, radius: 4.2},
  {distance: 1.45, depth: 2, radius: 2.5},
  {distance: 1.24, depth: 3, radius: 1.5},
  {distance: 1.13, depth: 3, radius: .78},
  {distance: 1.075, depth: 4, radius: .39},
  {distance: 1.043, depth: 4, radius: .17},
  {distance: individualDistance, depth: 0, radius: 0},
] as const;
export const minDistance = 1.03;

export function clusterLevel(distance: number) {
  const level = tiers.findIndex(tier => distance >= tier.distance);
  return level < 0 ? tiers.length - 1 : level;
}

const idOf = (marker: MapMarker) => marker.type + '/' + marker.slug;

function unit([longitude, latitude]: Point): Unit {
  const lng = longitude * degrees, lat = latitude * degrees;
  return [Math.cos(lat) * Math.cos(lng), Math.sin(lat), -Math.cos(lat) * Math.sin(lng)];
}

function viewPoint([x, y, z]: Unit): Point {
  return [Math.atan2(-z, x) / degrees, Math.atan2(y, Math.hypot(x, z)) / degrees];
}

export function groupMarkers(markers: MapMarker[], level: number): GeoGroup[] {
  const tier = tiers[level];
  const trips=markers.filter(marker=>marker.trips).map(marker=>({
    id:idOf(marker),items:[marker],point:[marker.location.longitude,marker.location.latitude] as Point,
  }));
  const sorted = markers.filter(marker=>!marker.trips).sort((first, second) => idOf(first).localeCompare(idOf(second)));
  const regions = new Map<string, {id: string; items: MapMarker[]; vectors: Unit[]; sum: Unit}[]>();
  const cosine = Math.cos(tier.radius * degrees);
  const groups: {id: string; items: MapMarker[]; vectors: Unit[]; sum: Unit}[] = [];
  for (const marker of sorted) {
    const {longitude, latitude, region} = marker.location;
    const vector = unit([longitude, latitude]);
    const key = JSON.stringify(regionLevels.slice(0, tier.depth).map(field => region[field]));
    const buckets = regions.get(key) ?? [];
    const match = tier.depth > 0 && buckets.find(group => group.vectors.every(other =>
      vector[0] * other[0] + vector[1] * other[1] + vector[2] * other[2] >= cosine));
    if (match) {
      match.items.push(marker);
      match.vectors.push(vector);
      for (let axis = 0; axis < 3; axis++) match.sum[axis] += vector[axis];
    } else {
      const group = {id: idOf(marker), items: [marker], vectors: [vector], sum: [...vector] as Unit};
      groups.push(group);
      buckets.push(group);
      regions.set(key, buckets);
    }
  }
  return trips.concat(groups.map(({id, items, sum}) => ({id, items, point: viewPoint(sum)})));
}

export function clusterZoom(group: GeoGroup, level: number, distance: number) {
  let next = level + 1;
  while (next < tiers.length - 1 && groupMarkers(group.items, next).length === 1) next++;
  if (next >= tiers.length - 1) return individualDistance;
  return Math.min(distance, tiers[next - 1].distance - .002);
}

export function placeGroups(groups: MarkerGroup[], width: number, height: number): PlacedGroup[] {
  const cellSize = 44;
  const occupied = new Map<string, {x: number; y: number; radius: number}[]>();
  const cell = (x: number, y: number) => Math.floor(x / cellSize) + ':' + Math.floor(y / cellSize);
  const room = (x: number, y: number, radius: number) => {
    if (x < radius || x > width - radius || y < radius || y > height - radius) return false;
    for (let row = -1; row <= 1; row++) {
      for (let col = -1; col <= 1; col++) {
        if (occupied.get(cell(x + col * cellSize, y + row * cellSize))
          ?.some(other => Math.hypot(x - other.x, y - other.y) < radius + other.radius + 3)) return false;
      }
    }
    return true;
  };
  return [...groups].sort((first, second) => Number(!!second.items[0].trips)-Number(!!first.items[0].trips)||second.items.length - first.items.length).map(group => {
    const radius = group.items.length > 1 || group.items[0].trips ? 19 : 13;
    const anchorX = group.x, anchorY = group.y;
    let x = anchorX, y = anchorY;
    for (let step = 1; step <= 48 && !room(x, y, radius); step++) {
      const offset = 13 + 9 * Math.floor((step - 1) / 8);
      const angle = step * Math.PI / 4 + Math.floor((step - 1) / 8) * .31;
      x = Math.max(radius, Math.min(width - radius, anchorX + Math.cos(angle) * offset));
      y = Math.max(radius, Math.min(height - radius, anchorY + Math.sin(angle) * offset));
    }
    const key = cell(x, y);
    const bucket = occupied.get(key);
    if (bucket) bucket.push({x, y, radius});
    else occupied.set(key, [{x, y, radius}]);
    return {...group, x, y, anchorX, anchorY};
  });
}
