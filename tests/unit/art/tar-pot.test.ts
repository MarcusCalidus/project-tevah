import { describe, expect, it } from 'vitest';
import { BOIL_OUT, siteWork } from '../../../src/art/ark.ts';
import type { GearPlace, StationPlace } from '../../../src/art/ark.ts';
import { onScreen, PEOPLE_TILTS, PEOPLE_YAWS, ROUND_CLEAR } from '../../../src/art/rounds.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import { glbNodes } from './ark-glb.ts';
import { clipLength, HEAD_POINT, MEMBER_FIGURES, nodeAt } from './figure-pose.ts';

/**
 * Step 26f: the tar pot and its boilers seen from every side (CONTRIBUTING section 3: "a round thing just
 * behind a head reads as a ring round it"; "a post rising from the middle of a rail"; "an upright post
 * standing across a level horizon line"; section 4: "in 3D a shape is seen from many angles").
 *
 * The pole: until step 26f a stirring pole leant out of the round pot (models_ark_gear.py `tar_pot`); seen
 * from the side it leant towards, or away from, it stood upright out of the pot's middle. Nobody holds
 * it, so it is left out: nothing of the file rises above the pot's lip.
 *
 * The firewood (round 3): three long sticks lay parallel under the pot and out past the hearth stones;
 * seen from behind a boiler they passed level behind the body, out on both sides of it, and from the
 * north they read as three legs under the pot, which hung over the pit on nothing. Now the pot rests on
 * a low ring of stones, and three short stubs lie pushed in through the gaps between them, pointing at
 * the middle, with embers between, all inside the hearth's horseshoe of stones, at different angles and
 * apart, none standing: read from the file, and on screen behind no boiler's body on both sides, from all
 * eight directions at the people's tilts.
 *
 * The pot and the boilers: the pot's outline read from the file's pottery; each of the eight as the
 * figure files put their head, stooped (the clip `stoop`) and upright (`stand`, a boiler straightening up
 * between stoops), at each boiler's place (art/ark.ts `boilerAt`). From all eight directions at every
 * tilt where people show every head stays `CLEAR` outside the pot's outline, and from the north (the
 * published view) `ROUND_CLEAR`. `CLEAR` is less than the project's ROUND_CLEAR (0.30 m), and that is
 * open for the lead (round 3): seen from behind a stooped boiler the pot rises on the screen round the
 * head. The stoop's hands reach 0.41 to 0.49 m before the feet, so they stop 1.5 m from the pot's middle,
 * short of the stones' outer edge (about 1.0 m); with the hands at the stones (feet 1.45 m) the pot
 * lies round a head (−0.13 m), and even a pot of 0.6 times its size keeps only 0.05 m. From all eight
 * directions 0.30 m is reached only with the feet about 2.2 m or more from the pot's middle.
 */

const map = getMap();
/** Metres per world unit. */
const W = 20;
/** The least a head keeps outside the pot's outline on the screen from all eight directions, metres (round 2: 0.05; measured 0.137 since round 3). */
const CLEAR = 0.13;

type P2 = { u: number; v: number };
type P3 = [number, number, number];
type Spot = { x: number; y: number; rotation: number };

/** Each member's head in the figure's frame (x to its left, y up, z forward), stooped and upright, read from the files over each clip; a head that stays put is counted once. */
const HEADS: { who: string; at: P3 }[] = [];
/** How far before the feet the stoop's hands reach at most, metres. */
let REACH = 0;
for (const m of MEMBER_FIGURES) {
  for (const move of ['stoop', 'stand']) {
    const len = clipLength(move);
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * len;
      const at = nodeAt(`figure_${m}`, move, t, 'head', HEAD_POINT);
      if (!HEADS.some((h) => Math.hypot(h.at[0] - at[0], h.at[1] - at[1], h.at[2] - at[2]) < 0.005)) HEADS.push({ who: `${m} (${move})`, at });
      if (move === 'stoop') for (const g of ['grip_l', 'grip_r']) REACH = Math.max(REACH, nodeAt(`figure_${m}`, move, t, g)[2]);
    }
  }
}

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

