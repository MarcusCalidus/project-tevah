/**
 * Timber moved by hand on the map of the game in real time (step 25c, decision 130): what each of the
 * eight pulls on a rope, and where it lies, frame by frame. Pure: no three.js and no DOM, so that the
 * unit tests run it beside the engine and the motion (rt-motion.ts); rt-loads-draw.ts draws what
 * `shown` says.
 *
 * - **What is pulled** is read from the view alone (art/rt-family.ts `timberShown`): a load of logs is
 *   one log on the ground, or with log sledges learned the laden sledge; with sledges learned, a member
 *   the view tells is going to fetch logs pulls the empty sledge out.
 * - **Where it lies** follows the figure as drawn, never the engine's point: every figure leaves a trail
 *   of the points it was drawn at, and the thing pulled lies on that trail behind it. Its front end (the
 *   log's, the sledge's bridle) is the trail's point at a rope's length (`TOW`) from the figure, and moves
 *   on along the trail only when the rope is taut (a figure that stops or turns back does not push it);
 *   its back end is the trail's point a body's length (`LOG_LENGTH`, the sledge's) behind the front.
 *   So it trails where the figure has walked, round every bend. Where the way turns back on itself
 *   (a figure that turns right round) that point would leap; there an end goes straight towards it, no
 *   faster than `CATCH` times what pulls it, and the body swings round (`swinging`) until it is on the
 *   trail again.
 * - **Taking up and laying down** happen where the figure as drawn is, not where the engine's point is:
 *   when the view tells a load taken up (or laid down), the change waits until the figure comes to that
 *   place, or as near as it comes (its distance to it grows again). A load laid down fades away where it
 *   lies over `FADE_S` (CONTRIBUTING section 4: nothing pops). A load taken up lies where the figure took
 *   it and comes in once the figure has set off from it (`SET_OFF`), along the way it set off (`lay`).
 * - **Placed at once** (the first view, a return, a loaded game, a view while paused, reduced motion:
 *   `DrawnMember.placed`), a figure's trail starts afresh along the way behind it (rt-motion.ts `behind`),
 *   and whatever it pulls is there at once.
 * - Only the view and the figures as drawn are read, and what a step costs (rt-poses.ts `cost`, which
 *   holds hidden land as open land), so nothing of hidden land shows in where a thing lies.
 */

import { timberShown } from '../art/rt-family.ts';
import type { TimberProp, TimberShown } from '../art/rt-family.ts';
import { LOG_LENGTH, LOG_RADIUS, PULL_SIDE, SLEDGE, TOW } from '../art/rt-timber.ts';
import type { RtView } from '../sim/index.ts';
import { sceneOfMm } from './coords.ts';
import type { DrawnMember, MotionMove } from './rt-motion.ts';
import { FADE_S } from './rt-motion.ts';
import { WALLED } from './rt-paths.ts';
import type { Trunks } from './rt-trunks.ts';

/** Scene units per metre (a hex, 20 m, is one unit). */
const M = 1 / 20;
/** The rope's reach on the ground, and each prop's length from where the rope is fastened to its back end, scene units. */
export const TOW_UNITS = TOW * M;
export const BODY_UNITS: Readonly<Record<TimberProp, number>> = { log: LOG_LENGTH * M, sledge: SLEDGE.end * M };
/** How far a figure walks before its trail takes another point, scene units (20 cm). */
const TRAIL_STEP = 0.2 * M;
/** How much trail is kept behind the front end (a body's length and a little more), scene units. */
const TRAIL_KEEP = (SLEDGE.end + 2) * M;
/** The most points a trail holds (it is pruned long before). */
const TRAIL_CAP = 512;
/** A taking up or laying down happens once the figure is this near the place (scene units, 3 m), or as near as it comes: its distance grows again by `PASS`. */
const NEAR = 3 * M;
const PASS = 1 * M;
/** How many times faster than its figure the front end (and than the front the back end) may move to its point on the trail, and by how much more in a frame (5 mm); beyond that it is pulled straight. */
export const CATCH = 6;
export const CATCH_LEAST = 0.005 * M;
/** How far a figure goes from where it took a thing up before the thing is shown behind it, scene units (60 cm). */
export const SET_OFF = 0.6 * M;
/** Half the width of each prop as it lies, and how far round another member's middle its place reaches (for the tests' count), scene units. */
export const HALF_WIDTH: Readonly<Record<TimberProp, number>> = { log: LOG_RADIUS * M, sledge: (SLEDGE.half + SLEDGE.runnerWidth / 2) * M };
export const MEMBER_REACH = 0.25 * M;
/**
 * A figure that turns back (step 25c, round 3): the rope is slack once the thing lies ahead of it (the
 * cosine of the angle between its facing and the thing's front end over `SLACK_AHEAD`, and short of a
 * rope's length by `SLACK_SHORT`), and it walks plainly, the rope on the ground, until the thing is behind
 * it again (the cosine under `SLACK_BEHIND`) or the rope is taut.
 */
