import { describe, expect, it } from 'vitest';
import { showPlots } from '../../../src/art/plots.ts';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';

/**
 * Step 25b, round 4 (D.3): a line sought ahead in idle time keeps its slice. The search pauses where
 * its slice is used up, also while it works out how far each point of a run through something must
 * step aside (each probing up to 30 m out, both sides: before this round a long run was worked out
 * whole, and slices of 2 ms ran 22 to 43 ms). Counted in steps, not milliseconds: on a clock that
 * moves on by COST_MS for each cost of the ground worked out and a little for each read of it, a
 * slice works out at most its budget's worth of costs and what one point's probes may add.
 */
const map = getMap();
/** About what one cost of the ground costs to work out, and one read of the clock, milliseconds. */
const COST_MS = 0.005;
const READ_MS = 0.001;
/** The slice the map gives a search sought ahead (render/index.ts: 2 ms at a time). */
const SLICE_MS = 2;
/** The most costs one point's probes work out without a pause: SIDE_MOST (1.5) in steps of 0.01, both sides. */
const ONE_POINT = 2 * 151;

describe('a line sought ahead keeps its slice of idle time (rt-poses.ts warm)', () => {
  for (const seed of [1, 3]) {
    it(`seed ${seed}, 12 seasons: no slice works out more costs than its budget allows and one point's probes`, () => {
      const sync = new RtSync(map);
      const poses = new RtPoses(map);
      let reads = 0;
      const now = (): number => (reads++, poses.counts.costs * COST_MS + reads * READ_MS);
      let most = 0;
      let slices = 0;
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
          const before = poses.counts.costs;
          poses.warm(view, SLICE_MS, now);
          const done = poses.counts.costs - before;
          if (done > 0) slices++;
          most = Math.max(most, done);
        },
      })).open(seed, 12);
      for (let i = 0; i < 12; i++) if (session.advance().status !== 'playing') break;
      expect(slices).toBeGreaterThan(500);
      expect(most, `${most} costs in one slice`).toBeLessThanOrEqual(SLICE_MS / COST_MS + ONE_POINT);
    }, 240_000);
  }
});
