/**
 * The land's height on a regular grid, sampled once from the art's continuous height field
 * (`heightAt`), with bilinear lookup. The terrain mesh is built from these samples, and everything
 * that stands on the land (trees, houses, the water, the marks) and the picking read the same
 * grid, so nothing floats above or sinks into the mesh.
 */

import { heightAt } from '../art/ground.ts';
import { hexAtWorld, worldCentre } from '../art/hex.ts';
import { landVersion } from '../art/features.ts';
import { PIECE_PAST_HEX, pieceVersion, showPlots } from '../art/plots.ts';
import type { GameMap } from '../sim/index.ts';
import { hexAtPoint, hexCentre } from './coords.ts';
import type { Rect } from './coords.ts';
import { FIELD_RES } from './fields.ts';
import type { GroundFields } from './fields.ts';

/** Relief is shown a little stronger than the art's height field, so hills read from the steep views too. */
export const HEIGHT_SCALE = 1.25;

/**
 * Unexplored land lies level under the mist at this height (world units), which says nothing of it;
 * within MIST_BLEND of a shown hex it eases from the height of their shared border to this level, so
 * no cliff stands at the mist's edge.
 */
export const MIST_LEVEL = 0.025;
export const MIST_BLEND = 0.25;

/** The hex of the map at a point, or beyond the rim the rim hex nearest to it. */
export function clampedHex(map: Pick<GameMap, 'cols' | 'rows'>, x: number, z: number): number {
  const { col, row } = hexAtWorld(x, z);
  const r = Math.min(map.rows - 1, Math.max(0, row));
  const c = Math.min(map.cols - 1, Math.max(0, col));
  return r * map.cols + c;
}

/**
 * What changed since the last `reveal` (step 25b, round 2): the hexes opened or hidden, and the mist's
 * picture before and now (render/fields.ts), so that only the land within their reach is worked out
 * again. Without it, all of the land is.
 */
export interface RevealChange {
  readonly hexes: readonly number[];
  readonly before: GroundFields | null;
  readonly now: GroundFields | null;
}

/**
 * How far from a hex's centre a vertex may read whether it is shown (world units): its own hex, the
 * six beside it for the mist's level eased to their border, and the hexes within two steps that the
 * plain reads (fields.ts `signedBorderDistance`), with a margin.
 */
const HEX_REACH = 3;

export class HeightGrid {
  readonly rect: Rect;
  readonly step: number;
  readonly nx: number;
  readonly nz: number;
  readonly data: Float32Array;
  /** The land as the map has it; `data` is what is shown (reveal). */
  private readonly truth: Float32Array;
  private smooth: HeightGrid | null = null;
  /** The art's height field this grid was sampled from (none for a grid given its data). */
  private readonly sample: ((x: number, z: number) => number) | null;

  constructor(rect: Rect, step: number, data?: Float32Array, sample?: (x: number, z: number) => number) {
    this.sample = sample ?? null;
    this.rect = rect;
    this.step = step;
    this.nx = Math.ceil((rect.x1 - rect.x0) / step) + 1;
    this.nz = Math.ceil((rect.z1 - rect.z0) / step) + 1;
    this.data = data ?? new Float32Array(this.nx * this.nz);
    if (!data && sample) {
      for (let j = 0; j < this.nz; j++) {
        const z = rect.z0 + j * step;
        for (let i = 0; i < this.nx; i++) this.data[j * this.nx + i] = sample(rect.x0 + i * step, z);
      }
    }
    this.truth = Float32Array.from(this.data);
  }

  /** The map's own height at any point (bilinear on the grid), whatever is shown. */
  private truthAt(x: number, z: number): number {
    const fx = Math.min(this.nx - 1, Math.max(0, (x - this.rect.x0) / this.step));
    const fz = Math.min(this.nz - 1, Math.max(0, (z - this.rect.z0) / this.step));
    const i = Math.min(this.nx - 2, Math.floor(fx));
    const j = Math.min(this.nz - 2, Math.floor(fz));
    const tx = fx - i;
    const tz = fz - j;
    const t = this.truth;
    const a = t[j * this.nx + i] as number;
    const b = t[j * this.nx + i + 1] as number;
    const c = t[(j + 1) * this.nx + i] as number;
    const d = t[(j + 1) * this.nx + i + 1] as number;
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }

