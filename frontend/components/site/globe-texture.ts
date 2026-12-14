import {feature} from 'topojson-client';
import type {Feature, FeatureCollection, Geometry} from 'geojson';
import type {GeometryCollection, Topology} from 'topojson-specification';
import * as THREE from 'three';
import type {Point} from '@/lib/content';
import {globeDetail} from './globe-detail';
import {paintGlobe} from './globe-paint';
import {MAP_ASSETS, type GeoBounds} from './globe-tiles';

type Region = Feature<Geometry, {adcode: number; name: string}>;
type Boundaries = {solid: Point[][]; disputed: Point[][]};
const DEGREES = Math.PI / 180;

export async function loadGlobe(signal: AbortSignal) {
  async function load<T>(path: string): Promise<T> {
    const response = await fetch(path + '.json', {signal});
    if (!response.ok) throw Error('地图数据暂不可用');
    return response.json();
  }
  const [world, china, borders] = await Promise.all([
    load<Topology<{land: GeometryCollection}>>('/data/world'),
    load<FeatureCollection<Geometry, {adcode: number; name: string}>>('/data/china'),
    load<Boundaries>(MAP_ASSETS + '/boundaries').catch(() => ({solid: [], disputed: []})),
  ]);
  return {
    land: feature(world, world.objects.land),
    regions: china.features.filter(region => typeof region.properties.adcode === 'number') as Region[],
    borders,
  };
}

export function spherical([longitude, latitude]: Point, radius = 1) {
  const a = longitude * DEGREES, b = latitude * DEGREES;
  return new THREE.Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), -Math.cos(b) * Math.sin(a)).multiplyScalar(radius);
}

export function coordinates(point: THREE.Vector3): Point {
  return [Math.atan2(-point.z, point.x) / DEGREES, Math.asin(point.y / point.length()) / DEGREES];
}

function borderLayer(lines: Point[][], material: THREE.LineBasicMaterial) {
  const vertices: number[] = [];
  const tiles = new Map<string, number[]>();
  for (const line of lines) {
    for (let index = 1; index < line.length; index++) {
      const [longitude, latitude] = line[index - 1];
      const deltaX = ((line[index][0] - longitude + 540) % 360) - 180;
      const deltaY = line[index][1] - latitude;
      const steps = Math.max(1, Math.ceil(Math.hypot(deltaX, deltaY) / .35));
      let from = spherical([longitude, latitude], 1.00018);
      for (let step = 1; step <= steps; step++) {
        const fraction = step / steps;
        const to = spherical([longitude + deltaX * fraction, latitude + deltaY * fraction], 1.00018);
        const segment = [from.x, from.y, from.z, to.x, to.y, to.z];
        vertices.push(...segment);
        const middle = (step - .5) / steps;
        const x = Math.floor(((longitude + deltaX * middle + 540) % 360) / 12);
        const y = Math.floor((latitude + deltaY * middle + 90) / 12);
        const key = x + '/' + y;
        const tile = tiles.get(key);
        if (tile) tile.push(...segment);
        else tiles.set(key, segment);
        from = to;
      }
    }
  }
  function mesh(positions: number[]) {
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeBoundingSphere();
    const lines = new THREE.LineSegments(geometry, material);
    if (material instanceof THREE.LineDashedMaterial) lines.computeLineDistances();
    return lines;
  }
  const whole = mesh(vertices);
  const local = new THREE.Group();
  const chunks = Array.from(tiles.values(), mesh);
  for (const chunk of chunks) local.add(chunk);
  return {whole, local, dispose() {
    whole.geometry.dispose();
    for (const chunk of chunks) chunk.geometry.dispose();
    material.dispose();
  }};
}

