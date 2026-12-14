/**
 * The horns of the herd make no bar across the head or the neck from any side (CONTRIBUTING section 3,
 * "a vertical line over a horizontal band"; step 26e: the camera turns). Until then the horns of the
 * cattle stood straight out to each side, a level bar across the body seen head-on, and a horned
 * animal was kept turned to the side of the published camera's view (herds.ts `HORNS_ASIDE`). Now
 * they rise from the poll and sweep up and back, each its own way, and the animals face any way.
 *
 * The test reads the built files (full and low detail): the horn faces (material `horn`), split by the
 * side of the head they grow from, each as a line from its root (its foremost ring) to its tip (its
 * point furthest from the root). The cattle's ears too (the pack's stood straight out to the sides, the
 * same bar; models_animals.py turns them back and down): each ear as a line from its root (where
 * models_animals.py CATTLE_EAR_ROOT sets it, in the file's metres by the animal's size in
 * herd_moves.glb) through the middle of the ear's points (the hide more than a centimetre out beyond
 * the root, within 0.3 m of it), to twice as far: the ear is a flap. From sixteen
 * directions round the animal, at the people's tilts, low and from above, each line is projected on
 * the screen, and:
 * - a bar: both horns, or both ears, run within 30 degrees of square to the body's upright line (the
 *   screen's vertical) or to its length (the animal's long axis on the screen, where that shows), out
 *   to opposite sides of it;
 * - a mirror: the two horns run out to opposite sides of the upright line at the same angle to it
 *   (within 8 degrees) and the same length on the screen (within 12 %), a figure mirrored about an
 *   upright line;
 * - a crescent (seen from the front or from behind, within 22.5 degrees, low or at the people's tilts):
 *   the two horns with the brow between them as one curve. Each horn's middle line (the mean of its
 *   points in six bands of distance from its root) and the brow (the mean of the two roots) are
 *   projected; they make a crescent or a ring's arc if (a) the two horns reach out to opposite sides
 *   and each tip lies less than 0.8 as far out (across the screen, from the brow) as its horn reaches
 *   at most (both curve in towards each other), or (b) all those points
 *   lie within 12 % of the radius of the circle through the two tips and the brow, and that circle's
 *   arc from tip to tip through the brow spans more than 120 degrees.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { glbNodes } from './ark-glb.ts';

type V3 = readonly [number, number, number];

const FILES = ['herd_cow', 'herd_bull', 'herd_nanny', 'herd_billy'].flatMap((n) => [n, `${n}_lod1`]);

/** The two horns of a file (files face +X, glTF y up, z to the animal's right): root and tip of each. */
function horns(file: string): { root: V3; tip: V3; length: number }[] {
  const out: { root: V3; tip: V3; length: number }[] = [];
  const pts: V3[] = [];
  for (const t of glbNodes(file).values()) {
    for (let i = 0; i < t.material.length; i++) {
      if (t.material[i] !== 'horn') continue;
      for (let c = 0; c < 3; c++) pts.push([t.pos[i * 9 + c * 3] as number, t.pos[i * 9 + c * 3 + 1] as number, t.pos[i * 9 + c * 3 + 2] as number]);
    }
  }
  for (const side of [1, -1]) {
    const own = pts.filter((p) => p[2] * side > 0);
    if (own.length === 0) continue;
    const front = Math.max(...own.map((p) => p[0]));
    const ring = own.filter((p) => p[0] > front - 0.02);
    const root: V3 = [0, 1, 2].map((k) => ring.reduce((a, p) => a + (p[k] as number), 0) / ring.length) as unknown as V3;
    let tip = root;
    let far = 0;
    for (const p of own) {
      const d = Math.hypot(p[0] - root[0], p[1] - root[1], p[2] - root[2]);
      if (d > far) {
        far = d;
        tip = p;
      }
    }
    out.push({ root, tip, length: far });
  }
  return out;
}

