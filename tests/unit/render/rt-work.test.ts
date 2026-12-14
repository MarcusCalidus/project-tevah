import { describe, expect, it } from 'vitest';
import { siteCounts, siteWork, warmSiteGround } from '../../../src/art/ark.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';

/**
 * Step 25b, round 2 (the aim: no view of the game in real time costs long, but where a hex opens or
 * the ark's stage changes). Counted as work, not as milliseconds: over 12 seasons of the careful
 * player on three seeds, a view as the map takes it (render/index.ts `setRtView`: the land, the
 * ground, the building ground's layout, the eight's targets) with the idle work between two views
 * as at 4× (`warmSiteGround`, `RtPoses.warm`, on a clock that counts their steps, so that the run is
 * the same on every machine).
 *
 * Counted in the views where no hex opened and the stage stayed: the lines of stretches sought in the
 * view itself (each 1 to 100 ms cold) and the building ground's layouts made (each 5 to 100 ms with its
 * ground kept). The aim is none of either; the bounds are what this round reached (seed 1: 106 lines
 * and 11 layouts, seed 3: 110 and 11, seed 5: 119 and 11), and may only go down. A line sought ahead
 * must be the line the view would have sought (the same search, `wayOf` against the kept one).
 *
 * The bounds are work per tick of ordinary play. Round 2 set them over twelve seasons of 300 ticks
 * (3,600 ticks: 115, 120 and 130 lines and 11 layouts); a season is 600 ticks since decision 192, so
 * each is held here as that figure per tick, over the ticks played (step 25b, round 3).
 */
/** The ticks the bounds of round 2 were set over. */
const ROUND2_TICKS = 3600;

const map = getMap();

/** A clock that moves on a little each time it is read: a budget of milliseconds becomes a count of steps. */
const counter = (): (() => number) => {
  let t = 0;
  return () => (t += 0.02);
};

interface Work {
  views: number;
  quiet: number;
  waysNow: number;
  waysAhead: number;
  layouts: number;
  checked: number;
}

function play(seed: number): Work {
  const sync = new RtSync(map);
  const poses = new RtPoses(map);
  const busy = { hew: [] as boolean[], boil: [] as boolean[] };
  const now = counter();
  const work: Work = { views: 0, quiet: 0, waysNow: 0, waysAhead: 0, layouts: 0, checked: 0 };
  let stage: string | null | undefined;
  const session = tickRunDriver(policyOf('reference'), () => ({
    tick: (_b, after) => {
      const view = rtEngine.view(after);
      const ways0 = poses.counts.waysNow;
      const layouts0 = siteCounts.layouts;
      const due = sync.next(view);
      const ground = sync.ground;
      if (!ground) return;
      if (due.mist || due.washes) {
        fieldsFor(map, ground);
        showPlots(map, (h) => shownHex(map, ground, h));
      }
      if (due.ground) poses.setGround(ground);
      poses.busy(view, busy);
      siteWork(map, ground, busy);
      poses.targets(view);
      work.views++;
      const quiet = !due.mist && view.currentStage === stage;
      stage = view.currentStage;
      if (quiet) {
        work.quiet++;
        work.waysNow += poses.counts.waysNow - ways0;
        work.layouts += siteCounts.layouts - layouts0;
      }
      // Between two views at 4× (25 ms): the idle slices (render/index.ts: 3 ms every 20 ms), on a
      // clock that moves 0.02 ms at each read (about what a read of it costs in a search sought ahead).
      warmSiteGround(map, 1, now);
      poses.warm(view, 2, now);
      // Now and then, every line kept is the line sought afresh.
      if (view.tick % 600 === 299) {
        const c = poses.checkWays();
        expect(c.differ, `tick ${view.tick}`).toEqual([]);
        work.checked += c.checked;
      }
    },
  })).open(seed, 12);
  for (let i = 0; i < 12; i++) if (session.advance().status !== 'playing') break;
  work.waysAhead = poses.counts.waysAhead;
  return work;
}

describe('the work of a view of the game in real time (render/rt-poses.ts, art/ark.ts)', () => {
  for (const [seed, ways, layouts] of [
    [1, 115, 11],
    [3, 120, 11],
    [5, 130, 11],
  ] as const) {
    it(`seed ${seed}, 12 seasons at 4×: lines and layouts sought in a quiet view, at most ${ways} and ${layouts} per ${ROUND2_TICKS} ticks`, () => {
      const w = play(seed);
      expect(w.views).toBeGreaterThan(3500);
      expect(w.waysAhead).toBeGreaterThan(100);
      expect(w.checked).toBeGreaterThan(50);
      // Per tick as round 2 held it (old bound ÷ 3,600), over the ticks played here.
      expect(w.waysNow, `${w.waysNow} lines in ${w.quiet} quiet views of ${w.views}`).toBeLessThanOrEqual((ways / ROUND2_TICKS) * w.views);
      expect(w.layouts, `${w.layouts} layouts in ${w.quiet} quiet views of ${w.views}`).toBeLessThanOrEqual((layouts / ROUND2_TICKS) * w.views);
    }, 300_000);
  }
});
