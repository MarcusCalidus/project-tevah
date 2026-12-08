/**
 * The bound of a field's piece as a low, uneven berm of earth and grass: each run of the bound's
 * pieces (art/placement.ts `fieldEdgeLayout`) becomes one strip that follows the outline, low and wide
 * in section, rising from the ground over soft shoulders to a broad top whose height wanders along it,
 * and runs out low and narrow at its two ends, so nothing in it reads as a row of like pieces, a log,
 * a tube or a kerb. Its surface is broken, in the ground's own tones: the meadow's grass, lighter and
 * darker, with the field's earth showing through in patches along its length and at its foot, and dry
 * tufts. The renderer sets stones in it in small clumps (objects.ts). Its height stays below the knee
 * (BERM_HEIGHT). Before the third round of step 24 it was a rounded crest of one olive tone.
 */

import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { hashInts, SALT, Variation } from '../art/hash.ts';
import { valueNoise } from '../art/noise.ts';
import { BERM_HEIGHT, BERM_RUN_MIN, BERM_SECTION } from '../art/placement.ts';
import type { EdgePiece } from '../art/placement.ts';
import { tone } from './standins.ts';

/** Across a berm: where each of its vertices lies (−1 to 1 of its half width) and how high (a share of its crest). */
const ACROSS = [-1, -0.7, -0.38, 0, 0.38, 0.7, 1] as const;
const RISE = [0, 0.26, 0.74, 1, 0.74, 0.26, 0] as const;
/** How wide a berm lies, as a share of its bound's width, and how high, as a share of its piece's height (art/placement.ts). */
export { BERM_SECTION };
/** The berm's tones against the palette's: the lit ground's grass is darker than its flat tone, under its texture's shade (measured on the land: the berm 20 per cent lighter at 1). */
const BERM_TONE = 0.82;
/** Over this length (world units) a run's ends come down to nothing and narrow. */
const END_EASE = 0.035;
/** Along a berm its outline is cut every this far (world units), so its crest can wander. */
const ALONG_STEP = 0.008;

/** A point of a run's middle line, with the berm's half width and height there. */
interface Spine {
  x: number;
  z: number;
  half: number;
  height: number;
}

/** The middle lines of a field's runs of berm, from its pieces (one after another within a run). */
export function bermSpines(pieces: readonly EdgePiece[]): Spine[][] {
  const runs = new Map<number, EdgePiece[]>();
  for (const p of pieces) runs.set(p.run, [...(runs.get(p.run) ?? []), p]);
  const out: Spine[][] = [];
  for (const run of runs.values()) {
    const line: Spine[] = [];
    run.forEach((p, i) => {
      const ux = Math.cos(-p.rotation) * (p.length / 2);
      const uz = Math.sin(-p.rotation) * (p.length / 2);
      const h = p.height * BERM_HEIGHT;
      if (i === 0) line.push({ x: p.x - ux, z: p.y - uz, half: p.width / 2, height: h });
      else {
        // The point two pieces share: their width and height between them.
        const last = line[line.length - 1] as Spine;
        last.half = (last.half + p.width / 2) / 2;
        last.height = (last.height + h) / 2;
      }
      line.push({ x: p.x + ux, z: p.y + uz, half: p.width / 2, height: h });
    });
    out.push(line);
  }
  return out;
}

/**
 * One field's berm as a mesh in world coordinates less `origin` (so it can be placed there): its
 * height read from `ground` under each vertex. Null when it has no runs.
 */
