import { describe, expect, it } from 'vitest';
import { showPlots } from '../../../src/art/plots.ts';
import { getMap, rt, rtEngine } from '../../../src/sim/index.ts';
import { sceneOfMm } from '../../../src/render/coords.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import { ROOM_STEP, SIDE_SLOPE, sideAt } from '../../../src/render/rt-motion.ts';
import { pointAt, WALLED } from '../../../src/render/rt-paths.ts';
import { RtPoses, standingHull } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import type { WayLine } from '../../../src/render/rt-motion.ts';
import type { GroundView } from '../../../src/art/ground-view.ts';
import type { SiteWork } from '../../../src/art/ark.ts';
import type { RtView } from '../../../src/sim/index.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';

/**
 * Step 25b, round 3: the drawn way follows the engine's walk (CONTRIBUTING section 4, "The map is
 * alive"; rules section 3). Every walk the engine tells is straight (a stretch of a way, a line across a
 * zone, the walk off a line), and the figure is drawn at the engine's point on it, stepped aside where the
 * line passes through something a person does not walk through. Over twelve seasons of the careful player
 * on seed 1, every walk kept is checked every 100 ticks:
 * - it is the engine's own line: from the centre of one hex to the centre of the other, never a second route;
 * - its sidestep is continuous in the engine's progress: from one point of the line to the next it
 *   changes by no more than SIDE_SLOPE times the step, so it never switches sides between two ticks;
 * - between its open ends every point it puts a figure on is open land.
 * And the stretch from hex 201 to hex 200, which runs down the middle of the hull (where round 2 drew a
 * way round the whole hull and mapped the engine's progress onto it, and a figure jumped), is walked
 * along the outside of the hull's wall, within a metre of it, all the way, once the bays it passes
 * stand; and straight over the hull's outline while the ark draws nothing there yet (the frame's first
 * ticks), so that nobody walks round a hull that is not to be seen.
 */

const map = getMap();
const M = 1 / 20;

