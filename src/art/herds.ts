/**
 * The herds at the settlements' pens (decision 102; CONTRIBUTING section 4, "The map is alive"):
 * where each animal stands and when it moves. Pure functions of the map: the same map gives the same
 * animals, spots and timetable every time (hashes of the hex and the animal's index; no clock, no
 * `Math.random`); the renderer (render/herds.ts) only plays the timetable against its own animation
 * time.
 *
 * What the animals do is only what herders' animals do: they stand, lower their heads, eat, and now
 * and then turn and walk a few steps to another spot inside the pen and stop. No trotting, no circling
 * (an animal goes to and fro between a few spots of its own), nothing in step with a neighbour (every
 * animal has its own times). Nobody goes towards the ark or the family: they stay inside their pen.
 *
 * Where: inside the pen's open middle (rounds.ts `PEN_RING`: the ring of stones and how far in its
 * stones reach), clear of the stones by WALL_CLEAR, every animal in a round footprint of its body's
 * length (it turns in place). Each animal keeps to its own spots and the straight ways between them,
 * and those keep clear of every other animal's: two never meet, so none walks through another.
 *
 * Positions are world units (x east, y south, as hex.ts); sizes metres.
 */

import type { GameMap } from '../sim/index.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import type { Point } from './hex.ts';
import { settlementLayout } from './placement.ts';
import type { ThingPlace } from './placement.ts';
import { PEN_RING } from './rounds.ts';

/** Metres per world unit. */
const W = 20;

export const HERD_ANIMALS = ['cow', 'bull', 'ewe', 'lamb', 'nanny', 'billy'] as const;
export type HerdAnimal = (typeof HERD_ANIMALS)[number];

/**
 * Each animal's body along its facing (metres; the files face +X with the origin between the hind
 * legs): how far it reaches forward and back of its origin, and its half width. Measured from the
 * files (herd_<animal>.glb); the unit test checks them.
 */
export const ANIMAL_BODY: Readonly<Record<HerdAnimal, { readonly front: number; readonly back: number; readonly half: number }>> = {
  cow: { front: 1.53, back: 0.89, half: 0.35 },
  bull: { front: 1.58, back: 0.92, half: 0.39 },
  ewe: { front: 0.9, back: 0.56, half: 0.24 },
  lamb: { front: 0.6, back: 0.36, half: 0.14 },
  nanny: { front: 0.99, back: 0.58, half: 0.18 },
  billy: { front: 1.07, back: 0.62, half: 0.21 },
};

/** The radius of the round footprint an animal turns in (half its length), metres. */
export function bodyRadius(a: HerdAnimal): number {
  const b = ANIMAL_BODY[a];
  return (b.front + b.back) / 2;
}

/**
 * The animals with horns. Seen from straight behind or in front, horns spread across the top of the
 * head make a bar over the upright neck and body: a cross (CONTRIBUTING section 3). So a horned animal
 * always stands and walks turned well to the side of the camera's view (which looks north): its
 * facing at least HORNS_ASIDE off the north-south line.
 */
export const HORNED: ReadonlySet<HerdAnimal> = new Set(['cow', 'bull', 'nanny', 'billy']);
export const HORNS_ASIDE = (40 * Math.PI) / 180;
/** A drifting (horned) animal rests a long while between its steps, and starts near the start of its drift: its few steps spread over minutes of play. */
export const DRIFT_REST = [18, 40] as const;
export const DRIFT_START = 10;
/** The most a pen stands turned (placement.ts turns it by up to 0.12 radians), with a little to spare. */
const PEN_TURN = 0.14;

/** A direction on the ground (radians from east, towards south) for a walk: for a horned animal, east or west within the allowed turn. */
export function walkDirection(v: Variation, animal: HerdAnimal): number {
  if (!HORNED.has(animal)) return v.range(0, Math.PI * 2);
  // Less than the whole band: a pen stands turned by up to PEN_TURN, and its frame turns the walk with it.
  const spread = Math.PI / 2 - HORNS_ASIDE - PEN_TURN;
  return (v.next() < 0.5 ? 0 : Math.PI) + v.range(-spread, spread);
}