/** Each horn's middle line: the mean of its points in six bands of distance from its root, from root to tip. */
function hornLines(file: string): V3[][] {
  const pts: V3[] = [];
  for (const t of glbNodes(file).values()) {
    for (let i = 0; i < t.material.length; i++) {
      if (t.material[i] !== 'horn') continue;
      for (let c = 0; c < 3; c++) pts.push([t.pos[i * 9 + c * 3] as number, t.pos[i * 9 + c * 3 + 1] as number, t.pos[i * 9 + c * 3 + 2] as number]);
    }
  }
  return horns(file).map((h) => {
    const own = pts.filter((p) => p[2] * h.root[2] > 0);
    const line: V3[] = [h.root];
    for (let k = 0; k < 6; k++) {
      const band = own.filter((p) => {
        const d = Math.hypot(p[0] - h.root[0], p[1] - h.root[1], p[2] - h.root[2]) / h.length;
        return d > k / 6 && d <= (k + 1) / 6 + 1e-9;
      });
      if (band.length > 0) line.push([0, 1, 2].map((j) => band.reduce((a, p) => a + (p[j] as number), 0) / band.length) as unknown as V3);
    }
    line.push(h.tip);
    return line;
  });
}

/** The ears' root, pack units (models_animals.py CATTLE_EAR_ROOT: forward, out to the side, up), and each animal's size (herd_moves.glb). */
const EAR_ROOT = [3.84, 0.56, 4.1] as const;
const SIZE = (() => {
  const b = readFileSync(join('assets', 'models', 'herd_moves.glb'));
  const n = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + n).toString('utf8')) as { extras?: { size?: Record<string, number> }; scenes?: { extras?: { size?: Record<string, number> } }[] };
  return json.extras?.size ?? json.scenes?.[0]?.extras?.size ?? {};
})();

/** A head of cattle's two ears (none for the goats): root and tip of each, as `horns` gives the horns. */
function ears(file: string): { root: V3; tip: V3; length: number }[] {
  const animal = /^herd_([a-z]+)/.exec(file)?.[1] ?? '';
  if (animal !== 'cow' && animal !== 'bull') return [];
  const k = SIZE[animal] as number;
  const pts: V3[] = [];
  for (const t of glbNodes(file).values()) {
    for (let i = 0; i < t.material.length; i++) {
      if (t.material[i] === 'horn') continue;
      for (let c = 0; c < 3; c++) pts.push([t.pos[i * 9 + c * 3] as number, t.pos[i * 9 + c * 3 + 1] as number, t.pos[i * 9 + c * 3 + 2] as number]);
    }
  }
  const out: { root: V3; tip: V3; length: number }[] = [];
  for (const side of [1, -1]) {
    const root: V3 = [EAR_ROOT[0] * k, EAR_ROOT[2] * k, side * EAR_ROOT[1] * k];
    // The ear: the hide more than a centimetre out beyond its root to its side, within 0.3 m of the
    // root (in the pack's mesh nothing but the ear reaches out there). A flap: its line runs from the
    // root through the middle of its points, twice as far (the middle of a flap lies halfway along it).
    const own = pts.filter((p) => p[2] * side > Math.abs(root[2]) + 0.01 && Math.hypot(p[0] - root[0], p[1] - root[1], p[2] - root[2]) < 0.3);
    if (own.length === 0) continue;
    const mid = [0, 1, 2].map((j) => own.reduce((a, p) => a + (p[j] as number), 0) / own.length);
    const tip: V3 = [0, 1, 2].map((j) => (root[j] as number) + 2 * ((mid[j] as number) - (root[j] as number))) as unknown as V3;
    out.push({ root, tip, length: Math.hypot(tip[0] - root[0], tip[1] - root[1], tip[2] - root[2]) });
  }
  return out;
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossV = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const deg = (r: number): number => (r * 180) / Math.PI;

/** A camera looking at the animal from `around` (radians round the upright) and `tilt` down: its screen's across and up. */
function view(around: number, tilt: number): { right: V3; up: V3 } {
  const d: V3 = [Math.cos(tilt) * Math.cos(around), -Math.sin(tilt), Math.cos(tilt) * Math.sin(around)];
  const right = norm(crossV(d, [0, 1, 0]));
  return { right, up: crossV(right, d) };
}

const AROUND = Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8);
const TILTS = [0, 26, 38, 50, 65, 89].map((d) => (d * Math.PI) / 180);