export function globeSurface(data: Awaited<ReturnType<typeof loadGlobe>>, renderer: THREE.WebGLRenderer,
                             signal: AbortSignal, picker: boolean, invalidate: () => void) {
  const memory = (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
  const highResolution = !picker && matchMedia('(min-width: 1024px)').matches
    && (memory === undefined || memory >= 4) && renderer.capabilities.maxTextureSize >= 6144;
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(highResolution ? 6144 : 4096, renderer.capabilities.maxTextureSize);
  canvas.height = canvas.width / 2;
  const context = canvas.getContext('2d');
  if (!context) throw Error('地图纹理暂不可用');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  paintGlobe(context, data);

  async function relief(asset: string) {
    const response = await fetch(MAP_ASSETS + asset, {signal: AbortSignal.any([signal, AbortSignal.timeout(6500)])});
    if (!response.ok) throw Error('地形数据暂不可用');
    return createImageBitmap(await response.blob());
  }
  if (typeof createImageBitmap !== 'undefined') {
    void (highResolution ? relief('/world-hd.webp').catch(() => relief('/world.webp')) : relief('/world.webp')).then(image => {
      if (!signal.aborted) {
        context.save();
        context.globalCompositeOperation = 'multiply';
        context.globalAlpha = .84;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        context.restore();
        texture.needsUpdate = true;
        invalidate();
      }
      image.close();
    }).catch(() => {});
  }

  const detailCanvas = document.createElement('canvas');
  detailCanvas.width = detailCanvas.height = 1;
  const detailContext = detailCanvas.getContext('2d');
  const detail = detailContext && globeDetail({land: data.land, regions: data.regions},
    Math.min(picker ? 1024 : 1600, renderer.capabilities.maxTextureSize), invalidate);
  const detailTexture = detail ? new THREE.CanvasTexture(detailCanvas) : null;
  if (detailTexture) {
    detailTexture.colorSpace = THREE.SRGBColorSpace;
    detailTexture.generateMipmaps = false;
    detailTexture.minFilter = THREE.LinearFilter;
  }
  let loaded: {tier: number; view: GeoBounds} | undefined;
  const uniforms = {
    worldMap: {value: texture}, detailMap: {value: detailTexture ?? texture}, night: {value: 0},
    detailVisible: {value: 0}, detailCenter: {value: new THREE.Vector2()}, detailScale: {value: new THREE.Vector2(1, 1)},
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 mapUv; void main(){mapUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `
      uniform sampler2D worldMap;
      uniform sampler2D detailMap;
      uniform float detailVisible;
      uniform vec2 detailCenter;
      uniform vec2 detailScale;
      uniform float night;
      varying vec2 mapUv;
      void main(){
        vec3 color=texture2D(worldMap,mapUv).rgb;
        if(detailVisible>0.5){
          vec2 offset=vec2(fract(mapUv.x-detailCenter.x+0.5)-0.5,mapUv.y-detailCenter.y);
          vec2 region=offset*detailScale+0.5;
          float edge=min(min(region.x,region.y),1.0-max(region.x,region.y));
          if(edge>0.0){
            vec4 relief=texture2D(detailMap,region);
            color=mix(color,relief.rgb,relief.a*smoothstep(0.0,0.075,edge));
          }
        }
        gl_FragColor=vec4(color*mix(vec3(1.0),vec3(0.43,0.54,0.68),night),1.0);
        #include <colorspace_fragment>
      }`,
  });
  const geometry = new THREE.SphereGeometry(1, 144, 96);
  const mesh = new THREE.Mesh(geometry, material);
  const solidMaterial = new THREE.LineBasicMaterial({color: 0x4f6f63, transparent: true, opacity: .76, depthWrite: false});
  const disputedMaterial = new THREE.LineDashedMaterial({color: 0x655747, transparent: true, opacity: .83, depthWrite: false});
  const solid = borderLayer(data.borders.solid, solidMaterial);
  const disputed = borderLayer(data.borders.disputed, disputedMaterial);
  mesh.add(solid.whole, solid.local, disputed.whole, disputed.local);

  return {
    mesh,
    terrain(center: Point, distance: number, aspect: number, moving: boolean) {
      const result = detail?.update(center, distance, aspect, moving);
      if (result?.image && result.view && detailContext && detailTexture) {
        const {image, view, tier} = result;
        if (detailCanvas.width !== image.width || detailCanvas.height !== image.height) {
          detailTexture.dispose();
          detailCanvas.width = image.width;
          detailCanvas.height = image.height;
        }
        detailContext.clearRect(0, 0, image.width, image.height);
        detailContext.drawImage(image, 0, 0);
        image.close();
        detailTexture.needsUpdate = true;
        uniforms.detailCenter.value.set(((view.west + view.east) / 2 + 180) / 360, ((view.south + view.north) / 2 + 90) / 180);
        uniforms.detailScale.value.set(360 / (view.east - view.west), 180 / (view.north - view.south));
        loaded = {tier, view};
      }
      uniforms.detailVisible.value = Number(Boolean(loaded && distance <= 1.34));
      if (!loaded || !uniforms.detailVisible.value) return 0;
      const {view, tier} = loaded;
      const lng = center[0] + Math.round(((view.west + view.east) / 2 - center[0]) / 360) * 360;
      return lng >= view.west && lng <= view.east && center[1] >= view.south && center[1] <= view.north ? tier : 0;
    },
    display(active: boolean, distance: number, height: number) {
      if (Boolean(uniforms.night.value) !== active) {
        uniforms.night.value = Number(active);
        solidMaterial.color.setHex(active ? 0x9aaea5 : 0x4f6f63);
        disputedMaterial.color.setHex(active ? 0xcbb29a : 0x655747);
      }
      const close = distance < 1.4;
      solid.local.visible = disputed.local.visible = close;
      solid.whole.visible = disputed.whole.visible = !close;
      const unitsPerPixel = 2 * (distance - 1) * Math.tan(17.5 * DEGREES) / height;
      disputedMaterial.dashSize = unitsPerPixel * 5;
      disputedMaterial.gapSize = unitsPerPixel * 3;
    },
    dispose() {
      geometry.dispose(); material.dispose(); texture.dispose();
      detail?.dispose(); detailTexture?.dispose();
      solid.dispose(); disputed.dispose();
    },
  };
}