export function bermGeometry(pieces: readonly EdgePiece[], ground: (x: number, z: number) => number, origin: { x: number; z: number }, seed: number): BufferGeometry | null {
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const earth = tone('soil', 'base').lerp(tone('earth', 'base'), 0.4);
  const grassDark = tone('meadow', 'base');
  const grassLight = tone('meadow', 'light');
  const dry = tone('hill', 'base');
  const g2 = new Color();
  const c = new Color();
  for (const line of bermSpines(pieces)) {
    // Cut the line finely, with its total length, so the ends can be eased.
    const pts: Spine[] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i] as Spine;
      const b = line[i + 1] as Spine;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / ALONG_STEP));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        // Smoothly between the pieces' heights (a cosine ease), so no step shows where two meet.
        const e = (1 - Math.cos(Math.PI * t)) / 2;
        pts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, half: a.half + (b.half - a.half) * e, height: a.height + (b.height - a.height) * e });
      }
    }
    pts.push(line[line.length - 1] as Spine);
    if (pts.length < 2) continue;
    const along: number[] = [0];
    for (let i = 1; i < pts.length; i++) along.push((along[i - 1] as number) + Math.hypot((pts[i] as Spine).x - (pts[i - 1] as Spine).x, (pts[i] as Spine).z - (pts[i - 1] as Spine).z));
    const total = along[along.length - 1] as number;
    const base = pos.length / 3;
    pts.forEach((p, i) => {
      const prev = pts[Math.max(0, i - 1)] as Spine;
      const next = pts[Math.min(pts.length - 1, i + 1)] as Spine;
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const s = along[i] as number;
      const end = Math.min(1, Math.min(s, total - s) / END_EASE);
      const ease = end * end * (3 - 2 * end);
      // The crest wanders in height and a little to either side; lumps of earth and tufts of grass.
      const lump = 0.7 + 0.6 * valueNoise(p.x * 40, p.z * 40, seed);
      const sway = (valueNoise(p.x * 25, p.z * 25, seed + 3) - 0.5) * 0.4;
      const half = BERM_SECTION.wide * p.half * (0.55 + 0.45 * ease) * (0.85 + 0.3 * valueNoise(p.x * 30, p.z * 30, seed + 5));
      const h = BERM_SECTION.low * p.height * ease * lump;
      // Along its length the grass is broken: where this is low, the earth shows through.
      const worn = valueNoise(p.x * 9, p.z * 9, seed + 17) * 0.6 + valueNoise(p.x * 55, p.z * 55, seed + 19) * 0.4;
      ACROSS.forEach((a, j) => {
        const off = (a + (RISE[j] as number) * sway) * half;
        const x = p.x + nx * off;
        const z = p.z + nz * off;
        const r = RISE[j] as number;
        // At the foot the berm sinks a little into the land, so no seam shows on a slope.
        pos.push(x - origin.x, ground(x, z) + h * r - (r === 0 ? 0.002 : 0), z - origin.z);
        // Earth at the foot and where the grass is worn, the meadow's grass lighter and darker in
        // tufts over the rest, dry tufts here and there.
        const g = valueNoise(x * 140, z * 140, seed + 7) * 0.6 + valueNoise(x * 35, z * 35, seed + 11) * 0.4;
        const cover = Math.max(0, Math.min(1, 0.45 + r * 0.45 + (worn - 0.45) * 1.8 + (g - 0.5) * 1.1));
        g2.copy(grassDark).lerp(grassLight, valueNoise(x * 70, z * 70, seed + 21) * 0.5);
        c.copy(earth)
          .lerp(g2, cover)
          .lerp(dry, Math.max(0, valueNoise(x * 22, z * 22, seed + 9) - 0.5) * 1.1)
          .multiplyScalar((0.9 + 0.2 * valueNoise(x * 90, z * 90, seed + 13)) * BERM_TONE);
        col.push(c.r, c.g, c.b);
      });
      if (i > 0) {
        const o = base + (i - 1) * ACROSS.length;
        for (let j = 0; j + 1 < ACROSS.length; j++) {
          const a = o + j;
          const b = o + j + 1;
          const d = a + ACROSS.length;
          const e = b + ACROSS.length;
          index.push(a, d, b, b, d, e);
        }
      }
    });
  }
  if (index.length === 0) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Each triangle wound so it faces up: flip any that face down.
  const p = g.getAttribute('position');
  const ix = g.getIndex();
  if (ix) {
    for (let t = 0; t < ix.count; t += 3) {
      const a = ix.getX(t);
      const b = ix.getX(t + 1);
      const d = ix.getX(t + 2);
      const ux = p.getX(b) - p.getX(a);
      const uz = p.getZ(b) - p.getZ(a);
      const vx = p.getX(d) - p.getX(a);
      const vz = p.getZ(d) - p.getZ(a);
      // The y of (b − a) × (d − a) is positive for a face whose front (counter-clockwise) looks up.
      if (uz * vx - ux * vz < 0) {
        ix.setX(t + 1, d);
        ix.setX(t + 2, b);
      }
    }
    g.computeVertexNormals();
  }
  return g;
}

/**
 * The pieces of a field's berm that may be drawn: only those that lie clear of the mist as drawn
 * (`clear`, render/explored.ts shownAt: at every phase of its drift, with room for a footprint) at
 * their ends, middle and both flanks as wide as the berm is drawn. A run that the mist breaks is two
 * runs, and a run left shorter than BERM_RUN_MIN goes (no lone lump at the mist's edge). Since step 24's
 * second review: a field's berm is one mesh and the mist was read at the field's middle only.
 */
export function clearPieces(pieces: readonly EdgePiece[], clear: (x: number, z: number) => boolean): EdgePiece[] {
  const runs: EdgePiece[][] = [];
  let last = -1;
  let broke = true;
  for (const e of pieces) {
    const ux = Math.cos(-e.rotation);
    const uz = Math.sin(-e.rotation);
    const side = e.width * BERM_SECTION.wide * 0.6;
    let ok = true;
    for (const t of [-0.5, 0, 0.5]) {
      for (const w of [-1, 0, 1]) {
        if (ok && !clear(e.x + ux * e.length * t - uz * side * w, e.y + uz * e.length * t + ux * side * w)) ok = false;
      }
    }
    if (!ok) {
      broke = true;
      continue;
    }
    if (broke || e.run !== last) runs.push([]);
    (runs[runs.length - 1] as EdgePiece[]).push(e);
    last = e.run;
    broke = false;
  }
  const out: EdgePiece[] = [];
  let run = 0;
  for (const r of runs) {
    if (r.reduce((a, e) => a + e.length, 0) < BERM_RUN_MIN - 0.03) continue;
    for (const e of r) out.push({ ...e, run });
    run++;
  }
  return out;
}

