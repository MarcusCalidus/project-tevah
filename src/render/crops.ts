/**
 * What stands on the fields, as geometry along each plot's own furrows (art/features.ts), in the
 * four states of the crop:
 *   bare      the plough's ridges, soil catching the low sun on one side;
 *   sown      the same ridges with the first shoots broken along their crests;
 *   growing   low green rows;
 *   ripe      tall golden rows where the grain still stands, short pale stubble where it is reaped
 *             (the objects layer lays the sheaves there).
 * The rows stop short of the plot's bound (art/plots.ts), so they never meet it, a path or a
 * neighbouring plot's rows, and each row ends a little short of it or a little past its neighbour,
 * so the plot has no drawn outline. Standing crop is not one smooth ridge:
 * a row rises and falls from clump to clump, and breaks here and there where a few plants failed. The
 * rows all run one way, parallel; nothing crosses them. No row reaches into the mist that spills over
 * from a hidden hex beside its field (explored.ts `shownAt`). All fields are one mesh, rebuilt when a
 * field's crop changes or a neighbour of a field is explored or hidden again.
 */

import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import type { Color } from 'three';
import { features } from '../art/features.ts';
import type { FieldLook } from '../art/ground.ts';
import { furrowSpacing } from '../art/ground.ts';
import { newPlotPoint, pieceVersion, plotAt, ROWS_FROM } from '../art/plots.ts';
import { hashInts } from '../art/hash.ts';
import { valueNoise } from '../art/noise.ts';
import { reapedFrom } from '../art/placement.ts';
import type { GameMap, PlayerView } from '../sim/index.ts';
import { hexCentre, neighbourOf } from './coords.ts';
import { shownAt, shownKey } from './explored.ts';
import type { HeightGrid } from './heights.ts';
import { patchObject } from './shaders.ts';
import { tone } from './standins.ts';

/** Height and width of a row in each state (world units); stubble is the ripe field's reaped part. */
const ROW = { bare: { h: 0.008, w: 0.052 }, sown: { h: 0.008, w: 0.052 }, growing: { h: 0.014, w: 0.042 }, ripe: { h: 0.024, w: 0.046 }, stubble: { h: 0.005, w: 0.04 } } as const;
type RowKind = keyof typeof ROW;
const STEP = 0.016;
/** How far a plot reaches from its hex's middle at most (world units), and the rows that cover it. */
const REACH = 0.8;
const ROWS = 18;
const STEPS = Math.floor((2 * REACH) / STEP) + 1;
const piece = newPlotPoint();
/** A crop row begins this far past where the furrows reach their depth (art/plots.ts ROWS_FROM): all at one distance from the outline. */
const ROWS_IN = 0.004;
/** Standing crop: how far a clump's height and a row's width vary, and the share of the row left as gaps. */
const CLUMP = 0.55;
const WIDTH_VARY = 0.3;
const GAP_SHARE = 0.16;
/**
 * A stretch of row shorter than this is left out (world units: 2 m; a ninth of the round of step 24's
 * third review): where a row only just reaches into the soil at a plot's edge, a stub of a few points
 * stood there by itself.
 */
export const ROW_LEAST = 0.1;

type RowPoint = { x: number; z: number; y: number; h: number; w: number; t: number };

/** A number in [0, 1) for a point of a row (its field, row and step): the same every time. */
const pointHash = (hex: number, k: number, i: number): number => hashInts(hex, k + 64, i + 4096) / 4294967296;

