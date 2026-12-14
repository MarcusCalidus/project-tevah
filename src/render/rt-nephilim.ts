/**
 * The game in real time (step 25b): the figures of the Nephilim keep their distance from the family at
 * every tick (CONTRIBUTING section 4: never within two hexes of a member, on the way either; the plan
 * reads two hexes as 40 m). Pure: no three.js and no DOM; the unit tests run it tick by tick beside the
 * engine and the family's motion.
 *
 * Two or three figures stand or walk slowly to and fro in each region that is `threatened` or `unsafe`,
 * at places of the region that art/people.ts `nephilimRegion` gives in a fixed order (the first ones
 * are those the turn-based map shows). The rule, with as little to see as can be:
 * - a figure takes the first place of its region that is clear of every member's drawn point by more
 *   than `SAFE`, shown, and not another figure's;
 * - when a member comes nearer than `GIVE`, the figure goes to another such place by walking there,
 *   slowly as they walk today but at the game's pace (time lapse), never nearer to any member on the
 *   way, and never turning to the family; where the region holds no such place, or a member comes
 *   nearer than `GO` all the same, it fades away over `FADE_S` and comes back the same way when a place
 *   is clear again;
 * - should a member ever come nearer than `NEVER` (it does not, with these distances and the game's
 *   paces), the figure is not drawn at once, and that is counted (`counts.cut`).
 * They carry nothing and never strike: the movements are `stand_heavy` and `walk_heavy`.
 */

import type { GameMap } from '../sim/index.ts';
import { nephilimRegion } from '../art/people.ts';
import type { PersonPlace } from '../art/people.ts';
import { clipRate, FADE_S, WALK_PACE } from './rt-motion.ts';
import type { MotionTime } from './rt-motion.ts';

/** Scene units per metre. */
const M = 1 / 20;
/** How fast a figure turns, radians a real second (a calm turn). */
const TURN_RATE = 3;

const wrap = (a: number): number => {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
};
/** Two hexes: never nearer to a member than this (scene units). */
export const NEVER = 40 * M;
/** A place is taken only this far from every member. */
export const SAFE = 80 * M;
/** A member nearer than this makes a figure keep still, turned so that it does not face them (a little beyond SAFE, so that it stops before they are within it). */
export const WATCH = 84 * M;
/** A member nearer than this makes the figure go elsewhere. */
export const GIVE = 70 * M;
/** A member nearer than this (and no way away) makes the figure fade away: at 4× a hurrying member covers under 11 m while it fades. */
export const GO = 56 * M;

/** A point a member is drawn at (scene units). */
export interface Near {
  readonly x: number;
  readonly y: number;
}

/** A figure as figures.ts draws it. */
export interface DrawnNephil {
  readonly key: string;
  readonly body: string;
  x: number;
  y: number;
  rotation: number;
  move: 'stand_heavy' | 'walk_heavy';
  rate: number;
  alpha: number;
  phase: number;
}

interface Figure {
  readonly key: string;
  readonly region: string;
  readonly index: number;
  /** The place it holds (an index into its region's places), or −1 while it is away. */
  spot: number;
  x: number;
  y: number;
  /** Where it walks to when it gives way, or null. */
  goal: { x: number; y: number } | null;
  /** Along its own short stretch to and fro while it stands at its place (as today). */
  walked: number;
  alphaGoal: number;
  drawn: DrawnNephil;
}

/** The regions whose figures are shown, by id, and the land the map shows. */
export interface NephilimInput {
  readonly regions: readonly { readonly id: string; readonly status: string }[];
  readonly shown: (x: number, y: number) => boolean;
}

export class NephilimMotion {
  private readonly map: GameMap;
  private readonly figures = new Map<string, Figure>();
  private time: MotionTime = { running: false, speed: 1 };
  private reduced = false;
  private input: NephilimInput | null = null;
  private walkSpeed = 0.55;
  /** For the tests and the report: places changed by walking, fadings away, comings back, and cuts (never wanted). */
  readonly counts = { gaveWay: 0, faded: 0, came: 0, cut: 0 };

