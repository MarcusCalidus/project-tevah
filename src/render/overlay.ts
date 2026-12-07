/**
 * What lies over the ground by hex: fog over unexplored hexes, and the state of each region. The
 * art paints both (art/overlays.ts) into one flat picture that the ground's shader lays on the
 * relief:
 *   - threatened: a light amber wash, stronger along the region's outline and fading inward, and a
 *     thin rim of light dashes, one in the middle of each outline edge;
 *   - unsafe: a darker wash, stronger along the outline and fading inward, and a thin solid dark rim;
 * they differ in lightness and in the rim's pattern, not only in hue, and neither has stripes
 * (art/rims.ts). The planning view draws the same rims again per pixel, at a width held in screen
 * pixels (shaders.ts PLANNING_RIMS).
 * A small data texture holds the same state per hex for the shaders of objects (unsafe darkens them)
 * and each hex's region for the planning view's rims.
 * A change repaints only the hexes whose state changed.
 */

import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RGBAFormat, SRGBColorSpace } from 'three';
import { features } from '../art/features.ts';
import { PATH_WIDTH, RIVER_BANK, riverHalfWidth } from '../art/ground.ts';
import { edgeCorners, HEX_RADIUS, UNIT_CORNERS, worldCentre } from '../art/hex.ts';
import { paintMist, paintThreatened, paintUnsafe } from '../art/overlays.ts';
import type { GameMap, PlayerView, RegionStatus } from '../sim/index.ts';
import { cellOf, mapRect, neighbourOf } from './coords.ts';
import type { Rect } from './coords.ts';
import { context2d, makeCanvas } from './painting.ts';
import { shared } from './shaders.ts';

/** How far the overlay picture reaches beyond the map's rim, world units. */
const PAD = 0.25;

export interface HexLook {
  readonly explored: boolean;
  readonly status: RegionStatus;
}

export class Overlay {
  readonly rect: Rect;
  private readonly map: GameMap;
  private scale: number;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  /** The region rims, painted apart and laid on the picture with gaps where a path or the river crosses them. */
  private rims: HTMLCanvasElement;
  private rimCtx: CanvasRenderingContext2D;
  readonly texture: CanvasTexture;
  readonly hexData: DataTexture;
  private looks: HexLook[] = [];
  private readonly changed: () => void;

  constructor(map: GameMap, scale: number, changed: () => void) {
    this.map = map;
    this.scale = scale;
    this.changed = changed;
    const r = mapRect(map);
    this.rect = { x0: r.x0 - PAD, z0: r.z0 - PAD, x1: r.x1 + PAD, z1: r.z1 + PAD };
    this.canvas = makeCanvas((this.rect.x1 - this.rect.x0) * scale, (this.rect.z1 - this.rect.z0) * scale);
    this.ctx = context2d(this.canvas);
    this.rims = makeCanvas(this.canvas.width, this.canvas.height);
    this.rimCtx = context2d(this.rims);
    this.texture = new CanvasTexture(this.canvas);
    this.texture.flipY = false;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 4;
    this.hexData = new DataTexture(new Uint8Array(map.cols * map.rows * 4), map.cols, map.rows, RGBAFormat);
    this.hexData.magFilter = NearestFilter;
    this.hexData.minFilter = NearestFilter;
    // B: the hex's region (1, 2, …; 0 is off the map), for the planning view's rims (shaders.ts PLANNING_RIMS).
    const regions = new Map<string, number>();
    const cells = this.hexData.image.data as Uint8Array;
    map.hexes.forEach((h, i) => {
      if (!regions.has(h.region)) regions.set(h.region, regions.size + 1);
      cells[i * 4 + 2] = Math.min(255, regions.get(h.region) ?? 0);
    });
    this.hexData.needsUpdate = true;
    shared.uOverlay.value = this.texture;
    shared.uOverlayRect.value.set(this.rect.x0, this.rect.z0, this.rect.x1 - this.rect.x0, this.rect.z1 - this.rect.z0);
    shared.uHexData.value = this.hexData;
    shared.uHexSize.value.set(map.cols, map.rows);
  }

  /** The look of every hex in a view: explored or not, and its region's status. */
  static looksOf(map: GameMap, view: PlayerView): HexLook[] {
    const status = new Map(view.regions.map((r) => [r.id, r.status]));
    return map.hexes.map((h) => ({
      explored: (view.explored[h.index] ?? 0) > 0,
      status: status.get(h.region) ?? 'safe',
    }));
  }

  /** Applies the looks; repaints only hexes that changed. Returns the hexes that changed. */
  set(looks: HexLook[]): number[] {
    const changed: number[] = [];
    looks.forEach((l, i) => {
      const old = this.looks[i];
      if (!old || old.explored !== l.explored || old.status !== l.status) changed.push(i);
    });
    this.looks = looks;
    if (changed.length === 0) return changed;
    const data = this.hexData.image.data as Uint8Array;
    for (const i of changed) {
      const l = looks[i] as HexLook;
      data[i * 4] = l.status === 'unsafe' ? 255 : l.status === 'threatened' ? 128 : 0;
      data[i * 4 + 1] = l.explored ? 255 : 0;
      data[i * 4 + 3] = 255;
    }
    this.hexData.needsUpdate = true;
    if (changed.length > this.map.hexes.length / 3) this.paintAll();
    else for (const i of changed) this.paintAround(i);
    this.texture.needsUpdate = true;
    this.changed();
    return changed;
  }

