/**
 * For the unit tests of the game in real time on the map (step 25b): a campaign of the engine in ticks
 * played by a policy of the campaign harness (tools/campaign), and beside it, tick by tick, what the map
 * does with each view: the keys (rt-view.ts), the figures' targets (rt-poses.ts), their motion between
 * ticks in frames (rt-motion.ts) and the Nephilim's (rt-nephilim.ts). Only modules without the DOM.
 */
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import type { GameMap, RtState, RtView } from '../../../src/sim/index.ts';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../src/sim/data/rt.ts';
import { inDangerFrom } from '../../../src/sim/rt/danger.ts';
import { centreOf } from '../../../src/sim/rt/geometry.ts';
import { buildNetwork, wayHome } from '../../../src/sim/rt/network.ts';
import { endSeason } from '../../../src/sim/rt/season.ts';
import { tick } from '../../../src/sim/rt/tick.ts';
import { sightFrom } from '../../../src/sim/rt/walk.ts';
import { acting, allExplored, at, fedGame, lastTickOf, patchRt, withMembers } from '../sim/rt/helpers.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { CAREFUL, CARELESS } from '../../../tools/campaign/rt-policy.ts';
import type { PolicyDef } from '../../../tools/campaign/rt-policy.ts';
import { shownAtFor, shownHex } from '../../../src/render/explored.ts';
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

type Options = {
  speed: 1 | 2 | 4;
  frames: number;
  running?: (tick: number) => boolean;
  map?: GameMap;
  /** The view as the map is given it, changed by the test (the engine plays on unchanged). */
  alter?: (view: RtView) => RtView;
};