  /**
   * Shows the land of the hexes `shown` says, and lays every other hex of the map level under the
   * mist (MIST_LEVEL), eased to its shown neighbours' borders; beyond the rim the land goes with its
 * rim hex.
   * Returns whether anything changed. Nothing of a hidden hex is read but the height on its border
   * with a shown one.
   *
   * `plain` (render/fields.ts plainCover at a point, 1 on every hidden point) lays the land toward
   * the mist's level smoothly as it nears hidden land, so that its relief does not stop along a
   * hex's border where the plain shows before the mist (decision 156). Where it is 1, nothing at all
   * is read.
   */
  reveal(map: GameMap, shown: (hex: number) => boolean, plain?: (x: number, z: number) => number, change?: RevealChange): boolean {
    let changed = false;
    // The fields' pieces follow what is shown (art/plots.ts showPlots): where one changed since this
    // grid last looked (its own record of each piece's version, so no other reader of the plots can
    // take the change away from it), the land it levels is sampled again, over its hex and as far
    // round it as a piece reaches.
    const pieces: number[] = [];
    // The land's features follow what is shown too (art/features.ts showLand, step 26i: the river, the
    // masses and the worn paths as far as they may be told): where they changed on a hex since this
    // grid last looked, the hex's land is sampled again.
    const lands: number[] = [];
    if (this.sample) {
      showPlots(map, shown);
      for (const f of map.fields) {
        const v = pieceVersion(map, f);
        if ((this.pieces.get(f) ?? 0) === v) continue;
        this.pieces.set(f, v);
        pieces.push(f);
        this.resample(worldCentre(f % map.cols, Math.floor(f / map.cols)), 0.5 + PIECE_PAST_HEX + 0.05);
      }
      for (let h = 0; h < map.hexes.length; h++) {
        const v = landVersion(map, h);
        if ((this.lands.get(h) ?? 0) === v) continue;
        this.lands.set(h, v);
        lands.push(h);
        this.resampleHex(map, h);
      }
    }
    // Only where something it reads changed (step 25b, round 2), else everywhere.
    const w = change ? this.windowOf(map, change, pieces, lands) : { i0: 0, i1: this.nx - 1, j0: 0, j1: this.nz - 1 };
    this.lastWindow = w ? { x0: this.xAt(w.i0), z0: this.zAt(w.j0), x1: this.xAt(w.i1), z1: this.zAt(w.j1) } : null;
    if (!w) return false;
    for (let j = w.j0; j <= w.j1; j++) {
      const z = this.zAt(j);
      for (let i = w.i0; i <= w.i1; i++) {
        const x = this.xAt(i);
        const k = j * this.nx + i;
        // Beyond the rim the land continues its rim hex (art/ground.ts): it is told or hidden with it.
        const hex = clampedHex(map, x, z);
        let v = this.truth[k] as number;
        if (!shown(hex)) {
          const c = hexCentre(map, hex);
          let best = Infinity;
          let bx = 0;
          let bz = 0;
          for (let n = 0; n < 6; n++) {
            const a = (n * Math.PI) / 3;
            const wx = Math.cos(a);
            const wz = Math.sin(a);
            const nb = hexAtPoint(map, c.x + wx, c.z + wz);
            if (nb < 0 || !shown(nb)) continue;
            const d = 0.5 - ((x - c.x) * wx + (z - c.z) * wz);
            if (d < best) {
              best = d;
              bx = x + wx * d;
              bz = z + wz * d;
            }
          }
          if (best >= MIST_BLEND || plain) v = MIST_LEVEL;
          else {
            const t = Math.max(0, best) / MIST_BLEND;
            const e = t * t * (3 - 2 * t);
            const edge = this.truthAt(bx, bz);
            v = edge + (MIST_LEVEL - edge) * e;
          }
        }
        if (plain) {
          const e = plain(x, z);
          if (e >= 1) v = MIST_LEVEL;
          else if (e > 0) v += (MIST_LEVEL - v) * e;
        }
        if (this.data[k] !== v) {
          this.data[k] = v;
          changed = true;
        }
      }
    }
    if (changed && this.smooth) this.smooth.copyFrom(this.smoothedData());
    return changed;
  }