function problems(file: string): string[] {
  const hs = horns(file);
  const out: string[] = [];
  if (hs.length !== 2) return [`${file}: ${hs.length} horns found`];
  const es = ears(file);
  const pairs: { what: string; pair: (typeof hs)[number][]; mirror: boolean }[] = [{ what: 'horns', pair: hs, mirror: true }];
  if (es.length === 2) pairs.push({ what: 'ears', pair: es, mirror: false });
  for (const around of AROUND) {
    for (const tilt of TILTS) {
      const v = view(around, tilt);
      const on = (p: V3): [number, number] => [dot(p, v.right), dot(p, v.up)];
      for (const { what, pair, mirror } of pairs) {
        const [a, b] = pair as [(typeof hs)[number], (typeof hs)[number]];
        const dir = (h: (typeof hs)[number]): [number, number] => {
          const r = on(h.root);
          const t = on(h.tip);
          return [t[0] - r[0], t[1] - r[1]];
        };
        const da = dir(a);
        const db = dir(b);
        const la = Math.hypot(da[0], da[1]);
        const lb = Math.hypot(db[0], db[1]);
        // Too short on the screen to read as a line (seen end-on).
        if (la < 0.3 * a.length || lb < 0.3 * b.length) continue;
        const refs: { name: string; axis: [number, number] }[] = [{ name: 'upright', axis: [0, 1] }];
        const long = on([1, 0, 0]);
        if (Math.hypot(long[0], long[1]) > 0.3) refs.push({ name: 'length', axis: [long[0], long[1]] });
        for (const ref of refs) {
          const al = Math.hypot(ref.axis[0], ref.axis[1]);
          const ax: [number, number] = [ref.axis[0] / al, ref.axis[1] / al];
          const across: [number, number] = [-ax[1], ax[0]];
          // Angle of each line to the reference line (0 along it, 90 square to it), and its side.
          const angle = (d: [number, number], l: number): number => deg(Math.acos(Math.min(1, Math.abs(d[0] * ax[0] + d[1] * ax[1]) / l)));
          const sa = Math.sign(da[0] * across[0] + da[1] * across[1]);
          const sb = Math.sign(db[0] * across[0] + db[1] * across[1]);
          const name = `${file} from ${Math.round(deg(around))}° at ${Math.round(deg(tilt))}°`;
          if (sa !== sb && angle(da, la) > 60 && angle(db, lb) > 60) out.push(`${name}: the ${what} make a bar across the ${ref.name} line (${angle(da, la).toFixed(0)}°, ${angle(db, lb).toFixed(0)}°)`);
          if (mirror && ref.name === 'upright' && sa !== sb && Math.abs(angle(da, la) - angle(db, lb)) < 8 && Math.abs(la - lb) / Math.max(la, lb) < 0.12) out.push(`${name}: the ${what} are mirrored about the upright line`);
        }
      }
    }
  }
  return out;
}

/** From the front or from behind (within 22.5 degrees), low and at the people's tilts: the two horns with the brow between them make no crescent or ring's arc. */
const FRONT_BACK = [-Math.PI / 8, 0, Math.PI / 8, (7 * Math.PI) / 8, Math.PI, (9 * Math.PI) / 8];
const ARC_TILTS = [0, 26, 38, 50, 65].map((d) => (d * Math.PI) / 180);

