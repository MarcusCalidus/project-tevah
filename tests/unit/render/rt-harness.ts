/**
 * For the unit tests of the game in real time on the map (step 25b): a campaign of the engine in ticks
 * played by a policy of the campaign harness (tools/campaign), and beside it, tick by tick, what the map
 * does with each view: the keys (rt-view.ts), the figures' targets (rt-poses.ts), their motion between
 * ticks in frames (rt-motion.ts) and the Nephilim's (rt-nephilim.ts). Only modules without the DOM.
 */
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import type { RtState, RtView } from '../../../src/sim/index.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { CAREFUL, CARELESS } from '../../../tools/campaign/rt-policy.ts';
import type { PolicyDef } from '../../../tools/campaign/rt-policy.ts';
import { shownAtFor } from '../../../src/render/explored.ts';
import { FamilyMotion } from '../../../src/render/rt-motion.ts';
import type { DrawnMember, MotionTime } from '../../../src/render/rt-motion.ts';
import { NephilimMotion } from '../../../src/render/rt-nephilim.ts';
import type { DrawnNephil } from '../../../src/render/rt-nephilim.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';

export const policyOf = (name: string): PolicyDef => {
  const p = [CAREFUL, ...CARELESS].find((d) => d.name === name);
  if (!p) throw new Error(name);
  return p;
};

/** One frame as the tests see it. */
export interface Frame {
  readonly tick: number;
  readonly dt: number;
  readonly view: RtView;
  readonly family: readonly DrawnMember[];
  readonly nephilim: readonly DrawnNephil[];
}

export interface Map25b {
  readonly sync: RtSync;
  readonly poses: RtPoses;
  readonly motion: FamilyMotion;
  readonly nephilim: NephilimMotion;
}

/**
 * Plays `units` recording units (seasons) of `policy` from `seed`; for every tick the map is given the
 * view, then `frames` frames are run over the tick's time at `speed`, and `onFrame` sees each.
 */
export function playMap(
  options: { seed: number; units: number; policy?: string; speed: 1 | 2 | 4; frames: number; running?: (tick: number) => boolean },
  onFrame: (frame: Frame, map: Map25b) => void,
  onView?: (view: RtView, map: Map25b) => void,
): Map25b {
  const map = getMap();
  const sync = new RtSync(map);
  const poses = new RtPoses(map);
  const motion = new FamilyMotion(poses.motionGround);
  const nephilim = new NephilimMotion(map);
  const parts: Map25b = { sync, poses, motion, nephilim };
  let last = -1;
  const onTick = (after: RtState): void => {
    const view = rtEngine.view(after);
    const running = options.running?.(view.tick) ?? true;
    const time: MotionTime = { running, speed: options.speed };
    const reset = last < 0 || view.tick < last;
    last = view.tick;
    if (reset) sync.forget();
    const due = sync.next(view);
    const ground = sync.ground;
    if (due.ground && ground && poses.setGround(ground)) motion.reroute((p) => poses.pathNearSite(p));
    if ((due.mist || due.washes) && ground) nephilim.setRegions({ regions: view.regions, shown: shownAtFor(map, ground) });
    motion.setTargets(poses.targets(view), time, reset);
    nephilim.setTime(time);
    onView?.(view, parts);
    const dt = 0.1 / options.speed / options.frames;
    for (let f = 0; f < options.frames; f++) {
      motion.advance(dt);
      const family = motion.drawn();
      nephilim.advance(dt, family);
      onFrame({ tick: view.tick, dt, view, family, nephilim: nephilim.drawn() }, parts);
    }
  };
  const session = tickRunDriver(policyOf(options.policy ?? 'reference'), () => ({ tick: (_b, after) => onTick(after) })).open(options.seed, options.units);
  for (let i = 0; i < options.units; i++) {
    const o = session.advance();
    if (o.status !== 'playing') break;
  }
  return parts;
}