const SLACK_AHEAD = -0.3;
const SLACK_BEHIND = -0.6;
const SLACK_SHORT = 0.25 * M;
/** How far from the line a figure walks the thing gives way to it (half its width and this), how far ahead it looks, and how much faster than the figure it moves aside. */
export const GIVE_CLEAR = 0.35 * M;
const GIVE_LOOK = TOW_UNITS + 0.5 * M;
const GIVE_RATE = 1;

/** What one member pulls, where it lies and how far it is faded in, for the drawing (rt-loads-draw.ts) and the tests. */
export interface TowShown {
  readonly key: string;
  /** The thing pulled, or null. */
  prop: TimberProp | null;
  /** 0 to 1: how far the thing is faded in, and the logs on a sledge. */
  alpha: number;
  laden: number;
  /** The front end (where the rope is fastened) and the back end on the ground, scene units. */
  fx: number;
  fy: number;
  bx: number;
  by: number;
  /** Whether the figure holds the rope now (the pulling movement is shown). */
  pulling: boolean;
  /** 0 to 1: how far its figure is drawn (rt-motion.ts `alpha`: a figure on land the map does not show fades), and so the thing too. */
  seen: number;
  /** Whether an end is swinging round to the trail now (a turn back): it is then off the way walked for a moment. */
  swinging: boolean;
  /** Where its figure is drawn and which way it faces (rt-motion.ts `DrawnMember`), for the rope's way round it. */
  px: number;
  py: number;
  rot: number;
}

/** A trail of points a figure was drawn at, oldest first, with the length walked to each (scene units). */
class Trail {
  readonly xs = new Float64Array(TRAIL_CAP);
  readonly ys = new Float64Array(TRAIL_CAP);
  readonly arc = new Float64Array(TRAIL_CAP);
  start = 0;
  length = 0;

  clear(): void {
    this.start = 0;
    this.length = 0;
  }

  /** The i-th point from the oldest. */
  x(i: number): number {
    return this.xs[(this.start + i) % TRAIL_CAP] as number;
  }
  y(i: number): number {
    return this.ys[(this.start + i) % TRAIL_CAP] as number;
  }
  s(i: number): number {
    return this.arc[(this.start + i) % TRAIL_CAP] as number;
  }

  push(x: number, y: number): void {
    const last = this.length - 1;
    const s = this.length === 0 ? 0 : this.s(last) + Math.hypot(x - this.x(last), y - this.y(last));
    if (this.length === TRAIL_CAP) {
      this.start = (this.start + 1) % TRAIL_CAP;
      this.length--;
    }
    const k = (this.start + this.length) % TRAIL_CAP;
    this.xs[k] = x;
    this.ys[k] = y;
    this.arc[k] = s;
    this.length++;
  }

  /** Drops the oldest points while the next one is still before `s`. */
  prune(s: number): void {
    while (this.length > 2 && this.s(1) < s) {
      this.start = (this.start + 1) % TRAIL_CAP;
      this.length--;
    }
  }
}

interface Tow {
  readonly key: string;
  /** What the view tells now, and the tick it was told. */
  told: TimberShown;
  /** A change the view told that waits for the figure: taking up or laying down, at the engine's point then. */
  pending: { readonly kind: 'take' | 'lay'; readonly x: number; readonly y: number; least: number } | null;
  readonly trail: Trail;
  /** How far along the trail the front end is (its arc length). */
  front: number;
  /** Where a thing taken up waits for its figure to set off (not shown yet), or null. */
  setOff: { readonly x: number; readonly y: number } | null;
  /** Whether the front or the back end is off its point on the trail (swinging round, or lying where a swing left it while the rope is slack). */
  frontOff: boolean;
  backOff: boolean;
  /** Whether the rope is slack with the thing ahead of its figure, which then walks plainly (`SLACK_AHEAD`). */
  slack: boolean;
  /** How far along the trail the point is that the back end lies towards (NaN: to be found afresh). */
  back: number;
  placed: number;
  /** Where the figure was drawn in the frame before (how far it moved bounds how far the front may move on). */
  lastX: number;
  lastY: number;
  shown: TowShown;
  /** What it fades to. */
  alphaGoal: number;
  ladenGoal: number;
  /** The prop to show once the one shown has faded away (a change of prop, the skill learned under way). */
  next: TimberProp | null;
}

