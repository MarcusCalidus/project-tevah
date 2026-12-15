import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { onScreen, PEOPLE_TILTS } from '../../../src/art/rounds.ts';
import { glbNodes } from './ark-glb.ts';

/**
 * The smith's weapons and the smithy (CONTRIBUTING section 2: weapons appear only among a smith's wares,
 * plain and never in a shape that makes a cross). The measure: the angle on the screen between a hafted
 * piece's iron and its shaft, from every direction round (every 5 degrees) at the tilts where people show
 * (`PEOPLE_TILTS`) and from straight above; a piece shows its head across its shaft where the angle is
 * within 25 degrees of square and both show at least 30 % of their length. It is run on the hafted pieces
 * of the smith's wares' file (an iron piece at the end of a thin wooden shaft). The smith's wares lie
 * inside their benches, and the smithy's low wall carries nothing of iron.
 */

const YAWS = Array.from({ length: 72 }, (_, i) => (i * 5 * Math.PI) / 180);
const TILTS = [...PEOPLE_TILTS, Math.PI / 2];
const SQUARE_OFF = (25 * Math.PI) / 180;
const SHOWN = 0.3;

type V3 = [number, number, number];

/** The main axis of a set of points (power iteration on their spread), their middle, and their extent along it and off it. */
function mainAxis(pts: readonly V3[]): { axis: Vector3; centre: Vector3; length: number; off: number } {
  const c = new Vector3();
  for (const p of pts) c.add(new Vector3(...p));
  c.divideScalar(Math.max(1, pts.length));
  const cov = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p[0] - c.x, p[1] - c.y, p[2] - c.z];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) cov[a * 3 + b] = (cov[a * 3 + b] as number) + (d[a] as number) * (d[b] as number);
  }
  const C = (i: number): number => cov[i] as number;
  let u = new Vector3(0.31, 0.53, 0.79).normalize();
  for (let k = 0; k < 60; k++) u = new Vector3(C(0) * u.x + C(1) * u.y + C(2) * u.z, C(3) * u.x + C(4) * u.y + C(5) * u.z, C(6) * u.x + C(7) * u.y + C(8) * u.z).normalize();
  let lo = Infinity;
  let hi = -Infinity;
  let off = 0;
  for (const p of pts) {
    const d = new Vector3(...p).sub(c);
    const t = d.dot(u);
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
    off = Math.max(off, d.addScaledVector(u, -t).length());
  }
  return { axis: u, centre: c, length: hi - lo, off };
}

/** The worst view of a head and a handle (unit directions in the world): how near square on the screen (radians off square) and where. */
function worstView(head: Vector3, handle: Vector3): { off: number; yaw: number; tilt: number } {
  let worst = { off: Infinity, yaw: 0, tilt: 0 };
  for (const yaw of YAWS) {
    for (const tilt of TILTS) {
      const h = onScreen(head.x, head.y, head.z, tilt, yaw);
      const s = onScreen(handle.x, handle.y, handle.z, tilt, yaw);
      const hl = Math.hypot(h.u, h.v);
      const sl = Math.hypot(s.u, s.v);
      if (hl < SHOWN || sl < SHOWN) continue;
      const angle = Math.acos(Math.min(1, Math.abs(h.u * s.u + h.v * s.v) / (hl * sl)));
      const off = Math.PI / 2 - angle;
      if (off < worst.off) worst = { off, yaw, tilt };
    }
  }
  return worst;
}

const deg = (r: number): number => Math.round((r * 180) / Math.PI);

