import type { WalkMove } from '../art/rt-family.ts';
import { directionAt, pointAt, WALLED } from './rt-paths.ts';
import type { Path } from './rt-paths.ts';

/**
 * The game in real time (step 25b): how the eight figures move between the views the engine sends.
 * Pure: no three.js and no DOM, so that the unit tests run it tick by tick beside the engine. The map
 * (index.ts) feeds it a target per member with every view (`setTargets`, from rt-poses.ts) and moves it
 * on with every frame (`advance`); figures.ts draws what `drawn` says.
 *
 * Rules kept here (docs/rtwp-plan.md section 5, CONTRIBUTING section 4):
 * - **Between ticks a figure on a way eases** from the last tick's point to the newest over one tick's
 *   time at the speed the game runs, and never beyond the newest: nobody runs ahead of the game.
 * - **Never a jump.** Where a target moves by more than a walk (a member reaches a place and the
 *   figure goes to its spot there, leaves its spot for the way, or changes its spot), the figure walks
 *   there at the walking pace of the game's speed; on a way it catches up with the game's point at
 *   most `CATCH_UP` times the way's own pace; a figure leaving its spot for a way walks straight to the
 *   point of the way's line where it meets the game's point (`intercept`), never back to the way's
 *   beginning. Only `reset` (the first view, a return to a restore
 *   point, a loaded game), a view while the game is paused and reduced motion place a figure at once.
 * - **On a way** (a stretch of a way, a line across a zone, the walk off a line: every walk the engine
 *   tells is straight) a figure is drawn at the engine's point on the walk's own line (rt-poses.ts
 *   `wayFor`), stepped aside where that line passes through a house, the hull, a thing that stands, tar
 *   or a field's rows (`WayLine.side`: continuous in the engine's progress, never further than it must);
 *   no second route is sought and mapped onto the engine's progress. Each member keeps to the right of
 *   that line by a distance of their own (`laneOf`) where the land beside it is open, so that two who
 *   walk together walk side by side and two who meet pass each other; and no two figures are drawn
 *   through each other (`APART`, pushed apart where the land allows).
 * - **To a spot, and onto a way,** a figure walks the line `MotionGround.route` finds (straight where it
 *   is open).
 * - **While paused** nothing that stands for the game's time moves: the figures stand where they are
 *   and each eases into the calm frame of its movement (`calm`); figures.ts plays the frames.
 * - The walk's clip follows the ground covered, within `RATE_MIN` and `RATE_MAX` (`clipRate`).
 * - A figure that stands where the map shows no land fades away over `FADE_S` and comes back the same
 *   way, never at once.
 */

/** Scene units per metre: a hex (20 m) is one unit. */
const M = 1 / 20;
/** The walking pace of the game at 1×, scene units a real second (4 m a second: rules section 3). */
export const WALK_PACE = 4 * M;
/**
 * How much faster than the way's own pace a figure that lags behind the game's point catches up: the
 * hurry's pace (the simulation's `HURRY_PACE`, 1.5: a member hurrying home after a recall), with the
 * walk's clip played faster by as much, so that the feet slide no more than in an ordinary walk.
 */
export const CATCH_UP = 1.5;
/** Least distance between two figures' middles, scene units (60 cm: two bodies side by side). */
export const APART = 0.6 * M;
/** The lane of the first member to the right of a way's line, and the step between two lanes, scene units. */
export const LANE_FIRST = 0.3 * M;
export const LANE_STEP = 0.5 * M;
/** How fast a figure turns, radians a real second (a calm turn). */
const TURN_RATE = 7;
/** How long a figure takes to fade in or away, seconds (CONTRIBUTING section 4: at least 0.4 s). */
export const FADE_S = 0.45;
/**
 * The walk's clip is played at the ground covered divided by the clip's own speed, but never slower
 * than `RATE_MIN` (a figure that creeps still steps) nor faster than `RATE_MAX` (a figure that whirs is
 * not calm). Beyond it the feet slide: at 1× the game walks 4 m a second, more than six times the
 * clip's own 0.63 m a second.
 */
export const RATE_MIN = 0.6;
export const RATE_MAX = 2.2;
/** How much faster than walking a push aside eases in (two figures that come together part before they overlap). */
export const PUSH_EASE = 4;
/** Below this distance from its goal a figure counts as there, scene units (4 cm). */
const THERE = 0.04 * M;
/** How far ahead on a way's line a lane is checked for open land, scene units (5 m: more than the widest lane, so that a lane narrows before it is needed). */
const LANE_AHEAD = 5 * M;
/** How long one tick lasts at 1×, real seconds (10 ticks a second). */
const TICK_S = 0.1;

export type MotionMove = 'stand' | 'walk' | 'carry' | 'drag' | 'fell' | 'hew' | 'stoop' | 'sit_a' | 'sit_b';

