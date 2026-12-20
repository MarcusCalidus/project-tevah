import { describe, expect, it } from 'vitest';
import { BOIL_OUT, siteWork } from '../../../src/art/ark.ts';
import type { GearPlace, StationPlace } from '../../../src/art/ark.ts';
import { FIXTURES, getMap, playerView } from '../../../src/sim/index.ts';
import { glbNodes } from './ark-glb.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/**
 * Step 26f: the tar pot and its boilers. The pot rests on a low ring of stones, and three short stubs of
 * firewood lie pushed in through the gaps between them, pointing at the middle, with embers between, all
 * inside the hearth's horseshoe of stones, at different angles and apart, none standing (read from the
 * file). Every pot the building ground shows or keeps a room for has its two boilers, one on each side of
 * the line through its middle, each turned to it (art/ark.ts `boilerAt`).
 */

const map = getMap();
/** Metres per world unit. */
const W = 20;

type P3 = [number, number, number];
type Spot = { x: number; y: number; rotation: number };

/** The pieces of the given materials in the pot's file (glTF metres: x east, y up, z south), each the points of the triangles that share corners. */
function pieces(file: string, mats: readonly string[]): P3[][] {
  const tris: P3[][] = [];
  for (const t of glbNodes(file).values()) {
    for (let i = 0; i < t.material.length; i++) {
      if (!mats.includes(t.material[i] as string)) continue;
      tris.push([0, 1, 2].map((k): P3 => [t.pos[i * 9 + k * 3] as number, t.pos[i * 9 + k * 3 + 1] as number, t.pos[i * 9 + k * 3 + 2] as number]));
    }
  }
  const key = (p: P3): string => p.map((v) => v.toFixed(4)).join(',');
  const parent = tris.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i] as number)));
  const owner = new Map<string, number>();
  tris.forEach((tri, i) => {
    for (const p of tri) {
      const o = owner.get(key(p));
      if (o === undefined) owner.set(key(p), i);
      else parent[find(i)] = find(o);
    }
  });
  const groups = new Map<number, P3[]>();
  tris.forEach((tri, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), ...tri]));
  return [...groups.values()];
}

const POT = pieces('ark_tar_pot', ['pottery']).flat();
const FIREWOOD = pieces('ark_tar_pot', ['bark_conifer', 'wood_end']);
const ROCKS = pieces('ark_tar_pot', ['rock']);
/** Whether a stone lies under the pot (the low ring it rests on) rather than in the hearth's horseshoe round it. */
const underPot = (stone: readonly P3[]): boolean => stone.reduce((a, [x, , z]) => a + Math.hypot(x, z), 0) / stone.length < 0.6;
/** The hearth's horseshoe of stones round the fire. */
const STONES = ROCKS.filter((r) => !underPot(r)).flat();