  private centrePx(index: number): { x: number; y: number } {
    const { col, row } = cellOf(this.map, index);
    const c = worldCentre(col, row);
    return { x: (c.x - this.rect.x0) * this.scale, y: (c.y - this.rect.z0) * this.scale };
  }

  /** Edges of a hex (E, NE, NW, W, SW, SE) that lie on its region's outline. */
  private outline(index: number): boolean[] {
    const region = this.map.hexes[index]?.region;
    return [0, 1, 2, 3, 4, 5].map((d) => {
      const n = neighbourOf(this.map, index, d);
      return n < 0 || this.map.hexes[n]?.region !== region;
    });
  }

  /** Edges of an unexplored hex (E, NE, NW, W, SW, SE) that it shares with an explored hex. */
  private openEdges(index: number): boolean[] {
    return [0, 1, 2, 3, 4, 5].map((d) => {
      const n = neighbourOf(this.map, index, d);
      return n >= 0 && (this.looks[n]?.explored ?? false);
    });
  }

  private paintHex(index: number): void {
    const look = this.looks[index];
    if (!look) return;
    const c = this.centrePx(index);
    if (!look.explored) paintMist(this.ctx, c.x, c.y, this.scale, this.openEdges(index));
    else if (look.status === 'threatened') {
      paintThreatened(this.ctx, c.x, c.y, this.scale, this.outline(index), 'wash');
      paintThreatened(this.rimCtx, c.x, c.y, this.scale, this.outline(index), 'rim');
    } else if (look.status === 'unsafe') {
      paintUnsafe(this.ctx, c.x, c.y, this.scale, this.outline(index), 'wash');
      paintUnsafe(this.rimCtx, c.x, c.y, this.scale, this.outline(index), 'rim');
    }
  }

  private paintAll(): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.rimCtx.clearRect(0, 0, this.rims.width, this.rims.height);
    for (let i = 0; i < this.looks.length; i++) this.paintHex(i);
    this.layRims({ x: 0, y: 0, w: this.canvas.width, h: this.canvas.height });
  }

  /**
   * Leaves the rims out where a worn path or the river crosses them (a line across a rim would make
   * a cross), with a soft gap a little wider than the path, then lays them on the picture; within
   * `box` (pixels) only.
   */
  private layRims(box: { x: number; y: number; w: number; h: number }): void {
    const r = this.rimCtx;
    r.save();
    r.beginPath();
    r.rect(box.x, box.y, box.w, box.h);
    r.clip();
    r.globalCompositeOperation = 'destination-out';
    r.lineCap = 'round';
    r.lineJoin = 'round';
    for (const g of gapLines(this.map)) {
      for (const [width, alpha] of [
        [g.width * 1.7, 0.45],
        [g.width * 1.2, 1],
      ] as const) {
        r.strokeStyle = `rgba(0, 0, 0, ${alpha})`;
        for (let i = 0; i + 1 < g.points.length; i++) {
          const a = g.points[i] as GapPoint;
          const b = g.points[i + 1] as GapPoint;
          r.lineWidth = Math.max(2, ((a.w + b.w) / 2) * (width / g.width) * this.scale);
          r.beginPath();
          r.moveTo((a.x - this.rect.x0) * this.scale, (a.y - this.rect.z0) * this.scale);
          r.lineTo((b.x - this.rect.x0) * this.scale, (b.y - this.rect.z0) * this.scale);
          r.stroke();
        }
      }
    }
    r.restore();
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.rect(box.x, box.y, box.w, box.h);
    this.ctx.clip();
    this.ctx.drawImage(this.rims, 0, 0);
    this.ctx.restore();
  }

  /** The opacity of the region overlay's picture at a ground point (0 to 1), for tests. */
  alphaAt(x: number, z: number): number {
    const px = Math.floor((x - this.rect.x0) * this.scale);
    const py = Math.floor((z - this.rect.z0) * this.scale);
    if (px < 0 || py < 0 || px >= this.canvas.width || py >= this.canvas.height) return 0;
    return (this.ctx.getImageData(px, py, 1, 1).data[3] as number) / 255;
  }

  /** Clears the box round one hex and paints every hex that reaches into it again, clipped to the box. */
  private paintAround(index: number): void {
    const c = this.centrePx(index);
    const hw = 0.5 * this.scale + 2;
    const hh = HEX_RADIUS * this.scale + 2;
    const box = { x: Math.floor(c.x - hw), y: Math.floor(c.y - hh), w: Math.ceil(2 * hw), h: Math.ceil(2 * hh) };
    for (const c of [this.ctx, this.rimCtx]) {
      c.save();
      c.beginPath();
      c.rect(box.x, box.y, box.w, box.h);
      c.clip();
      c.clearRect(box.x, box.y, box.w, box.h);
    }
    this.paintHex(index);
    for (let d = 0; d < 6; d++) {
      const n = neighbourOf(this.map, index, d);
      if (n >= 0) this.paintHex(n);
    }
    this.ctx.restore();
    this.rimCtx.restore();
    this.layRims(box);
  }

  /** Paints everything again at another scale (quality change). */
  setScale(scale: number): void {
    if (scale === this.scale) return;
    this.scale = scale;
    this.canvas.width = Math.round((this.rect.x1 - this.rect.x0) * scale);
    this.canvas.height = Math.round((this.rect.z1 - this.rect.z0) * scale);
    this.ctx = context2d(this.canvas);
    this.rims.width = this.canvas.width;
    this.rims.height = this.canvas.height;
    this.rimCtx = context2d(this.rims);
    this.paintAll();
    this.texture.dispose();
    this.texture.needsUpdate = true;
    this.changed();
  }

  get bytes(): number {
    return this.canvas.width * this.canvas.height * 4 * 1.34;
  }

  dispose(): void {
    this.texture.dispose();
    this.hexData.dispose();
  }
}