/** A facing (as placement.ts: 0 faces south) for one standing still: for a horned animal, turned to the side. */
export function standingFacing(v: Variation, animal: HerdAnimal): number {
  if (!HORNED.has(animal)) return v.range(0, Math.PI * 2);
  const spread = Math.PI / 2 - HORNS_ASIDE - PEN_TURN;
  return (v.next() < 0.5 ? Math.PI / 2 : -Math.PI / 2) + v.range(-spread, spread);
}

/** How far each animal's footprint stays from the stones' inner edge, and from another animal's, metres. */
export const WALL_CLEAR = 0.15;
/** How far an animal walks from one spot to the next, metres: a few steps. */
const STEP = [0.35, 0.8] as const;
export const ANIMAL_GAP = 0.12;

/**
 * The herds a pen may hold (one is chosen per pen by its hash; an animal that finds no room is left
 * out). The pen is small (about 4.6 by 3.3 m inside): a ewe with one or two lambs, or a nanny goat
 * (a billy grazes outside, by the other pen's cow, cattle.ts), each with room to turn and to walk a few
 * steps on its own side; sheep and goats take turns from pen to pen. Cattle are too long for it.
 */
const SHEEP_MIXES: readonly (readonly HerdAnimal[])[] = [
  ['ewe', 'lamb'],
  ['ewe', 'lamb', 'lamb'],
];
const GOAT_MIXES: readonly (readonly HerdAnimal[])[] = [['nanny']];

/** The clips an animal plays at rest, and the walk. */
export type HerdClip = 'idle' | 'idle_headlow' | 'eating' | 'walk';
const REST_CLIPS: readonly HerdClip[] = ['idle', 'idle_headlow', 'eating'];

/** One animal of a herd: its spots (where its body's middle stands), and its own times. */
export interface HerdAnimalPlace {
  readonly key: string;
  readonly hex: number;
  readonly animal: HerdAnimal;
  /** The spots it goes between, to and fro (world units, its body's middle). */
  readonly spots: readonly Point[];
  /** What it does at each stop, and for how long (seconds); how long it takes to turn before a walk. */
  readonly rests: readonly { readonly clip: HerdClip; readonly seconds: number }[];
  readonly turnSeconds: number;
  /** Where in its timetable it is at animation time 0 (seconds). */
  readonly offset: number;
  /** Its facing at the first spot before it ever walked (radians, as placement.ts: 0 faces south). */
  readonly facing: number;
}

/** The pen's open middle in the world: centre (world units) and the half extents of the stones' inner edge (metres), turned by `yaw`. */
interface PenFrame {
  readonly cx: number;
  readonly cy: number;
  readonly ax: number;
  readonly az: number;
  readonly yaw: number;
}

function penFrame(pen: ThingPlace): PenFrame {
  const yaw = -pen.rotation;
  const px = PEN_RING.cx * pen.scale;
  const pz = PEN_RING.cz * pen.scale;
  return {
    cx: pen.x + (px * Math.cos(yaw) + pz * Math.sin(yaw)) / W,
    cy: pen.y + (-px * Math.sin(yaw) + pz * Math.cos(yaw)) / W,
    ax: PEN_RING.rx * PEN_RING.inner * pen.scale,
    az: PEN_RING.rz * PEN_RING.inner * pen.scale,
    yaw,
  };
}

/** A point of the pen's own frame (metres from its middle, x across, z to the front) in the world. */
function toWorld(f: PenFrame, x: number, z: number): Point {
  return { x: f.cx + (x * Math.cos(f.yaw) + z * Math.sin(f.yaw)) / W, y: f.cy + (-x * Math.sin(f.yaw) + z * Math.cos(f.yaw)) / W };
}

/** A world point in the pen's own frame (metres). */
function toPen(f: PenFrame, p: Point): { x: number; z: number } {
  const dx = (p.x - f.cx) * W;
  const dz = (p.y - f.cy) * W;
  return { x: dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw), z: dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw) };
}

/**
 * Whether a round footprint of radius r at pen-frame (x, z) lies wholly inside the stones' inner edge
 * with `clear` to spare: every point of its rim inside the ellipse of the inner edge.
 */