function crescents(file: string): string[] {
  const lines = hornLines(file);
  if (lines.length !== 2) return [`${file}: ${lines.length} horns found`];
  const [la, lb] = lines as [V3[], V3[]];
  const out: string[] = [];
  for (const around of FRONT_BACK) {
    for (const tilt of ARC_TILTS) {
      const v = view(around, tilt);
      const on = (p: V3): [number, number] => [dot(p, v.right), dot(p, v.up)];
      const A = la.map(on);
      const B = lb.map(on);
      const ra = A[0] as [number, number];
      const rb = B[0] as [number, number];
      const ta = A[A.length - 1] as [number, number];
      const tb = B[B.length - 1] as [number, number];
      const brow: [number, number] = [(ra[0] + rb[0]) / 2, (ra[1] + rb[1]) / 2];
      const all = [...A, ...B];
      const name = `${file} from ${Math.round(deg(around))}° at ${Math.round(deg(tilt))}°`;
      // How far out from the brow (across the screen) each horn reaches at most, to its own side, and how far its tip is.
      const reach = (line: [number, number][]): { side: number; most: number; tip: number } => {
        const far = line.reduce((m, p) => (Math.abs(p[0] - brow[0]) > Math.abs(m[0] - brow[0]) ? p : m), line[0] as [number, number]);
        const side = Math.sign(far[0] - brow[0]);
        return { side, most: (far[0] - brow[0]) * side, tip: ((line[line.length - 1] as [number, number])[0] - brow[0]) * side };
      };
      const fa = reach(A);
      const fb = reach(B);
      if (fa.side !== fb.side && fa.tip < 0.8 * fa.most && fb.tip < 0.8 * fb.most) out.push(`${name}: both tips curve in towards each other (${(fa.tip / fa.most).toFixed(2)}, ${(fb.tip / fb.most).toFixed(2)} of their reach)`);
      // The circle through the two tips and the brow.
      const [x1, y1] = ta;
      const [x2, y2] = brow;
      const [x3, y3] = tb;
      const d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
      if (Math.abs(d) < 1e-12) continue;
      const cx = ((x1 * x1 + y1 * y1) * (y2 - y3) + (x2 * x2 + y2 * y2) * (y3 - y1) + (x3 * x3 + y3 * y3) * (y1 - y2)) / d;
      const cy = ((x1 * x1 + y1 * y1) * (x3 - x2) + (x2 * x2 + y2 * y2) * (x1 - x3) + (x3 * x3 + y3 * y3) * (x2 - x1)) / d;
      const r = Math.hypot(x1 - cx, y1 - cy);
      const fits = [...all, brow].every((p) => Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r) < 0.12 * r);
      // The arc from tip to tip through the brow: the angles at the centre from each tip to the brow.
      const at = (p: [number, number]): number => Math.atan2(p[1] - cy, p[0] - cx);
      const turn = (from: number, to: number): number => Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));
      const arc = deg(turn(at(ta), at(brow)) + turn(at(brow), at(tb)));
      if (fits && arc > 120) out.push(`${name}: the horns and the brow lie on a ring's arc of ${arc.toFixed(0)}°`);
    }
  }
  return out;
}

describe('the herd’s horns, and the cattle’s ears, make no bar across the head or neck, from any side (CONTRIBUTING section 3)', () => {
  it.each(FILES)('%s', (file) => {
    expect(problems(file)).toEqual([]);
  });

  it('finds the cattle’s ears: each reaching out and back from its root', () => {
    for (const file of FILES.filter((f) => /cow|bull/.test(f))) {
      const es = ears(file);
      expect(es.length, file).toBe(2);
      for (const e of es) expect(e.length, file).toBeGreaterThan(0.05);
    }
  });
});

describe('the horns with the brow between them make no crescent or ring’s arc, from the front or from behind (CONTRIBUTING section 3)', () => {
  it.each(FILES)('%s', (file) => {
    expect(crescents(file)).toEqual([]);
  });
});