describe('the sidestep of a walk (rt-poses.ts `waySteps`)', () => {
  it('seed 1, 12 seasons: every walk is the engine\'s line, its sidestep continuous and on open land', () => {
    const sync = new RtSync(map);
    const poses = new RtPoses(map);
    let walks = 0;
    let stepped = 0;
    let overOutline = 0;
    const bad: string[] = [];
    const session = tickRunDriver(policyOf('reference'), () => ({
      tick: (_b, after) => {
        const view = rtEngine.view(after);
        const due = sync.next(view);
        const ground = sync.ground;
        if (!ground) return;
        if (due.mist || due.washes) {
          fieldsFor(map, ground);
          showPlots(map, (h) => shownHex(map, ground, h));
        }
        if (due.ground) poses.setGround(ground);
        poses.targets(view);
        if (view.tick % 100 !== 50) return;
        const at = { x: 0, y: 0, dx: 0, dy: 0 };
        for (const [key, way] of poses.keptWays()) {
          walks++;
          const [a, b] = key.split('>').map(Number) as [number, number];
          if (Number.isInteger(a) && Number.isInteger(b)) {
            const pa = sceneOfMm(rt.centreOf(a));
            const pb = sceneOfMm(rt.centreOf(b));
            const ends = [way.path.xs[0], way.path.ys[0], way.path.xs[way.path.xs.length - 1], way.path.ys[way.path.ys.length - 1]];
            if (way.path.xs.length !== 2 || ends.some((v, i) => Math.abs((v as number) - [pa.x, pa.z, pb.x, pb.z][i]!) > 1e-9)) bad.push(`${view.tick} ${key}: not the engine's line`);
          }
          const side = way.side ?? new Float32Array(0);
          for (let k = 1; k < side.length; k++) {
            if (Math.abs((side[k] as number) - (side[k - 1] as number)) > SIDE_SLOPE * ROOM_STEP * 1.001) bad.push(`${view.tick} ${key}: sidestep jumps at ${k}`);
          }
          if (side.some((v) => v !== 0)) stepped++;
          for (let s = way.s0; s <= way.s1 + 1e-9; s += ROOM_STEP / 2) {
            pointAt(way.path, s, at);
            const o = sideAt(way, s);
            if (poses.cost(at.x - at.dy * o, at.y + at.dx * o) >= WALLED) {
              bad.push(`${view.tick} ${key}: in a wall at ${s.toFixed(3)} (sidestep ${(o / M).toFixed(2)} m)`);
              break;
            }
          }
          if (key === '201>200' || key === '200>201') {
            const full = poses.siteWork?.hull ?? null;
            const hull = full ? standingHull(map, ground, full) : null;
            if (!hull) {
              // Nothing of the ark drawn yet: the outline lies on open ground and the walk goes straight over it.
              if (full && view.stages.some((st) => st.stage === 'frame' && st.built > 0)) {
                overOutline++;
                expect(side.every((v) => v === 0), `${view.tick} ${key}: stepped round a hull not drawn`).toBe(true);
              }
            }
          }
        }
      },
    })).open(1, 12);
    for (let i = 0; i < 12; i++) if (session.advance().status !== 'playing') break;
    expect(bad.slice(0, 20)).toEqual([]);
    expect(walks).toBeGreaterThan(1000);
    expect(stepped).toBeGreaterThan(0);
    expect(overOutline).toBeGreaterThan(0);
  }, 300_000);

  it('seed 1: the stretch down the hull\'s middle is walked along its wall where the bays stand, straight over the outline where none does', () => {
    // The careful player walks the stretch from 201 to 200 from tick 5611 on (the frame's first
    // ticks, nothing of it drawn yet); the frame does not reach these bays within the seasons played,
    // so the same view is also given with the frame's first step standing in every bay.
    const sync = new RtSync(map);
    let seen: { view: RtView; ground: GroundView } | null = null;
    const session = tickRunDriver(policyOf('reference'), () => ({
      tick: (_b, after) => {
        if (seen) return;
        const view = rtEngine.view(after);
        sync.next(view);
        const ground = sync.ground;
        if (ground && ground.stages.some((st) => st.stage === 'frame' && st.built > 0) && view.members.some((m) => m.heading?.from === 201 && m.heading.to === 200 && m.point.x !== rt.centreOf(201).x)) seen = { view, ground };
      },
    })).open(1, 12);
    for (let i = 0; i < 12 && !seen; i++) if (session.advance().status !== 'playing') break;
    expect(seen).not.toBeNull();
    const { view, ground } = seen as unknown as { view: RtView; ground: GroundView };
    const at = { x: 0, y: 0, dx: 0, dy: 0 };
    const wayOn = (g: GroundView): { way: WayLine; hull: ReturnType<typeof standingHull>; full: NonNullable<SiteWork['hull']> } => {
      fieldsFor(map, g);
      showPlots(map, (h) => shownHex(map, g, h));
      const poses = new RtPoses(map);
      poses.setGround(g);
      poses.targets(view);
      const way = poses.keptWays().get('201>200');
      const full = poses.siteWork?.hull;
      if (!way || !full) throw new Error(`tick ${view.tick}: ${way ? '' : 'no walk from 201 to 200 '}${full ? '' : 'no hull'} (${[...poses.keptWays().keys()].join(' ')})`);
      return { way, hull: standingHull(map, g, full), full };
    };
    // As played: the frame begun, nothing drawn; the walk goes straight down the outline's middle.
    const asPlayed = wayOn(ground);
    expect(ground.stages.find((st) => st.stage === 'frame')?.built ?? 0).toBeGreaterThan(0);
    expect(asPlayed.hull).toBeNull();
    expect(Array.from(asPlayed.way.side ?? []).every((v) => v === 0)).toBe(true);
    // The frame's first step standing in every bay (12 of its 48 units): along the outside of the wall.
    const frame = ground.stages.find((st) => st.stage === 'frame');
    const standing: GroundView = { ...ground, stages: ground.stages.map((st) => (st.stage === 'frame' ? { ...st, built: ((st.amount ?? 0) * 12) / 48 } : st)) };
    expect(frame).toBeDefined();
    const up = wayOn(standing);
    const hull = up.hull;
    expect(hull).not.toBeNull();
    if (!hull) return;
    expect(hull.x0).toBeCloseTo(up.full.x0, 6);
    expect(hull.x1).toBeCloseTo(up.full.x1, 6);
    expect(up.way.s1 - up.way.s0).toBeGreaterThan(0.9);
    for (let s = up.way.s0; s <= up.way.s1 + 1e-9; s += ROOM_STEP) {
      pointAt(up.way.path, s, at);
      const o = sideAt(up.way, s);
      const x = at.x - at.dy * o;
      const y = at.y + at.dx * o;
      // Outside the hull, and within a metre of its wall.
      const gap = Math.max(hull.x0 - x, x - hull.x1, hull.y0 - y, y - hull.y1);
      expect(gap, `at ${s.toFixed(2)}`).toBeGreaterThan(0);
      expect(gap, `at ${s.toFixed(2)}`).toBeLessThan(1 * M);
    }
  }, 300_000);
});
