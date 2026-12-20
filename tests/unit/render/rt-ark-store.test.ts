import { describe, expect, it } from 'vitest';
import type { GroundView } from '../../../src/art/ground-view.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import type { RtView } from '../../../src/sim/index.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import { WALLED } from '../../../src/render/rt-paths.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { arkStore, rampLift } from '../../../src/render/rt-spots.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';

/**
 * Step 25b, round 4 (CONTRIBUTING section 4, "a movement says something, and what it says must be
 * true"): a member storing at the ark (`doing: 'store'` at the ark's hex, as the step that makes the
 * storekeeper lay food into the stores there will give it) walks to and fro with the sack, as at home's
 * store, never on the spot: between the ground outside the entrance, past its ramp's foot, and the
 * entrance up the ramp (the ramp lifts the figure); before an entrance stands at the ground, beside the
 * hull where it is planned, never on the hull's outline. Every point of the line is open land (the
 * ramp itself is the way in), no point is inside the hull, and two storers keep their own lanes.
 *
 * The game does not send anyone to store at the ark yet: the views here are the careful player's on
 * seed 1, with one or two members given that doing, and the ark's stages and entrance as each case asks.
 */

const map = getMap();
const M = 1 / 20;

/** A view and its ground on seed 1 once the hull's frame has begun (the design set, nothing of the entrance built). */
const played = ((): { view: RtView; ground: GroundView } => {
  const sync = new RtSync(map);
  let out: { view: RtView; ground: GroundView } | null = null;
  const session = tickRunDriver(policyOf('reference'), () => ({
    tick: (_b, after) => {
      if (out) return;
      const view = rtEngine.view(after);
      sync.next(view);
      const ground = sync.ground;
      if (ground && ground.stages.some((st) => st.stage === 'frame' && st.built > 0)) out = { view, ground };
    },
  })).open(1, 12);
  for (let i = 0; i < 12 && !out; i++) if (session.advance().status !== 'playing') break;
  if (!out) throw new Error('the frame never began');
  return out;
})();

/** The ground with the frame and the entrance built (or not), at the entrance's place given. */
function groundWith(door: 'side' | 'end' | 'top', built: boolean): GroundView {
  const g = played.ground;
  return {
    ...g,
    design: { ...g.design, door_position: door },
    stages: g.stages.map((st) => (built && (st.stage === 'frame' || st.stage === 'door') ? { ...st, built: st.amount ?? 0, finished: true } : st)),
  };
}

function storersAt(ground: GroundView, who: readonly string[]): { poses: RtPoses; view: RtView } {
  fieldsFor(map, ground);
  showPlots(map, (h) => shownHex(map, ground, h));
  const poses = new RtPoses(map);
  poses.setGround(ground);
  const view: RtView = { ...played.view, members: played.view.members.map((m) => (who.includes(m.id) ? { ...m, doing: 'store', place: map.ark, heading: null, load: { cargo: 'food', amount: 1 } } : m)) } as RtView;
  return { poses, view };
}