  constructor(map: GameMap) {
    this.map = map;
  }

  setClipSpeed(walkHeavy: number): void {
    if (walkHeavy > 0) this.walkSpeed = walkHeavy;
  }

  setReduced(reduced: boolean): void {
    this.reduced = reduced;
  }

  setTime(time: MotionTime): void {
    this.time = time;
  }

  /** The regions and the land shown (only when they change): figures of a region that is safe again fade away. */
  setRegions(input: NephilimInput): void {
    this.input = input;
    const want = new Set<string>();
    for (const r of input.regions) {
      if (r.status !== 'threatened' && r.status !== 'unsafe') continue;
      const reg = nephilimRegion(this.map, r.id);
      for (let k = 0; k < reg.count; k++) {
        const key = `neph:${r.id}:${k}`;
        want.add(key);
        if (!this.figures.has(key)) {
          const drawn: DrawnNephil = { key, body: reg.bodies[k] as string, x: 0, y: 0, rotation: 0, move: 'stand_heavy', rate: 1, alpha: 0, phase: (k * 0.37) % 1 };
          this.figures.set(key, { key, region: r.id, index: k, spot: -1, x: 0, y: 0, goal: null, walked: 0, alphaGoal: 0, drawn });
        }
      }
    }
    for (const f of this.figures.values()) if (!want.has(f.key)) f.alphaGoal = 0;
  }

  /** Every figure that is drawn (faded in at least a little). */
  drawn(): DrawnNephil[] {
    const out: DrawnNephil[] = [];
    for (const f of this.figures.values()) if (f.drawn.alpha > 0) out.push(f.drawn);
    return out;
  }

  get busy(): boolean {
    for (const f of this.figures.values()) if (f.goal || f.drawn.alpha !== f.alphaGoal) return true;
    return false;
  }