  /**
   * The part of the grid the last `reveal` worked out again (world units; the whole grid without a
   * change given), or null where nothing could change.
   */
  lastWindow: Rect | null = null;

  /**
   * The vertices whose shown height may change (`reveal` with a change): within reach of a hex that
   * was opened or hidden (its own height or the mist's level eased to its neighbours' border, and the
   * plain's reading of the hexes within two steps), of a point where the mist's picture changed (the
   * plain reads it between grid points), and of a field's piece sampled again. Null when none.
   */
  private windowOf(map: GameMap, change: RevealChange, pieces: readonly number[], lands: readonly number[]): { i0: number; i1: number; j0: number; j1: number } | null {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    const take = (ax: number, az: number, bx: number, bz: number): void => {
      x0 = Math.min(x0, ax);
      z0 = Math.min(z0, az);
      x1 = Math.max(x1, bx);
      z1 = Math.max(z1, bz);
    };
    const far = 1e6;
    for (const h of change.hexes) {
      const col = h % map.cols;
      const row = Math.floor(h / map.cols);
      const c = worldCentre(col, row);
      // Beyond the rim the land goes with its rim hex (and reads that hex's neighbours): from a hex
      // within two steps of the rim, to the grid's edge on that side.
      take(col <= 2 ? -far : c.x - HEX_REACH, row <= 2 ? -far : c.y - HEX_REACH, col >= map.cols - 3 ? far : c.x + HEX_REACH, row >= map.rows - 3 ? far : c.y + HEX_REACH);
    }
    for (const f of pieces) {
      const c = worldCentre(f % map.cols, Math.floor(f / map.cols));
      const r = 0.5 + PIECE_PAST_HEX + 0.05 + MIST_BLEND + this.step;
      take(c.x - r, c.y - r, c.x + r, c.y + r);
    }
    // A hex whose land was sampled again, and as far round it as the mist's level eases to its border.
    for (const h of lands) {
      const b = this.hexBox(map, h);
      const r = MIST_BLEND + this.step;
      take(b.x0 - r, b.z0 - r, b.x1 + r, b.z1 + r);
    }
    const a = change.before;
    const b = change.now;
    if (!a || !b || a.nx !== b.nx || a.nz !== b.nz) return { i0: 0, i1: this.nx - 1, j0: 0, j1: this.nz - 1 };
    let pi0 = Infinity;
    let pj0 = Infinity;
    let pi1 = -Infinity;
    let pj1 = -Infinity;
    for (let k = 0; k < a.data.length; k++) {
      if (a.data[k] === b.data[k]) continue;
      const p = k >> 2;
      const i = p % a.nx;
      const j = Math.floor(p / a.nx);
      pi0 = Math.min(pi0, i);
      pi1 = Math.max(pi1, i);
      pj0 = Math.min(pj0, j);
      pj1 = Math.max(pj1, j);
    }
    // A point reads the grid points round it (bilinear): one step further each way, and a vertex's step.
    if (pi0 <= pi1) take(a.rect.x0 + (pi0 - 1) / FIELD_RES - this.step, a.rect.z0 + (pj0 - 1) / FIELD_RES - this.step, a.rect.x0 + (pi1 + 2) / FIELD_RES + this.step, a.rect.z0 + (pj1 + 2) / FIELD_RES + this.step);
    if (x0 > x1) return null;
    return {
      i0: Math.max(0, Math.floor((x0 - this.rect.x0) / this.step) - 1),
      i1: Math.min(this.nx - 1, Math.ceil((x1 - this.rect.x0) / this.step) + 1),
      j0: Math.max(0, Math.floor((z0 - this.rect.z0) / this.step) - 1),
      j1: Math.min(this.nz - 1, Math.ceil((z1 - this.rect.z0) / this.step) + 1),
    };
  }

