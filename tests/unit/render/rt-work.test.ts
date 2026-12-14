import { describe, expect, it } from 'vitest';
import { siteCounts, siteWork, warmSiteGround } from '../../../src/art/ark.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import type { RtView } from '../../../src/sim/index.ts';
import type { GroundView } from '../../../src/art/ground-view.ts';
import { FamilyMotion } from '../../../src/render/rt-motion.ts';
import type { WayLine } from '../../../src/render/rt-motion.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import { KNOWN_KEEP, RtPoses, SITE_KEEP } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { TimberLoads } from '../../../src/render/rt-loads.ts';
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
 * must be the line the view would have sought (the same search, `wayOf` against the kept one), and
 * the line a fresh RtPoses seeks on the same ground (round 4), also after a return to an earlier view.
 *
 * Round 4 counts the eight's motion too (render/rt-motion.ts: the lines a figure walks onto its way or
 * to its spot, `FamilyMotion.routeTo`): how many it seeks in quiet views, and the costs of the ground
 * those searches work out, per tick and in one view.
 *
 * The bounds are work per tick of ordinary play. Round 2 set them over twelve seasons of 300 ticks
 * (3,600 ticks: 115, 120 and 130 lines and 11 layouts); a season is 600 ticks since decision 192, so
 * each is held here as that figure per tick, over the ticks played (step 25b, round 3).
 */
/** The ticks the bounds of round 2 were set over. */
const ROUND2_TICKS = 3600;
/**
 * The ticks the bounds of round 4 were set over (twelve seasons of 600), and the most costs of the
 * ground the motion's own lines worked out in quiet views over them and in one view (this round
 * reached 431,729, 388,125 and 443,726, and 32,621 to 34,755 in one; before the coarse search for a
 * long line, 1.47 million and 279,160 in one view).
 */
const ROUND4_TICKS = 7200;
const ROUTE_COSTS = 450_000;
const ROUTE_COSTS_VIEW = 36_000;
/**
 * Step 25c: the timber pulled by hand (render/rt-loads.ts) follows the eight between the views, frame
 * by frame, and seeks no line: its work is the points of the trails it walks in a frame, for all eight
 * at once. Held per frame (this step reached at most 48 in a frame and 3.9 on average on these seeds).
 */
const LOAD_STEPS_FRAME = 60;
const LOAD_STEPS_MEAN = 6;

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
  /** Kept lines compared with a fresh RtPoses's, and returns to an earlier view. */
  fresh: number;
  /** Of those, the lines compared after the caps had dropped kept costs (a trim far off, or the costs near the site cleared). */
  freshAfterDrop: number;
  returns: number;
  /** The most costs kept at once, away from the building ground and near it (round 4, D.2: bounded). */
  known: number;
  site: number;
  /** The motion's own lines sought in quiet views, the costs of the ground they worked out, and the most in one view (round 4, D.3). */
  routes: number;
  routeCosts: number;
  mostRouteCosts: number;
  /** Step 25c: frames, the trail points the timber walked in them, and the most in one. */
  loadFrames: number;
  loadSteps: number;
  mostLoadSteps: number;
}

