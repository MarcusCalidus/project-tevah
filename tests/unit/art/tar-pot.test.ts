import { describe, expect, it } from 'vitest';
import { siteWork } from '../../../src/art/ark.ts';
import type { GearPlace, StationPlace } from '../../../src/art/ark.ts';
import { onScreen, PEOPLE_TILTS, PEOPLE_YAWS, ROUND_CLEAR } from '../../../src/art/rounds.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import { glbNodes } from './ark-glb.ts';

/**
 * Step 26f: the tar pot and its boilers seen from every side (CONTRIBUTING section 3: "a round thing just
 * behind a head reads as a ring round it"; "a post rising from the middle of a rail"; section 4: "in 3D a
 * shape is seen from many angles").
 *
 * The pole: until step 26f a stirring pole leant out of the round pot (models_ark_gear.py `tar_pot`); seen
 * from the side it leant towards, or away from, it stood upright out of the pot's middle, a post out of
 * a ring. Nobody holds it (the boilers' movement is the stoop, a hand to the fire), so it is left out:
 * nothing of the file rises above the pot's lip.
 *
 * The pot: a round clay pot 1 m across, its lip 0.86 m up (models_props.py `tar_pot_pit`), and its two
 * boilers at each pot (art/ark.ts `layOutSite`: 0.7 m past the hearth's half width on either side,
 * facing it, stooped: the head about 0.45 m before the feet and 0.93 m up, measured on the figure files'
 * stoop). Seen from the north (the published view) the pot stands beside each head, clear by more than
 * `ROUND_CLEAR`. Seen from behind a boiler (yaw 90 for the one on the west, 270 for the one on the east)
 * the pot stands over the head, its outline touching it at the flattest tilt (−0.072 m at yaw 90, tilt
 * 26), and no place within reach of the fire clears it: a stooped head is lower than the pot's lip, and
 * anything behind it rises on the screen with its distance, so the pot's outline lies round or just over
 * the head at some tilt from 26 to 50 degrees unless the boiler stands 2.85 m or more from the pot's
 * middle (feet), 2 m from the hearth's stones. That is a matter of the pot's shape, which is the lead's
 * to decide (step 26f's report); until then the turned views are held at no worse than they are
 * (`TURNED_LEAST`).
 */

const map = getMap();
/** Metres per world unit. */
const W = 20;
const HEAD = { front: 0.45, up: 0.93 };
/** The pot's outline (models_props.py `tar_pot_pit`'s lathe: radius at height), metres. */
const POT: readonly (readonly [number, number])[] = [
  [0.22, 0.2],
  [0.42, 0.32],
  [0.5, 0.5],
  [0.48, 0.66],
  [0.4, 0.78],
  [0.45, 0.85],
];
/** The least clearance the turned views have today (metres; negative: the head lies inside the pot's outline). */
const TURNED_LEAST = -0.08;

type P2 = { u: number; v: number };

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

/** The nearest the pot's outline comes to a boiler's head on the screen, from `yaws` at the people's tilts (metres; negative: round it). */
function potBehind(pot: { x: number; y: number }, spot: { x: number; y: number; rotation: number }, yaws: readonly number[]): { least: number; yaw: number; tilt: number } {
  // Metres: x east, y up, z south; the building ground is level, so heights are from its ground.
  const hx = spot.x * W + Math.sin(spot.rotation) * HEAD.front;
  const hz = spot.y * W + Math.cos(spot.rotation) * HEAD.front;
  let best = { least: Infinity, yaw: 0, tilt: 0 };
  for (const yaw of yaws) {
    for (const tilt of PEOPLE_TILTS) {
      const h = onScreen(hx, HEAD.up, hz, tilt, yaw);
      const pts: P2[] = [];
      let depth = 0;
      for (const [r, up] of POT) {
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * 2 * Math.PI;
          const s = onScreen(pot.x * W + Math.cos(a) * r, up, pot.y * W + Math.sin(a) * r, tilt, yaw);
          pts.push(s);
          depth += s.depth;
        }
      }
      // Only a pot that lies deeper than the head.
      if (depth / pts.length <= h.depth + 0.05) continue;
      const d = outside(h.u, h.v, hull(pts));
      if (d < best.least) best = { least: d, yaw, tilt };
    }
  }
  return best;
}

const deg = (r: number): number => Math.round((r * 180) / Math.PI);

/** Every pot the building ground shows or keeps a room for, with its two boilers' places, over the fixtures. */
function potsAndBoilers(): { pot: GearPlace | StationPlace; spots: { x: number; y: number; rotation: number }[]; label: string }[] {
  const out: { pot: GearPlace | StationPlace; spots: { x: number; y: number; rotation: number }[]; label: string }[] = [];
  for (const fixture of FIXTURES) {
    const s = siteWork(map, playerView(fixtureState(fixture)));
    const pots: (GearPlace | StationPlace)[] = [...s.gear.filter((g) => g.kind === 'tarPot'), ...s.stations.filter((q) => q.kind === 'tarPot')];
    for (const pot of pots) {
      const spots = s.spots.filter((p) => p.doing === 'boil_tar' && Math.abs(p.y - pot.y - 0.2 / W) < 1e-9 && Math.abs(Math.abs(p.x - pot.x) - (pot.halfX + 0.7 / W)) < 1e-9);
      out.push({ pot, spots, label: `${fixture}: pot at ${pot.x.toFixed(3)},${pot.y.toFixed(3)}` });
    }
  }
  return out;
}

describe('the tar pot and its boilers (models_ark_gear.py `tar_pot`, art/ark.ts)', () => {
  it('ark_tar_pot: no stirring pole, nothing above the pot’s lip', () => {
    let top = -Infinity;
    for (const t of glbNodes('ark_tar_pot').values()) for (let i = 1; i < t.pos.length; i += 3) top = Math.max(top, t.pos[i] as number);
    expect(top).toBeLessThanOrEqual(0.9);
  });

  it('seen from the north (the published view) no pot lies behind a boiler’s head; from the turned views no worse than today', () => {
    const all = potsAndBoilers();
    expect(all.length).toBeGreaterThan(0);
    let north = Infinity;
    let turned = Infinity;
    let at = { yaw: 0, tilt: 0 };
    for (const { pot, spots, label } of all) {
      expect(spots.length, label).toBe(2);
      for (const spot of spots) {
        const n = potBehind(pot, spot, [0]);
        north = Math.min(north, n.least);
        expect(n.least, `${label}: a boiler at ${spot.x.toFixed(3)},${spot.y.toFixed(3)}, looking north, tilt ${deg(n.tilt)}`).toBeGreaterThanOrEqual(ROUND_CLEAR);
        const t = potBehind(pot, spot, PEOPLE_YAWS);
        if (t.least < turned) at = { yaw: t.yaw, tilt: t.tilt };
        turned = Math.min(turned, t.least);
        expect(t.least, `${label}: a boiler at ${spot.x.toFixed(3)},${spot.y.toFixed(3)}, yaw ${deg(t.yaw)}, tilt ${deg(t.tilt)}`).toBeGreaterThanOrEqual(TURNED_LEAST);
      }
    }
    console.log(`the pot behind a boiler's head: no nearer than ${north.toFixed(3)} m looking north, ${turned.toFixed(3)} m turned (yaw ${deg(at.yaw)}, tilt ${deg(at.tilt)})`);
  });
});