describe('storing at the ark (rt-spots.ts `arkStore`, rt-poses.ts)', () => {
  const cases: { name: string; door: 'side' | 'end' | 'top'; built: boolean; ramp: boolean }[] = [
    { name: 'the entrance in the side, not yet built', door: 'side', built: false, ramp: false },
    { name: 'the entrance in the side, built', door: 'side', built: true, ramp: true },
    { name: 'the entrance in the end, built', door: 'end', built: true, ramp: true },
    { name: 'the entrance in the roof, built', door: 'top', built: true, ramp: false },
  ];
  for (const c of cases) {
    it(`${c.name}: two storers walk to and fro with the sack, on open land, never in the hull, each in a lane of their own`, () => {
      const ground = groundWith(c.door, c.built);
      const { poses, view } = storersAt(ground, ['shem', 'ham_wife']);
      const store = arkStore(map, ground);
      expect(store?.ramp).toBe(c.ramp);
      const hull = poses.siteWork?.hull;
      expect(hull).toBeTruthy();
      if (!hull || !store) return;
      const targets = poses.targets(view).filter((t) => t.key === 'shem' || t.key === 'ham_wife');
      expect(targets.length).toBe(2);
      for (const t of targets) {
        expect(t.onWay).toBe(false);
        expect(t.move).toBe('carry');
        expect(t.route?.length).toBe(2);
        const [a, b] = t.route as [{ x: number; y: number }, { x: number; y: number }];
        // Starts at the turn outside.
        expect(Math.hypot(t.x - a.x, t.y - a.y)).toBeLessThan(1e-9);
        for (let i = 0; i <= 40; i++) {
          const x = a.x + ((b.x - a.x) * i) / 40;
          const y = a.y + ((b.y - a.y) * i) / 40;
          // Never inside the hull's outline (the walls as they stand, and where they will stand).
          expect(x > hull.x0 && x < hull.x1 && y > hull.y0 && y < hull.y1, `${t.key} at ${x.toFixed(3)},${y.toFixed(3)} inside the hull`).toBe(false);
          // Open land, or the ramp itself.
          if (rampLift(store, x, y) === 0) expect(poses.cost(x, y), `${t.key} at ${x.toFixed(3)},${y.toFixed(3)}`).toBeLessThan(WALLED);
        }
        if (c.ramp) {
          // The outer turn on the ground past the ramp's foot, the inner one up the ramp at the entrance.
          expect(poses.lift(a.x, a.y)).toBe(0);
          expect(poses.lift(b.x, b.y) / M).toBeGreaterThan(0.6);
          const wall = (b.x - store.x) * store.ox + (b.y - store.y) * store.oy;
          expect(wall / M).toBeCloseTo(0.7, 3);
        } else {
          // Beside the hull, off its wall on the entrance's side, never up against it.
          expect(poses.lift(a.x, a.y) + poses.lift(b.x, b.y)).toBe(0);
          const wall = (b.x - store.x) * store.ox + (b.y - store.y) * store.oy;
          expect(wall / M).toBeGreaterThan(3);
        }
      }
      // Each in a lane of their own.
      const [p, q] = targets as [(typeof targets)[number], (typeof targets)[number]];
      const pa = p.route?.[1] as { x: number; y: number };
      const qa = q.route?.[1] as { x: number; y: number };
      expect(Math.hypot(pa.x - qa.x, pa.y - qa.y) / M).toBeGreaterThan(0.8);
    });
  }

  // Step 29b (owed from 25b): with four or more storers, two shared the first lane. Now eight storers walk eight ways apart.
  for (const c of cases) {
    it(`${c.name}: all eight storing, each walks a way of their own, at least 0.8 m from every other's`, () => {
      const ground = groundWith(c.door, c.built);
      const all = played.view.members.map((m) => m.id);
      const { poses, view } = storersAt(ground, all);
      const targets = poses.targets(view).filter((t) => t.move === 'carry');
      expect(targets.length).toBe(8);
      const seg = (r: readonly { x: number; y: number }[]): [{ x: number; y: number }, { x: number; y: number }] => [r[0] as { x: number; y: number }, r[1] as { x: number; y: number }];
      let least = Infinity;
      for (let i = 0; i < targets.length; i++) {
        for (let j = i + 1; j < targets.length; j++) {
          const [a, b] = seg(targets[i]?.route ?? []);
          const [p, q] = seg(targets[j]?.route ?? []);
          let d = Infinity;
          for (let k = 0; k <= 40; k++) {
            const u = { x: a.x + ((b.x - a.x) * k) / 40, y: a.y + ((b.y - a.y) * k) / 40 };
            for (let l = 0; l <= 40; l++) d = Math.min(d, Math.hypot(u.x - (p.x + ((q.x - p.x) * l) / 40), u.y - (p.y + ((q.y - p.y) * l) / 40)));
          }
          least = Math.min(least, d / M);
        }
      }
      expect(least).toBeGreaterThan(0.8);
      // With a ramp, the five nearest the entrance turn on it, and nobody walks off its sides at the entrance.
      if (c.ramp) {
        const store = arkStore(map, ground);
        const onRamp = targets.filter((t) => poses.lift((t.route?.[1] as { x: number }).x, (t.route?.[1] as { y: number }).y) > 0);
        expect(onRamp.length, `${store ? 'ramp' : ''}`).toBe(5);
      }
    });
  }

  it('a member who is not storing is never lifted off the ground away from a ramp', () => {
    const ground = groundWith('side', false);
    const { poses } = storersAt(ground, []);
    const site = poses.siteWork;
    expect(site?.hull).toBeTruthy();
    if (!site?.hull) return;
    for (let x = site.hull.x0 - 0.5; x < site.hull.x1 + 0.5; x += 0.05) for (let y = site.hull.y0 - 0.5; y < site.hull.y1 + 0.5; y += 0.05) expect(poses.lift(x, y)).toBe(0);
  });
});
