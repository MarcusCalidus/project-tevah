/**
 * The land's height on a regular grid, sampled once from the art's continuous height field
 * (`heightAt`), with bilinear lookup. The terrain mesh is built from these samples, and everything
 * that stands on the land (trees, houses, the water, the marks) and the picking read the same
 * grid, so nothing floats above or sinks into the mesh.
 */

import { heightAt } from '../art/ground.ts';
import type { GameMap } from '../sim/index.ts';
import type { Rect } from './coords.ts';

/** Relief is shown a little stronger than the art's height field, so hills read from the steep views too. */
export const HEIGHT_SCALE = 1.25;

export class HeightGrid {
  readonly rect: Rect;
  readonly step: number;
  readonly nx: number;
  readonly nz: number;
  readonly data: Float32Array;
  private smooth: HeightGrid | null = null;

  constructor(rect: Rect, step: number, data?: Float32Array, sample?: (x: number, z: number) => number) {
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
  }

  /** The land of a map over a rectangle. */
  static forMap(map: GameMap, rect: Rect, step: number): HeightGrid {
    return new HeightGrid(rect, step, undefined, (x, z) => heightAt(map, x, z) * HEIGHT_SCALE);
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
    this.smooth = g;
    return g;
  }
}