/** The convex hull of points on the screen (Andrew's monotone chain). */
function hull(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a.u - b.u || a.v - b.v);
  const cross = (o: P2, a: P2, b: P2): number => (a.u - o.u) * (b.v - o.v) - (a.v - o.v) * (b.u - o.u);
  const lower: P2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2] as P2, lower[lower.length - 1] as P2, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: P2[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2] as P2, upper[upper.length - 1] as P2, q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** How far a point lies outside a closed outline (negative inside: minus its distance to the edge). */
function outside(px: number, py: number, poly: readonly P2[]): number {
  let inside = false;
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as P2;
    const b = poly[j] as P2;
    if (a.v > py !== b.v > py && px < ((b.u - a.u) * (py - a.v)) / (b.v - a.v) + a.u) inside = !inside;
    const ex = b.u - a.u;
    const ey = b.v - a.v;
    const k = Math.max(0, Math.min(1, ((px - a.u) * ex + (py - a.v) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(px - a.u - k * ex, py - a.v - k * ey));
  }
  return inside ? -d : d;
}

/** A point of a figure's own frame (x to its left, y up, z forward) on the building ground, metres (x east, y up, z south). */
function placed(spot: Spot, p: P3): P3 {
  const c = Math.cos(spot.rotation);
  const s = Math.sin(spot.rotation);
  return [spot.x * W + p[0] * c + p[2] * s, p[1], spot.y * W - p[0] * s + p[2] * c];
}

/** The pot's outline on the screen and its mean depth, for each view, about the pot's middle (the screen is linear: a pot elsewhere is the same outline moved). */
const OUTLINES = new Map<string, { hull: P2[]; depth: number }>();
function outlineOf(tilt: number, yaw: number): { hull: P2[]; depth: number } {
  const key = `${tilt},${yaw}`;
  let o = OUTLINES.get(key);
  if (!o) {
    const pts = POT.map(([x, y, z]) => onScreen(x, y, z, tilt, yaw));
    o = { hull: hull(pts), depth: pts.reduce((a, q) => a + q.depth, 0) / pts.length };
    OUTLINES.set(key, o);
  }
  return o;
}

/** The nearest the pot's outline comes to a boiler's head on the screen, from `yaws` at the people's tilts, for every head (metres; negative: round it). */
function potBehind(pot: { x: number; y: number }, spot: Spot, yaws: readonly number[]): { least: number; yaw: number; tilt: number; who: string } {
  let best = { least: Infinity, yaw: 0, tilt: 0, who: '' };
  for (const head of HEADS) {
    const [hx, hy, hz] = placed(spot, head.at);
    for (const yaw of yaws) {
      for (const tilt of PEOPLE_TILTS) {
        // The head about the pot's middle.
        const h = onScreen(hx - pot.x * W, hy, hz - pot.y * W, tilt, yaw);
        const o = outlineOf(tilt, yaw);
        // Only a pot that lies deeper than the head.
        if (o.depth <= h.depth + 0.05) continue;
        const d = outside(h.u, h.v, o.hull);
        if (d < best.least) best = { least: d, yaw, tilt, who: head.who };
      }
    }
  }
  return best;
}

/** The most a stick lying deeper than a boiler's body reaches past both of its sides at once on the screen, over the eight directions and the tilts (metres; negative: it stops short of a side). */
function sticksBehind(pot: { x: number; y: number }, spot: Spot): { most: number; yaw: number; tilt: number } {
  let most = -Infinity;
  let at = { yaw: 0, tilt: 0 };
  for (const head of HEADS) {
    // The body: shoulders wide, from the ground to the head, from the back to the head's front.
    const body: P3[] = [];
    for (const x of [-0.22, 0.22]) for (const z of [-0.12, Math.max(0.1, head.at[2])]) for (const y of [0, head.at[1]]) body.push(placed(spot, [x, y, z]));
    for (const yaw of PEOPLE_YAWS) {
      for (const tilt of PEOPLE_TILTS) {
        const b = body.map((q) => onScreen(q[0], q[1], q[2], tilt, yaw));
        const u0 = Math.min(...b.map((q) => q.u));
        const u1 = Math.max(...b.map((q) => q.u));
        const v0 = Math.min(...b.map((q) => q.v));
        const v1 = Math.max(...b.map((q) => q.v));
        const deep = Math.min(...b.map((q) => q.depth));
        for (const stick of FIREWOOD) {
          const s = stick.map(([x, y, z]) => onScreen(pot.x * W + x, y, pot.y * W + z, tilt, yaw)).filter((q) => q.v >= v0 && q.v <= v1 && q.depth > deep);
          if (s.length === 0) continue;
          const both = Math.min(u0 - Math.min(...s.map((q) => q.u)), Math.max(...s.map((q) => q.u)) - u1);
          if (both > most) {
            most = both;
            at = { yaw, tilt };
          }
        }
      }
    }
  }
  return { most, ...at };
}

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

const deg = (r: number): number => Math.round((r * 180) / Math.PI);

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
  it('ark_tar_pot: no stirring pole, nothing above the pot’s lip', () => {
    let top = -Infinity;
    for (const t of glbNodes('ark_tar_pot').values()) for (let i = 1; i < t.pos.length; i += 3) top = Math.max(top, t.pos[i] as number);
    expect(top).toBeLessThanOrEqual(0.9);
  });

  it('the pot has its outline from the file: 0.9 m across at its widest, its lip 0.86 m up', () => {
    expect(POT.length).toBeGreaterThan(100);
    const r = Math.max(...POT.map(([x, , z]) => Math.hypot(x, z)));
    expect(r).toBeGreaterThan(0.43);
    expect(r).toBeLessThan(0.48);
    expect(Math.max(...POT.map(([, y]) => y))).toBeCloseTo(0.86, 1);
  });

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

  it('from all eight directions no pot lies round a boiler’s head, stooped or upright (from the north not near it), and no stick passes behind a boiler on both sides', () => {
    const all = potsAndBoilers();
    expect(all.length).toBeGreaterThan(0);
    let north = Infinity;
    let turned = { least: Infinity, yaw: 0, tilt: 0, who: '' };
    let sticks = -Infinity;
    const measured = new Set<string>();
    for (const { pot, spots, label } of all) {
      expect(spots.length, label).toBe(2);
      // One on each side, not opposite: one north of the line, one south.
      expect(Math.sign((spots[0] as Spot).y - pot.y)).toBe(-Math.sign((spots[1] as Spot).y - pot.y));
      // The same pot with its boilers in the same places is measured once.
      const key = [pot.x, pot.y, ...spots.flatMap((p) => [p.x, p.y])].map((v) => v.toFixed(5)).join(',');
      if (measured.has(key)) continue;
      measured.add(key);
      for (const spot of spots) {
        // Facing the pot.
        const toPot = Math.atan2(pot.x - spot.x, pot.y - spot.y);
        expect(Math.abs(Math.atan2(Math.sin(toPot - spot.rotation), Math.cos(toPot - spot.rotation)))).toBeLessThan(1e-9);
        const n = potBehind(pot, spot, [0]);
        north = Math.min(north, n.least);
        expect(n.least, `${label}: a boiler at ${spot.x.toFixed(3)},${spot.y.toFixed(3)} (${n.who}), looking north, tilt ${deg(n.tilt)}`).toBeGreaterThanOrEqual(ROUND_CLEAR);
        const t = potBehind(pot, spot, PEOPLE_YAWS);
        if (t.least < turned.least) turned = t;
        expect(t.least, `${label}: a boiler at ${spot.x.toFixed(3)},${spot.y.toFixed(3)} (${t.who}), yaw ${deg(t.yaw)}, tilt ${deg(t.tilt)}`).toBeGreaterThanOrEqual(CLEAR);
        const st = sticksBehind(pot, spot);
        sticks = Math.max(sticks, st.most);
        expect(st.most, `${label}: a stick behind a boiler at ${spot.x.toFixed(3)},${spot.y.toFixed(3)} on both sides, yaw ${deg(st.yaw)}, tilt ${deg(st.tilt)}`).toBeLessThanOrEqual(0);
      }
    }
    console.log(
      `the pot beside a boiler's head: no nearer than ${north.toFixed(3)} m looking north, ${turned.least.toFixed(3)} m from all eight (${turned.who}, yaw ${deg(turned.yaw)}, tilt ${deg(turned.tilt)}); sticks past both sides of a body at most ${sticks.toFixed(3)} m; the stoop's hands reach ${REACH.toFixed(2)} m before the feet, ${(BOIL_OUT - REACH).toFixed(2)} m from the pot's middle`,
    );
  });
});