  /** The version of each field's piece as this grid last sampled it (art/plots.ts pieceVersion). */
  private readonly pieces = new Map<number, number>();
  /** The version of each hex's land as this grid last sampled it (art/features.ts landVersion). */
  private readonly lands = new Map<number, number>();

  /**
   * The box of the points whose own hex is `h` (art/ground.ts reads a point's features from its own
   * hex; beyond the rim, from the rim hex nearest it): the hex, a little more, and to the grid's edge
   * on the side of the rim it lies on. Beyond the top or bottom rim the rows beyond are set off by half
   * a hex each in turn, so a point there may go with a rim hex up to a whole hex to its side.
   */
  private hexBox(map: GameMap, h: number): Rect {
    const col = h % map.cols;
    const row = Math.floor(h / map.cols);
    const c = worldCentre(col, row);
    const far = 1e6;
    const r = 0.6 + this.step;
    const rx = row === 0 || row === map.rows - 1 ? 1.1 + this.step : r;
    return { x0: col === 0 ? -far : c.x - rx, z0: row === 0 ? -far : c.y - r, x1: col === map.cols - 1 ? far : c.x + rx, z1: row === map.rows - 1 ? far : c.y + r };
  }

  /** Samples the map's own height again over the points of hex `h` (hexBox). */
  private resampleHex(map: GameMap, h: number): void {
    const sample = this.sample;
    if (!sample) return;
    const b = this.hexBox(map, h);
    const i0 = Math.max(0, Math.floor((b.x0 - this.rect.x0) / this.step));
    const i1 = Math.min(this.nx - 1, Math.ceil((b.x1 - this.rect.x0) / this.step));
    const j0 = Math.max(0, Math.floor((b.z0 - this.rect.z0) / this.step));
    const j1 = Math.min(this.nz - 1, Math.ceil((b.z1 - this.rect.z0) / this.step));
    for (let j = j0; j <= j1; j++) {
      const z = this.zAt(j);
      for (let i = i0; i <= i1; i++) {
        const x = this.xAt(i);
        if (clampedHex(map, x, z) === h) this.truth[j * this.nx + i] = sample(x, z);
      }
    }
  }