/**
 * One walk the engine tells (rt-poses.ts `wayOf`): a stretch of a way, a line across a zone, or the
 * walk off a line, each straight from `path`'s start to its end as the engine walks it. The figure is
 * drawn at the engine's point on it, between `s0` and `s1` (where the walk's ends lie inside a house or
 * the hull, the figure waits at the last open point), stepped aside by `side` where the line passes
 * through something a person does not walk through.
 */
export interface WayLine {
  readonly key: string;
  readonly path: Path;
  readonly s0: number;
  readonly s1: number;
  /**
   * The sidestep to the right of the line (negative: to the left), scene units, at every `ROOM_STEP`
   * of it from its start (none where absent). It grows and shrinks along the line no faster than the
   * walk goes on (`SIDE_SLOPE`), so the drawn place is continuous in the engine's progress.
   */
  readonly side?: Float32Array;
  /**
   * How far to the right of the line (stepped aside) the land is open, at every `ROOM_STEP` of it from
   * `s0` (as far as `ROOM_MOST`): a figure keeps a lane no wider than the room here and a little ahead.
   */
  readonly room: Float32Array;
}

/** How much the sidestep may change for each unit walked along the line (1: never more sideways than forwards). */
export const SIDE_SLOPE = 1;

/** The sidestep of a walk at `s` along it (rt-motion.ts `WayLine.side`), between its samples. */
export function sideAt(way: WayLine, s: number): number {
  const side = way.side;
  if (!side || side.length === 0) return 0;
  const f = Math.min(side.length - 1, Math.max(0, s / ROOM_STEP));
  const k = Math.floor(f);
  const a = side[k] as number;
  const b = (side[Math.min(side.length - 1, k + 1)] ?? a) as number;
  return a + (b - a) * (f - k);
}

/** The step along a way's line at which its room is known, and the widest room looked for, scene units. */
export const ROOM_STEP = 0.01;
export const ROOM_MOST = 0.2;
/** Over how much of a way's line on either side its direction is smoothed, scene units (2 m). */
export const TURN_HALF = 2 * M;

/** What the view says of one member, in scene units, as rt-poses.ts makes it. */
export interface MemberTarget {
  /** The member's id: the figure's key. */
  readonly key: string;
  /** The member's place in the household's order (0 to 7): their lane on a way. */
  readonly index: number;
  /** On a way (at the game's point), or at a place (at the layout's spot). */
  readonly onWay: boolean;
  /** On a way: the game's point; at a place: the spot. */
  readonly x: number;
  readonly y: number;
  /** On a way: the stretch's direction (a unit vector), or 0, 0 where the view gives none. */
  readonly dx: number;
  readonly dy: number;
  /** On a way: the line drawn for the stretch and how far along it the game's point is (null where the view gives no stretch). */
  readonly way: WayLine | null;
  readonly along: number;
  /** At a place: which way the figure faces at its spot (it looks along (sin, cos) in (x, y)). */
  readonly rotation: number;
  /** At a place: the movement of its work there; on a way: the walk with its load. */
  readonly move: MotionMove;
  /** The movement while it walks (`walk`, `carry` with the crop or raw tar, `drag` pulling a log or a sledge: art/rt-family.ts `walkMoveOf`). */
  readonly walkMove: WalkMove;
  /** At a place: the stretch it walks to and fro along (the carrier's), or null. */
  readonly route: readonly { readonly x: number; readonly y: number }[] | null;
  /** On a way but standing (the view holds the member where they are). */
  readonly held: boolean;
  /** 0 to 1: where in its movement the figure starts. */
  readonly phase: number;
}

/** Where a figure is drawn and what it plays, for figures.ts. */
export interface DrawnMember {
  readonly key: string;
  /** Where it is drawn, scene units. */
  x: number;
  y: number;
  rotation: number;
  move: MotionMove;
  /** The clip's rate (1 for every movement but the walks). */
  rate: number;
  /** Whether it holds (or eases into) the calm frame of its movement: the game is paused, or nothing may move. */
  calm: boolean;
  /** 0 to 1: how far it is faded in. */
  alpha: number;
  phase: number;
  /** Where it walks to now (its point on the way's line, or its spot), for the tests. */
  goalX: number;
  goalY: number;
  /** How often it was placed at once (`FamilyMotion.place`: a reset, a view while paused, reduced motion): what trails it starts afresh then (rt-loads.ts). */
  placed: number;
}

/** The game's time as the map is told it (MapView.setRtView). */
export interface MotionTime {
  readonly running: boolean;
  readonly speed: 1 | 2 | 4;
}

/** What the map gives the motion about the land. */
export interface MotionGround {
  /** What a step at a point costs (rt-paths.ts `Cost`): 1 on open land. */
  cost(x: number, y: number): number;
  /** The line a figure walks between two points (straight where it is open). */
  route(ax: number, ay: number, bx: number, by: number): Path;
  /** Whether the map shows the land at a point (render/explored.ts `shownAt`). */
  shown(x: number, y: number): boolean;
}

