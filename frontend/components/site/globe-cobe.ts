import createGlobe, {type Arc} from 'cobe';
import {scaleAt, type Style} from './globe-style';

function rgb(hex:string,base:RGB):RGB {
  if(!hex)return base;
  return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255) as RGB;
}

type RGB = [number, number, number];
const day = {
  baseColor: [.76, .87, .84] as RGB, mapColor: [.09, .33, .29] as RGB,
  glowColor: [.39, .68, .62] as RGB, dark: 0, shading: .27,
};
const porcelain = {
  baseColor: [1, 1, 1] as RGB, mapColor: [.32, .47, .48] as RGB,
  glowColor: [.65, .74, .79] as RGB, dark: 0,
};
const night = {
  baseColor: [.055, .21, .24] as RGB, mapColor: [.69, .90, .76] as RGB,
  glowColor: [.35, .75, .71] as RGB, dark: 1, shading: .28,
};

// Keep the original WebGL canvas as the only input surface. COBE wraps its
// canvas in a div, so give that wrapper a separate, non-interactive host.
export function cobeOverview(input: HTMLCanvasElement, invalidate: () => void) {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:absolute;inset:0;pointer-events:none;visibility:hidden';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  host.append(canvas);
  const context = canvas.getContext('webgl2', {alpha: true, antialias: true, depth: false});
  if (!context) return;
  const globe = createGlobe(canvas, {
    ...night, width: 1, height: 1, devicePixelRatio: 1, phi: 0, theta: 0,
    mapSamples: 26000, mapBrightness: 1.85, diffuse: 1.15, mapFade: .13,
    markerColor: [.95, .72, .39],
  });
  // A soft side light gives depth without changing the map's background.
  const light = document.createElement('div');
  light.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);aspect-ratio:1;border-radius:50%';
  host.append(light);
  input.after(host);
  const lost = () => {host.style.visibility = 'hidden'; invalidate();};
  canvas.addEventListener('webglcontextlost', lost);
  return {
    paint(point: [number, number], distance: number, fov: number, dark: boolean, style:Style, flat:number, links:Arc[], phase:number | null) {
      const t = context.isContextLost() ? 0 : flat > 0 ? 1 : Math.max(0, Math.min(1, (distance - 2.1) / .65));
      const blend = t * t * (3 - 2 * t);
      host.style.visibility = blend ? 'visible' : 'hidden';
      host.style.opacity = String(blend);
      if (!blend) return 0;
      // Match the tangent radius of the perspective globe. COBE's sphere
      // fills 80% of the canvas height at scale 1.
      const normal = 1 / (.8 * Math.tan(fov * Math.PI / 360) * Math.sqrt(distance ** 2 - 1));
      const {scale}=scaleAt(input.width/input.height,flat,normal);
      const theme=style.white?porcelain:dark?night:day;
      const glow=style.white?theme.glowColor:rgb(style.glow,theme.glowColor);
      light.style.opacity=String((1-flat)*Math.min(1,style.halo));
      light.style.height = (80 * scale) + '%';
      light.style.background = style.white
        ? 'radial-gradient(circle at 35% 27%, #ffffff18 0%, transparent 46%, #51678425 74%, #7797b243 88%, transparent 95%)'
        : dark
        ? 'radial-gradient(circle at 29% 23%,#94ffe424,transparent 55%),radial-gradient(circle at 37% 31%,transparent 35%,#00141a88 78%,transparent 92%)'
        : 'radial-gradient(circle at 29% 23%,#ffffed35,transparent 43%),radial-gradient(circle at 37% 31%,transparent 33%,#0b494c29 62%,#00343c80 78%,#34757833 91%)';
      light.style.boxShadow = style.white ? 'inset 0 0 14px #ffffffb3, 0 0 22px #d3e8ff33' : dark ? 'inset 0 0 12px #80f7df47,0 0 23px #54e9c233' : 'inset 0 0 12px #c1ffef94,0 0 23px #83dac040';
      const {width, height} = input;
      globe.update({
        ...theme, scale, flatten:flat, shading:style.shading,
        mapSamples:style.samples, mapBrightness:style.brightness,
        baseColor:style.white?theme.baseColor:rgb(style.water,theme.baseColor),
        mapColor:style.white?theme.mapColor:rgb(style.land,theme.mapColor),
        glowColor:glow.map(v=>v*style.halo) as RGB,
        arcHeight:style.arc, arcWidth:style.links==='web'?.25:.43,
        markers:links.flatMap(link=>[link.from,link.to].map(location=>({location,size:.014}))),
        markerColor:style.links==='web'?[.05,.63,.75]:[1,.72,.22],
        arcColor:style.links==='web'?[.09,.63,.73]:style.id==='silk'?[.99,.74,.31]:[.89,.45,.09],
        arcs:phase===null?links:links.flatMap((link,i):Arc[]=>{
          const t=(phase+i*.29)%1;
          return [link,{...link,color:[1,.94,.65],progress:[Math.max(0,t-.14),t]}];
        }),
        phi: -Math.PI / 2 - point[0] * Math.PI / 180,
        theta: point[1] * Math.PI / 180,
        ...(canvas.width === width && canvas.height === height ? {} : {width, height}),
      });
      return blend;
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost);
      globe.destroy();
      host.remove();
    },
  };
}