/** What the loads read of the land: what a step costs (rt-paths.ts `Cost`; hidden land is open land). */
export interface LoadsGround {
  cost(x: number, y: number): number;
}

/** The eight's timber, from the views and the figures as drawn. */
export class TimberLoads {
  private readonly tows = new Map<string, Tow>();
  private readonly ground: LoadsGround;
  /** For the tests and the numbers: trails started afresh, takings up and layings down done, the trail points walked in searches, and straight pulls round a turn back. */
  readonly counts = { reseeds: 0, takes: 0, lays: 0, steps: 0, straight: 0, stopped: 0 };
  private trunks: Pick<Trunks, 'nearSegment'> | null = null;

  constructor(ground: LoadsGround) {
    this.ground = ground;
  }

  /** Everyone's timber now, in the order the members came. */
  shown(): readonly TowShown[] {
    return [...this.tows.values()].map((t) => t.shown);
  }

  /** Whether a prop is fading (the map then asks for frames). */
  get busy(): boolean {
    for (const t of this.tows.values()) if (t.shown.alpha !== t.alphaGoal || t.shown.laden !== t.ladenGoal) return true;
    return false;
  }

  /**
   * A new view: what each member pulls, from the view alone (art/rt-family.ts `timberShown`). With
   * `reset` (the first view, a return, a loaded game) what is told is shown at once.
   */
  setView(view: RtView, reset: boolean): void {
    const seen = new Set<string>();
    for (const m of view.members) {
      seen.add(m.id);
      const want = timberShown(m, view);
      let t = this.tows.get(m.id);
      if (!t) {
        t = this.make(m.id);
        this.tows.set(m.id, t);
        reset = true;
      }
      const before = t.told;
      t.told = want;
      if (reset) {
        t.pending = null;
        t.setOff = null;
        this.showAt(t, want, 1);
        // Where it lies comes from the trail, started afresh along the way behind the figure in the next frame.
        t.placed = -1;
        continue;
      }
      if (before.prop === want.prop && before.laden === want.laden) continue;
      const at = sceneOfMm(m.point);
      // More on it than before (a load taken up; the empty sledge taken out): taking up. Less: laying down.
      const more = (want.laden && !before.laden) || (before.prop === null && want.prop !== null);
      t.pending = { kind: more ? 'take' : 'lay', x: at.x, y: at.z, least: Infinity };
    }
    for (const key of [...this.tows.keys()]) if (!seen.has(key)) this.tows.delete(key);
  }

  /** The trunks the map draws (rt-trunks.ts): a body swinging round stops at one. */
  useTrunks(trunks: Pick<Trunks, 'nearSegment'> | null): void {
    this.trunks = trunks;
  }

  /** Whether a body lying from (fx, fy) to (bx, by), drawn `PULL_SIDE` to the right of that line, would lie on a tree's trunk or walled ground. */
  private blocked(fx: number, fy: number, bx: number, by: number, prop: TimberProp): boolean {
    const ax = fx - bx;
    const ay = fy - by;
    const al = Math.hypot(ax, ay) || 1;
    const sx = (-ay / al) * PULL_SIDE * M;
    const sy = (ax / al) * PULL_SIDE * M;
    if (this.trunks?.nearSegment(fx + sx, fy + sy, bx + sx, by + sy, HALF_WIDTH[prop])) return true;
    for (let k = 1; k <= 8; k++) if (this.ground.cost(fx + sx + ((bx - fx) * k) / 8, fy + sy + ((by - fy) * k) / 8) >= WALLED) return true;
    return false;
  }

  /** Everything forgotten (a return to an earlier tick, a loaded game): the next view shows what it tells at once. */
  forget(): void {
    this.tows.clear();
  }