function play(seed: number): Work {
  const sync = new RtSync(map);
  const poses = new RtPoses(map);
  const motion = new FamilyMotion(poses.motionGround);
  const busy = { hew: [] as boolean[], boil: [] as boolean[] };
  const now = counter();
  const work: Work = { views: 0, quiet: 0, waysNow: 0, waysAhead: 0, layouts: 0, checked: 0, fresh: 0, freshAfterDrop: 0, returns: 0, known: 0, site: 0, routes: 0, routeCosts: 0, mostRouteCosts: 0, loadFrames: 0, loadSteps: 0, mostLoadSteps: 0 };
  const timber = new TimberLoads(poses.motionGround);
  const earlier: RtView[] = [];
  let stage: string | null | undefined;
  const session = tickRunDriver(policyOf('reference'), () => ({
    tick: (_b, after) => {
      const view = rtEngine.view(after);
      const ways0 = poses.counts.waysNow;
      const layouts0 = siteCounts.layouts;
      const routes0 = poses.counts.routes;
      const routeCosts0 = poses.counts.routeCosts;
      const due = sync.next(view);
      const ground = sync.ground;
      if (!ground) return;
      if (due.mist || due.washes) {
        fieldsFor(map, ground);
        showPlots(map, (h) => shownHex(map, ground, h));
      }
      if (due.ground && poses.setGround(ground)) motion.reroute((p) => poses.pathChanged(p));
      poses.busy(view, busy);
      siteWork(map, ground, busy);
      // The eight's motion seeks its own lines (onto a way, to a spot: FamilyMotion.routeTo).
      motion.setTargets(poses.targets(view), { running: true, speed: 4 }, work.views === 0);
      timber.setView(view, work.views === 0);
      for (let f = 0; f < 2; f++) {
        motion.advance(0.0125);
        const steps0 = timber.counts.steps;
        timber.advance(0.0125, motion.drawn(), (k, l, st) => motion.behind(k, l, st), false);
        const steps = timber.counts.steps - steps0;
        work.loadFrames++;
        work.loadSteps += steps;
        work.mostLoadSteps = Math.max(work.mostLoadSteps, steps);
      }

      work.views++;
      const quiet = !due.mist && view.currentStage === stage;
      stage = view.currentStage;
      if (quiet) {
        work.quiet++;
        work.waysNow += poses.counts.waysNow - ways0;
        work.layouts += siteCounts.layouts - layouts0;
        work.routes += poses.counts.routes - routes0;
        work.routeCosts += poses.counts.routeCosts - routeCosts0;
        work.mostRouteCosts = Math.max(work.mostRouteCosts, poses.counts.routeCosts - routeCosts0);
      }
      // Between two views at 4× (25 ms): the idle slices (render/index.ts: 3 ms every 20 ms), on a
      // clock that moves 0.02 ms at each read (about what a read of it costs in a search sought ahead).
      warmSiteGround(map, 1, now);
      poses.warm(view, 2, now);
      work.known = Math.max(work.known, poses.keptCosts.known);
      work.site = Math.max(work.site, poses.keptCosts.site);
      // Now and then, every line kept is the line sought afresh, by this RtPoses and by a fresh one
      // given the same ground and view (round 4, C.3: nothing kept from before shapes a line).
      if (view.tick % 600 === 299) {
        const c = poses.checkWays();
        expect(c.differ, `tick ${view.tick}`).toEqual([]);
        work.checked += c.checked;
        const f = againstFresh(poses, ground, view);
        expect(f.differ, `tick ${view.tick}`).toEqual([]);
        work.fresh += f.lines;
        if (poses.counts.trims + poses.counts.siteClears > 0) work.freshAfterDrop += f.lines;
      }
      if (view.tick % 1200 === 600) earlier.push(view);
    },
  })).open(seed, 12);
  for (let i = 0; i < 12; i++) if (session.advance().status !== 'playing') break;
  work.waysAhead = poses.counts.waysAhead;
  // A return to each earlier view kept (as to a restore point: the map forgets the world it had,
  // render/index.ts `setRtView`), and every kept line against a fresh RtPoses's there.
  for (const view of earlier) {
    sync.forget();
    poses.forget();
    const due = sync.next(view);
    const ground = sync.ground;
    if (!ground) continue;
    if (due.mist || due.washes) {
      fieldsFor(map, ground);
      showPlots(map, (h) => shownHex(map, ground, h));
    }
    if (due.ground) poses.setGround(ground);
    poses.targets(view);
    work.returns++;
    const f = againstFresh(poses, ground, view);
    expect(f.differ, `after the return to tick ${view.tick}`).toEqual([]);
    work.fresh += f.lines;
  }
  return work;
}