interface Mover {
  target: MemberTarget;
  /**
   * `way`: on the way's line at `s` (chasing the game's share of it); `route`: walking `route` to its
   * end (onto the way, or to the spot); `spot`: at the place's spot (or its to and fro).
   */
  mode: 'way' | 'route' | 'spot';
  /** The figure's own point (its lane included), scene units. */
  x: number;
  y: number;
  /** On the way's line: where it is, and the tick's stretch of the game's share (from, to) with when the tick began. */
  s: number;
  /** Without a stretch: the tick's start and end points. */
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromS: number;
  toS: number;
  t0: number;
  /** The way's pace at this tick, scene units a real second (never below a quarter of a walk). */
  pace: number;
  /** The game's own pace on its way when last known (the first tick of a stretch tells none), scene units a real second. */
  game: number;
  /** The lane it keeps now (eased to the lane the land allows). */
  lane: number;
  /** The line it walks to its spot or onto the way, and how far along it is. */
  route: Path | null;
  routeS: number;
  /** Walking onto a way: where on its line (and in which lane) the route ends. */
  joinS: number;
  joinLane: number;
  /** Where along its to-and-fro it is at its spot, scene units walked. */
  walked: number;
  /** Whether it walked in the last frame. */
  walking: boolean;
  /** How far it is pushed aside from its own point (eased), scene units. */
  ox: number;
  oy: number;
  drawn: DrawnMember;
  alphaGoal: number;
}

/** The lane of a member on a way: to the right of the way's line, the household's order outwards. */
export function laneOf(index: number): number {
  return LANE_FIRST + LANE_STEP * index;
}

/** The walk's clip rate for a ground speed (metres a real second) and the clip's own speed (metres a second at rate 1). */
export function clipRate(groundMps: number, clipMps: number): number {
  if (!(clipMps > 0)) return 1;
  return Math.min(RATE_MAX, Math.max(RATE_MIN, groundMps / clipMps));
}

const wrap = (a: number): number => {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
};

const scratch = { x: 0, y: 0, dx: 0, dy: 0 };

/** Whether two targets of a member say the same: the same place and spot, or the same point of the same stretch. */
function sameTarget(a: MemberTarget, b: MemberTarget): boolean {
  return a.onWay === b.onWay && a.x === b.x && a.y === b.y && a.move === b.move && a.held === b.held && (a.way?.key ?? null) === (b.way?.key ?? null) && a.along === b.along;
}

/** The eight figures' motion between the views. */
export class FamilyMotion {
  private readonly movers = new Map<string, Mover>();
  /** The way two near each other are pushed apart, by pair (`settle`), kept while they are near. */
  private readonly pairs = new Map<string, { dir: { x: number; y: number } }>();
  /** The motion's own clock, real seconds while the game runs. */
  private clock = 0;
  private time: MotionTime = { running: false, speed: 1 };
  private reduced = false;
  /** The walk clips' own speeds, metres a second at rate 1 (figure_moves.glb `extras.walkSpeed`). */
  private clipSpeed: Readonly<Record<string, number>> = { walk: 0.63, carry: 0.44, drag: 0.63 };
  /** For the tests and the numbers: how often a figure was placed at once, and why. */
  readonly placed = { reset: 0, paused: 0, reduced: 0 };
  /** For the tests and the numbers: how often a line onto a way or to a spot was sought. */
  routes = 0;

  private readonly ground: MotionGround;

  constructor(ground: MotionGround) {
    this.ground = ground;
  }

  /** The walk clips' own speeds, once the moves file has told them. */
  setClipSpeeds(speeds: Readonly<Record<string, number>>): void {
    this.clipSpeed = { ...this.clipSpeed, ...speeds };
  }

  /** Reduced motion and a still map: figures change place with each view and play no movement. */
  setReduced(reduced: boolean): void {
    this.reduced = reduced;
  }

  get count(): number {
    return this.movers.size;
  }

  /** Every figure as it is drawn now, in the household's order. */
  drawn(): DrawnMember[] {
    return [...this.movers.values()].sort((a, b) => a.target.index - b.target.index).map((m) => m.drawn);
  }

