/**
 * The crop on the fields, standing up from the ground picture's furrows: low green rows while it
 * grows, taller golden rows when it is ripe, nothing on bare or freshly sown soil (the ground
 * picture shows those). The rows follow each plot's own furrows (art/features.ts) and stop short of
 * the plot's rim, so they never meet its bank, a path or a grid line. All fields are one mesh,
 * rebuilt when a field's crop changes.
 */

import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import type { Color } from 'three';
import { features } from '../art/features.ts';
import type { FieldLook } from '../art/ground.ts';
import { FIELD_EDGE, furrowSpacing, plotDistance } from '../art/ground.ts';
import { valueNoise } from '../art/noise.ts';
import type { GameMap } from '../sim/index.ts';
import { hexCentre } from './coords.ts';
import type { HeightGrid } from './heights.ts';
import { patchObject } from './shaders.ts';
import { tone } from './standins.ts';

/** Height and width of a row of growing and of ripe crop (world units). */
const ROW = { growing: { h: 0.011, w: 0.04 }, ripe: { h: 0.02, w: 0.044 } } as const;
const STEP = 0.016;
/** How far the rows keep inside the plot's edge. */
const INSET = 0.035;

export class Crops {
  readonly mesh: Mesh;
  private readonly map: GameMap;
  private readonly heights: HeightGrid;
  private readonly material: MeshStandardMaterial;
  private key = '';

  constructor(map: GameMap, heights: HeightGrid) {
    this.map = map;
    this.heights = heights;
    this.material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    patchObject(this.material, 'crop', 0.45);
    this.mesh = new Mesh(new BufferGeometry(), this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'crops';
  }

  /** Builds the rows for these looks (by field hex) on the explored fields; `scale` is the ground picture's, for the furrow spacing. */
  set(looks: ReadonlyMap<number, FieldLook>, explored: (hex: number) => boolean, scale: number): void {
    const shown = [...looks].filter(([hex, look]) => (look === 'growing' || look === 'ripe') && explored(hex)).sort((a, b) => a[0] - b[0]);
    const key = `${scale}|${shown.map(([h, l]) => `${h}:${l}`).join(',')}`;
    if (key === this.key) return;
    this.key = key;
    const out = { pos: [] as number[], col: [] as number[], nor: [] as number[] };
    const plots = features(this.map).plots;
    const spacing = furrowSpacing(scale);
    for (const [hex, look] of shown) {
      const plot = plots[hex];
      if (!plot) continue;
      const size = ROW[look === 'ripe' ? 'ripe' : 'growing'];
      const centre = hexCentre(this.map, hex);
      const along = { x: Math.cos(plot.angle), z: Math.sin(plot.angle) };
      const across = { x: -Math.sin(plot.angle), z: Math.cos(plot.angle) };
      const low = look === 'ripe' ? tone('grain', 'base') : tone('crop', 'shade');
      const mid = look === 'ripe' ? tone('grain', 'light') : tone('crop', 'base');
      const top = look === 'ripe' ? tone('grain', 'pale') : tone('crop', 'light');
      for (let k = -12; k <= 12; k++) {
        const a = (0.25 + k - plot.phase) * spacing;
        if (Math.abs(a) > 0.5) continue;
        // The stretch of this row inside the plot.
        let run: { x: number; z: number; y: number; h: number }[] = [];
        const flush = (): void => {
          if (run.length >= 3) {
            // Each row thins out at its ends instead of stopping square.
            const n = run.length;
            run = run.map((p, i) => ({ ...p, h: p.h * Math.min(1, (Math.min(i, n - 1 - i) + 0.5) / 3) }));
            this.row(run, size.w, across, low, mid, top, out, hex);
          }
          run = [];
        };
        for (let t = -0.5; t <= 0.5; t += STEP) {
          const lx = along.x * t + across.x * a;
          const lz = along.z * t + across.z * a;
          if (plotDistance(lx, lz) > FIELD_EDGE - INSET) {
            flush();
            continue;
          }
          const x = centre.x + lx;
          const z = centre.z + lz;
          const ragged = 0.7 + 0.5 * valueNoise(x * 24 + k * 3.1, z * 24, 31 + hex);
          run.push({ x, z, y: this.heights.at(x, z), h: size.h * ragged });
        }
        flush();
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(out.pos), 3));
    geo.setAttribute('color', new BufferAttribute(new Float32Array(out.col), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array(out.nor), 3));
    geo.computeBoundingSphere();
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
  }

  /**
   * One row: a low ridge, two slopes from the soil up to the crest. The normals are set smoothly
   * (up at the crest, leaning outwards at the foot), so a row reads as one soft line of crop, with no
   * dark break across it.
   */
  private row(run: { x: number; z: number; y: number; h: number }[], w: number, across: { x: number; z: number }, low: Color, mid: Color, top: Color, out: { pos: number[]; col: number[]; nor: number[] }, seed: number): void {
    const push = (x: number, y: number, z: number, colour: Color, nx: number, ny: number, nz: number): void => {
      out.pos.push(x, y, z);
      out.col.push(colour.r, colour.g, colour.b);
      out.nor.push(nx, ny, nz);
    };
    const crest = mid.clone().lerp(top, 0.5);
    for (let i = 0; i + 1 < run.length; i++) {
      const p = run[i] as { x: number; z: number; y: number; h: number };
      const q = run[i + 1] as { x: number; z: number; y: number; h: number };
      const shade = 0.92 + 0.16 * valueNoise(p.x * 14, p.z * 14, seed);
      const cTop = crest.clone().multiplyScalar(shade);
      const cFoot = low.clone().multiplyScalar(shade);
      for (const side of [-1, 1]) {
        const ox = across.x * side;
        const oz = across.z * side;
        const len = Math.hypot(ox * 0.7, 1, oz * 0.7);
        const fn = [(ox * 0.7) / len, 1 / len, (oz * 0.7) / len] as const;
        const a = { x: p.x + ox * w * 0.5, y: p.y - 0.002, z: p.z + oz * w * 0.5 };
        const b = { x: q.x + ox * w * 0.5, y: q.y - 0.002, z: q.z + oz * w * 0.5 };
        const pt = { x: p.x, y: p.y + p.h, z: p.z };
        const qt = { x: q.x, y: q.y + q.h, z: q.z };
        // Wound so that each slope faces outwards and up.
        const tri = side < 0 ? [a, pt, b, b, pt, qt] : [a, b, pt, b, qt, pt];
        for (const v of tri) {
          const isTop = v === pt || v === qt;
          if (isTop) push(v.x, v.y, v.z, cTop, 0, 1, 0);
          else push(v.x, v.y, v.z, cFoot, fn[0], fn[1], fn[2]);
        }
      }
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
