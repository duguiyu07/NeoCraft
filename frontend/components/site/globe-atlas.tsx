"use client";

import {useCallback, useEffect, useRef, useState} from 'react';
import {showTrips} from './trips';
import {Minus, Plus} from 'lucide-react';
import {geoContains} from 'd3-geo';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import type {MapMarker} from '@/lib/community';
import AtlasMapFallback, {type AtlasMapProps, type GlobeFocus} from './atlas-map-fallback';
import {clusterLevel, clusterZoom, groupMarkers, minDistance, placeGroups, type GeoGroup, type MarkerGroup} from './globe-clusters';
import {GlobeWardrobe} from './globe-wardrobe';
import {defaults, connections, flatPoint, type Style} from './globe-style';
import {dress} from './globe-emblems';
import {GlobePlacement} from './globe-placement';
import type {Entry} from '@/lib/content';
import {cobeOverview} from './globe-cobe';
import {coordinates, globeSurface, loadGlobe, spherical} from './globe-texture';
import {globeNames} from './globe-names';
import {MAP_ASSETS} from './globe-tiles';

const maxDistance = 7.4;
const initialMotionPixels = 640_000;
const minimumMotionPixels = 160_000;
const emptyMarkers: MapMarker[] = [];
type XY = {x: number; y: number};
type SceneHandle = {focus: (target?: GlobeFocus) => void; zoom: (factor: number) => void; invalidate: () => void};
type Flight = {from: THREE.Vector3; rotation: THREE.Quaternion; distance: number; target: number; began: number};
type Sprite = {
  group: GeoGroup; position: THREE.Vector3; button: HTMLButtonElement; line: HTMLSpanElement;
  dx: number; dy: number;
};