  /**
   * Points behind a figure where it is drawn now, `step` apart up to `length` back, nearest first, scene
   * units (for what it pulls when it was placed at once: rt-loads.ts). On a way, along the way's line in
   * its lane (stepped aside as the figure is), and straight on from the line's open start; elsewhere
   * straight behind the way it faces. Empty for a member the motion does not know.
   */
  behind(key: string, length: number, step: number): { x: number; y: number }[] {
    const m = this.movers.get(key);
    if (!m) return [];
    const out: { x: number; y: number }[] = [];
    const n = Math.max(1, Math.ceil(length / step));
    const way = m.mode === 'way' ? m.target.way : null;
    if (way) {
      const start = this.wayPoint(way, way.s0, m.lane, m.target.index);
      directionAt(way.path, way.s0, TURN_HALF, scratch);
      const bx = scratch.dx;
      const by = scratch.dy;
      for (let k = 1; k <= n; k++) {
        const s = m.s - k * step;
        if (s >= way.s0) {
          const p = this.wayPoint(way, s, m.lane, m.target.index);
          out.push({ x: p.x + m.ox, y: p.y + m.oy });
        } else out.push({ x: start.x - bx * (way.s0 - s) + m.ox, y: start.y - by * (way.s0 - s) + m.oy });
      }
      return out;
    }
    const fx = Math.sin(m.drawn.rotation);
    const fy = Math.cos(m.drawn.rotation);
    for (let k = 1; k <= n; k++) out.push({ x: m.drawn.x - fx * k * step, y: m.drawn.y - fy * k * step });
    return out;
  }

  /**
   * A new view: each member's target. `reset` places every figure at once (the first view, a return,
   * a loaded game). While the game is paused, and for reduced motion, a figure is placed at once
   * where the view says.
   */
  setTargets(targets: readonly MemberTarget[], time: MotionTime, reset: boolean): void {
    this.time = time;
    const now = !time.running || this.reduced || reset;
    const seen = new Set<string>();
    for (const t of targets) {
      seen.add(t.key);
      let m = this.movers.get(t.key);
      if (!m) {
        m = this.make(t);
        this.movers.set(t.key, m);
        this.placed.reset++;
        continue;
      }
      const before = m.target;
      m.target = t;
      // Paused, a member the view tells nothing new of stays where it is drawn: pausing moves nobody.
      if (now && !reset && !this.reduced && sameTarget(before, t)) continue;
      if (now) {
        const x = m.x;
        const y = m.y;
        this.place(m, t);
        if (Math.hypot(m.x - x, m.y - y) > THERE || before.onWay !== t.onWay) {
          if (reset) this.placed.reset++;
          else if (this.reduced) this.placed.reduced++;
          else this.placed.paused++;
        }
        continue;
      }
      if (t.onWay && t.way) {
        const same = before.onWay && before.way?.key === t.way.key;
        const sNow = same ? m.fromS + (m.toS - m.fromS) * this.share(m) : t.along;
        m.fromS = Math.min(sNow, t.along);
        m.toS = t.along;
        m.t0 = this.clock;
        m.pace = Math.max(WALK_PACE * time.speed * 0.25, Math.abs(m.toS - m.fromS) / this.tickSeconds());
        if (m.toS > m.fromS) m.game = (m.toS - m.fromS) / this.tickSeconds();
        else if (m.game <= 0) m.game = WALK_PACE * time.speed * 0.25;
        if (!same) {
          // Onto a new stretch: the figure walks onto its line where it meets the game's point (`intercept`).
          m.joinS = this.intercept(m, t.way, t.along, t.index);
          m.joinLane = this.laneFor(t.way, m.joinS, t.index);
          this.routeTo(m, this.wayPoint(t.way, m.joinS, m.joinLane, t.index));
        }
      } else if (t.onWay) {
        // A walk the view gives no stretch for (decision 193: straight across a zone): the game's
        // point, eased over the tick from where the last one had got to.
        const k = this.share(m);
        const fx = before.onWay ? m.fromX + (m.toX - m.fromX) * k : m.x;
        const fy = before.onWay ? m.fromY + (m.toY - m.fromY) * k : m.y;
        m.fromX = fx;
        m.fromY = fy;
        m.toX = t.x;
        m.toY = t.y;
        m.t0 = this.clock;
        m.pace = Math.max(WALK_PACE * time.speed * 0.25, Math.hypot(t.x - fx, t.y - fy) / this.tickSeconds());
        if (m.mode === 'spot') this.routeTo(m, { x: fx, y: fy });
        else if (m.mode !== 'route') m.mode = 'way';
      } else {
        const moved = Math.hypot(t.x - before.x, t.y - before.y) > THERE || before.onWay;
        if (moved || m.mode === 'way') this.routeTo(m, { x: t.x, y: t.y });
      }
    }
    for (const key of [...this.movers.keys()]) if (!seen.has(key)) this.movers.delete(key);
  }

  /** What a figure walks round changed (the hull rose, the gear moved): every line being walked to a spot or onto a way is sought again from where the figure is. */
  reroute(affected: (path: Path) => boolean = () => true): void {
    for (const m of this.movers.values()) {
      if (m.mode !== 'route' || !m.route || !affected(m.route)) continue;
      const n = m.route.xs.length;
      this.routeTo(m, { x: m.route.xs[n - 1] as number, y: m.route.ys[n - 1] as number });
    }
  }

