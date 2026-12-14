import type {Point} from '@/lib/content';
import {spherical} from './globe-texture';
import {MAP_ASSETS, tilesInView, viewBounds} from './globe-tiles';

export type ScreenPoint = {x: number; y: number};
type Place = [longitude: number, latitude: number, level: number, name: string];
type Located = {place: Place; position: ReturnType<typeof spherical>; width: number; height: number};
type Project = (position: Located['position']) => ScreenPoint | null;
type Gazetteer = {points: Place[]; tiles: string[]};
type Label = {element: HTMLSpanElement; x?: number; y?: number; removal?: number};

const radians = Math.PI / 180;
const halfFov = 17.5 * radians;

function located(places: Place[]): Located[] {
  return places.filter(place => place[2] <= 3).map(place => {
    const [longitude, latitude, level, name] = place;
    const width = Math.min(112, Math.max(19, name.length * (/^[\u3400-\u9fff· ]+$/.test(name) ? 6.8 : 3.8) + 5));
    return {place, position: spherical([longitude, latitude]), width, height: level === 0 ? 14 : 10};
  });
}

export function globeNames(layer: HTMLElement, signal: AbortSignal, invalidate: () => void) {
  let world: Located[] | null = null;
  let available = new Set<string>();
  const local = new Map<string, Located[]>();
  const requested = new Map<string, Promise<void>>();
  const rendered = new Map<Located, Label>();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let selected = new Set<Located>();
  let waiting = '';
  let pendingLayout = true;
  let lastAltitude: number | undefined;

  async function load<T>(path: string): Promise<T> {
    const response = await fetch(MAP_ASSETS + path, {signal: AbortSignal.any([signal, AbortSignal.timeout(6000)])});
    if (!response.ok) throw Error('地名暂不可用');
    return response.json();
  }

  void load<Gazetteer>('/places-world.json').then(data => {
    world = located(data.points);
    available = new Set(data.tiles);
    invalidate();
  }).catch(() => {world = [];});

  function loadTile(key: string) {
    let task = requested.get(key);
    if (!task) {
      task = load<Place[]>('/places/' + key + '.json').then(data => {
        local.set(key, located(data));
      }).catch(() => {local.set(key, []);}).finally(() => {requested.delete(key);});
      requested.set(key, task);
    }
    return task;
  }

  function retire(entry: Located, label: Label) {
    if (label.removal !== undefined) return;
    label.element.removeAttribute('data-visible');
    const remove = () => {label.element.remove(); rendered.delete(entry);};
    if (reduceMotion.matches) remove();
    else label.removal = window.setTimeout(remove, 180);
  }

  function choose(center: Point, distance: number, width: number, height: number, obstacles: ScreenPoint[], project: Project) {
    if (!world) return false;
    const altitude = distance - 1;
    const detail = altitude <= .095 ? 3 : altitude <= .75 ? 2 : altitude < 1.6 ? 1 : 0;
    const apparent = distance * Math.sin(halfFov);
    const half = (apparent >= 1 ? Math.acos(1 / distance) : Math.asin(apparent) - halfFov) / radians;
    const horizontal = Math.min(180, half * Math.max(1, width / height) / Math.max(.24, Math.cos(center[1] * radians)));
    const view = viewBounds(center, horizontal + .2, half + .2);
    const keys = detail === 3 ? tilesInView(view, 6).map(tile => tile.key).filter(key => available.has(key)) : [];
    const absent = keys.filter(key => !local.has(key));
    if (absent.length) {
      const batch = absent.join('|');
      if (waiting !== batch) {
        waiting = batch;
        void Promise.all(absent.map(loadTile)).then(() => {
          if (!signal.aborted && waiting === batch) {waiting = ''; invalidate();}
        });
      }
      return false;
    }

    const candidates = world.concat(keys.flatMap(key => local.get(key) ?? [])).flatMap(entry => {
      const [longitude, latitude, level] = entry.place;
      if (level > detail || latitude < view.south || latitude > view.north) return [];
      const longitudeInView = longitude + Math.round((center[0] - longitude) / 360) * 360;
      if (longitudeInView < view.west || longitudeInView > view.east) return [];
      const point = project(entry.position);
      if (!point) return [];
      const edge = Math.max(entry.width + 4, width * .07);
      const verticalEdge = Math.max(24, height * .075);
      if (point.x < edge || point.x > width - edge || point.y < verticalEdge || point.y > height - verticalEdge) return [];
      return [{entry, ...point, radius: (point.x / width - .5) ** 2 + (point.y / height - .5) ** 2}];
    }).sort((a, b) => a.entry.place[2] - b.entry.place[2] || a.radius - b.radius);
    const limit = Math.max(10, Math.min(46, Math.floor(width * height / 23_000)));
    const names = new Set<string>();
    const kept = new Set<Located>();
    const occupied = obstacles.map(point => ({...point, w: 27, h: 22}));
    for (const {entry, x, y} of candidates) {
      if (kept.size >= limit) break;
      const name = entry.place[3];
      const {width: w, height: h} = entry;
      if (names.has(name) || occupied.some(box => Math.abs(box.x - x) < box.w + w && Math.abs(box.y - y) < box.h + h)) continue;
      occupied.push({x, y, w, h});
      names.add(name);
      kept.add(entry);
    }
    for (const [entry, label] of rendered) {
      if (!kept.has(entry)) retire(entry, label);
    }
    selected = kept;
    return true;
  }

  return {
    paint(center: Point, distance: number, width: number, height: number, obstacles: ScreenPoint[],
          idle: boolean, reframe: boolean, project: Project) {
      pendingLayout ||= reframe;
      const altitude = distance - 1;
      const zoomed = lastAltitude !== undefined && Math.abs(Math.log(altitude / lastAltitude)) > .14;
      if ((zoomed || idle && pendingLayout) && choose(center, distance, width, height, obstacles, project)) {
        lastAltitude = altitude;
        pendingLayout = false;
      }
      for (const entry of selected) {
        const point = project(entry.position);
        const visible = Boolean(point && point.x > 10 && point.x < width - 10 && point.y > 14 && point.y < height - 14);
        let label = rendered.get(entry);
        if (!label) {
          if (!visible) continue;
          const element = document.createElement('span');
          element.className = 'community-geographic-name';
          element.dataset.level = String(entry.place[2]);
          element.textContent = entry.place[3];
          label = {element};
          rendered.set(entry, label);
          layer.append(element);
        }
        if (label.removal !== undefined) {
          window.clearTimeout(label.removal);
          label.removal = undefined;
        }
        if (visible && point) {
          const x = Math.round(point.x), y = Math.round(point.y);
          if (x !== label.x || y !== label.y) {
            label.x = x;
            label.y = y;
            label.element.style.translate = 'calc(' + x + 'px - 50%) calc(' + y + 'px - 50%)';
          }
        }
        label.element.toggleAttribute('data-visible', visible);
      }
    },
    dispose() {
      for (const label of rendered.values()) window.clearTimeout(label.removal);
      layer.replaceChildren();
      rendered.clear();
      selected.clear();
    },
  };
}
