/**
 * What lies over the ground by hex: fog over unexplored hexes, and the state of each region. The
 * art paints both (art/overlays.ts) into one flat picture that the ground's shader lays on the
 * relief:
 *   - threatened: a light amber wash and a dashed amber rim along the region's outline;
 *   - unsafe: a dark solid wash and a heavy solid rim;
 * they differ in lightness and in the rim's pattern, not only in hue, and neither has stripes.
 * A small data texture holds the same state per hex for the shaders of objects (unsafe darkens them).
 * A change repaints only the hexes whose state changed.
 */

import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RGBAFormat, SRGBColorSpace } from 'three';
import { HEX_RADIUS, worldCentre } from '../art/hex.ts';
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
    this.texture = new CanvasTexture(this.canvas);
    this.texture.flipY = false;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.anisotropy = 4;
    this.hexData = new DataTexture(new Uint8Array(map.cols * map.rows * 4), map.cols, map.rows, RGBAFormat);
    this.hexData.magFilter = NearestFilter;
    this.hexData.minFilter = NearestFilter;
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
    else if (look.status === 'threatened') paintThreatened(this.ctx, c.x, c.y, this.scale, this.outline(index));
    else if (look.status === 'unsafe') paintUnsafe(this.ctx, c.x, c.y, this.scale, this.outline(index));
  }

  private paintAll(): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (let i = 0; i < this.looks.length; i++) this.paintHex(i);
  }

  /** Clears the box round one hex and paints every hex that reaches into it again, clipped to the box. */
  private paintAround(index: number): void {
    const c = this.centrePx(index);
    const hw = 0.5 * this.scale + 2;
    const hh = HEX_RADIUS * this.scale + 2;
    const box = { x: Math.floor(c.x - hw), y: Math.floor(c.y - hh), w: Math.ceil(2 * hw), h: Math.ceil(2 * hh) };
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.rect(box.x, box.y, box.w, box.h);
    this.ctx.clip();
    this.ctx.clearRect(box.x, box.y, box.w, box.h);
    this.paintHex(index);
    for (let d = 0; d < 6; d++) {
      const n = neighbourOf(this.map, index, d);
      if (n >= 0) this.paintHex(n);
    }
    this.ctx.restore();
  }

  /** Paints everything again at another scale (quality change). */
  setScale(scale: number): void {
    if (scale === this.scale) return;
    this.scale = scale;
    this.canvas.width = Math.round((this.rect.x1 - this.rect.x0) * scale);
    this.canvas.height = Math.round((this.rect.z1 - this.rect.z0) * scale);
    this.ctx = context2d(this.canvas);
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