/** The map's parts for the figures on `map`, and what feeds them a state after each tick (the view, then the frames). */
function mapFor(options: Options, onFrame: (frame: Frame, map: Map25b) => void, onView?: (view: RtView, map: Map25b) => void): { parts: Map25b; onTick: (after: RtState) => void } {
  // The engine plays on the game's map; the map's layers may be given another (a copy with hidden land changed).
  const map = options.map ?? getMap();
  const sync = new RtSync(map);
  const poses = new RtPoses(map);
  const motion = new FamilyMotion(poses.motionGround);
  const nephilim = new NephilimMotion(map);
  const parts: Map25b = { sync, poses, motion, nephilim };
  let last = -1;
  const onTick = (after: RtState): void => {
    const view = options.alter ? options.alter(rtEngine.view(after)) : rtEngine.view(after);
    const running = options.running?.(view.tick) ?? true;
    const time: MotionTime = { running, speed: options.speed };
    const reset = last < 0 || view.tick < last;
    last = view.tick;
    if (reset) {
      sync.forget();
      poses.forget();
    }
    const due = sync.next(view);
    const ground = sync.ground;
    // As the map's land does first (index.ts landFrom, through heights.reveal): the plots read only the land shown.
    if (due.mist && ground) showPlots(map, (h) => shownHex(map, ground, h));
    if (due.ground && ground && poses.setGround(ground)) motion.reroute((p) => poses.pathChanged(p));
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
  return { parts, onTick };
}

/**
 * Plays `units` recording units (seasons) of `policy` from `seed`; for every tick the map is given the
 * view, then `frames` frames are run over the tick's time at `speed`, and `onFrame` sees each.
 */
export function playMap(
  options: { seed: number; units: number; policy?: string } & Options,
  onFrame: (frame: Frame, map: Map25b) => void,
  onView?: (view: RtView, map: Map25b) => void,
): Map25b {
  const { parts, onTick } = mapFor(options, onFrame, onView);
  const session = tickRunDriver(policyOf(options.policy ?? 'reference'), () => ({ tick: (_b, after) => onTick(after) })).open(options.seed, options.units);
  for (let i = 0; i < options.units; i++) {
    const o = session.advance();
    if (o.status !== 'playing') break;
  }
  return parts;
}

/** As `playMap`, from a state of the engine made by a test, for `ticks` ticks (step 25b, round 3: the walks of step 22e). */
export function playMapFrom(state: RtState, ticks: number, options: Options, onFrame: (frame: Frame, map: Map25b) => void): Map25b {
  const { parts, onTick } = mapFor(options, onFrame);
  let s = state;
  onTick(s);
  for (let i = 0; i < ticks; i++) {
    const next = tick(s);
    if (!next.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(next.failure)}`);
    s = next.state;
    onTick(s);
  }
  return parts;
}

/**
 * A recall that leaves a line (step 22e), as tests/unit/sim/rt/escape-line-late.test.ts sets it up:
 * seed 7, everything explored, Shem a feller on the line from hex 19 to hex 67 at 12,001 mm (the point in
 * hex 42, upper_river; both ends in eastern_plain, threatened, 30 ticks of its window left), recalled:
 * he leaves the line for the middle of hex 42 and goes home from there.
 */
export function leaveLineState(): RtState {
  const base = allExplored(fedGame(7, 1e6));
  const end = 9 * SEASON_TICKS;
  const s = patchRt(withMembers(base, { shem: { where: { kind: 'line', from: 19, to: 67, mm: 12001 }, route: [], role: 'feller', zone: centreOf(19), doing: 'walk_to_work', why: null } }), {
    tick: end - 30,
    violence: 0,
    regions: base.regions.map((r) => (r.id === 'eastern_plain' ? { ...r, status: 'threatened' as const, changeAt: 8 } : r)),
    alerts: [{ region: 'eastern_plain', members: ['shem'] }],
  });
  return acting(s, { type: 'recall', members: ['shem'] });
}

/**
 * The way home over unexplored land (decision 206), as tests/unit/sim/rt/unexplored-way.test.ts sets it
 * up: seed 7, the routine set aside; explored, the land of a new game, the way from home to hex 20
 * through river_bend, and the land in sight of hex 20, where Japheth stands. river_bend's window has run
 * out (it is unsafe), and eastern_plain, where he waits cut off, has come under threat. Recalled in its
 * tick, with no explored way home in time, he walks home over land nobody has explored (463 ticks).
 */
export function walkHomeUnexploredState(): RtState {
  const far = 20;
  const season0 = 6;
  const g0 = fedGame(7, 1e6);
  const closedElsewhere = g0.regions.map((x) => (x.id === 'upper_river' || x.id === 'lower_river' ? { ...x, status: 'unsafe' as const } : x));
  const way = wayHome(buildNetwork(g0.explored.map(() => 1), closedElsewhere), far) ?? [];
  const explored = g0.explored.map((x, h) => (x === 1 || way.includes(h) || sightFrom(far).includes(h) ? 1 : 0));
  const g = patchRt(withMembers(g0, { japheth: { where: at(far), doing: 'idle', why: null } }), { tick: lastTickOf(season0), violence: 30, namedEvents: 1, explored });
  const r = endSeason(g);
  if (!r.ok) throw new Error(JSON.stringify(r.failure));
  const windowEnd = (season0 + 1 + THREAT_WINDOW_SEASONS) * SEASON_TICKS;
  let s = patchRt(r.state, { tick: lastTickOf(season0) + 1 });
  while (s.tick < windowEnd + 10) {
    const next = tick(s);
    if (!next.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(next.failure)}`);
    s = next.state;
  }
  const season = Math.floor(s.tick / SEASON_TICKS);
  const threatened = patchRt(s, {
    regions: s.regions.map((x) => (x.id === 'eastern_plain' ? { ...x, status: 'threatened' as const, changeAt: season + THREAT_WINDOW_SEASONS - 1, named: false } : x)),
    alerts: [...s.alerts, { region: 'eastern_plain', members: [] }],
  });
  const listed = patchRt(threatened, { alerts: threatened.alerts.map((a) => (a.region === 'eastern_plain' ? { region: a.region, members: inDangerFrom(threatened, a.region) } : a)) });
  return acting(listed, { type: 'recall', region: 'eastern_plain' });
}
