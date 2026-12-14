import { describe, expect, it } from 'vitest';
import { POT_ASIDE, siteWork } from '../../../src/art/ark.ts';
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
 * The pot: a round clay pot (its outline read from the file's pottery), and its two boilers at each pot
 * (art/ark.ts `boilerAt`), stooped: the head of each of the eight as the figure files' stoop puts it
 * (`HEADS`). Until round 2 of step 26f the pot was 1 m across and both boilers stood 0.2 m south of the
 * line through its middle, facing along it; from yaw 90 and 270 the pot lay round the stooped head of
 * the boiler with its back to the camera (−0.072 m for a head 0.93 m up, −0.158 m for the shortest of
 * the eight). Now the pot is a tenth narrower and the boilers stand `POT_ASIDE` to either side of that
 * line, facing the pot: from all eight directions, at every tilt where people show, every head stays
 * `CLEAR` outside the pot's outline, and from the north (the published view) `ROUND_CLEAR`.
 */

const map = getMap();
/** Metres per world unit. */
const W = 20;
/** Each member's stooped head (tools/blender/figures_moves.py `stoop`): metres before the feet, up, and to the figure's right. */
const HEADS: readonly { readonly who: string; readonly front: number; readonly up: number; readonly right: number }[] = [
  { who: 'noah', front: 0.47, up: 0.98, right: 0.06 },
  { who: 'noah_wife', front: 0.42, up: 0.89, right: 0.06 },
  { who: 'shem', front: 0.47, up: 0.99, right: 0.06 },
  { who: 'shem_wife', front: 0.42, up: 0.89, right: 0.06 },
  { who: 'ham', front: 0.46, up: 0.97, right: 0.06 },
  { who: 'ham_wife', front: 0.41, up: 0.87, right: 0.06 },
  { who: 'japheth', front: 0.47, up: 1.0, right: 0.06 },
  { who: 'japheth_wife', front: 0.43, up: 0.91, right: 0.06 },
];
/** The least a head keeps outside the pot's outline on the screen from any of the eight directions, metres. */
const CLEAR = 0.05;

/** The pot's points (glTF metres: x east, y up, z south), from the file's pottery. */
function potPoints(): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const t of glbNodes('ark_tar_pot').values()) {
    for (let i = 0; i < t.material.length; i++) {
      if (t.material[i] !== 'pottery') continue;
      for (let k = 0; k < 3; k++) out.push([t.pos[i * 9 + k * 3] as number, t.pos[i * 9 + k * 3 + 1] as number, t.pos[i * 9 + k * 3 + 2] as number]);
    }
  }
  return out;
}
const POT = potPoints();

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

/** The nearest the pot's outline comes to a boiler's head on the screen, from `yaws` at the people's tilts, for every member's head (metres; negative: round it). */
function potBehind(pot: { x: number; y: number }, spot: { x: number; y: number; rotation: number }, yaws: readonly number[]): { least: number; yaw: number; tilt: number; who: string } {
  // Metres: x east, y up, z south; the building ground is level, so heights are from its ground. A
  // figure turned by `rotation` faces (sin, cos) and has its right at (−cos, sin).
  const fx = Math.sin(spot.rotation);
  const fz = Math.cos(spot.rotation);
  let best = { least: Infinity, yaw: 0, tilt: 0, who: '' };
  for (const head of HEADS) {
    const hx = spot.x * W + fx * head.front - fz * head.right;
    const hz = spot.y * W + fz * head.front + fx * head.right;
    for (const yaw of yaws) {
      for (const tilt of PEOPLE_TILTS) {
        const h = onScreen(hx, head.up, hz, tilt, yaw);
        const pts: P2[] = [];
        let depth = 0;
        for (const [x, y, z] of POT) {
          const s = onScreen(pot.x * W + x, y, pot.y * W + z, tilt, yaw);
          pts.push(s);
          depth += s.depth;
        }
        // Only a pot that lies deeper than the head.
        if (depth / pts.length <= h.depth + 0.05) continue;
        const d = outside(h.u, h.v, hull(pts));
        if (d < best.least) best = { least: d, yaw, tilt, who: head.who };
      }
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
      const spots = s.spots.filter((p) => p.doing === 'boil_tar' && Math.abs(Math.abs(p.y - pot.y) - POT_ASIDE / W) < 1e-9 && Math.abs(Math.abs(p.x - pot.x) - (pot.halfX + 0.7 / W)) < 1e-9);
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

  it('the pot has its outline from the file: 0.9 m across at its widest, its lip 0.86 m up', () => {
    expect(POT.length).toBeGreaterThan(100);
    const r = Math.max(...POT.map(([x, , z]) => Math.hypot(x, z)));
    expect(r).toBeGreaterThan(0.43);
    expect(r).toBeLessThan(0.48);
    expect(Math.max(...POT.map(([, y]) => y))).toBeCloseTo(0.86, 1);
  });

  it('from all eight directions no pot lies round a boiler’s head (and from the north not near it), the boilers facing the pot from either side of its line', () => {
    const all = potsAndBoilers();
    expect(all.length).toBeGreaterThan(0);
    let north = Infinity;
    let turned = { least: Infinity, yaw: 0, tilt: 0, who: '' };
    for (const { pot, spots, label } of all) {
      expect(spots.length, label).toBe(2);
      // One on each side, not opposite: one north of the line, one south.
      expect(Math.sign((spots[0] as { y: number }).y - pot.y)).toBe(-Math.sign((spots[1] as { y: number }).y - pot.y));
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
      }
    }
    console.log(`the pot beside a boiler's head: no nearer than ${north.toFixed(3)} m looking north, ${turned.least.toFixed(3)} m from all eight (${turned.who}, yaw ${deg(turned.yaw)}, tilt ${deg(turned.tilt)})`);
  });
});