  /**
   * One frame: the trails grow with the figures as drawn, a waiting change happens where the figure
   * comes to its place, the thing pulled follows its figure, and fades move on (at once for `instant`:
   * reduced motion, a still map). `behind` gives points behind a figure placed at once (rt-motion.ts `behind`).
   */
  advance(dt: number, family: readonly DrawnMember[], behind: (key: string, length: number, step: number) => readonly { x: number; y: number }[], instant: boolean): void {
    for (const d of family) {
      const t = this.tows.get(d.key);
      if (!t) continue;
      if (d.placed !== t.placed) {
        t.placed = d.placed;
        if (t.setOff) {
          // Placed at once before it set off: the thing is there at once, behind it.
          t.setOff = null;
          t.alphaGoal = 1;
          t.shown.alpha = 1;
        }
        this.reseed(t, d, behind);
        // A change that waited is done at once with the figure placed.
        if (t.pending) this.happen(t, d, true);
      } else this.walked(t, d);
      if (t.pending) {
        const p = t.pending;
        const dist = Math.hypot(d.x - p.x, d.y - p.y);
        p.least = Math.min(p.least, dist);
        if (dist <= NEAR || dist > p.least + PASS) this.happen(t, d, instant);
      }
      if (t.setOff && Math.hypot(d.x - t.setOff.x, d.y - t.setOff.y) >= SET_OFF) {
        t.alphaGoal = 1;
        this.lay(t, d, t.setOff);
      }
      this.fade(t, d, dt, instant);
      if (t.shown.prop && !t.setOff) this.follow(t, d);
      this.slackness(t, d);
      t.shown.px = d.x;
      t.shown.py = d.y;
      t.shown.rot = d.rotation;
      t.lastX = d.x;
      t.lastY = d.y;
      t.shown.pulling = t.shown.prop !== null && t.alphaGoal > 0;
      t.shown.seen = d.alpha;
    }
  }

  /**
   * The movement a figure shows on its walk: pulling while it holds a rope, plainly walking while it
   * holds none (the view's walk with a load is shown as the pull only once the figure has taken it up).
   */
  moveOf(d: DrawnMember): MotionMove {
    if (d.move !== 'walk' && d.move !== 'drag') return d.move;
    const t = this.tows.get(d.key);
    return t?.shown.pulling && !t.slack ? 'drag' : 'walk';
  }

  /** Whether the rope is slack with the thing ahead of the figure (it turned back): see `SLACK_AHEAD`. */
  private slackness(t: Tow, d: DrawnMember): void {
    const sh = t.shown;
    if (!sh.prop || t.setOff) {
      t.slack = false;
      return;
    }
    const vx = sh.fx - d.x;
    const vy = sh.fy - d.y;
    const r = Math.hypot(vx, vy);
    const ahead = r > 1e-9 ? (vx * Math.sin(d.rotation) + vy * Math.cos(d.rotation)) / r : 0;
    if (!t.slack) t.slack = ahead > SLACK_AHEAD && r < TOW_UNITS - SLACK_SHORT;
    else if (ahead < SLACK_BEHIND || r >= TOW_UNITS - CATCH_LEAST) t.slack = false;
  }

  private make(key: string): Tow {
    return { key, told: { prop: null, laden: false }, pending: null, trail: new Trail(), setOff: null, front: 0, frontOff: false, backOff: false, slack: false, back: Number.NaN, placed: -1, lastX: Number.NaN, lastY: Number.NaN, shown: { key, prop: null, alpha: 0, laden: 0, fx: 0, fy: 0, bx: 0, by: 0, pulling: false, seen: 1, swinging: false, px: 0, py: 0, rot: 0 }, alphaGoal: 0, ladenGoal: 0, next: null };
  }

  /** Shows what is told, faded in by `alpha` (at once: 1). */
  private showAt(t: Tow, want: TimberShown, alpha: number): void {
    t.shown.prop = want.prop;
    t.next = null;
    t.alphaGoal = want.prop ? 1 : 0;
    t.shown.alpha = want.prop ? alpha : 0;
    t.ladenGoal = want.laden ? 1 : 0;
    t.shown.laden = t.ladenGoal;
    t.shown.pulling = want.prop !== null;
  }

  /** A waiting change happens: the thing (or the logs on a sledge) comes or goes where the figure is. */
  private happen(t: Tow, d: DrawnMember, instant: boolean): void {
    const p = t.pending;
    t.pending = null;
    if (!p) return;
    t.setOff = null;
    const want = t.told;
    if (p.kind === 'take') this.counts.takes++;
    else this.counts.lays++;
    t.ladenGoal = want.laden ? 1 : 0;
    if (want.prop === null) {
      // Laid down: the thing fades where it lies (the stock's pile shows the logs).
      t.alphaGoal = 0;
    } else if (t.shown.prop === null || t.shown.alpha <= 0) {
      // Taken up: the thing lies where the figure took it, along the way the figure sets off, and comes in
      // there once the figure has gone SET_OFF from it (at once if it is placed at once).
      t.shown.prop = want.prop;
      t.shown.alpha = instant ? 1 : 0;
      t.shown.laden = want.laden ? (instant ? 1 : 0) : 0;
      if (instant) {
        t.alphaGoal = 1;
        this.lay(t, d);
      } else {
        t.alphaGoal = 0;
        t.setOff = { x: d.x, y: d.y };
      }
    } else if (t.shown.prop !== want.prop) {
      // Another thing (sledges learned while a log was under way): the one shown goes, then the other comes.
      t.alphaGoal = 0;
      t.next = want.prop;
    } else t.alphaGoal = 1;
    if (instant) {
      t.shown.alpha = t.alphaGoal;
      t.shown.laden = t.ladenGoal;
    }
  }