  /** Moves every figure on by `dt` real seconds; pushes them apart. Returns whether any figure moved or faded. */
  advance(dt: number): boolean {
    const running = this.time.running && !this.reduced;
    if (running) this.clock += dt;
    let moving = false;
    for (const m of this.movers.values()) {
      const t = m.target;
      const bx = m.x;
      const by = m.y;
      if (running) this.step(m, dt);
      const dx = m.x - bx;
      const dy = m.y - by;
      const step = Math.hypot(dx, dy);
      const d = m.drawn;
      const atSpot = m.mode === 'spot';
      const onRoute = atSpot && t.route !== null;
      // Walking: on a way while the game's point moves (also in a frame between two ticks), or on the way to a spot.
      const walking = running && (m.mode === 'way' ? !t.held && (Math.abs(m.toS - m.fromS) > 1e-6 || step > 1e-6) : step > 1e-7);
      m.walking = walking;
      if (walking && step > 1e-7) {
        const want = Math.atan2(dx, dy);
        d.rotation = wrap(d.rotation + Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, wrap(want - d.rotation))));
      } else if (running && atSpot && !onRoute) {
        d.rotation = wrap(d.rotation + Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, wrap(t.rotation - d.rotation))));
      }
      if (walking) {
        const move = onRoute ? t.move : t.onWay ? t.walkMove : 'walk';
        d.move = move;
        // The clip at the rate of an ordinary walk at the way's pace, faster or slower by as much as the
        // figure goes faster (catching up) or slower (through a cut end's approach) than that pace.
        const normal = t.onWay ? Math.max(m.pace, WALK_PACE * this.time.speed) : WALK_PACE * this.time.speed;
        const ground = step / Math.max(dt, 1e-6);
        d.rate = onRoute ? 1 : Math.min(RATE_MAX * CATCH_UP, Math.max(RATE_MIN, (clipRate(normal / M, this.clipSpeed[move] ?? 0.6) * ground) / normal));
      } else if (!running) {
        // Paused: each figure keeps its movement and eases into its calm frame (figures.ts); nothing changes clip.
        d.rate = 1;
      } else {
        d.move = t.onWay ? 'stand' : atSpot ? t.move : 'stand';
        d.rate = 1;
      }
      d.calm = !running;
      if (step > 0) moving = true;
    }
    this.settle(dt, !running);
    // The land under each figure: shown, or the figure fades away.
    for (const m of this.movers.values()) {
      const d = m.drawn;
      m.alphaGoal = this.ground.shown(d.x, d.y) ? 1 : 0;
      if (d.alpha !== m.alphaGoal) {
        moving = true;
        if (this.reduced || !this.time.running) d.alpha = this.reduced ? m.alphaGoal : d.alpha;
        if (!this.reduced) d.alpha = Math.min(1, Math.max(0, d.alpha + Math.sign(m.alphaGoal - d.alpha) * (dt / FADE_S)));
      }
    }
    return moving || [...this.movers.values()].some((m) => m.walking);
  }

  /** Whether any figure walks or fades (the map then asks for frames). */
  get busy(): boolean {
    for (const m of this.movers.values()) if (m.walking || m.mode === 'route' || m.drawn.alpha !== m.alphaGoal) return true;
    return false;
  }

  /** One frame of a figure's walk; returns the pace it walked at (scene units a second). */
  private step(m: Mover, dt: number): number {
    const t = m.target;
    const walkPace = WALK_PACE * this.time.speed;
    if (m.mode === 'route' && m.route) {
      // Onto a way the figure catches up with the game's point, but comes no sooner than the game's
      // point to where it joins the way (it would have to wait there): no slower than two thirds of the
      // way's pace; to a spot it walks.
      let pace = walkPace;
      if (t.onWay) {
        const most = Math.max(m.pace, walkPace) * CATCH_UP;
        pace = most;
        // The game's own pace on the way (m.pace is never below a quarter of a walk).
        const game = m.game;
        if (t.way && game > 0) {
          const goal = m.fromS + (m.toS - m.fromS) * this.share(m);
          const left = (m.joinS - goal) / game;
          if (left > 0) pace = Math.min(most, Math.max((game * 2) / 3, (m.route.length - m.routeS) / left));
        }
      }
      m.routeS = Math.min(m.route.length, m.routeS + pace * dt);
      pointAt(m.route, m.routeS, scratch);
      m.x = scratch.x;
      m.y = scratch.y;
      if (m.routeS >= m.route.length - 1e-9) {
        m.route = null;
        if (t.onWay && t.way) {
          m.mode = 'way';
          m.s = m.joinS;
          m.lane = m.joinLane;
        } else m.mode = t.onWay ? 'way' : 'spot';
      }
      return pace;
    }
    if (m.mode === 'way') {
      if (!t.way) {
        // No stretch: the game's point, eased over the tick (never beyond it).
        const k = this.share(m);
        const gx = m.fromX + (m.toX - m.fromX) * k;
        const gy = m.fromY + (m.toY - m.fromY) * k;
        m.drawn.goalX = gx;
        m.drawn.goalY = gy;
        this.stepTo(m, gx, gy, Math.max(m.pace, walkPace) * CATCH_UP * dt);
        return m.pace;
      }
      const goal = m.fromS + (m.toS - m.fromS) * this.share(m);
      const pace = Math.max(m.pace, walkPace) * CATCH_UP;
      const most = pace * dt;
      const was = m.s;
      // Never back along the way: a figure that met the way a little ahead of the game's point waits for it.
      if (m.s < goal) m.s = Math.min(goal, m.s + most);
      // The lane the land allows here and a little ahead, eased: never more sideways than forwards.
      const want = this.laneFor(t.way, m.s, t.index);
      const laneStep = Math.max(walkPace * dt, Math.abs(m.s - was));
      m.lane = m.lane < want ? Math.min(want, m.lane + laneStep) : Math.max(want, m.lane - laneStep);
      const p = this.wayPoint(t.way, m.s, m.lane, t.index);
      m.x = p.x;
      m.y = p.y;
      m.drawn.goalX = p.x;
      m.drawn.goalY = p.y;
      return Math.min(pace, Math.abs(goal - m.s) / Math.max(dt, 1e-6) + m.pace);
    }
    // At the spot: the carrier's to and fro, or standing.
    if (t.route && t.route.length >= 2) this.walkRoute(m, t.route, dt);
    return 0;
  }

  private tickSeconds(): number {
    return TICK_S / this.time.speed;
  }

  /** How far through the tick's stretch the figure's goal is, 0 to 1. */
  private share(m: Mover): number {
    return Math.min(1, Math.max(0, (this.clock - m.t0) / this.tickSeconds()));
  }

  private stepTo(m: Mover, gx: number, gy: number, most: number): void {
    const dx = gx - m.x;
    const dy = gy - m.y;
    const d = Math.hypot(dx, dy);
    if (d <= most || d < 1e-9) {
      m.x = gx;
      m.y = gy;
    } else {
      m.x += (dx / d) * most;
      m.y += (dy / d) * most;
    }
  }

  /**
   * Where a figure at its own point meets the game's point on a way's line (`along` now), straight
   * across (the line it walks there may be a little longer: it then catches up along the way): the
   * first point it reaches at the way's own pace no later than the game's point does; else the first
   * it reaches so at `CATCH_UP` times that pace; where it cannot meet it on this walk, the point it
   * reaches least late after the game's point.
   */
  private intercept(m: Mover, way: WayLine, along: number, index: number): number {
    const start = Math.min(way.s1, Math.max(way.s0, along));
    let best = start;
    let least = Infinity;
    let quick = -1;
    for (let s = start; s <= way.s1 + 1e-9; s += ROOM_STEP) {
      const p = this.wayPoint(way, s, laneOf(index), index);
      const d = Math.hypot(p.x - m.x, p.y - m.y);
      // At the way's own pace: there when the game's point is (it walks at about its pace, never waits long).
      if (d <= s - along) return s;
      // How much later than the game's point the figure gets there at CATCH_UP (negative: sooner).
      const late = d / CATCH_UP - (s - along);
      if (late <= 0 && quick < 0) quick = s;
      if (late < least) {
        least = late;
        best = s;
      }
    }
    // Only by hurrying: the first point it meets it at; too far off to meet it on this walk: the point it reaches least late.
    return quick >= 0 ? quick : best;
  }

  /** The lane a member keeps at a point of a way's line: its own where the land beside the line is open here and a little ahead, else less, else none. */
  private laneFor(way: WayLine, s: number, index: number): number {
    const full = laneOf(index);
    // The least room from here to a little ahead (and a step behind, where the figure is now).
    const n = way.room.length;
    const from = Math.max(0, Math.floor((Math.max(way.s0, s) - way.s0) / ROOM_STEP) - 1);
    const to = Math.min(n - 1, Math.ceil((Math.min(way.s1, s + LANE_AHEAD) - way.s0) / ROOM_STEP) + 1);
    let room = ROOM_MOST;
    for (let k = from; k <= to; k++) room = Math.min(room, way.room[k] as number);
    for (const lane of [full, full / 2, LANE_FIRST]) if (lane <= room) return lane;
    return 0;
  }

  /** A point of a way's line at `s`, stepped aside where it must be (`side`), with a lane to its right. */
  private wayPoint(way: WayLine, s: number, lane: number, index: number): { x: number; y: number } {
    void index;
    const at = Math.min(way.s1, Math.max(way.s0, s));
    directionAt(way.path, at, TURN_HALF, scratch);
    const off = sideAt(way, at) + lane;
    return { x: scratch.x - scratch.dy * off, y: scratch.y + scratch.dx * off };
  }

  /** The direction a figure goes (along its way's line or its route), or faces where it stands. */
  private directionOf(m: Mover): { x: number; y: number } {
    if (m.mode === 'route' && m.route && m.route.length > 0) {
      pointAt(m.route, m.routeS, scratch);
      return { x: scratch.dx, y: scratch.dy };
    }
    if (m.mode === 'way' && m.target.way) {
      directionAt(m.target.way.path, m.s, TURN_HALF, scratch);
      return { x: scratch.dx, y: scratch.dy };
    }
    return { x: Math.sin(m.drawn.rotation), y: Math.cos(m.drawn.rotation) };
  }

  /** Sets a figure walking the line to a point (straight where it is open). */
  private routeTo(m: Mover, to: { x: number; y: number }): void {
    if (Math.hypot(to.x - m.x, to.y - m.y) <= THERE) {
      m.route = null;
      m.mode = m.target.onWay ? 'way' : 'spot';
      if (m.target.onWay && m.target.way) {
        m.s = m.joinS;
        m.lane = m.joinLane;
      }
      return;
    }
    this.routes++;
    m.route = this.ground.route(m.x, m.y, to.x, to.y);
    m.routeS = 0;
    m.mode = 'route';
  }

  /** The carrier's to and fro at its place, at the carrying clip's own pace (a loop that stands for the work). */
  private walkRoute(m: Mover, route: readonly { readonly x: number; readonly y: number }[], dt: number): void {
    const lengths: number[] = [];
    let total = 0;
    for (let i = 1; i < route.length; i++) {
      const l = Math.hypot((route[i] as { x: number }).x - (route[i - 1] as { x: number }).x, (route[i] as { y: number }).y - (route[i - 1] as { y: number }).y);
      lengths.push(l);
      total += l;
    }
    if (total <= 0) return;
    m.walked += dt * (this.clipSpeed['carry'] ?? 0.44) * M;
    const t = m.walked % (2 * total);
    const back = t > total;
    let s = back ? 2 * total - t : t;
    let i = 0;
    while (i < lengths.length - 1 && s > (lengths[i] as number)) s -= lengths[i++] as number;
    const a = route[i] as { x: number; y: number };
    const b = route[i + 1] as { x: number; y: number };
    const k = s / ((lengths[i] as number) || 1);
    m.x = a.x + (b.x - a.x) * k;
    m.y = a.y + (b.y - a.y) * k;
  }

  private make(t: MemberTarget): Mover {
    const drawn: DrawnMember = { key: t.key, x: t.x, y: t.y, rotation: 0, move: 'stand', rate: 1, calm: !this.time.running || this.reduced, alpha: 1, phase: t.phase, goalX: t.x, goalY: t.y, placed: 0 };
    const m: Mover = { target: t, mode: 'spot', x: t.x, y: t.y, s: 0, fromX: t.x, fromY: t.y, toX: t.x, toY: t.y, fromS: 0, toS: 0, t0: this.clock, pace: 0, game: 0, lane: 0, route: null, routeS: 0, joinS: 0, joinLane: 0, walked: 0, walking: false, ox: 0, oy: 0, drawn, alphaGoal: 1 };
    this.place(m, t);
    // A figure that comes on land the map does not show is not drawn there (first view: at once).
    drawn.alpha = this.ground.shown(m.x, m.y) ? 1 : 0;
    m.alphaGoal = drawn.alpha;
    drawn.x = m.x;
    drawn.y = m.y;
    return m;
  }

  /** Places a figure at once where the view says, turned as it stands there. */
  private place(m: Mover, t: MemberTarget): void {
    m.route = null;
    m.t0 = this.clock;
    m.pace = 0;
    m.walking = false;
    m.walked = 0;
    const d = m.drawn;
    d.placed++;
    if (t.onWay && t.way) {
      m.mode = 'way';
      m.s = m.fromS = m.toS = t.along;
      m.lane = this.laneFor(t.way, t.along, t.index);
      const p = this.wayPoint(t.way, t.along, m.lane, t.index);
      m.x = p.x;
      m.y = p.y;
    } else {
      m.mode = t.onWay ? 'way' : 'spot';
      m.x = m.fromX = m.toX = t.x;
      m.y = m.fromY = m.toY = t.y;
      m.lane = 0;
    }
    d.goalX = m.x;
    d.goalY = m.y;
    // Drawn there at once (the next frame pushes it apart from the others, as it does any figure placed).
    m.ox = 0;
    m.oy = 0;
    d.x = m.x;
    d.y = m.y;
    if (t.onWay && t.way) {
      // Facing along the line drawn for the stretch where it stands on it.
      directionAt(t.way.path, m.s, TURN_HALF, scratch);
      d.rotation = Math.atan2(scratch.dx, scratch.dy);
    } else if (t.onWay) {
      if (t.dx !== 0 || t.dy !== 0) d.rotation = Math.atan2(t.dx, t.dy);
    } else d.rotation = t.rotation;
    // Placed while paused or for reduced motion: a walker holds its walk's calm frame, a worker its work's.
    d.move = t.onWay ? (t.held ? 'stand' : t.walkMove) : t.move;
    d.rate = 1;
    d.phase = t.phase;
  }

  /**
   * Where each figure is drawn: its own point, pushed apart from the others (a figure at rest gives
   * way less than one that walks) where the land there is open, across their line or else along it.
   */
  private settle(dt: number, snap: boolean): void {
    const list = [...this.movers.values()].sort((a, b) => a.target.index - b.target.index);
    const pts = list.map((m) => ({ x: m.x, y: m.y, w: m.walking ? 1 : 0.35 }));
    const cost = (x: number, y: number): number => this.ground.cost(x, y);
    const near = new Set<string>();
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i] as { x: number; y: number; w: number };
          const b = pts[j] as { x: number; y: number; w: number };
          const dx0 = b.x - a.x;
          const dy0 = b.y - a.y;
          const d0 = Math.hypot(dx0, dy0);
          if (d0 >= APART) continue;
          const mi = list[i] as Mover;
          const along = this.directionOf(mi);
          // Apart along the line between them (the side each was first pushed to, kept while they are
          // near: two who pass each other never swap sides in the push), or across the way they go;
          // where the land there is not open, along it instead (one behind the other, as on a narrow bound).
          const pair = `${mi.target.key}+${(list[j] as Mover).target.key}`;
          const dirs: { x: number; y: number }[] = [];
          const kept = this.pairs.get(pair);
          if (kept) dirs.push(kept.dir);
          else {
            // Across the way the first goes, to the side the second already is; else the line between them.
            const ax = -along.y;
            const ay = along.x;
            const side = dx0 * ax + dy0 * ay >= 0 ? 1 : -1;
            dirs.push({ x: ax * side, y: ay * side });
            if (d0 > 1e-9) dirs.push({ x: dx0 / d0, y: dy0 / d0 });
          }
          dirs.push(along);
          near.add(pair);
          // Each pushed half way, else one of them the whole way: where neither lands on walled
          // ground, a field's rows or tar.
          const ok = (x: number, y: number, from: { x: number; y: number }): boolean => {
            const c = cost(x, y);
            return c < WALLED || c <= cost(from.x, from.y);
          };
          let moved = false;
          for (const dir of dirs) {
            const proj = dx0 * dir.x + dy0 * dir.y;
            // A kept side holds: the second is pushed to it even where it has drifted past the first.
            const sign = kept && dir === kept.dir ? 1 : proj >= 0 ? 1 : -1;
            const push = APART - Math.min(Math.max(sign * proj, -APART), APART);
            const wa = a.w / (a.w + b.w);
            for (const share of [wa, 1, 0]) {
              const ax = a.x - dir.x * sign * push * share;
              const ay = a.y - dir.y * sign * push * share;
              const bx = b.x + dir.x * sign * push * (1 - share);
              const by = b.y + dir.y * sign * push * (1 - share);
              if (!ok(ax, ay, a) || !ok(bx, by, b)) continue;
              a.x = ax;
              a.y = ay;
              b.x = bx;
              b.y = by;
              moved = true;
              break;
            }
            if (moved) {
              if (!kept && dir !== along) this.pairs.set(pair, { dir: { x: dir.x * sign, y: dir.y * sign } });
              break;
            }
          }
        }
      }
    }
    // A pair kept while the two stay near (twice APART); forgotten once they are apart.
    for (const [key, p] of this.pairs) {
      if (near.has(key)) continue;
      const [a, b] = key.split('+').map((k) => this.movers.get(k as string));
      if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) > 2 * APART) this.pairs.delete(key);
      void p;
    }
    // The push eases in and out (never a jump): at most as far a frame as a figure walks in it, at least a little.
    const most = Math.max(WALK_PACE * this.time.speed, WALK_PACE) * dt * PUSH_EASE;
    list.forEach((m, i) => {
      const p = pts[i] as { x: number; y: number };
      if (snap) {
        m.ox = p.x - m.x;
        m.oy = p.y - m.y;
      } else {
        const wx = p.x - m.x - m.ox;
        const wy = p.y - m.y - m.oy;
        const d = Math.hypot(wx, wy);
        const k = d > most ? most / d : 1;
        m.ox += wx * k;
        m.oy += wy * k;
      }
      m.drawn.x = m.x + m.ox;
      m.drawn.y = m.y + m.oy;
      if (m.mode !== 'way') {
        m.drawn.goalX = m.target.onWay ? m.drawn.goalX : m.target.x;
        m.drawn.goalY = m.target.onWay ? m.drawn.goalY : m.target.y;
      }
    });
  }
}