export default function GlobeAtlas(props: AtlasMapProps) {
  const {focus, picked, night, expanded, markers = emptyMarkers, onPick} = props;
  const host = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const pin = useRef<HTMLSpanElement>(null);
  const handle = useRef<SceneHandle | null>(null);
  const latest = useRef(props);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  const [unfold,setUnfold]=useState(0);
  const prefs=useRef(defaults);
  const catalog=useRef(new Map<string,Entry>());
  const previousEntries=useRef<Entry[]|null>(null);
  const apply=useCallback((s:Style,entries:Entry[])=>{
    prefs.current=s;
    if(previousEntries.current!==entries){
      previousEntries.current=entries;
      catalog.current=new Map(entries.map(e=>[e.slug,e]));
    }
    handle.current?.invalidate();
  },[]);
  const applied=useRef<AtlasMapProps['adjustment']>(undefined);
  useEffect(() => {latest.current = props;}, [props]);
  useEffect(() => {handle.current?.focus(focus);}, [focus]);
  useEffect(()=>{
    const command=props.adjustment;
    if(!command||busy||failed||applied.current===command||!handle.current)return;
    applied.current=command;
    handle.current.zoom(command.factor);
    document.getElementById('home-map')?.scrollIntoView({block:'start'});
  },[props.adjustment,busy,failed]);
  useEffect(() => {handle.current?.invalidate();}, [markers, night, picked, expanded]);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 16_000);
    let disposed = false, frame = 0, active = true, dirty = true;
    let clean = () => {};
    function queue() {
      if (!disposed && active && !frame) frame = requestAnimationFrame(render);
    }
    let render: FrameRequestCallback = () => {};

    async function start(container: HTMLDivElement) {
      const data = await loadGlobe(controller.signal);
      if (disposed) return;
      const renderer = new THREE.WebGLRenderer({alpha: true, antialias: true, powerPreference: 'high-performance'});
      const fullPixelRatio = Math.min(devicePixelRatio, 2);
      let pixelRatio = fullPixelRatio;
      let motionPixels = initialMotionPixels, slowFrames = 0, previousMotionFrame = 0, lastReduction = 0;
      renderer.setPixelRatio(pixelRatio);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const surface = globeSurface(data, renderer, controller.signal, Boolean(latest.current.onPick), invalidate);
      const nameLayer = names.current ? globeNames(names.current, controller.signal, invalidate) : undefined;
      const scene = new THREE.Scene();
      scene.add(surface.mesh);
      const canvas = renderer.domElement;
      canvas.tabIndex = 0;
      canvas.className = 'community-globe-canvas';
      canvas.setAttribute('aria-label', latest.current.onPick ? '地球选点' : '可拖动和缩放的地球');
      container.append(canvas);
      let overview: ReturnType<typeof cobeOverview>, overviewMix = 0;
      if (!latest.current.onPick) {
        try { overview = cobeOverview(canvas, invalidate); }
        catch { /* Keep the terrain renderer if the extra context is unavailable. */ }
      }
      const hero = container.closest<HTMLElement>('.community-hero');
      const wheelBounds = hero?.querySelector('.community-globe-frame') ?? canvas;
      const wheelScope = hero ? container.closest<HTMLElement>('.community-shell') ?? canvas : canvas;
      const camera = new THREE.PerspectiveCamera(35, 1, .001, 30);
      const controls = new OrbitControls(camera, canvas);
      const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
      controls.enablePan = false;
      controls.enableDamping = !reduceMotion.matches;
      controls.dampingFactor = .18;
      controls.zoomSpeed = .7;
      controls.minDistance = minDistance;
      controls.maxDistance = maxDistance;

      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const pickedWorld = new THREE.Vector3();
      const sphere = new THREE.Sphere(new THREE.Vector3(), 1);
      const up=new THREE.Vector3(0,1,0);
      const projected = new THREE.Vector3();
      const rotation = new THREE.Quaternion();
      let width = 1, height = 1, dragging = false, wasMoving = false, reshape = true;
      let flight: Flight | null = null;
      let pointerStart: XY | null = null;
      let cached: MapMarker[] | undefined;
      let level = -1;
      let sprites: Sprite[] = [];
      let flat=0, lastTick=0, pauseUntil=0, redraw=true, resumeTimer=0;
      function pause(ms:number){
        pauseUntil=performance.now()+ms;
        window.clearTimeout(resumeTimer);
        if(prefs.current.auto)resumeTimer=window.setTimeout(invalidate,ms+60);
      }
      let lastStyle:Style|undefined, lastCatalog:Map<string,Entry>|undefined;
      let links:ReturnType<typeof connections>=[];
      function fold(){
        if (prefs.current.flat && !latest.current.onPick) {
          prefs.current={...prefs.current,flat:false};
          setUnfold(i=>i+1);
        }
      }
      const placement = new GlobePlacement();
      const retiring = new Set<number>();

      function markVisible(element: HTMLElement, visible: boolean) {
        element.toggleAttribute('data-visible', visible);
        if (element instanceof HTMLButtonElement) {
          element.inert = !visible;
          if (!visible && document.activeElement === element) canvas.focus({preventScroll: true});
        }
      }

      function retire(sprite: Sprite) {
        markVisible(sprite.button, false);
        markVisible(sprite.line, false);
        if (reduceMotion.matches) {sprite.button.remove(); sprite.line.remove(); return;}
        const timer = window.setTimeout(() => {
          sprite.button.remove();
          sprite.line.remove();
          retiring.delete(timer);
        }, 260);
        retiring.add(timer);
      }

      function invalidate() {
        dirty = true;
        queue();
      }

      function home(): GlobeFocus {
        const ratio = THREE.MathUtils.clamp(width / height, .35, 1);
        return {point: [103, 30], distance: Math.min(maxDistance, 1.09 / Math.sin(Math.atan(Math.tan(35 * Math.PI / 360) * ratio)))};
      }

      function focusOn(target = home(), initial = false) {
        if(!initial){fold();pause(5000)}
        const to = spherical(target.point);
        const length = THREE.MathUtils.clamp(target.distance, minDistance, maxDistance);
        if (initial || reduceMotion.matches) {
          flight = null;
          camera.position.copy(to.multiplyScalar(length));
          controls.update();
        } else {
          const from = camera.position.clone().normalize();
          flight = {from, rotation: new THREE.Quaternion().setFromUnitVectors(from, to),
            distance: camera.position.length(), target: length, began: performance.now()};
        }
        invalidate();
      }

      function resize() {
        const rect = container.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        width = rect.width;
        height = rect.height;
        container.parentElement?.style.setProperty('--nc16-h',height+'px');
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
        reshape = true;
        invalidate();
      }

      function zoom(factor: number) {
        fold();
        flight = null;
        const distance = camera.position.length();
        camera.position.setLength(THREE.MathUtils.clamp(1 + (distance - 1) * factor, minDistance, maxDistance));
        controls.update();
        invalidate();
      }

      function screen(position: THREE.Vector3): XY | null {
        if(flat>0){
          const d=camera.position.length();
          const normal=1/(.8*Math.tan(camera.fov*Math.PI/360)*Math.sqrt(d*d-1));
          return flatPoint(coordinates(position),coordinates(camera.position),width,height,flat,normal);
        }
        const dot = position.dot(camera.position);
        if (dot < 1.0001 * (1 - overviewMix)) return null;
        projected.copy(position).project(camera);
        if (overviewMix) {
          // Undo perspective foreshortening for COBE's orthographic dots.
          const d = camera.position.length();
          const factor = (d - dot / d) / Math.sqrt(d * d - 1);
          projected.multiplyScalar(1 + overviewMix * (factor - 1));
        }
        if (Math.abs(projected.x) > 1.09 || Math.abs(projected.y) > 1.09) return null;
        return {x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2};
      }

      function rebuild(next: MapMarker[], nextLevel: number) {
        const list = layer.current;
        if (!list) return;
        cached = next;
        level = nextLevel;
        const previous = new Map(sprites.map(sprite => [sprite.group.id, sprite]));
        const fragment = document.createDocumentFragment();
        sprites = groupMarkers(next, nextLevel).map(group => {
          const {items} = group;
          const existing = previous.get(group.id);
          if (existing && existing.group.items.length === items.length && items.every((item, i) => item === existing.group.items[i])) {
            previous.delete(group.id);
            return existing;
          }
          const marker = items[0], multiple = items.length > 1;
          const line = document.createElement('span');
          line.className = 'community-map-tether';
          line.setAttribute('aria-hidden', 'true');
          const button = document.createElement('button');
          button.className = 'community-map-point globe-project-label';
          button.type = 'button';
          button.inert = true;
          button.dataset.groupId = group.id;
          button.setAttribute('aria-label', multiple ? items.length + ' 篇贴文' : marker.title);
          if(marker.trips){
            button.dataset.trip='true';
            button.title=marker.title;
            button.setAttribute('aria-label','我的行程 · '+marker.title);
            const icon=document.createElement('i');
            icon.textContent=marker.trips.length>1?String(marker.trips.length):'';
            button.append(icon);
          } else if (multiple) {
            button.dataset.count = String(items.length);
            button.textContent = String(items.length);
          } else {
            button.title = marker.title;
            const dot = document.createElement('span');
            dot.setAttribute('aria-hidden', 'true');
            button.append(dot);
          }
          button.onclick = () => {
            if(marker.trips)showTrips(marker.trips);
            else if (multiple) focusOn({point: group.point, distance: clusterZoom(group, level, camera.position.length())});
            else latest.current.onOpen?.({kind: marker.type, id: marker.slug}, button);
          };
          fragment.append(line, button);
          return {group, position: spherical(group.point), button, line, dx: 0, dy: 0};
        });
        for (const sprite of previous.values()) retire(sprite);
        list.append(fragment);
      }

      function labels(distance: number, idle: boolean, reframe: boolean, now: number, spinning: boolean) {
        const source = latest.current.markers ?? emptyMarkers;
        const s=prefs.current;
        const styled=!latest.current.onPick && s.kind!=='number';
        // Keep the same tier through floating-point jitter at a zoom boundary.
        const candidate = clusterLevel(distance);
        const nextLevel = flat > 0 ? 0 :
          level >= 0 && Math.abs(candidate - level) === 1 &&
          clusterLevel(distance + Math.sign(candidate - level) * .0001) === level ? level : candidate;
        const changed = source !== cached || level !== nextLevel;
        if (changed) rebuild(source, nextLevel);
        if(changed||redraw){
          if(layer.current){
            layer.current.dataset.designId=s.id;
            layer.current.style.setProperty('--pin-size',String(s.size/100));
            for(const sprite of sprites){
              if(sprite.button.dataset.trip) continue;
              if(redraw || !sprite.button.firstChild || !sprite.button.dataset.symbol && styled)
                dress(sprite.button,sprite.group,s,catalog.current,source.length);
            }
          }
          redraw=false;
        }
        const visible: MarkerGroup[] = [];
        const positions = new Map<string, XY>();
        for (const sprite of sprites) {
          const point = screen(sprite.position);
          if (point) {
            if (styled && !flat && !placement.has(sprite.group.id) &&
                sprite.position.dot(camera.position) < 1 - overviewMix + .028 * (distance - 1 + overviewMix)) continue;
            visible.push({...sprite.group, ...point});
            positions.set(sprite.group.id, point);
          }
        }
        if(styled){
          const placed=placement.arrange(visible,width,height,s,nextLevel,!idle||spinning,now,reduceMotion.matches);
          if (placement.animating) invalidate();
          for(const sprite of sprites){
            const id=sprite.group.id, pt=positions.get(id), spot=placed.get(id);
            if(!pt||!spot){positions.delete(id);continue}
            sprite.dx=spot.dx;sprite.dy=spot.dy-s.elevation;
            const edge=flat>0?1:THREE.MathUtils.clamp((sprite.position.dot(camera.position)-1+overviewMix)/(distance-1+overviewMix)*7,.1,1);
            sprite.button.style.setProperty('--edge',String(edge));
          }
        }else if (reframe || changed) {
          placement.clear();
          const layout = new Map(placeGroups(visible, width, height).map(group => [group.id, group]));
          for (const sprite of sprites) {
            const position = layout.get(sprite.group.id);
            if (!position) continue;
            sprite.dx = position.x - position.anchorX;
            sprite.dy = position.y - position.anchorY;
          }
        }
        const obstacles: XY[] = [];
        for (const {group, button, line, dx, dy} of sprites) {
          const point = positions.get(group.id);
          markVisible(button, Boolean(point));
          const hideLine = !s.lines || !point || Math.abs(dx) + Math.abs(dy) < 3;
          markVisible(line, !hideLine);
          if (!point) continue;
          const x = point.x + dx, y = point.y + dy;
          if(s.kind==='card'){
            button.style.setProperty('--card-x',Math.max(90-x,Math.min(0,width-x-90))+'px');
            button.style.setProperty('--card-y',y<117?'auto':'49px');
            button.style.setProperty('--card-top',y<117?'49px':'auto');
          }
          obstacles.push({x, y});
          button.style.translate = 'calc(' + x + 'px - 50%) calc(' + y + 'px - 50%)';
          if (!hideLine) {
            line.style.width = Math.hypot(dx, dy) + 'px';
            line.style.translate = point.x + 'px ' + point.y + 'px';
            line.style.rotate = Math.atan2(dy, dx) + 'rad';
          }
        }
        const selection = latest.current.picked;
        const selected = selection ? screen(spherical(selection)) : null;
        if (pin.current) {
          markVisible(pin.current, Boolean(selected));
          if (selected) {
            obstacles.push(selected);
            pin.current.style.translate = 'calc(' + selected.x + 'px - 50%) calc(' + selected.y + 'px - 50%)';
          }
        }
        if(names.current) names.current.hidden=!(latest.current.onPick||s.names);
        if(latest.current.onPick||s.names) nameLayer?.paint(coordinates(camera.position), distance, width, height, obstacles, idle, reframe || changed,
          position => !flat && position.dot(camera.position) < 1 - overviewMix + (distance - 1) * .12 ? null : screen(position));
      }

      render = now => {
        frame = 0;
        if (!active || document.hidden) return;
        const s=prefs.current;
        const source=latest.current.markers??emptyMarkers;
        if(lastStyle!==s||catalog.current!==lastCatalog||cached!==source){
          links=latest.current.onPick || !s.lines ? [] : connections(source,s.links);
          redraw = redraw || lastStyle?.kind !== s.kind || lastStyle.badge !== s.badge ||
            catalog.current !== lastCatalog || cached !== source;
          lastStyle=s;lastCatalog=catalog.current;reshape=true;dirty=true;
        }
        const target=overview&&s.flat?1:0;
        if(!overview&&s.flat)fold();
        const rolling=!flat&&!s.flat&&s.auto&&!reduceMotion.matches&&!dragging&&!flight&&now>pauseUntil&&camera.position.length()>2.1;
        const animate=links.length>0&&s.moving&&!reduceMotion.matches&&(camera.position.length()>2.1||flat>0);
        const elapsed=Math.min(80,now-lastTick);
        if(rolling||animate||target!==flat){
          queue();
          if(!dirty&&!flight&&!dragging&&elapsed<33)return;
          dirty=true;
          if(rolling)camera.position.applyAxisAngle(up,elapsed*s.speed*.000018);
          if(target!==flat){
            const step=reduceMotion.matches?1:elapsed/650;
            flat=target?Math.min(1,flat+step):Math.max(0,flat-step);
            if(container.parentElement)container.parentElement.dataset.flatten=String(flat);
            reshape=true;
          }
        }
        lastTick=now;
        if (flight) {
          const progress = Math.min(1, (now - flight.began) / 420);
          const t = 1 - (1 - progress) ** 3;
          rotation.identity().slerp(flight.rotation, t);
          camera.position.copy(flight.from).applyQuaternion(rotation)
            .multiplyScalar(THREE.MathUtils.lerp(flight.distance, flight.target, t));
          if (progress === 1) flight = null;
          dirty = true;
        }
        const moved = controls.update();
        const motion = dragging || moved || Boolean(flight);
        if (moved || flight) {dirty = true; queue();}
        const settled = wasMoving && !motion;
        if (settled) dirty = true;
        wasMoving = motion;
        if (!dirty) return;
        dirty = false;
        const distance = camera.position.length();
        const altitude = distance - 1;
        const closeMotion = motion && altitude <= .24;
        let targetRatio = fullPixelRatio;
        if (closeMotion) {
          if (!previousMotionFrame && now - lastReduction > 15_000) motionPixels = initialMotionPixels;
          slowFrames = previousMotionFrame && now - previousMotionFrame > 42 ? slowFrames + 1 : 0;
          if (slowFrames >= 3) {
            motionPixels = Math.max(minimumMotionPixels, motionPixels * .63);
            lastReduction = now;
            slowFrames = 0;
          }
          previousMotionFrame = now;
          targetRatio = Math.min(fullPixelRatio, Math.sqrt(motionPixels / (width * height)));
        } else {
          previousMotionFrame = 0;
          slowFrames = 0;
        }
        if (pixelRatio !== targetRatio) {
          pixelRatio = targetRatio;
          renderer.setPixelRatio(pixelRatio);
        }
        hero?.toggleAttribute('data-moving', motion);
        controls.rotateSpeed = Math.min(.65, .30 * altitude * Math.min(1, Math.sqrt(altitude / .35)));
        const action = latest.current.expanded ? 'none' : 'pan-y';
        if (canvas.style.touchAction !== action) canvas.style.touchAction = action;
        const globe = container.parentElement;
        const terrain = String(surface.terrain(coordinates(camera.position), distance, width / height, motion));
        if (globe) {
          const close = String(distance < 1.7), band = String(clusterLevel(distance));
          if (globe.dataset.close !== close) globe.dataset.close = close;
          if (globe.dataset.zoomLevel !== band) globe.dataset.zoomLevel = band;
          if (globe.dataset.terrainLevel !== terrain) globe.dataset.terrainLevel = terrain;
        }
        surface.display(Boolean(latest.current.night), distance, height);
        try {
          overviewMix = overview?.paint(coordinates(camera.position), distance, camera.fov, s.night||Boolean(latest.current.night), s, flat, links, animate?now*.00032*s.arcSpeed:null) ?? 0;
        } catch {
          overview?.dispose();
          overview = undefined; flat=0;
          overviewMix = 0;
        }
        if(!overviewMix&&flat){flat=0;fold()}
        canvas.style.opacity = overviewMix === 1 ? '0' : '1';
        if (overviewMix < 1) renderer.render(scene, camera);
        labels(distance, !motion, settled || reshape, now, rolling || flat !== target);
        reshape = false;
      };

      function remember(event: PointerEvent) {
        pointerStart = event.isPrimary ? {x: event.clientX, y: event.clientY} : null;
      }

      function pick(event: MouseEvent) {
        if (!latest.current.onPick || !pointerStart
          || Math.hypot(pointerStart.x - event.clientX, pointerStart.y - event.clientY) > 7) return;
        const rect = canvas.getBoundingClientRect();
        pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
        raycaster.setFromCamera(pointer, camera);
        if (!raycaster.ray.intersectSphere(sphere, pickedWorld)) return;
        const point = coordinates(pickedWorld);
        const province = data.regions.find(region => geoContains(region, point));
        latest.current.onPick(point, latest.current.provinces.find(item => item.id === String(province?.properties.adcode)));
      }

      function wheel(event: WheelEvent) {
        if (!latest.current.expanded) {
          if (event.target === canvas && !event.ctrlKey && !event.altKey) event.stopImmediatePropagation();
          return;
        }
        if (!(event.target instanceof Element) || event.target.closest('#neocraft-guide, .reading-layer, .community-map-list, .nc16')) return;
        const {left, top, right, bottom} = wheelBounds.getBoundingClientRect();
        if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
        if (event.deltaY) zoom(1.18 ** THREE.MathUtils.clamp(event.deltaY * units / 100, -6, 6));
      }

      function keyboard(event: KeyboardEvent) {
        if (event.key === '+' || event.key === '=') {event.preventDefault(); zoom(.68);}
        if (event.key === '-') {event.preventDefault(); zoom(1.46);}
        const direction = {'ArrowLeft': [-1, 0], 'ArrowRight': [1, 0], 'ArrowUp': [0, 1], 'ArrowDown': [0, -1]}[event.key];
        if (!direction) return;
        event.preventDefault();
        const [longitude, latitude] = coordinates(camera.position);
        const speed = 13 * (camera.position.length() - 1);
        focusOn({point: [longitude + direction[0] * speed, THREE.MathUtils.clamp(latitude + direction[1] * speed, -88, 88)],
          distance: camera.position.length()});
      }

      const beginDrag = () => {flight = null; dragging = true; invalidate();};
      const endDrag = () => {
        dragging = false; pause(3200); invalidate();
        if (container.closest('.community-map')) window.dispatchEvent(new Event('atlas:explored'));
      };
      canvas.addEventListener('pointerdown', remember);
      canvas.addEventListener('pointercancel', () => {pointerStart = null;});
      canvas.addEventListener('click', pick);
      wheelScope.addEventListener('wheel', wheel, {capture: true, passive: false});
      canvas.addEventListener('keydown', keyboard);
      controls.addEventListener('start', beginDrag);
      controls.addEventListener('end', endDrag);
      controls.addEventListener('change', invalidate);
      document.addEventListener('visibilitychange', invalidate);
      const observer = new ResizeObserver(resize);
      observer.observe(container);
      const visibility = new IntersectionObserver(([entry]) => {active = entry.isIntersecting; invalidate();});
      visibility.observe(container);
      resize();
      focusOn(latest.current.focus, true);
      handle.current = {focus: focusOn, zoom, invalidate};
      clean = () => {
        placement.clear();
        handle.current = null;
        window.clearTimeout(resumeTimer);
        observer.disconnect();
        visibility.disconnect();
        for (const timer of retiring) window.clearTimeout(timer);
        wheelScope.removeEventListener('wheel', wheel, true);
        hero?.removeAttribute('data-moving');
        document.removeEventListener('visibilitychange', invalidate);
        controls.dispose();
        nameLayer?.dispose();
        overview?.dispose();
        surface.dispose();
        renderer.dispose();
        canvas.remove();
        layer.current?.replaceChildren();
      };
      setBusy(false);
    }

    void start(container).catch(() => {
      if (!disposed) {setFailed(true); setBusy(false);}
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      disposed = true;
      controller.abort();
      window.clearTimeout(timeout);
      cancelAnimationFrame(frame);
      clean();
    };
  }, []);

  if (failed) return <AtlasMapFallback {...props}/>;
  return <div className="community-globe" data-picker={Boolean(onPick)}>
    <div className="community-globe-host" ref={host}/>
    <div className="community-geographic-labels" ref={names} aria-hidden="true"/>
    {busy && <span className="community-globe-loading" role="status">正在加载地球…</span>}
    {!busy && <div className="community-map-controls" aria-label="地球缩放">
      <button type="button" aria-label="放大地球" title="放大" onClick={() => handle.current?.zoom(.66)}><Plus size={19}/></button>
      <button type="button" aria-label="缩小地球" title="缩小" onClick={() => handle.current?.zoom(1.52)}><Minus size={19}/></button>
    </div>}
    {!busy && !onPick && <GlobeWardrobe apply={apply} unfold={unfold}/>}
    {!onPick && <div className="community-globe-labels" ref={layer}/>}
    <span ref={pin} className="community-picked-point" role="img" aria-label="选定的位置"/>
    {!busy && <a className="community-map-credits" href={MAP_ASSETS + '/credits.txt'} target="_blank" rel="noreferrer">地图数据</a>}
  </div>;
}