  private fade(t: Tow, d: DrawnMember, dt: number, instant: boolean): void {
    const s = t.shown;
    const step = instant ? 1 : dt / FADE_S;
    if (s.alpha !== t.alphaGoal) s.alpha = t.alphaGoal > s.alpha ? Math.min(t.alphaGoal, s.alpha + step) : Math.max(t.alphaGoal, s.alpha - step);
    if (s.laden !== t.ladenGoal) s.laden = t.ladenGoal > s.laden ? Math.min(t.ladenGoal, s.laden + step) : Math.max(t.ladenGoal, s.laden - step);
    if (s.alpha <= 0 && t.alphaGoal <= 0 && s.prop !== null && !t.setOff) {
      s.prop = null;
      s.laden = 0;
      if (t.next) {
        const next = t.next;
        t.next = null;
        s.prop = next;
        t.alphaGoal = 1;
        s.laden = t.told.laden ? 1 : 0;
        t.ladenGoal = s.laden;
        this.lay(t, d);
      }
    }
  }

  /** A trail started afresh where a figure was placed at once: along the way behind it, as far as a rope and a body reach. */
  private reseed(t: Tow, d: DrawnMember, behind: (key: string, length: number, step: number) => readonly { x: number; y: number }[]): void {
    this.counts.reseeds++;
    const reach = TOW_UNITS + BODY_UNITS.sledge + TRAIL_STEP;
    const back = behind(d.key, reach, TRAIL_STEP);
    // Only as far back as the land is open: a way's line runs on straight from its start, and may run
    // into a house, the hull or a thing that stands.
    let open = 0;
    while (open < back.length && this.ground.cost((back[open] as { x: number }).x, (back[open] as { y: number }).y) < WALLED) open++;
    t.trail.clear();
    for (let i = open - 1; i >= 0; i--) t.trail.push((back[i] as { x: number }).x, (back[i] as { y: number }).y);
    t.trail.push(d.x, d.y);
    // The front end at a rope's length behind the figure, as far as the trail reaches.
    const last = t.trail.length - 1;
    t.front = Math.max(t.trail.s(0), t.trail.s(last) - TOW_UNITS);
    t.back = Number.NaN;
    t.lastX = Number.NaN;
    // Too little open way behind for the rope and the thing: it lies at the figure, turned off walled ground (`lay`).
    const prop = t.shown.prop;
    if (prop && open * TRAIL_STEP < TOW_UNITS + BODY_UNITS[prop]) this.lay(t, d);
  }

  /** The trail grows with the figure as drawn: a point each `TRAIL_STEP`. */
  private walked(t: Tow, d: DrawnMember): void {
    const tr = t.trail;
    if (tr.length === 0) {
      tr.push(d.x, d.y);
      t.front = 0;
      return;
    }
    const last = tr.length - 1;
    if (Math.hypot(d.x - tr.x(last), d.y - tr.y(last)) >= TRAIL_STEP) tr.push(d.x, d.y);
  }

