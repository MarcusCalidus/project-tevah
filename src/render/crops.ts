/**
 * What stands on the fields, as geometry along each plot's own furrows (art/features.ts), in the
 * four states of the crop:
 *   bare      the plough's ridges, soil catching the low sun on one side;
 *   sown      the same ridges with the first shoots broken along their crests;
 *   growing   low green rows;
 *   ripe      tall golden rows where the grain still stands, short pale stubble where it is reaped
 *             (the objects layer lays the sheaves there).
 * The rows stop short of the plot's rim, so they never meet its bank, a path or a grid line. All
 * fields are one mesh, rebuilt when a field's crop changes.
 */

import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import type { Color } from 'three';
import { features } from '../art/features.ts';
import type { FieldLook } from '../art/ground.ts';
import { FIELD_EDGE, furrowSpacing, plotDistance } from '../art/ground.ts';
import { valueNoise } from '../art/noise.ts';
import { reapedFrom } from '../art/placement.ts';
import type { GameMap } from '../sim/index.ts';
import { hexCentre } from './coords.ts';
import type { HeightGrid } from './heights.ts';
import { patchObject } from './shaders.ts';
import { tone } from './standins.ts';

/** Height and width of a row in each state (world units); stubble is the ripe field's reaped part. */
const ROW = { bare: { h: 0.008, w: 0.052 }, sown: { h: 0.008, w: 0.052 }, growing: { h: 0.014, w: 0.042 }, ripe: { h: 0.024, w: 0.046 }, stubble: { h: 0.005, w: 0.04 } } as const;
type RowKind = keyof typeof ROW;
const STEP = 0.016;
/** How far the rows keep inside the plot's edge. */
const INSET = 0.03;

export class Crops {
  readonly mesh: Mesh;
  private readonly map: GameMap;
  private readonly heights: HeightGrid;
  private readonly material: MeshStandardMaterial;
  private key = '';

  constructor(map: GameMap, heights: HeightGrid) {
    this.map = map;
    this.heights = heights;
    this.material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    patchObject(this.material, 'crop', 0.45);
    this.mesh = new Mesh(new BufferGeometry(), this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'crops';
  }

  /** Builds the rows for these looks (by field hex) on the explored fields; `scale` is the ground picture's, for the furrow spacing. */
  set(looks: ReadonlyMap<number, FieldLook>, explored: (hex: number) => boolean, scale: number): void {
    const shown = this.map.fields.filter((hex) => explored(hex)).map((hex) => [hex, looks.get(hex) ?? 'bare'] as const);
    const key = `${scale}|${shown.map(([h, l]) => `${h}:${l}`).join(',')}`;
    if (key === this.key) return;
    this.key = key;
    const out = { pos: [] as number[], col: [] as number[], nor: [] as number[] };
    const plots = features(this.map).plots;
    const spacing = furrowSpacing(scale);
    const colours = (kind: RowKind): [Color, Color, Color] => {
      switch (kind) {
        case 'bare':
        case 'sown':
          return [tone('soil', 'shade'), tone('soil', 'base'), tone('soil', 'light')];
        case 'growing':
          return [tone('crop', 'deep'), tone('crop', 'shade'), tone('crop', 'base')];
        case 'ripe':
          return [tone('grain', 'shade'), tone('grain', 'base'), tone('grain', 'light')];
        case 'stubble':
          return [tone('grain', 'shade'), tone('grain', 'light'), tone('grain', 'pale')];
      }
    };
    const shoot = tone('crop', 'light');
    for (const [hex, look] of shown) {
      const plot = plots[hex];
      if (!plot) continue;
      const centre = hexCentre(this.map, hex);
      const along = { x: Math.cos(plot.angle), z: Math.sin(plot.angle) };
      const across = { x: -Math.sin(plot.angle), z: Math.cos(plot.angle) };
      const reap = look === 'ripe' ? reapedFrom(this.map, hex) : Infinity;
      const reaped = (t: number): boolean => look === 'ripe' && (reap >= 0 ? t > reap : t < reap);
      for (let k = -14; k <= 14; k++) {
        const a = (0.25 + k - plot.phase) * spacing;
        if (Math.abs(a) > 0.5) continue;
        // The stretch of this row inside the plot, split where the reaping has got to.
        let run: { x: number; z: number; y: number; h: number; t: number }[] = [];
        let runKind: RowKind = look;
        const flush = (): void => {
          if (run.length >= 3) {
            // Each row thins out at its ends instead of stopping square.
            const n = run.length;
            run = run.map((p, i) => ({ ...p, h: p.h * Math.min(1, (Math.min(i, n - 1 - i) + 0.5) / 3) }));
            const [low, mid, top] = colours(runKind);
            this.row(run, ROW[runKind].w, across, low, mid, top, out, hex, runKind === 'sown' ? shoot : null);
          }
          run = [];
        };
        for (let t = -0.5; t <= 0.5; t += STEP) {
          const lx = along.x * t + across.x * a;
          const lz = along.z * t + across.z * a;
          if (plotDistance(lx, lz, plot) > FIELD_EDGE - INSET) {
            flush();
            continue;
          }
          const kind: RowKind = reaped(t) ? 'stubble' : look;
          if (kind !== runKind) {
            flush();
            runKind = kind;
          }
          const x = centre.x + lx;
          const z = centre.z + lz;
          const ragged = 0.7 + 0.5 * valueNoise(x * 24 + k * 3.1, z * 24, 31 + hex);
          run.push({ x, z, y: this.heights.at(x, z), h: ROW[kind].h * ragged, t });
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
  private row(run: { x: number; z: number; y: number; h: number }[], w: number, across: { x: number; z: number }, low: Color, mid: Color, top: Color, out: { pos: number[]; col: number[]; nor: number[] }, seed: number, shoots: Color | null): void {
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
      // Sown: the first shoots, broken along the crest.
      if (shoots && valueNoise(p.x * 60, p.z * 60, seed + 7) > 0.55) cTop.lerp(shoots, 0.8);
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