export class Crops {
  readonly mesh: Mesh;
  private readonly map: GameMap;
  private readonly heights: HeightGrid;
  private readonly material: MeshStandardMaterial;
  private key = '';
  /** The stretches of row the last build drew (their lengths, world units) and how many it left out as too short (ROW_LEAST): for the tests. */
  readonly stretches = { drawn: [] as number[], short: 0 };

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
    // The mist's spill reads only what is explored: the view's other parts are not needed here.
    const view = { explored: this.map.hexes.map((_, i) => (explored(i) ? 1 : 0)) } as Pick<PlayerView, 'explored'> as PlayerView;
    const clear = (x: number, z: number): boolean => shownAt(this.map, view, x, z);
    // A field's rows reach over its neighbours: their mist, and so the land under it, is in the key too.
    const around = (h: number): string => [0, 1, 2, 3, 4, 5].map((d) => neighbourOf(this.map, h, d)).map((n) => (n >= 0 ? shownKey(this.map, view, n) : '')).join('/');
    const key = `${scale}|${shown.map(([h, l]) => `${h}:${l}:${shownKey(this.map, view, h)}:${around(h)}:${pieceVersion(this.map, h)}`).join(',')}`;
    if (key === this.key) return;
    this.key = key;
    this.stretches.drawn.length = 0;
    this.stretches.short = 0;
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
      const soil = this.soilOf(hex, spacing);
      for (let k = -ROWS; k <= ROWS; k++) {
        const a = (0.25 + k - plot.phase) * spacing;
        if (Math.abs(a) > REACH) continue;
        // The stretch of this row inside the plot, split where the reaping has got to.
        let run: RowPoint[] = [];
        let runKind: RowKind = look;
        const flush = (): void => {
          if (run.length >= 3 && (run.length - 1) * STEP < ROW_LEAST) this.stretches.short++;
          if (run.length >= 3 && (run.length - 1) * STEP >= ROW_LEAST) {
            this.stretches.drawn.push((run.length - 1) * STEP);
            // Each row thins out at its ends instead of stopping square.
            const n = run.length;
            run = run.map((p, i) => ({ ...p, h: p.h * Math.min(1, (Math.min(i, n - 1 - i) + 0.5) / 3) }));
            const [low, mid, top] = colours(runKind);
            this.row(run, across, low, mid, top, out, hex, runKind === 'sown' ? shoot : null);
          }
          run = [];
        };
        let i = 0;
        for (; i < STEPS; i++) {
          const t = -REACH + i * STEP;
          const lx = along.x * t + across.x * a;
          const lz = along.z * t + across.z * a;
          const x = centre.x + lx;
          const z = centre.z + lz;
          // The plot's own soil (as painted), and each row's end a little short of its bound.
          if (!(soil[(k + ROWS) * STEPS + i] as number)) {
            flush();
            continue;
          }
          const kind: RowKind = reaped(t) ? 'stubble' : look;
          if (kind !== runKind) {
            flush();
            runKind = kind;
          }
          const standing = kind === 'growing' || kind === 'ripe' || kind === 'stubble';
          // A few plants missing: the row breaks for a step or two (standing crop only; ploughed ridges run on).
          if (standing && valueNoise(x * 26 + k * 5.3, z * 26, 41 + hex) < GAP_SHARE) {
            flush();
            continue;
          }
          const ragged = 0.7 + 0.5 * valueNoise(x * 24 + k * 3.1, z * 24, 31 + hex);
          // Clump by clump: each point of standing crop a little taller or lower than the next.
          const clump = standing ? 1 - CLUMP * 0.5 + CLUMP * pointHash(hex, k, i) : 1;
          const w = ROW[kind].w * (1 - WIDTH_VARY * 0.5 + WIDTH_VARY * valueNoise(x * 18, z * 18 + k * 2.3, 43 + hex));
          // Clear of the mist's spill, out to the row's feet on both sides.
          const fx = across.x * w * 0.5;
          const fz = across.z * w * 0.5;
          if (!clear(x + fx, z + fz) || !clear(x - fx, z - fz)) {
            flush();
            continue;
          }
          run.push({ x, z, y: this.heights.at(x, z), h: ROW[kind].h * ragged * clump, w, t });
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
   * Which points of a field's rows lie on its own soil, a little short of its bound (each row's end
   * a little short of it or a little past its neighbour): the same for every crop, so worked out
   * once for each field and furrow spacing.
   */
  private soilOf(hex: number, spacing: number): Uint8Array {
    // A piece that changed as land beside it was explored (art/plots.ts showPlots) has its rows anew.
    const key = `${hex}:${spacing}:${pieceVersion(this.map, hex)}`;
    const hit = this.soil.get(key);
    if (hit) return hit;
    const plot = features(this.map).plots[hex];
    const out = new Uint8Array((2 * ROWS + 1) * STEPS);
    if (plot) {
      const centre = hexCentre(this.map, hex);
      const ca = Math.cos(plot.angle);
      const sa = Math.sin(plot.angle);
      for (let k = -ROWS; k <= ROWS; k++) {
        const a = (0.25 + k - plot.phase) * spacing;
        if (Math.abs(a) > REACH) continue;
        for (let i = 0; i < STEPS; i++) {
          const t = -REACH + i * STEP;
          const x = centre.x + ca * t - sa * a;
          const z = centre.z + sa * t + ca * a;
          out[(k + ROWS) * STEPS + i] = plotAt(this.map, x, z, piece) && piece.owner === hex && piece.edge >= ROWS_FROM + ROWS_IN ? 1 : 0;
        }
      }
    }
    this.soil.set(key, out);
    return out;
  }

  private readonly soil = new Map<string, Uint8Array>();

  /**
   * One row: a low ridge, two slopes from the soil up to the crest. The normals are set smoothly
   * (up at the crest, leaning outwards at the foot), so a row reads as one soft line of crop, with no
   * dark break across it.
   */
  private row(run: readonly RowPoint[], across: { x: number; z: number }, low: Color, mid: Color, top: Color, out: { pos: number[]; col: number[]; nor: number[] }, seed: number, shoots: Color | null): void {
    const push = (x: number, y: number, z: number, colour: Color, nx: number, ny: number, nz: number): void => {
      out.pos.push(x, y, z);
      out.col.push(colour.r, colour.g, colour.b);
      out.nor.push(nx, ny, nz);
    };
    const crest = mid.clone().lerp(top, 0.5);
    for (let i = 0; i + 1 < run.length; i++) {
      const p = run[i] as RowPoint;
      const q = run[i + 1] as RowPoint;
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
        const a = { x: p.x + ox * p.w * 0.5, y: p.y - 0.002, z: p.z + oz * p.w * 0.5 };
        const b = { x: q.x + ox * q.w * 0.5, y: q.y - 0.002, z: q.z + oz * q.w * 0.5 };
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