  /**
   * A thing taken up (or placed where there is no open way behind its figure) lies at the figure, along the way the figure is about to go (towards its goal, else
   * the way it faces), its body behind; turned aside in steps where that would lie on walled ground (a
   * house, the hull, a thing that stands). The trail starts again with it.
   */
  private lay(t: Tow, d: DrawnMember, from?: { x: number; y: number }): void {
    const prop = t.shown.prop;
    if (!prop) return;
    t.setOff = null;
    // Set off: the way the figure went from where it took the thing up. Else towards its goal.
    const at = from ?? d;
    let ux = from ? d.x - from.x : d.goalX - d.x;
    let uy = from ? d.y - from.y : d.goalY - d.y;
    const l = Math.hypot(ux, uy);
    if (l > 0.02 * M) {
      ux /= l;
      uy /= l;
    } else {
      ux = Math.sin(d.rotation);
      uy = Math.cos(d.rotation);
    }
    // Without a place it was taken up at (placed at once, a change of prop under way), its front end lies
    // a step behind the figure (SET_OFF), not under its feet.
    const back = from ? 0 : SET_OFF;
    const body = BODY_UNITS[prop] + back;
    let best = { x: -ux, y: -uy };
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.2, -2.2]) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const bx = -(ux * c - uy * s);
      const by = -(ux * s + uy * c);
      let open = true;
      for (let k = 1; k <= 8 && open; k++) if (this.ground.cost(at.x + bx * body * (k / 8), at.y + by * body * (k / 8)) >= WALLED) open = false;
      if (open) {
        best = { x: bx, y: by };
        break;
      }
    }
    t.trail.clear();
    t.trail.push(at.x + best.x * (body + TRAIL_STEP), at.y + best.y * (body + TRAIL_STEP));
    t.trail.push(at.x + best.x * back, at.y + best.y * back);
    t.front = t.trail.s(1);
    t.trail.push(d.x, d.y);
    t.back = Number.NaN;
    t.lastX = Number.NaN;
  }

  /**
   * The thing pulled follows its figure along the trail. The front end moves on only while the rope is
   * taut, to the first point of the trail within a rope's length of the figure; the back end lies at the
   * point of the trail a body's length behind the front. Where the way turns back on itself (a figure that
   * turns round, or a sharp corner) that point would leap: there the end goes straight towards it, no
   * faster than CATCH times the figure (the front) moves, the body keeping its length, so that it swings
   * round rather than leaps; and never further from the figure than a rope's length (the rope does not
   * stretch: the front end is then pulled straight towards the figure). A body swinging round stops
   * where it would swing into a tree's trunk the map draws or walled ground, keeping its way from the
   * front end until it can swing on.
   */
  private follow(t: Tow, d: DrawnMember): void {
    const tr = t.trail;
    const n = tr.length;
    if (n === 0) return;
    const prop = t.shown.prop as TimberProp;
    const sh = t.shown;
    const fresh = Number.isNaN(t.lastX);
    // The trail's points, and the figure's own point after the last.
    const px = (i: number): number => (i < n ? tr.x(i) : d.x);
    const py = (i: number): number => (i < n ? tr.y(i) : d.y);
    const ps = (i: number): number => (i < n ? tr.s(i) : tr.s(n - 1) + Math.hypot(d.x - tr.x(n - 1), d.y - tr.y(n - 1)));
    const seg = (s: number): number => {
      let i = 0;
      while (i < n - 1 && ps(i + 1) <= s) i++;
      return i;
    };
    const at = (i0: number, s: number, out: { x: number; y: number }): void => {
      const s0 = ps(i0);
      const s1 = ps(i0 + 1);
      const k = s1 > s0 ? Math.min(1, Math.max(0, (s - s0) / (s1 - s0))) : 0;
      out.x = px(i0) + (px(i0 + 1) - px(i0)) * k;
      out.y = py(i0) + (py(i0 + 1) - py(i0)) * k;
    };
    if (t.front < ps(0)) t.front = ps(0);
    if (fresh) t.frontOff = false;
    const c = { x: 0, y: 0 };
    at(seg(t.front), t.front, c);
    // Where the front end is drawn now (on a fresh trail: its point on the trail).
    const ox = fresh ? c.x : sh.fx;
    const oy = fresh ? c.y : sh.fy;
    let fx = ox;
    let fy = oy;
    const reach = Math.hypot(d.x - ox, d.y - oy);
    if (reach > TOW_UNITS) {
      const arc = this.entry(t.front, d.x, d.y, TOW_UNITS, n, px, py, ps);
      at(seg(arc), arc, c);
      const most = CATCH * Math.hypot(d.x - t.lastX, d.y - t.lastY) + CATCH_LEAST;
      if (fresh || Math.hypot(c.x - ox, c.y - oy) <= most) {
        t.front = arc;
        fx = c.x;
        fy = c.y;
        t.frontOff = false;
      } else {
        // Round a turn back: towards that point, straight and no faster than `most`.
        this.counts.straight++;
        t.frontOff = true;
        const l = Math.hypot(c.x - ox, c.y - oy);
        fx = ox + ((c.x - ox) * most) / l;
        fy = oy + ((c.y - oy) * most) / l;
      }
      // The rope never stretches: an end left further than a rope's length from its figure is pulled
      // straight towards it, to a rope's length (no further than the figure itself moved since).
      const r = Math.hypot(fx - d.x, fy - d.y);
      if (r > TOW_UNITS) {
        fx = d.x + ((fx - d.x) * TOW_UNITS) / r;
        fy = d.y + ((fy - d.y) * TOW_UNITS) / r;
      }
    }
    // The back end.
    const body = BODY_UNITS[prop];
    const f = { x: fx, y: fy };
    const goal = this.seedBack(f, seg(t.front), body, px, py, ps, at);
    at(seg(goal), goal, c);
    if (t.frontOff && !fresh && this.clearance(d, fx, fy, c.x, c.y, prop) < HALF_WIDTH[prop] + GIVE_CLEAR) {
      // Pulled straight off the way walked where the way would lay it on its own figure (a turn back
      // past it): the body trails straight away from the figure instead.
      const r = Math.hypot(fx - d.x, fy - d.y) || 1;
      c.x = fx + ((fx - d.x) / r) * body;
      c.y = fy + ((fy - d.y) / r) * body;
    }
    let ex = c.x - fx;
    let ey = c.y - fy;
    let el = Math.hypot(ex, ey);
    if (el < body * 0.999) {
      // The trail is shorter than the body: straight on from its oldest point.
      if (el < 1e-9) {
        ex = -Math.sin(d.rotation);
        ey = -Math.cos(d.rotation);
        el = 1;
      }
      c.x = fx + (ex / el) * body;
      c.y = fy + (ey / el) * body;
    }
    let bx = c.x;
    let by = c.y;
    if (!fresh && !Number.isNaN(t.back) && fx === ox && fy === oy) {
      // The front end lies still (the rope is slack): so does the body, as it lay.
      bx = sh.bx;
      by = sh.by;
    } else if (!fresh && !Number.isNaN(t.back)) {
      const most = CATCH * Math.hypot(fx - ox, fy - oy) + CATCH_LEAST;
      const l = Math.hypot(c.x - sh.bx, c.y - sh.by);
      if (l > most) {
        // Round a turn back the body swings round the front end towards its point, its far end no faster
        // than `most`: the shorter way round, or the other where that would swing it into a trunk, walled
        // ground or nearer its own figure than `GIVE_CLEAR`; where both would, it keeps the way it lay.
        this.counts.straight++;
        t.backOff = true;
        const was = Math.atan2(sh.by - sh.fy, sh.bx - sh.fx);
        let turn = Math.atan2(c.y - fy, c.x - fx) - was;
        turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
        const most1 = most / body;
        const ways = [Math.sign(turn) * Math.min(most1, Math.abs(turn)), -Math.sign(turn) * most1];
        let a = was;
        let kept = true;
        const room = Math.min(HALF_WIDTH[prop] + GIVE_CLEAR, this.clearance(d, fx, fy, fx + Math.cos(was) * body, fy + Math.sin(was) * body, prop));
        for (const way of ways) {
          const ta = was + way;
          const tx = fx + Math.cos(ta) * body;
          const ty = fy + Math.sin(ta) * body;
          if (this.blocked(fx, fy, tx, ty, prop) || this.clearance(d, fx, fy, tx, ty, prop) < room) continue;
          a = ta;
          kept = false;
          break;
        }
        if (kept) this.counts.stopped++;
        bx = fx + Math.cos(a) * body;
        by = fy + Math.sin(a) * body;
      } else {
        t.back = goal;
        t.backOff = false;
      }
    } else {
      t.back = goal;
      t.backOff = false;
    }
    // A figure that walks towards it (it turned back): it gives way to the side before the figure comes.
    const give = fresh || reach > TOW_UNITS - SLACK_SHORT ? null : this.giveWay(t, d, fx, fy, bx, by, prop);
    if (give) {
      fx += give.x;
      fy += give.y;
      bx += give.x;
      by += give.y;
      t.frontOff = true;
    }
    sh.fx = fx;
    sh.fy = fy;
    sh.bx = bx;
    sh.by = by;
    sh.swinging = t.frontOff || t.backOff;
    // What lies behind the back end is no longer needed.
    tr.prune(Math.min(t.front, t.back) - TRAIL_KEEP);
  }

  /** How far the thing lying from (fx, fy) to (bx, by), as it is drawn, lies from its own figure's middle. */
  private clearance(d: DrawnMember, fx: number, fy: number, bx: number, by: number, prop: TimberProp): number {
    const ax = fx - bx;
    const ay = fy - by;
    const al = Math.hypot(ax, ay) || 1;
    const sx = (-ay / al) * PULL_SIDE * M;
    const sy = (ax / al) * PULL_SIDE * M;
    // The body from the log's front end, from the runners' tips of a sledge (its bridle is cords only).
    const lead = prop === 'sledge' ? (SLEDGE.tip * M) / al : 0;
    const x0 = fx + sx - ax * lead;
    const y0 = fy + sy - ay * lead;
    const dx = bx + sx - x0;
    const dy = by + sy - y0;
    const u = Math.max(0, Math.min(1, ((d.x - x0) * dx + (d.y - y0) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(d.x - (x0 + dx * u), d.y - (y0 + dy * u));
  }

  /**
   * How far the thing lying from (fx, fy) to (bx, by) moves aside this frame so that the figure, walking
   * the way it faces, passes it at `GIVE_CLEAR` beyond its half width (where it is drawn: PULL_SIDE to the
   * right of its line): to the side it lies on, no faster than `GIVE_RATE` times the figure, never onto a
   * trunk or walled ground and never further than a rope's length from the figure. Null: it stays.
   */
  private giveWay(t: Tow, d: DrawnMember, fx: number, fy: number, bx: number, by: number, prop: TimberProp): { x: number; y: number } | null {
    const step = Math.hypot(d.x - t.lastX, d.y - t.lastY);
    if (!(step > 0)) return null;
    const ux = Math.sin(d.rotation);
    const uy = Math.cos(d.rotation);
    const ax = fx - bx;
    const ay = fy - by;
    const al = Math.hypot(ax, ay) || 1;
    const sx = (-ay / al) * PULL_SIDE * M;
    const sy = (ax / al) * PULL_SIDE * M;
    const clear = HALF_WIDTH[prop] + GIVE_CLEAR;
    const aF = (fx + sx - d.x) * ux + (fy + sy - d.y) * uy;
    const aB = (bx + sx - d.x) * ux + (by + sy - d.y) * uy;
    if (Math.max(aF, aB) < -clear || Math.min(aF, aB) > GIVE_LOOK) return null;
    // Across the figure's way (its right is +): to the side the thing lies on.
    const eF = (fx + sx - d.x) * -uy + (fy + sy - d.y) * ux;
    const eB = (bx + sx - d.x) * -uy + (by + sy - d.y) * ux;
    const side = eF + eB >= 0 ? 1 : -1;
    const need = clear - Math.min(side * eF, side * eB);
    if (need <= 0) return null;
    const move = Math.min(need, GIVE_RATE * step);
    const gx = -uy * side * move;
    const gy = ux * side * move;
    if (Math.hypot(fx + gx - d.x, fy + gy - d.y) > TOW_UNITS) return null;
    if (this.blocked(fx + gx, fy + gy, bx + gx, by + gy, prop)) return null;
    return { x: gx, y: gy };
  }

  /** From arc `from` on along the trail: the first point within `r` of (x, y), as an arc length (the trail's end if none). */
  private entry(from: number, x: number, y: number, r: number, n: number, px: (i: number) => number, py: (i: number) => number, ps: (i: number) => number): number {
    let i = 0;
    while (i < n - 1 && ps(i + 1) <= from) i++;
    for (; i < n; i++) {
      this.counts.steps++;
      const segL = ps(i + 1) - ps(i);
      if (segL <= 0) continue;
      const s0 = Math.max(ps(i), from);
      const dx = (px(i + 1) - px(i)) / segL;
      const dy = (py(i + 1) - py(i)) / segL;
      const ox = px(i) + dx * (s0 - ps(i)) - x;
      const oy = py(i) + dy * (s0 - ps(i)) - y;
      const bq = ox * dx + oy * dy;
      const c = ox * ox + oy * oy - r * r;
      if (c <= 0) return s0;
      const disc = bq * bq - c;
      if (disc < 0) continue;
      const u = -bq - Math.sqrt(disc);
      if (u >= 0 && u <= ps(i + 1) - s0) return s0 + u;
    }
    return ps(n);
  }

  /**
   * Where the back end would lie: back along the trail from the front (on segment i) to the first point a
   * body's length away, as an arc length; the trail's oldest point if it is shorter than that.
   */
  private seedBack(f: { x: number; y: number }, i: number, body: number, px: (i: number) => number, py: (i: number) => number, ps: (i: number) => number, at: (i0: number, s: number, out: { x: number; y: number }) => void): number {
    const q = { x: 0, y: 0 };
    for (let j = i; j >= 0; j--) {
      this.counts.steps++;
      if (Math.hypot(px(j) - f.x, py(j) - f.y) < body) continue;
      // Between point j and the next one towards the front: where the distance is a body's length.
      let lo = ps(j);
      let hi = ps(j + 1);
      for (let k = 0; k < 16; k++) {
        const mid = (lo + hi) / 2;
        at(j, mid, q);
        if (Math.hypot(q.x - f.x, q.y - f.y) >= body) lo = mid;
        else hi = mid;
      }
      return lo;
    }
    return ps(0);
  }
}