/** Whether two lines are the same to the bit: points, cut ends, room and the side stepped. */
function sameLine(a: WayLine, b: WayLine): boolean {
  const eq = (x: ArrayLike<number> | null | undefined, y: ArrayLike<number> | null | undefined): boolean => (x?.length ?? 0) === (y?.length ?? 0) && Array.from(x ?? []).every((v, i) => v === (y ?? [])[i]);
  return a.key === b.key && a.s0 === b.s0 && a.s1 === b.s1 && eq(a.path.xs, b.path.xs) && eq(a.path.ys, b.path.ys) && eq(a.room, b.room) && eq(a.side, b.side);
}

/** Every line `poses` keeps against the line a fresh RtPoses on the same ground seeks for the same walk. */
function againstFresh(poses: RtPoses, ground: GroundView, view: RtView): { lines: number; differ: string[] } {
  const fresh = new RtPoses(map);
  fresh.setGround(ground);
  fresh.targets(view);
  const differ: string[] = [];
  let lines = 0;
  for (const [key, kept] of poses.keptWays()) {
    const n = kept.path.xs.length;
    const f = fresh.wayFor(key, kept.path.xs[0] ?? 0, kept.path.ys[0] ?? 0, kept.path.xs[n - 1] ?? 0, kept.path.ys[n - 1] ?? 0);
    lines++;
    if (!sameLine(kept, f)) differ.push(key);
  }
  return { lines, differ };
}

describe('the work of a view of the game in real time (render/rt-poses.ts, art/ark.ts)', () => {
  for (const [seed, ways, layouts, routes] of [
    [1, 115, 11, 625],
    [3, 120, 11, 655],
    [5, 130, 11, 665],
  ] as const) {
    it(`seed ${seed}, 12 seasons at 4×: lines and layouts sought in a quiet view, at most ${ways} and ${layouts} per ${ROUND2_TICKS} ticks`, () => {
      const w = play(seed);
      expect(w.views).toBeGreaterThan(3500);
      expect(w.waysAhead).toBeGreaterThan(100);
      expect(w.checked).toBeGreaterThan(50);
      expect(w.returns).toBeGreaterThanOrEqual(5);
      // The kept costs stay bounded (they grew without end before round 4: 300,000 by the tenth season).
      expect(w.known).toBeLessThanOrEqual(KNOWN_KEEP);
      expect(w.site).toBeLessThanOrEqual(SITE_KEEP);
      expect(w.fresh).toBeGreaterThan(500);
      // The caps dropped kept costs before some of those comparisons, so that they show nothing dropped shapes a line.
      expect(w.freshAfterDrop).toBeGreaterThan(0);
      // Per tick as round 2 held it (old bound ÷ 3,600), over the ticks played here.
      expect(w.waysNow, `${w.waysNow} lines in ${w.quiet} quiet views of ${w.views}`).toBeLessThanOrEqual((ways / ROUND2_TICKS) * w.views);
      expect(w.layouts, `${w.layouts} layouts in ${w.quiet} quiet views of ${w.views}`).toBeLessThanOrEqual((layouts / ROUND2_TICKS) * w.views);
      // The motion's own lines (round 4, D.3), per tick as this round reached them over 7,200 ticks, and
      // the costs of the ground they work out: in all, and in one view (before: up to 279,000 in one).
      expect(w.routes, `${w.routes} lines of the motion in ${w.quiet} quiet views`).toBeLessThanOrEqual((routes / ROUND4_TICKS) * w.views);
      expect(w.routeCosts).toBeLessThanOrEqual((ROUTE_COSTS / ROUND4_TICKS) * w.views);
      expect(w.mostRouteCosts).toBeLessThanOrEqual(ROUTE_COSTS_VIEW);
      // The timber pulled by hand (step 25c): a few trail points a frame, for all eight.
      console.info(`seed ${seed}: timber ${w.loadSteps} trail points in ${w.loadFrames} frames, at most ${w.mostLoadSteps} in one`);
      expect(w.loadFrames).toBeGreaterThan(7000);
      expect(w.mostLoadSteps).toBeLessThanOrEqual(LOAD_STEPS_FRAME);
      expect(w.loadSteps).toBeLessThanOrEqual(LOAD_STEPS_MEAN * w.loadFrames);
    }, 300_000);
  }
});