interface GapPoint {
  readonly x: number;
  readonly y: number;
  /** Width of the gap there (world units). */
  readonly w: number;
}

const gapCache = new WeakMap<GameMap, { points: GapPoint[]; width: number }[]>();

/** The lines along which rims are left out: every worn path, and the river with its banks. */
export function gapLines(map: GameMap): { points: GapPoint[]; width: number }[] {
  const hit = gapCache.get(map);
  if (hit) return hit;
  const f = features(map);
  const out: { points: GapPoint[]; width: number }[] = [];
  for (const c of f.paths) {
    const points: GapPoint[] = [];
    for (let i = 0; i < c.xs.length; i++) points.push({ x: c.xs[i] as number, y: c.ys[i] as number, w: PATH_WIDTH });
    out.push({ points, width: PATH_WIDTH });
  }
  f.river.forEach((c, ci) => {
    const points: GapPoint[] = [];
    for (let i = 0; i < c.xs.length; i++) points.push({ x: c.xs[i] as number, y: c.ys[i] as number, w: 2 * (riverHalfWidth(f, ci, c.s[i] as number) + RIVER_BANK) });
    out.push({ points, width: 2 * RIVER_BANK });
  });
  gapCache.set(map, out);
  return out;
}

/**
 * Every place where a worn path or the river crosses a region's rim, for these looks: the points
 * (world x, y) where a gap line meets a rim edge. For tests: the overlay there must show no rim.
 */
export function rimCrossings(map: GameMap, looks: readonly HexLook[]): { x: number; y: number; ax: number; ay: number; bx: number; by: number; cx: number; cy: number; hex: number; river: boolean; unsafe: boolean }[] {
  const out: { x: number; y: number; ax: number; ay: number; bx: number; by: number; cx: number; cy: number; hex: number; river: boolean; unsafe: boolean }[] = [];
  const lines = gapLines(map);
  const pathCount = features(map).paths.length;
  for (const h of map.hexes) {
    const look = looks[h.index];
    if (!look?.explored || look.status === 'safe') continue;
    const c = worldCentre(h.col, h.row);
    for (let d = 0; d < 6; d++) {
      const n = neighbourOf(map, h.index, d);
      if (n >= 0 && map.hexes[n]?.region === h.region) continue;
      const [ia, ib] = edgeCorners(d);
      const a = { x: c.x + (UNIT_CORNERS[ia] as { x: number }).x, y: c.y + (UNIT_CORNERS[ia] as { y: number }).y };
      const b = { x: c.x + (UNIT_CORNERS[ib] as { x: number }).x, y: c.y + (UNIT_CORNERS[ib] as { y: number }).y };
      lines.forEach((l, li) => {
        for (let i = 0; i + 1 < l.points.length; i++) {
          const p = l.points[i] as GapPoint;
          const q = l.points[i + 1] as GapPoint;
          const hit = segmentsMeet(a, b, p, q);
          if (hit) out.push({ x: hit.x, y: hit.y, ax: a.x, ay: a.y, bx: b.x, by: b.y, cx: c.x, cy: c.y, hex: h.index, river: li >= pathCount, unsafe: look.status === 'unsafe' });
        }
      });
    }
  }
  return out;
}

function segmentsMeet(a: { x: number; y: number }, b: { x: number; y: number }, p: { x: number; y: number }, q: { x: number; y: number }): { x: number; y: number } | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = q.x - p.x;
  const sy = q.y - p.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((p.x - a.x) * sy - (p.y - a.y) * sx) / den;
  const u = ((p.x - a.x) * ry - (p.y - a.y) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + rx * t, y: a.y + ry * t } : null;
}