/** The shortest distance in plan between two sticks' axes (sampled along the first), metres. */
function apart(p: { a: P3; b: P3 }, q: { a: P3; b: P3 }): number {
  let best = Infinity;
  const ex = q.b[0] - q.a[0];
  const ez = q.b[2] - q.a[2];
  for (let i = 0; i <= 20; i++) {
    const x = p.a[0] + ((p.b[0] - p.a[0]) * i) / 20;
    const z = p.a[2] + ((p.b[2] - p.a[2]) * i) / 20;
    const k = Math.max(0, Math.min(1, ((x - q.a[0]) * ex + (z - q.a[2]) * ez) / (ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(x - q.a[0] - k * ex, z - q.a[2] - k * ez));
  }
  return best;
}

/** Every pot the building ground shows or keeps a room for, with its two boilers' places, over the fixtures. */
function potsAndBoilers(): { pot: GearPlace | StationPlace; spots: Spot[]; label: string }[] {
  const out: { pot: GearPlace | StationPlace; spots: Spot[]; label: string }[] = [];
  for (const fixture of FIXTURES) {
    const s = siteWork(map, playerView(fixtureState(fixture)));
    const pots: (GearPlace | StationPlace)[] = [...s.gear.filter((g) => g.kind === 'tarPot'), ...s.stations.filter((q) => q.kind === 'tarPot')];
    for (const pot of pots) {
      const spots = s.spots.filter((p) => p.doing === 'boil_tar' && Math.abs(Math.hypot(p.x - pot.x, p.y - pot.y) * W - BOIL_OUT) < 1e-6);
      out.push({ pot, spots, label: `${fixture}: pot at ${pot.x.toFixed(3)},${pot.y.toFixed(3)}` });
    }
  }
  return out;
}

describe('the tar pot, its fire and its boilers (models_ark_gear.py `tar_pot`, models_props.py `tar_pot_pit`, art/ark.ts)', () => {
  it('the pot rests on the stones under it', () => {
    const under = ROCKS.filter(underPot);
    expect(under.length).toBeGreaterThanOrEqual(3);
    const bottom = Math.min(...POT.map(([, y]) => y));
    // Each stone under the pot reaches up to its belly.
    for (const stone of under) expect(Math.max(...stone.map(([, y]) => y))).toBeGreaterThan(bottom + 0.05);
  });

  it('the firewood lies inside the ring of stones: short, low, at different angles and apart', () => {
    expect(FIREWOOD.length).toBeGreaterThanOrEqual(2);
    const ring = Math.min(...STONES.map(([x, , z]) => Math.hypot(x, z)));
    const axes: { a: P3; b: P3 }[] = [];
    for (const stick of FIREWOOD) {
      const far = Math.max(...stick.map(([x, , z]) => Math.hypot(x, z)));
      expect(far, `a stick reaches ${far.toFixed(2)} m out; the stones begin at ${ring.toFixed(2)} m`).toBeLessThan(ring);
      expect(Math.max(...stick.map(([, y]) => y)), 'a stick stands up').toBeLessThan(0.15);
      // Its axis in plan: the main direction of its points (from their spread), its ends the points' extent along it.
      const mx = stick.reduce((t, p) => t + p[0], 0) / stick.length;
      const mz = stick.reduce((t, p) => t + p[2], 0) / stick.length;
      let sxx = 0;
      let sxz = 0;
      let szz = 0;
      for (const [x, , z] of stick) {
        sxx += (x - mx) ** 2;
        sxz += (x - mx) * (z - mz);
        szz += (z - mz) ** 2;
      }
      const dir = 0.5 * Math.atan2(2 * sxz, sxx - szz);
      const along = stick.map(([x, , z]) => (x - mx) * Math.cos(dir) + (z - mz) * Math.sin(dir));
      const lo = Math.min(...along);
      const hi = Math.max(...along);
      const a: P3 = [mx + lo * Math.cos(dir), 0, mz + lo * Math.sin(dir)];
      const b: P3 = [mx + hi * Math.cos(dir), 0, mz + hi * Math.sin(dir)];
      expect(hi - lo, 'a stick is longer than the ring is wide').toBeLessThan(ring);
      axes.push({ a, b });
    }
    // No rack (no two near parallel) and none touching another.
    for (let i = 0; i < axes.length; i++) {
      for (let j = i + 1; j < axes.length; j++) {
        const p = axes[i] as { a: P3; b: P3 };
        const q = axes[j] as { a: P3; b: P3 };
        const ang = Math.abs(Math.atan2(p.b[2] - p.a[2], p.b[0] - p.a[0]) - Math.atan2(q.b[2] - q.a[2], q.b[0] - q.a[0])) % Math.PI;
        expect(Math.min(ang, Math.PI - ang), 'two sticks lie near parallel').toBeGreaterThan((20 * Math.PI) / 180);
        expect(apart(p, q), 'two sticks touch').toBeGreaterThan(0.05);
      }
    }
  });

  it('every pot has its two boilers, one on each side of the line through its middle, each turned to it', () => {
    const all = potsAndBoilers();
    expect(all.length).toBeGreaterThan(0);
    for (const { pot, spots, label } of all) {
      expect(spots.length, label).toBe(2);
      // One on each side, not opposite: one north of the line, one south.
      expect(Math.sign((spots[0] as Spot).y - pot.y)).toBe(-Math.sign((spots[1] as Spot).y - pot.y));
      for (const spot of spots) {
        // Facing the pot.
        const toPot = Math.atan2(pot.x - spot.x, pot.y - spot.y);
        expect(Math.abs(Math.atan2(Math.sin(toPot - spot.rotation), Math.cos(toPot - spot.rotation)))).toBeLessThan(1e-9);
      }
    }
  });
});
