import {geoEquirectangular, geoPath, type GeoPermissibleObjects} from 'd3-geo';
import {WORLD, type GeoBounds} from './globe-tiles';

export type GlobePaintData = {land: GeoPermissibleObjects; regions: GeoPermissibleObjects[]};

export function paintGlobe(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, data: GlobePaintData,
                           bounds: GeoBounds = WORLD) {
  const {width, height} = ctx.canvas;
  const degrees = Math.PI / 180;
  const pixelsPerDegree = width / (bounds.east - bounds.west);
  const projection = geoEquirectangular().rotate([-(bounds.west + bounds.east) / 2, 0, 0])
    .scale(pixelsPerDegree / degrees)
    .translate([width / 2, height / 2 + (bounds.north + bounds.south) * pixelsPerDegree / 2])
    .clipExtent([[0, 0], [width, height]]);
  const path = geoPath(projection, ctx);
  ctx.fillStyle = '#9dc5d4';
  ctx.fillRect(0, 0, width, height);
  ctx.beginPath();
  path(data.land);
  ctx.fillStyle = '#a9cdbc';
  ctx.fill();
  ctx.lineWidth = bounds === WORLD ? 1.05 * width / 4096 : 1.1;
  ctx.strokeStyle = '#759b8e';
  ctx.stroke();
  ctx.fillStyle = '#c5d9aa';
  ctx.strokeStyle = '#809d79';
  for (const region of data.regions) {
    ctx.beginPath();
    path(region);
    ctx.fill();
    ctx.stroke();
  }
}