/** Triangles of one material split into pieces that share corners. */
function pieces(file: string, material: string): V3[][] {
  const tris: V3[][] = [];
  for (const t of glbNodes(file).values()) {
    for (let i = 0; i < t.material.length; i++) {
      if (t.material[i] !== material) continue;
      tris.push([0, 1, 2].map((k) => [t.pos[i * 9 + k * 3] as number, t.pos[i * 9 + k * 3 + 1] as number, t.pos[i * 9 + k * 3 + 2] as number]));
    }
  }
  const key = (p: V3): string => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;
  const parent = tris.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
    return i;
  };
  const seen = new Map<string, number>();
  tris.forEach((t, i) => {
    for (const p of t) {
      const k = key(p);
      const j = seen.get(k);
      if (j === undefined) seen.set(k, i);
      else parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, V3[]>();
  tris.forEach((t, i) => {
    const r = find(i);
    const g = groups.get(r) ?? [];
    g.push(...t);
    groups.set(r, g);
  });
  return [...groups.values()];
}

/** The hafted tools of a model file: each thin wooden shaft (at least 0.3 m long, at most 0.05 m off its line) with an iron piece at one of its ends. */
function hafted(file: string): { label: string; head: Vector3; handle: Vector3 }[] {
  const irons = pieces(file, 'iron').map(mainAxis);
  const out: { label: string; head: Vector3; handle: Vector3 }[] = [];
  for (const shaft of pieces(file, 'wood_hewn').map(mainAxis)) {
    if (shaft.length < 0.3 || shaft.off > 0.05) continue;
    for (const end of [-1, 1]) {
      const tip = shaft.centre.clone().addScaledVector(shaft.axis, (end * shaft.length) / 2);
      for (const iron of irons) {
        if (iron.centre.distanceTo(tip) > iron.length / 2 + 0.08) continue;
        out.push({ label: `${file}: iron at (${iron.centre.x.toFixed(2)}, ${iron.centre.y.toFixed(2)}, ${iron.centre.z.toFixed(2)})`, head: iron.axis, handle: shaft.axis });
      }
    }
  }
  return out;
}

describe('the smith’s weapons show no head across their shaft, and the smithy’s wall is bare', () => {
  it('smith_wares_weapons: no hafted piece shows its head across its shaft from any direction round', () => {
    for (const t of hafted('smith_wares_weapons')) {
      const w = worstView(t.head, t.handle);
      expect(w.off, `${t.label}: ${deg(Math.PI / 2 - w.off)} degrees between head and shaft at yaw ${deg(w.yaw)}, tilt ${deg(w.tilt)}`).toBeGreaterThanOrEqual(SQUARE_OFF);
    }
  });

  it('smithy: nothing of iron lies on the low wall at the front right (round 3: loose heads there read as dark wedges, not as tools)', () => {
    // The wall: models_buildings.py `smithy`, x 1.2 to 2.7 m, 1.0 m high, at y0 − 1.3 (glTF z 2.8 to 2.4).
    const onWall = pieces('smithy', 'iron').filter((p) => p.some(([x, y, z]) => x > 1.1 && x < 2.8 && y > 0.95 && z > 2.3 && z < 2.9));
    expect(onWall.length).toBe(0);
  });

  it('the measure finds the spears of the wares (a head along its shaft) and passes them', () => {
    const spears = hafted('smith_wares_weapons');
    expect(spears.length).toBeGreaterThanOrEqual(3);
  });
});

/**
 * The smith's wares (models_buildings.py `smith_wares_weapons`): the weapons stay plain, few and never in
 * use, with no guard (CONTRIBUTING section 2). Every piece of iron (a spearhead, a blade) lies in plan
 * inside its bench's top, never across an edge.
 */
describe('the smith’s wares lie on their benches', () => {
  const irons = pieces('smith_wares_weapons', 'iron').map((p) => ({ shape: mainAxis(p), pts: p }));
  const boards = pieces('smith_wares_weapons', 'wood_hewn')
    .map((p) => ({ shape: mainAxis(p), pts: p }))
    .filter((b) => b.shape.length > 1.5 && b.shape.off > 0.1);

  it('has its two benches and its spearheads and blades', () => {
    expect(boards.length).toBe(2);
    expect(irons.length).toBeGreaterThanOrEqual(7);
  });

  const boardOf = (iron: (typeof irons)[number]): (typeof boards)[number] =>
    boards.reduce((a, b) => (Math.abs(a.shape.centre.z - iron.shape.centre.z) + Math.abs(a.shape.centre.x - iron.shape.centre.x) <= Math.abs(b.shape.centre.z - iron.shape.centre.z) + Math.abs(b.shape.centre.x - iron.shape.centre.x) ? a : b));
  const label = (iron: (typeof irons)[number]): string => `iron at (${iron.shape.centre.x.toFixed(2)}, ${iron.shape.centre.z.toFixed(2)})`;

  it('every spearhead and blade lies inside its bench’s top in plan, over no edge', () => {
    for (const iron of irons) {
      const board = boardOf(iron);
      // glTF z across the bench, x along it.
      const z0 = Math.min(...board.pts.map((p) => p[2]));
      const z1 = Math.max(...board.pts.map((p) => p[2]));
      const x0 = Math.min(...board.pts.map((p) => p[0]));
      const x1 = Math.max(...board.pts.map((p) => p[0]));
      for (const p of iron.pts) {
        expect(p[2], label(iron)).toBeGreaterThan(z0);
        expect(p[2], label(iron)).toBeLessThan(z1);
        expect(p[0], label(iron)).toBeGreaterThan(x0);
        expect(p[0], label(iron)).toBeLessThan(x1);
      }
    }
  });
});
