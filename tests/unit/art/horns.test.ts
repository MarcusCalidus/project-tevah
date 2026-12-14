/**
 * The horns of the herd make no bar across the head or the neck from any side (CONTRIBUTING section 3,
 * "a vertical line over a horizontal band"; step 26e: the camera turns). Until then the horns of the
 * cattle stood straight out to each side, a level bar across the body seen head-on, and a horned
 * animal was kept turned to the side of the published camera's view (herds.ts `HORNS_ASIDE`). Now
 * they rise from the poll and sweep up and back, each its own way, and the animals face any way.
 *
 * The test reads the built files (full and low detail): the horn faces (material `horn`), split by the
 * side of the head they grow from, each as a line from its root (its foremost ring) to its tip (its
 * point furthest from the root). From sixteen directions round the animal, at the people's tilts, low
 * and from above, each horn's line is projected on the screen, and:
 * - a bar: both horns run within 30 degrees of square to the body's upright line (the screen's
 *   vertical) or to its length (the animal's long axis on the screen, where that shows), out to
 *   opposite sides of it;
 * - a mirror: the two run out to opposite sides of the upright line at the same angle to it (within 8
 *   degrees) and the same length on the screen (within 12 %), a figure mirrored about an upright line.
 */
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
  const [a, b] = hs as [(typeof hs)[number], (typeof hs)[number]];
  for (const around of AROUND) {
    for (const tilt of TILTS) {
      const v = view(around, tilt);
      const on = (p: V3): [number, number] => [dot(p, v.right), dot(p, v.up)];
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
        // Angle of each horn to the reference line (0 along it, 90 square to it), and its side.
        const angle = (d: [number, number], l: number): number => deg(Math.acos(Math.min(1, Math.abs(d[0] * ax[0] + d[1] * ax[1]) / l)));
        const sa = Math.sign(da[0] * across[0] + da[1] * across[1]);
        const sb = Math.sign(db[0] * across[0] + db[1] * across[1]);
        const name = `${file} from ${Math.round(deg(around))}° at ${Math.round(deg(tilt))}°`;
        if (sa !== sb && angle(da, la) > 60 && angle(db, lb) > 60) out.push(`${name}: the horns make a bar across the ${ref.name} line (${angle(da, la).toFixed(0)}°, ${angle(db, lb).toFixed(0)}°)`);
        if (ref.name === 'upright' && sa !== sb && Math.abs(angle(da, la) - angle(db, lb)) < 8 && Math.abs(la - lb) / Math.max(la, lb) < 0.12) out.push(`${name}: the horns are mirrored about the upright line`);
      }
    }
  }
  return out;
}

describe('the herd’s horns make no bar across the head or neck, from any side (CONTRIBUTING section 3)', () => {
  it.each(FILES)('%s', (file) => {
    expect(problems(file)).toEqual([]);
  });
});