/** A stone set in a berm: where, how turned and how large (its height is the land's, read by the caller). */
export interface BermStone {
  readonly x: number;
  readonly z: number;
  readonly turn: number;
  readonly r: number;
  readonly sx: number;
  readonly sz: number;
  /** Which of the model set's stones. */
  readonly kind: number;
  /** How high in the berm it sits: its piece's height, a share of BERM_HEIGHT. */
  readonly height: number;
}

/** How far apart along a field's berms the clumps of stones lie (world units). */
export const BERM_STONE_STEP = [0.12, 0.34] as const;

/**
 * The stones of a field's berm, in clumps of one to three at uneven steps along it, on its flanks or
 * its top, larger in places; never in a row or two by two (a clump of three is a loose triangle).
 */
export function bermStones(pieces: readonly EdgePiece[], index: number): BermStone[] {
  const out: BermStone[] = [];
  const v = new Variation(hashInts(index, 77, SALT.fieldEdge));
  let wait = v.range(0, BERM_STONE_STEP[1]);
  for (const e of pieces) {
    wait -= e.length;
    if (wait > 0) continue;
    wait = v.range(BERM_STONE_STEP[0], BERM_STONE_STEP[1]);
    const ux = Math.cos(-e.rotation);
    const uz = Math.sin(-e.rotation);
    const t = v.range(-0.4, 0.4) * e.length;
    const side = v.range(-0.45, 0.45) * e.width;
    const cx = e.x + ux * t - uz * side;
    const cz = e.y + uz * t + ux * side;
    const count = 1 + Math.floor(v.next() * v.next() * 3);
    const big = v.next() < 0.25;
    const turn = v.range(0, 6.28);
    for (let k = 0; k < count; k++) {
      const kind = v.int(0, 2);
      const r = big && k === 0 ? v.range(0.013, 0.019) : v.range(0.005, 0.011);
      // Round the clump's middle at uneven angles and distances, never on a square.
      const a = turn + k * 2.2 + v.range(-0.35, 0.35);
      const d = k === 0 ? 0 : v.range(0.014, 0.024);
      out.push({ x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, turn: v.range(0, 6.28), r, sx: v.range(1.1, 1.6), sz: v.range(0.9, 1.3), kind, height: e.height });
    }
  }
  return out;
}

/**
 * What a field's berm mesh is made from, as one string: its pieces and the land's height under each
 * (at its ends, middle and flanks). The mesh is made again whenever this changes: exploring land beside
 * a field changes the pieces that may be drawn and the land under them while the piece's version stays
 * (the second review of step 24, blocker 1).
 */
export function bermKey(pieces: readonly EdgePiece[], ground: (x: number, z: number) => number): string {
  let key = '';
  for (const e of pieces) {
    const ux = Math.cos(-e.rotation);
    const uz = Math.sin(-e.rotation);
    key += `${e.run}:${e.x.toFixed(5)},${e.y.toFixed(5)},${e.rotation.toFixed(5)},${e.length.toFixed(5)},${e.width.toFixed(5)},${e.height.toFixed(4)}`;
    for (const [t, w] of [[0, 0], [-0.5, -1], [-0.5, 1], [0.5, -1], [0.5, 1]] as const) {
      const side = e.width * BERM_SECTION.wide * 0.6 * w;
      key += `/${ground(e.x + ux * e.length * t - uz * side, e.y + uz * e.length * t + ux * side).toFixed(6)}`;
    }
    key += ';';
  }
  return key;
}

/**
 * Each field's berm mesh, made again whenever what it is made from changes (`bermKey`): the pieces of
 * its bound that lie clear of the mist and the land under them. Kept by the objects layer.
 */
export class BermCache {
  private readonly made = new Map<number, { key: string; geometry: BufferGeometry | null }>();

  /** Field `index`'s berm for its drawn pieces on this land, in world coordinates less `origin`. */
  get(index: number, pieces: readonly EdgePiece[], ground: (x: number, z: number) => number, origin: { x: number; z: number }): { geometry: BufferGeometry | null; fresh: boolean } {
    const key = bermKey(pieces, ground);
    const hit = this.made.get(index);
    if (hit && hit.key === key) return { geometry: hit.geometry, fresh: false };
    // The mesh it replaces is the layer's no more (the batch that drew it is filled anew).
    hit?.geometry?.dispose();
    const geometry = bermGeometry(pieces, ground, origin, 300 + index);
    this.made.set(index, { key, geometry });
    return { geometry, fresh: true };
  }

  /** Lets go of every mesh. */
  clear(): void {
    for (const m of this.made.values()) m.geometry?.dispose();
    this.made.clear();
  }
}