  /** Samples the map's own height again within `r` of a point. */
  private resample(c: { x: number; y: number }, r: number): void {
    const sample = this.sample;
    if (!sample) return;
    const i0 = Math.max(0, Math.floor((c.x - r - this.rect.x0) / this.step));
    const i1 = Math.min(this.nx - 1, Math.ceil((c.x + r - this.rect.x0) / this.step));
    const j0 = Math.max(0, Math.floor((c.y - r - this.rect.z0) / this.step));
    const j1 = Math.min(this.nz - 1, Math.ceil((c.y + r - this.rect.z0) / this.step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.truth[j * this.nx + i] = sample(this.xAt(i), this.zAt(j));
  }

  private copyFrom(data: Float32Array): void {
    this.data.set(data);
  }

  /** The land of a map over a rectangle. */
  static forMap(map: GameMap, rect: Rect, step: number): HeightGrid {
    const g = new HeightGrid(rect, step, undefined, (x, z) => heightAt(map, x, z) * HEIGHT_SCALE);
    // Sampled from the land as it is told now (art/features.ts): what changes after this is sampled again.
    for (let h = 0; h < map.hexes.length; h++) g.lands.set(h, landVersion(map, h));
    return g;
  }

  xAt(i: number): number {
    return this.rect.x0 + i * this.step;
  }

  zAt(j: number): number {
    return this.rect.z0 + j * this.step;
  }

  /** The height at grid vertex (i, j), clamped to the grid. */
  vertex(i: number, j: number): number {
    const ii = Math.min(this.nx - 1, Math.max(0, i));
    const jj = Math.min(this.nz - 1, Math.max(0, j));
    return this.data[jj * this.nx + ii] as number;
  }

  /** The height at any point, as the mesh's triangles give it (bilinear within a cell). */
  at(x: number, z: number): number {
    const fx = (x - this.rect.x0) / this.step;
    const fz = (z - this.rect.z0) / this.step;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = Math.min(1, Math.max(0, fx - i));
    const tz = Math.min(1, Math.max(0, fz - j));
    const a = this.vertex(i, j);
    const b = this.vertex(i + 1, j);
    const c = this.vertex(i, j + 1);
    const d = this.vertex(i + 1, j + 1);
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }

  /** The lowest height over a small round area (so a building's walls reach into the ground on a slope). */
  lowest(x: number, z: number, radius: number): number {
    let low = Infinity;
    for (const [dx, dz] of [
      [0, 0],
      [radius, 0],
      [-radius, 0],
      [0, radius],
      [0, -radius],
      [radius * 0.7, radius * 0.7],
      [-radius * 0.7, radius * 0.7],
      [radius * 0.7, -radius * 0.7],
      [-radius * 0.7, -radius * 0.7],
    ] as const) {
      low = Math.min(low, this.at(x + dx, z + dz));
    }
    return low;
  }

  /** The highest height on the grid. */
  max(): number {
    let m = -Infinity;
    for (const v of this.data) m = Math.max(m, v);
    return m;
  }

  /**
   * How far each vertex lies below (negative) or above (positive) the mean of the land round it,
   * within `radius` world units: hollows, gullies and the foot of a bank are negative. Two passes of
   * a box blur, so the mean is smooth.
   */
  cavity(radius: number): Float32Array {
    const r = Math.max(1, Math.round(radius / this.step));
    const { nx, nz } = this;
    let a = Float32Array.from(this.data);
    let b = new Float32Array(a.length);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          let sum = 0;
          for (let k = -r; k <= r; k++) sum += a[j * nx + Math.min(nx - 1, Math.max(0, i + k))] as number;
          b[j * nx + i] = sum / (2 * r + 1);
        }
      }
      [a, b] = [b, a];
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          let sum = 0;
          for (let k = -r; k <= r; k++) sum += a[Math.min(nz - 1, Math.max(0, j + k)) * nx + i] as number;
          b[j * nx + i] = sum / (2 * r + 1);
        }
      }
      [a, b] = [b, a];
    }
    const out = new Float32Array(this.data.length);
    for (let i = 0; i < out.length; i++) out[i] = (this.data[i] as number) - (a[i] as number);
    return out;
  }

  /** A coarse, blurred copy (for the camera, which rides over the land without following each bump). */
  smoothed(): HeightGrid {
    if (this.smooth) return this.smooth;
    this.smooth = new HeightGrid(this.rect, 0.5, this.smoothedData());
    return this.smooth;
  }

  private smoothedData(): Float32Array {
    const step = 0.5;
    const radius = 1.2;
    const g = new HeightGrid(this.rect, step);
    for (let j = 0; j < g.nz; j++) {
      for (let i = 0; i < g.nx; i++) {
        const x = g.xAt(i);
        const z = g.zAt(j);
        let sum = 0;
        let n = 0;
        for (let dz = -radius; dz <= radius; dz += 0.3) {
          for (let dx = -radius; dx <= radius; dx += 0.3) {
            if (dx * dx + dz * dz > radius * radius) continue;
            sum += Math.max(0, this.at(x + dx, z + dz));
            n++;
          }
        }
        g.data[j * g.nx + i] = n > 0 ? sum / n : 0;
      }
    }
    return g.data;
  }
}