function insidePen(f: PenFrame, x: number, z: number, r: number, clear: number): boolean {
  const ax = f.ax - clear;
  const az = f.az - clear;
  if (ax <= r || az <= r) return false;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    if ((px / ax) ** 2 + (pz / az) ** 2 > 1) return false;
  }
  return true;
}

/** Distance between two segments (any space, same units). */
function segmentGap(a: Point, b: Point, c: Point, d: Point): number {
  const pt = (p: Point, s0: Point, s1: Point): number => {
    const dx = s1.x - s0.x;
    const dy = s1.y - s0.y;
    const t = Math.max(0, Math.min(1, ((p.x - s0.x) * dx + (p.y - s0.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - s0.x - dx * t, p.y - s0.y - dy * t);
  };
  // Segments that cross have no gap.
  const cross = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(pt(a, c, d), pt(b, c, d), pt(c, a, b), pt(d, a, b));
}

/** The ways an animal goes (in metres, pen frame), as segments: between consecutive spots, and each spot by itself. */
function ways(spots: readonly { x: number; z: number }[]): [Point, Point][] {
  const pts = spots.map((s) => ({ x: s.x, y: s.z }));
  const out: [Point, Point][] = pts.map((p) => [p, p]);
  for (let i = 0; i + 1 < pts.length; i++) out.push([pts[i] as Point, pts[i + 1] as Point]);
  return out;
}

const cache = new WeakMap<GameMap, Map<number, HerdAnimalPlace[]>>();

/** The herd of a settlement hex (its pen's animals), or none. */
export function herdAt(map: GameMap, hex: number): HerdAnimalPlace[] {
  let byHex = cache.get(map);
  if (!byHex) cache.set(map, (byHex = new Map()));
  const hit = byHex.get(hex);
  if (hit) return hit;
  const out: HerdAnimalPlace[] = [];
  const h = map.hexes[hex];
  const pen = h && h.terrain === 'settlement' ? settlementLayout(map, hex).pen : null;
  if (h && pen) {
    const f = penFrame(pen);
    const v = new Variation(hashInts(h.col, h.row, SALT.herds));
    // Sheep at one pen, goats at the next, by the pens' order on the map (so both are seen); the mix by the hash.
    const order = map.settlements.filter((x) => map.hexes[x]?.terrain === 'settlement' && settlementLayout(map, x).pen !== null).indexOf(hex);
    const kind = order % 2 === 0 ? SHEEP_MIXES : GOAT_MIXES;
    const mix = kind[Math.floor(v.next() * kind.length) % kind.length] as readonly HerdAnimal[];
    const taken: { r: number; ways: [Point, Point][] }[] = [];
    mix.forEach((animal, i) => {
      const r = bodyRadius(animal);
      const a = new Variation(hashInts(h.col, h.row, SALT.herds, i + 1));
      for (let attempt = 0; attempt < 200; attempt++) {
        // A first spot anywhere it fits, then two more a few steps on, each where it fits.
        // Each animal on its own side of the pen (its share of the width), so that each has room.
        const lo = -f.ax + (2 * f.ax * i) / mix.length;
        const hi = -f.ax + (2 * f.ax * (i + 1)) / mix.length;
        const own = (x: number): boolean => x >= lo && x <= hi;
        const first = { x: a.range(lo, hi), z: a.range(-f.az, f.az) };
        if (!insidePen(f, first.x, first.z, r, WALL_CLEAR)) continue;
        const spots = [first];
        // A horned animal drifts one way, a step at a time, and never turns round (HORNED); the others
        // go a few steps this way and that.
        const drift = walkDirection(a, animal);
        for (let k = 0; k < 2 && spots.length === k + 1; k++) {
          for (let tries = 0; tries < 12; tries++) {
            const last = spots[spots.length - 1] as { x: number; z: number };
            const ang = HORNED.has(animal) ? drift : walkDirection(a, animal);
            const step = a.range(STEP[0], STEP[1]);
            const next = { x: last.x + Math.cos(ang) * step, z: last.z + Math.sin(ang) * step };
            if (own(next.x) && insidePen(f, next.x, next.z, r, WALL_CLEAR)) {
              spots.push(next);
              break;
            }
          }
        }
        if (spots.length < 2) continue;
        const mine = ways(spots);
        const clear = taken.every((t) => mine.every(([p, q]) => t.ways.every(([s, u]) => segmentGap(p, q, s, u) >= r + t.r + ANIMAL_GAP)));
        if (!clear) continue;
        taken.push({ r, ways: mine });
        const world = spots.map((s) => toWorld(f, s.x, s.z));
        // Three stops: what it does at each, and how long; its own turn and its own place in time.
        const rests = world.map(() => ({ clip: REST_CLIPS[a.int(0, REST_CLIPS.length - 1)] as HerdClip, seconds: HORNED.has(animal) ? a.range(DRIFT_REST[0], DRIFT_REST[1]) : a.range(6, 16) }));
        const facing = HORNED.has(animal) ? facingOf(world[0] as Point, world[1] as Point) : standingFacing(a, animal);
        out.push({ key: `${hex}:herd${i}`, hex, animal, spots: world, rests, turnSeconds: a.range(0.9, 1.4), offset: HORNED.has(animal) ? a.range(0, DRIFT_START) : a.range(0, 60), facing });
        break;
      }
    });
  }
  byHex.set(hex, out);
  return out;
}

/** Every herd on the map. */
export function herdsOf(map: GameMap): HerdAnimalPlace[] {
  return map.settlements.flatMap((s) => herdAt(map, s));
}

/** Where an animal is and what it plays at one moment. */
export interface HerdPose {
  /** Its body's middle (world units) and its facing (radians, as placement.ts: 0 faces south). */
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly clip: HerdClip;
  /** Seconds into the clip. */
  readonly clipTime: number;
  /** Walking from one spot to the next. */
  readonly walking: boolean;
  /** Stepping: walking, or turning in place with steps; false at rest (where an animal may stop). */
  readonly moving: boolean;
  /** At rest, the clip it is changing from and how much of it still shows (0 to 1), else null. */
  readonly blend: { readonly clip: HerdClip; readonly clipTime: number; readonly weight: number } | null;
}

/** The length of one step cycle of the walk clip (herd_moves.glb), seconds: walks and turns last whole cycles, so they begin and end on the same planted pose. */
export const WALK_CYCLE = 1.1667;
/** How long one rest clip hands over to the next while the animal stands, seconds. */
export const REST_BLEND = 0.5;
/** At its last spot a drifting animal changes what it does this often, seconds. */
const LINGER = [12, 26] as const;

/** The order a to-and-fro animal visits its spots in: 0, 1, 2, 1, 0, ... (never round in a ring). */
function visits(n: number): number[] {
  if (n <= 1) return [0];
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(i);
  for (let i = n - 2; i >= 1; i--) out.push(i);
  return out;
}

function facingOf(a: Point, b: Point): number {
  return Math.atan2(b.x - a.x, b.y - a.y);
}

/** The shortest turn from one facing to another. */
function turnBetween(from: number, to: number, k: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + d * k;
}

/** Whole walk cycles for a stretch of `seconds` (at least one). */
const cycles = (seconds: number): number => Math.max(1, Math.round(seconds / WALK_CYCLE)) * WALK_CYCLE;

const resting = (x: number, y: number, rotation: number, clip: HerdClip, clipTime: number, blend: HerdPose['blend'] = null): HerdPose => ({ x, y, rotation, clip, clipTime, walking: false, moving: false, blend });

/**
 * Where an animal is at animation time `t` (seconds), walking at about `speed` metres a second
 * (whole walk cycles from planted pose to planted pose). With `t` absent (a still picture, reduced
 * motion): resting at its first spot.
 *
 * - A horned animal (HORNED) drifts one way: it rests, walks a few steps on, rests, walks again, and
 *   at its last spot stays, changing between standing, head low and eating. It never turns: its
 *   facing is its drift's, turned well to the side of the camera's view.
 * - The others go to and fro between their spots: at a spot they rest, then turn in place with steps
 *   (the walk clip, whole cycles) towards the next, and walk there.
 */
export function herdPose(a: HerdAnimalPlace, speed: number, t: number | null): HerdPose {
  const first = a.spots[0] as Point;
  const rest0 = a.rests[0] ?? { clip: 'idle' as HerdClip, seconds: 1 };
  if (t === null || a.spots.length < 2) return resting(first.x, first.y, a.facing, rest0.clip, 0);
  const pace = Math.max(0.05, speed);
  const walkTime = (p: Point, q: Point): number => cycles((Math.hypot(q.x - p.x, q.y - p.y) * W) / pace);
  let u = Math.max(0, t + a.offset);
  if (HORNED.has(a.animal)) {
    for (let i = 0; i + 1 < a.spots.length; i++) {
      const from = a.spots[i] as Point;
      const to = a.spots[i + 1] as Point;
      const rest = a.rests[i] ?? rest0;
      if (u < rest.seconds) return resting(from.x, from.y, a.facing, rest.clip, u);
      u -= rest.seconds;
      const w = walkTime(from, to);
      if (u < w) {
        const k = u / w;
        return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, rotation: a.facing, clip: 'walk', clipTime: u, walking: true, moving: true, blend: null };
      }
      u -= w;
    }
    // At the last spot for good: its rest clips in turn, each handing over to the next.
    const last = a.spots[a.spots.length - 1] as Point;
    const share = (a.offset * 7.31) % 1;
    const span = LINGER[0] + (LINGER[1] - LINGER[0]) * share;
    const n = Math.floor(u / span);
    const within = u - n * span;
    const clipOf = (k: number): HerdClip => (a.rests[(a.spots.length - 1 + k) % a.rests.length] ?? rest0).clip;
    const clip = clipOf(n);
    const before = clipOf(n - 1);
    const blend = n > 0 && within < REST_BLEND && before !== clip ? { clip: before, clipTime: span + within, weight: 1 - within / REST_BLEND } : null;
    return resting(last.x, last.y, a.facing, clip, within, blend);
  }
  const order = visits(a.spots.length);
  const legs: { rest: number; turn: number; walk: number; from: Point; to: Point; clip: HerdClip }[] = [];
  for (let i = 0; i < order.length; i++) {
    const from = a.spots[order[i] as number] as Point;
    const to = a.spots[order[(i + 1) % order.length] as number] as Point;
    const rest = a.rests[order[i] as number] ?? rest0;
    legs.push({ rest: rest.seconds, turn: cycles(a.turnSeconds), walk: walkTime(from, to), from, to, clip: rest.clip });
  }
  const cycle = legs.reduce((sum, l) => sum + l.rest + l.turn + l.walk, 0);
  u = ((u % cycle) + cycle) % cycle;
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i] as (typeof legs)[number];
    const prev = legs[(i - 1 + legs.length) % legs.length] as (typeof legs)[number];
    const arrived = facingOf(prev.from, prev.to);
    const leaving = facingOf(l.from, l.to);
    if (u < l.rest) return resting(l.from.x, l.from.y, arrived, l.clip, u);
    u -= l.rest;
    if (u < l.turn) {
      // Turning in place with steps: the walk clip, whole cycles, the turn eased in and out.
      const k = u / l.turn;
      return { x: l.from.x, y: l.from.y, rotation: turnBetween(arrived, leaving, k * k * (3 - 2 * k)), clip: 'walk', clipTime: u, walking: false, moving: true, blend: null };
    }
    u -= l.turn;
    if (u < l.walk) {
      const k = u / l.walk;
      return { x: l.from.x + (l.to.x - l.from.x) * k, y: l.from.y + (l.to.y - l.from.y) * k, rotation: leaving, clip: 'walk', clipTime: l.turn + u, walking: true, moving: true, blend: null };
    }
    u -= l.walk;
  }
  return resting(first.x, first.y, a.facing, rest0.clip, 0);
}

/** Whether a world point lies outside a pen's ring of stones by at least `margin` metres (beside the pen). */
export function besidePen(pen: ThingPlace, p: Point, margin: number): boolean {
  const f = penFrame(pen);
  const q = toPen(f, p);
  const ox = PEN_RING.rx * PEN_RING.outer * pen.scale + margin;
  const oz = PEN_RING.rz * PEN_RING.outer * pen.scale + margin;
  return (q.x / ox) ** 2 + (q.z / oz) ** 2 > 1;
}