  /**
   * One frame of `dt` real seconds, with the members where they are drawn now: each figure keeps its
   * distance, gives way or fades. Returns whether anything moved.
   */
  advance(dt: number, members: readonly Near[]): boolean {
    const input = this.input;
    if (!input) return false;
    const running = this.time.running && !this.reduced;
    let moving = false;
    const nearest = (x: number, y: number): number => {
      let d = Infinity;
      for (const p of members) d = Math.min(d, Math.hypot(p.x - x, p.y - y));
      return d;
    };
    const active = new Set(input.regions.filter((r) => r.status === 'threatened' || r.status === 'unsafe').map((r) => r.id));
    for (const f of this.figures.values()) {
      const d = f.drawn;
      const reg = nephilimRegion(this.map, f.region);
      if (!active.has(f.region)) f.alphaGoal = 0;
      else if (f.spot < 0 && d.alpha === 0) {
        // Away: comes back at a place clear of everyone, by fading in.
        const s = this.freePlace(reg.spots, f, members, input.shown);
        if (s >= 0) {
          const p = reg.spots[s] as PersonPlace;
          f.spot = s;
          f.x = p.x;
          f.y = p.y;
          f.goal = null;
          f.walked = 0;
          d.rotation = p.rotation;
          f.alphaGoal = 1;
          this.counts.came++;
        }
      } else if (f.spot >= 0 && f.alphaGoal > 0) {
        const near = nearest(f.x, f.y);
        if (near < GIVE && !f.goal) {
          const s = this.wayAway(reg.spots, f, members, input.shown);
          if (s >= 0) {
            const p = reg.spots[s] as PersonPlace;
            f.spot = s;
            f.goal = { x: p.x, y: p.y };
            this.counts.gaveWay++;
          }
        }
        // On its way to another place, a member who comes near ahead of it: another place, or it fades.
        if (f.goal && near < SAFE && this.towards(f, members) > 0.3) {
          const s = this.wayAway(reg.spots, f, members, input.shown);
          if (s >= 0 && s !== f.spot) {
            const q = reg.spots[s] as PersonPlace;
            f.spot = s;
            f.goal = { x: q.x, y: q.y };
            this.counts.gaveWay++;
          } else {
            f.alphaGoal = 0;
            f.goal = null;
            this.counts.faded++;
          }
        }
        if (near < GO && (!f.goal || nearest(f.goal.x, f.goal.y) < SAFE)) {
          f.alphaGoal = 0;
          f.goal = null;
          this.counts.faded++;
        }
      }
      // Walking to its new place at the game's pace; standing (or its slow to and fro) otherwise.
      const before = { x: f.x, y: f.y };
      if (f.goal && running) {
        const most = WALK_PACE * this.time.speed * dt;
        const dx = f.goal.x - f.x;
        const dy = f.goal.y - f.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= most) {
          f.x = f.goal.x;
          f.y = f.goal.y;
          f.goal = null;
          f.walked = 0;
        } else {
          f.x += (dx / dist) * most;
          f.y += (dy / dist) * most;
        }
      }
      let px = f.x;
      let py = f.y;
      const p = f.spot >= 0 ? reg.spots[f.spot] : undefined;
      // With a member within WATCH it keeps still (no to and fro), turned so that it does not face them.
      const watched = Math.min(nearest(f.x, f.y), d.alpha > 0 ? nearest(d.x, d.y) : Infinity) < WATCH;
      if (!f.goal && watched) {
        if (p?.route && p.route.length >= 2) {
          // Where its to and fro had got to: it stops there.
          const a = p.route[0] as { x: number; y: number };
          const b = p.route[1] as { x: number; y: number };
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          const t = f.walked % (2 * len);
          const k = (t > len ? 2 * len - t : t) / (len || 1);
          px = a.x + (b.x - a.x) * k;
          py = a.y + (b.y - a.y) * k;
        }
        d.move = 'stand_heavy';
        d.rate = 1;
        d.rotation = this.turnFrom(d.rotation, px, py, members, dt);
      } else if (!f.goal && p?.route && p.route.length >= 2 && !this.reduced) {
        // The to and fro of today, in real time like the village people's life.
        const a = p.route[0] as { x: number; y: number };
        const b = p.route[1] as { x: number; y: number };
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        f.walked += dt * this.walkSpeed * M;
        const t = f.walked % (2 * len);
        const k = (t > len ? 2 * len - t : t) / (len || 1);
        px = a.x + (b.x - a.x) * k;
        py = a.y + (b.y - a.y) * k;
        d.rotation = t > len ? Math.atan2(a.x - b.x, a.y - b.y) : Math.atan2(b.x - a.x, b.y - a.y);
        d.move = 'walk_heavy';
        d.rate = 1;
        moving = true;
      } else if (f.goal && running) {
        d.rotation = Math.atan2(f.x - before.x, f.y - before.y);
        d.move = 'walk_heavy';
        d.rate = clipRate((WALK_PACE * this.time.speed) / M, this.walkSpeed);
        moving = true;
      } else {
        d.move = p?.route ? 'walk_heavy' : 'stand_heavy';
        d.rate = 1;
      }
      d.x = px;
      d.y = py;
      // Never within two hexes of a member: not drawn at once (counted; never wanted).
      if (d.alpha > 0 && nearest(px, py) < NEVER) {
        d.alpha = 0;
        f.alphaGoal = 0;
        f.goal = null;
        this.counts.cut++;
      }
      // Paused, nothing comes in (a figure that must go still fades away).
      if (d.alpha !== f.alphaGoal && (running || this.reduced || f.alphaGoal < d.alpha)) {
        moving = true;
        d.alpha = this.reduced ? f.alphaGoal : Math.min(1, Math.max(0, d.alpha + Math.sign(f.alphaGoal - d.alpha) * (dt / FADE_S)));
      }
      if (d.alpha === 0 && f.alphaGoal === 0) {
        f.spot = -1;
        f.goal = null;
        if (!active.has(f.region)) this.figures.delete(f.key);
      }
    }
    return moving;
  }

  /**
   * A rotation eased towards one that does not face the nearest member: kept where it faces them less
   * than half (dot product below 0.3), else turned to stand side-on to them, on the side nearer to it.
   */
  private turnFrom(rotation: number, x: number, y: number, members: readonly Near[], dt: number): number {
    let near: Near | null = null;
    let best = Infinity;
    for (const m of members) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < best) {
        best = d;
        near = m;
      }
    }
    if (!near || best < 1e-9) return rotation;
    const tx = (near.x - x) / best;
    const ty = (near.y - y) / best;
    if (Math.sin(rotation) * tx + Math.cos(rotation) * ty < 0.3) return rotation;
    const toward = Math.atan2(tx, ty);
    const left = toward + Math.PI / 2;
    const right = toward - Math.PI / 2;
    const want = Math.abs(wrap(left - rotation)) < Math.abs(wrap(right - rotation)) ? left : right;
    if (this.reduced) return wrap(want);
    const most = TURN_RATE * dt;
    const delta = wrap(want - rotation);
    return wrap(rotation + Math.max(-most, Math.min(most, delta)));
  }

  /** How much a figure's way to its goal leads towards the member nearest to it (the dot product of the two directions). */
  private towards(f: Figure, members: readonly Near[]): number {
    if (!f.goal) return -1;
    const gx = f.goal.x - f.x;
    const gy = f.goal.y - f.y;
    const g = Math.hypot(gx, gy);
    if (g < 1e-9) return -1;
    let best = Infinity;
    let dot = -1;
    for (const m of members) {
      const d = Math.hypot(m.x - f.x, m.y - f.y);
      if (d < best && d > 1e-9) {
        best = d;
        dot = ((m.x - f.x) * gx + (m.y - f.y) * gy) / (d * g);
      }
    }
    return dot;
  }

  /** Whether a place is clear: shown, farther than SAFE from every member, and no other figure's. */
  private clearPlace(p: PersonPlace, self: Figure, members: readonly Near[], shown: (x: number, y: number) => boolean): boolean {
    if (!shown(p.x, p.y)) return false;
    for (const r of p.route ?? []) if (!shown(r.x, r.y)) return false;
    for (const m of members) if (Math.hypot(m.x - p.x, m.y - p.y) < SAFE) return false;
    for (const o of this.figures.values()) {
      if (o === self || o.region !== self.region || o.spot < 0) continue;
      const q = o.goal ?? { x: o.x, y: o.y };
      if (Math.hypot(q.x - p.x, q.y - p.y) < 0.3) return false;
    }
    return true;
  }

  /** The first clear place of the region for a figure that comes back. */
  private freePlace(spots: readonly PersonPlace[], self: Figure, members: readonly Near[], shown: (x: number, y: number) => boolean): number {
    // Its own place first (the one of the turn-based map), then the others in order.
    const order = [self.index, ...spots.keys()];
    for (const s of order) {
      const p = spots[s];
      if (p && this.clearPlace(p, self, members, shown)) return s;
    }
    return -1;
  }

  /** A clear place the figure can walk to without coming nearer to any member at any point of the way. */
  private wayAway(spots: readonly PersonPlace[], self: Figure, members: readonly Near[], shown: (x: number, y: number) => boolean): number {
    for (let s = 0; s < spots.length; s++) {
      if (s === self.spot) continue;
      const p = spots[s] as PersonPlace;
      if (!this.clearPlace(p, self, members, shown)) continue;
      const steps = Math.max(2, Math.ceil(Math.hypot(p.x - self.x, p.y - self.y) / 0.05));
      let ok = true;
      for (let k = 1; k <= steps && ok; k++) {
        const x = self.x + ((p.x - self.x) * k) / steps;
        const y = self.y + ((p.y - self.y) * k) / steps;
        if (!shown(x, y)) ok = false;
        for (const m of members) if (Math.hypot(m.x - x, m.y - y) < Math.hypot(m.x - self.x, m.y - self.y) - 1e-6) ok = false;
      }
      if (ok) return s;
    }
    return -1;
  }
}
