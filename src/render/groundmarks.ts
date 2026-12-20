/**
 * The marks of the game in real time (decision 176, docs/rtwp-plan.md section 5 "Marks"), beside the
 * old marks of marks.ts, which stay for the turn-based game until step 32.
 *
 * - **The member mark**: a small hollow diamond on the ground at a selected member's feet, drawn
 *   heavier (MEMBER_DIAMOND, at least HEAVIER times the line) and in another colour (the household's
 *   terracotta, the colour of a selected tile in the interface) than the diamond at a path's end.
 * - **The aim mark**: the small hollow diamond of a path's end by itself (AIM_DIAMOND, the path end's
 *   size and line, in its paper tone), at the point an errand or a zone is being aimed at. No route
 *   line leads to it (decision 128: the member who walks is the preview).
 * - **The zone mark**: the outline of a work zone round its point at its reach, drawn so that it reads
 *   as a mark and never as a thing on the ground (a worn way on this map is continuous, earth-coloured
 *   and darker than the grass; this is broken, pale and faint):
 *   - uneven: its distance from the point wanders with a few slow waves, between WANDER_MIN and
 *     WANDER_MAX of the reach, so that it never reads as arcs of one circle;
 *   - broken twice: into strokes of unequal length with gaps of unequal length, one of them wide, so
 *     that it is never closed and never a ring; and inside each stroke into a run of short, uneven
 *     dabs (DAB_MIN to DAB_MAX long, DAB_GAP_MIN to DAB_GAP_MAX apart), so that no piece runs on as a band;
 *   - soft: each dab fades towards both its edges and both its ends, and it is lit as the ground is
 *     and takes its shadows, so a tree's shadow passes over it;
 *   - slight: ZONE_PX on the screen at most, and fainter close up than far.
 *   All strokes are parts of one curve round the point whose distance never falls to zero, so no two
 *   cross or meet. The curve's form comes from the zone's point alone (seeded from it, never from
 *   `Math.random`) and is the same every time; where it would lie over water, over land that is not
 *   shown or off the map, it simply has a gap, so its shape tells nothing about hidden land. It has a
 *   gap over built ground too (home, the ark's ground, a settlement), so that it never runs through a
 *   house or under the ark, where its faint seen-through form would lie across a wall or the hull; and
 *   where it meets a worn path, both where it would cross it and where it would run along it as a
 *   second track.
 * - **The zone's wash** (decision 256, zonewash.ts): with the outline, the area inside its curve is
 *   tinted faintly in the same paper tone on shown land (washGround: not over the mist, the river or
 *   off the map; built ground and paths are no gap for it), on the ground only, ending softly at the
 *   curve, so that the zone reads as an area where most of its rim is cut. It comes and goes with the
 *   outline; when the zone jumps to another place, the old wash fades out while the new one comes up.
 *
 * Both diamonds lie with a corner towards the view whichever way the view faces, so that they read
 * as diamonds at every yaw and none of their sides runs level behind a figure's legs; in the planning
 * view they stand clear of the ark's outline and of the line where its fill ends (clearOfOutline), so
 * that no line runs through a hollow diamond; they keep a least size on the screen (a few pixels drawn as a speck could read as a plus sign, CONTRIBUTING
 * section 3). Each mark exists three times, as the old ones: draped on the land, seen faintly
 * through what stands in front of it, and flat for the planning view. The seen-through form is drawn
 * over everything, figures too, so it fades out towards the people's scale (SEE_THROUGH_PX): close up
 * a stroke or a diamond's far side behind a standing figure would be drawn across its body. Each comes up and goes over
 * FADE_TIME (never faster than 0.4 s; at once for reduced motion and a still map); nothing pulses
 * or spins. Moving a shown mark (a member walks, the aim follows the pointer) writes the new place
 * into the same buffers: no new geometry, no new fade.
 */

import type { GroundView } from '../art/ground-view.ts';
import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import type { Color } from 'three';
import { features } from '../art/features.ts';
import type { Features } from '../art/features.ts';
import { PATH_WIDTH } from '../art/ground.ts';
import { riverCourse } from '../art/placement.ts';
import type { GameMap } from '../sim/index.ts';
import { hexAtPoint, hexCentre } from './coords.ts';
import { fieldsFor, shownAtFor } from './explored.ts';
import type { HeightGrid } from './heights.ts';
import { tone } from './standins.ts';
import { smoothRim, ZoneWash } from './zonewash.ts';
import type { WashReading } from './zonewash.ts';

/** How long a mark takes to come up or go, seconds (CONTRIBUTING section 4: at least 0.4). */
export const FADE_TIME = 0.45;
/** Height of a draped mark above the land (as marks.ts). */
const LIFT = 0.012;
const TAU = Math.PI * 2;

/** A point on the ground in scene units: x east, z south. */
export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

// ----- The diamonds -----

/** A hollow diamond: its half-diagonal and the width of its line, world units, each with a least size on the screen, CSS pixels. */
export interface DiamondSpec {
  readonly radius: number;
  readonly width: number;
  readonly minRadiusPx: number;
  readonly minWidthPx: number;
}

/** The diamond at a path's end by itself: the size and line of marks.ts pathShape's (0.085 and 0.026: 1.7 m and 0.52 m). */
export const AIM_DIAMOND: DiamondSpec = { radius: 0.085, width: 0.026, minRadiusPx: 9, minWidthPx: 1.6 };
/**
 * The member's diamond: smaller round a figure's feet (0.065: 1.3 m from the middle to a corner, 2.6 m
 * across), with a line HEAVIER times as wide as the aim's at every zoom (0.042: 0.84 m; at least 2.6 px).
 */
export const MEMBER_DIAMOND: DiamondSpec = { radius: 0.065, width: 0.042, minRadiusPx: 9, minWidthPx: 2.6 };
/** How much heavier the member's line is than the aim's, at least, at every scale. */
export const HEAVIER = 1.6;

/** The diamond's size and line at a scale (CSS pixels per world unit), never under its least size on the screen. */
export function diamondSize(spec: DiamondSpec, pxPerUnit: number): { radius: number; width: number } {
  const ppu = Math.max(1e-6, pxPerUnit);
  return { radius: Math.max(spec.radius, spec.minRadiusPx / ppu), width: Math.max(spec.width, spec.minWidthPx / ppu) };
}

/** Pieces of each side, so a draped diamond follows the slope. */
const SIDE_STEPS = 4;
/** Vertices of a diamond: four sides of SIDE_STEPS quads of two triangles. */
const DIAMOND_VERTS = 4 * SIDE_STEPS * 6;

/**
 * The triangles of a hollow diamond round (cx, cz) as x, z pairs: the band between an outer and an
 * inner diamond whose sides lie half the line's width out and in from the outline, with a corner
 * towards where the view faces (`yaw`, camera.ts: 0 north). The middle stays open.
 */
export function diamondTriangles(cx: number, cz: number, radius: number, width: number, yaw: number, out: Float32Array | number[] = []): Float32Array | number[] {
  // Mitred corners: a side's offset of w/2 moves the corner along the diagonal by w/2 · √2.
  const ro = radius + (width / 2) * Math.SQRT2;
  const ri = Math.max(0, radius - (width / 2) * Math.SQRT2);
  // Across the view (to the right on screen) and along it (away from the viewer), on the ground.
  const ax = Math.cos(yaw);
  const az = Math.sin(yaw);
  const fx = Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const corner = (k: number, r: number): [number, number] => {
    // Corners in turn: right, far, left, near.
    const u = k === 0 ? r : k === 2 ? -r : 0;
    const v = k === 1 ? r : k === 3 ? -r : 0;
    return [cx + u * ax + v * fx, cz + u * az + v * fz];
  };
  let n = 0;
  const put = (x: number, z: number): void => {
    out[n++] = x;
    out[n++] = z;
  };
  for (let k = 0; k < 4; k++) {
    const [oax, oaz] = corner(k, ro);
    const [obx, obz] = corner((k + 1) % 4, ro);
    const [iax, iaz] = corner(k, ri);
    const [ibx, ibz] = corner((k + 1) % 4, ri);
    for (let s = 0; s < SIDE_STEPS; s++) {
      const t0 = s / SIDE_STEPS;
      const t1 = (s + 1) / SIDE_STEPS;
      const o0x = oax + (obx - oax) * t0;
      const o0z = oaz + (obz - oaz) * t0;
      const o1x = oax + (obx - oax) * t1;
      const o1z = oaz + (obz - oaz) * t1;
      const i0x = iax + (ibx - iax) * t0;
      const i0z = iaz + (ibz - iaz) * t0;
      const i1x = iax + (ibx - iax) * t1;
      const i1z = iaz + (ibz - iaz) * t1;
      put(i0x, i0z);
      put(o0x, o0z);
      put(o1x, o1z);
      put(i0x, i0z);
      put(o1x, o1z);
      put(i1x, i1z);
    }
  }
  return out;
}

// ----- The zone's outline -----

/** A whole number from a zone's point in millimetres: the seed of its outline (the same zone, the same outline). */
export function zoneSeed(x: number, y: number): number {
  let h = Math.imul(Math.round(x) | 0, 0x9e3779b1) ^ Math.imul(Math.round(y) | 0, 0x85ebca77);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A small seeded generator (mulberry32): 0 ≤ value < 1. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One slow wave of the outline's distance from the zone's point, as a share of the reach. */
interface Wave {
  readonly k: number;
  readonly a: number;
  readonly phase: number;
}

/**
 * The plan of an outline before it meets the land: its waves, where it starts (radians), and its
 * strokes as angles from the start. The strokes' angles are shares of a whole turn: the strokes long
 * (STROKE_SPLIT_LONG to STROKE_MAX) and short (STROKE_MIN to STROKE_SPLIT_SHORT) by turns; the gaps short (GAP_MIN to GAP_MID) and long (GAP_MID to GAP_MAX) by
 * turns, and the gap that closes the turn wide (WIDE_MIN to WIDE_MAX), so that the gaps differ (the
 * widest at least twice the narrowest) and the outline is never closed.
 */
export interface ZonePlan {
  readonly waves: readonly Wave[];
  readonly start: number;
  readonly strokes: readonly (readonly [number, number])[];
  /** The seed of the dabs inside the strokes (zoneDabPattern). */
  readonly dabSeed: number;
  /** Where the outline is moved off a worn path it would run along (zoneOffWays): shares of the reach, at angles evenly round a turn from angle 0. */
  readonly push?: readonly number[];
}

export const STROKE_MIN = 0.07;
export const STROKE_SPLIT_SHORT = 0.11;
export const STROKE_SPLIT_LONG = 0.13;
export const STROKE_MAX = 0.18;
export const GAP_MIN = 0.012;
export const GAP_MID = 0.025;
export const GAP_MAX = 0.047;
export const WIDE_MIN = 0.05;
export const WIDE_MAX = 0.08;
/** The outline's distance from its point stays within these shares of the reach (the waves' amplitudes summed). */
export const WANDER_MIN = 0.7;
export const WANDER_MAX = 1.3;
/** Over any quarter turn the outline's distance from its point varies by at least this share of the reach, sampled at 144 points a turn (finely sampled, at least 0.07; tested): it never reads as arcs of one circle. */
export const WANDER_QUARTER = 0.08;

/** How often the waves may be drawn again for a rounder quarter turn (the last draw stands). */
const WANDER_TRIES = 24;

/** The least variation of the outline's distance (share of the reach) over any quarter turn, sampled. */
export function quarterVariation(waves: readonly Wave[]): number {
  const n = 144;
  const r: number[] = [];
  for (let i = 0; i < n; i++) {
    let v = 1;
    const ang = (i / n) * TAU;
    for (const w of waves) v += w.a * Math.sin(w.k * ang + w.phase);
    r.push(v);
  }
  let least = Infinity;
  for (let i = 0; i < n; i++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = 0; j <= n / 4; j++) {
      const v = r[(i + j) % n] as number;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    least = Math.min(least, hi - lo);
  }
  return least;
}

export function zonePlan(seed: number): ZonePlan {
  const rnd = generator(seed);
  // Four slow waves (two to five per turn), the two slowest strong, and two small ripples: an
  // uneven line that is visibly not a circle at every zoom, also in the planning view.
  // Where the waves would happen to cancel over some quarter turn (a stretch that reads as part of a
  // circle), their phases are drawn again, from the same seed, until no quarter turn is that round.
  let waves: Wave[] = [];
  for (let attempt = 0; attempt < WANDER_TRIES; attempt++) {
    waves = [
      { k: 2, a: 0.08 + 0.03 * rnd(), phase: rnd() * TAU },
      { k: 3, a: 0.06 + 0.02 * rnd(), phase: rnd() * TAU },
      { k: 4, a: 0.03 + 0.015 * rnd(), phase: rnd() * TAU },
      { k: 5, a: 0.02 + 0.01 * rnd(), phase: rnd() * TAU },
    ];
    waves.push({ k: 7, a: 0.008 + 0.006 * rnd(), phase: rnd() * TAU });
    waves.push({ k: 11, a: 0.004 + 0.004 * rnd(), phase: rnd() * TAU });
    if (quarterVariation(waves) >= WANDER_QUARTER) break;
  }
  const start = rnd() * TAU;
  const end = (1 - (WIDE_MIN + (WIDE_MAX - WIDE_MIN) * rnd())) * TAU;
  const strokes: [number, number][] = [];
  let a = 0;
  for (let guard = 0; guard < 64; guard++) {
    const long = strokes.length % 2 === 0;
    const len = (long ? STROKE_SPLIT_LONG + (STROKE_MAX - STROKE_SPLIT_LONG) * rnd() : STROKE_MIN + (STROKE_SPLIT_SHORT - STROKE_MIN) * rnd()) * TAU;
    if (end - (a + len) < STROKE_MIN * TAU) {
      // The last stroke runs to the wide gap if it is long enough; otherwise that gap takes in its room.
      if (end - a >= STROKE_MIN * TAU * 0.7) strokes.push([a, Math.min(end, a + STROKE_MAX * TAU)]);
      break;
    }
    strokes.push([a, a + len]);
    const short = strokes.length % 2 === 1;
    a += len + (short ? GAP_MIN + (GAP_MID - GAP_MIN) * rnd() : GAP_MID + (GAP_MAX - GAP_MID) * rnd()) * TAU;
  }
  return { waves, start, strokes, dabSeed: Math.floor(rnd() * 4294967296) >>> 0 };
}

/** How far an outline that would run along a worn path is moved off it, beyond WAY_BESIDE (world units: 0.6 m), and over how much of its length the move comes and goes (world units: 12 m). */
export const OFF_WAY_MARGIN = 0.03;
export const OFF_WAY_EASE = 0.6;

/**
 * The plan with its curve moved off every worn path it would run along (within WAY_BESIDE, at less
 * than WAY_ALONG_DEG): each such stretch is moved out or in from the point, whichever side of the
 * path most of it lies on, until it is WAY_BESIDE and OFF_WAY_MARGIN from the path, and the move
 * comes and goes over OFF_WAY_EASE on either side, so the curve stays smooth. Without it such a
 * stretch is cut (zoneStrokes' `beside`: no second track beside a path) and a long one (16 m of
 * the outline on the path itself, and more beside it, in the water demo of the midgame fixture)
 * leaves a third of the turn bare. Where the outline crosses a path it is still cut. From the map
 * alone (the paths are the map's), so exploring never moves it.
 */
export function zoneOffWays(centre: GroundPoint, reach: number, plan: ZonePlan, ways: { near(x: number, z: number): { d: number; dx: number; dz: number; px: number; pz: number } }): ZonePlan {
  const n = 720;
  const cosAlong = Math.cos((WAY_ALONG_DEG * Math.PI) / 180);
  const want = WAY_BESIDE + OFF_WAY_MARGIN;
  const base: ZonePlan = { waves: plan.waves, start: plan.start, strokes: plan.strokes, dabSeed: plan.dabSeed };
  // Which samples run along a path, and on which side of it (+1: the path lies inside, move out).
  const along: number[] = [];
  const side: number[] = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * TAU;
    const r = reach * zoneWander(base, ang);
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);
    const x = centre.x + ux * r;
    const z = centre.z + uz * r;
    const w = ways.near(x, z);
    const tx = -uz;
    const tz = ux;
    const cos = Math.abs(tx * w.dx + tz * w.dz) / (Math.hypot(w.dx, w.dz) || 1);
    along.push(w.d < want && cos > cosAlong ? 1 : 0);
    side.push((x - w.px) * ux + (z - w.pz) * uz);
  }
  const move = new Array<number>(n).fill(0);
  let any = false;
  for (let i0 = 0; i0 < n; i0++) {
    if (!along[i0] || along[(i0 + n - 1) % n]) continue;
    let i1 = i0;
    let lean = 0;
    while (along[i1 % n] && i1 < i0 + n) lean += side[i1++ % n] as number;
    const sign = lean < 0 ? -1 : 1;
    for (let k = i0; k < i1; k++) {
      const i = k % n;
      const ang = (i / n) * TAU;
      const r = reach * zoneWander(base, ang);
      let d = 0;
      for (; d < 0.8; d += 0.01) {
        const w = ways.near(centre.x + Math.cos(ang) * (r + sign * d), centre.z + Math.sin(ang) * (r + sign * d));
        if (w.d >= want) break;
      }
      move[i] = sign * d;
      any = true;
    }
  }
  if (!any) return plan.push ? base : plan;
  // The move comes and goes smoothly: the largest move out and the largest move in near each
  // sample, each weighed down by its distance along the curve.
  const ease = Math.max(2, Math.round((OFF_WAY_EASE / (reach * TAU)) * n));
  const push: number[] = [];
  for (let i = 0; i < n; i++) {
    let out = 0;
    let inn = 0;
    for (let k = -ease; k <= ease; k++) {
      const m = move[(((i + k) % n) + n) % n] as number;
      if (m === 0) continue;
      const t = 1 - Math.abs(k) / (ease + 1);
      const w = t * t * (3 - 2 * t);
      if (m > 0) out = Math.max(out, m * w);
      else inn = Math.max(inn, -m * w);
    }
    push.push((out - inn) / reach);
  }
  return { ...plan, push };
}

/** How many turns of its start an outline tries (zoneTurned), a whole turn round. */
export const TURN_TRIES = 48;

/**
 * The plan turned so that its gaps fall where the land would cut it anyway (water, built ground, a
 * worn path it crosses or runs along: `keep` and `beside`, the map's own and never the mist's, so
 * exploring never turns it). Only the strokes and the dabs turn with the start; the curve's form is
 * the waves' and stays. Of TURN_TRIES turns the one that keeps the most of its strokes is taken; on
 * a tie the plan's own. Without it a long cut (the outline lying on a worn path for 16 m, the water
 * demo of the midgame fixture) could meet the wide gap and leave a third of the turn with no stroke.
 */
export function zoneTurned(centre: GroundPoint, reach: number, plan: ZonePlan, keep: (x: number, z: number) => boolean, beside: ((x: number, z: number, tx: number, tz: number) => boolean) | null = null): ZonePlan {
  const n = 720;
  const ok: number[] = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * TAU;
    const r = reach * zoneWander(plan, ang);
    const x = centre.x + Math.cos(ang) * r;
    const z = centre.z + Math.sin(ang) * r;
    ok.push(keep(x, z) && !(beside && beside(x, z, -Math.sin(ang), Math.cos(ang))) ? 1 : 0);
  }
  // A cut is widened by CLEAR to each side, as zoneStrokes does.
  const widen = Math.ceil((CLEAR / Math.max(0.05, reach) / TAU) * n);
  const clear = ok.map((_, i) => {
    for (let k = -widen; k <= widen; k++) if (!ok[(((i + k) % n) + n) % n]) return 0;
    return 1;
  });
  const sum = [0];
  for (let i = 0; i < 2 * n; i++) sum.push((sum[i] as number) + (clear[i % n] as number));
  const kept = (start: number): number => {
    let t = 0;
    const s0 = (((start / TAU) * n) % n + n) % n;
    for (const [a0, a1] of plan.strokes) {
      const i0 = Math.floor(s0 + (a0 / TAU) * n);
      const i1 = Math.floor(s0 + (a1 / TAU) * n);
      t += (sum[Math.min(2 * n, i1)] as number) - (sum[Math.min(2 * n, i0)] as number);
    }
    return t;
  };
  let best = plan.start;
  let most = kept(plan.start);
  for (let k = 1; k < TURN_TRIES; k++) {
    const start = plan.start + (k / TURN_TRIES) * TAU;
    const v = kept(start);
    if (v > most) {
      most = v;
      best = start;
    }
  }
  return best === plan.start ? plan : { ...plan, start: best % TAU };
}

/** A plan as the marks draw it on a map: moved off the worn paths it would run along (zoneOffWays), then turned so that its gaps fall on the land's own cuts (zoneTurned). From the map alone: exploring never changes it. */
export function zoneSettled(centre: GroundPoint, reach: number, plan: ZonePlan, map: GameMap): ZonePlan {
  const ways = wornWays(map);
  return zoneTurned(centre, reach, zoneOffWays(centre, reach, plan, ways), zoneFixedGround(map), ways.beside);
}

/** Where an outline may lie whatever the mist covers: on the map, off the river, off built ground and off worn paths. */
export function zoneFixedGround(map: GameMap): (x: number, z: number) => boolean {
  const water = riverWater(map);
  const built = builtGround(map);
  const ways = wornWays(map);
  return (x, z) => hexAtPoint(map, x, z) >= 0 && !water(x, z) && !built(x, z) && !ways.on(x, z);
}

/** The outline's distance from its point at an angle, as a share of the reach. */
export function zoneWander(plan: ZonePlan, angle: number): number {
  let r = 1;
  for (const w of plan.waves) r += w.a * Math.sin(w.k * angle + w.phase);
  const p = plan.push;
  if (p) {
    const n = p.length;
    const f = ((((angle / TAU) % 1) + 1) % 1) * n;
    const i = Math.floor(f) % n;
    const t = f - Math.floor(f);
    r += (p[i] as number) * (1 - t) + (p[(i + 1) % n] as number) * t;
  }
  return r;
}

/** Along a stroke, the outline is sampled this often (world units: 0.4 m). */
const STEP = 0.02;
/** A gap where the outline meets water or hidden land starts this far before it (world units: 2 m). */
const CLEAR = 0.1;
/** Pieces shorter than this are left out (world units: 6 m): no specks. */
const MIN_PIECE = 0.3;

/**
 * The strokes of a zone's outline round `centre` at `reach` (world units), each a line of points,
 * cut where `keep` says the land is not to be drawn on: there the stroke has a gap that starts CLEAR
 * before it, also where only the band's edge (`halfWidth` to either side) would reach it, and where
 * `beside` says that the curve, running in direction (tx, tz) at a point, runs along a worn way.
 */
export function zoneStrokes(centre: GroundPoint, reach: number, plan: ZonePlan, keep: (x: number, z: number) => boolean, halfWidth: number, beside: ((x: number, z: number, tx: number, tz: number) => boolean) | null = null): GroundPoint[][] {
  const out: GroundPoint[][] = [];
  const dA = STEP / Math.max(0.05, reach);
  const clearSteps = Math.ceil(CLEAR / STEP);
  const side = halfWidth + 0.02;
  for (const [a0, a1] of plan.strokes) {
    const n = Math.max(2, Math.ceil((a1 - a0) / dA) + 1);
    const pts: GroundPoint[] = [];
    const ok: boolean[] = [];
    for (let i = 0; i < n; i++) {
      const ang = plan.start + a0 + ((a1 - a0) * i) / (n - 1);
      const r = reach * zoneWander(plan, ang);
      const cx = Math.cos(ang);
      const cz = Math.sin(ang);
      const x = centre.x + cx * r;
      const z = centre.z + cz * r;
      pts.push({ x, z });
      // The curve's direction here (d/dθ of the point) and the band's edges across it.
      const dr = (reach * (zoneWander(plan, ang + 1e-3) - zoneWander(plan, ang - 1e-3))) / 2e-3;
      const tx = dr * cx - r * cz;
      const tz = dr * cz + r * cx;
      const tl = Math.hypot(tx, tz) || 1;
      const nx = -tz / tl;
      const nz = tx / tl;
      let good = keep(x, z) && keep(x + nx * side, z + nz * side) && keep(x - nx * side, z - nz * side);
      if (good && beside) good = !beside(x, z, tx, tz);
      ok.push(good);
    }
    // Widen every cut by CLEAR on both sides.
    const clear = ok.map((_, i) => {
      for (let k = Math.max(0, i - clearSteps); k <= Math.min(n - 1, i + clearSteps); k++) if (!ok[k]) return false;
      return true;
    });
    let piece: GroundPoint[] = [];
    const flush = (): void => {
      if (piece.length >= 2 && lengthOf(piece) >= MIN_PIECE) out.push(piece);
      piece = [];
    };
    for (let i = 0; i < n; i++) {
      if (clear[i]) piece.push(pts[i] as GroundPoint);
      else flush();
    }
    flush();
  }
  return out;
}

function lengthOf(line: readonly GroundPoint[]): number {
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1] as GroundPoint;
    const b = line[i] as GroundPoint;
    s += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return s;
}

/** How far a stroke's ends taper to nothing, world units (3 m), at most a third of the stroke. */
const TAPER = 0.15;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * A dab's length and the gap after it, world units (0.9 to 2.2 m, and 0.24 to 0.56 m). The gaps are
 * short enough that the eye joins the dabs into one curve (they were 0.018 to 0.045 before the cure
 * round of step 24); the outline stays open where its strokes part (zonePlan's wide gaps).
 */
export const DAB_MIN = 0.045;
export const DAB_MAX = 0.11;
export const DAB_GAP_MIN = 0.012;
export const DAB_GAP_MAX = 0.028;
/** Each dab's strength and width, shares, drawn from the plan's dab seed (they were 0.6 to 1 and 0.75 to 1): even enough to read as one line. */
export const DAB_STRENGTH = [0.82, 1] as const;
export const DAB_WIDTH = [0.82, 1] as const;
/** Along a dab, the outline is sampled this often (world units: 0.2 m). */
const DAB_STEP = 0.01;

/** One dab of the pattern: its angles (from the plan's start), its strength and its width, shares. */
export interface DabSpan {
  readonly a0: number;
  readonly a1: number;
  readonly strength: number;
  readonly width: number;
}

/** The outline's point at an angle (from the plan's start). */
function curveAt(centre: GroundPoint, reach: number, plan: ZonePlan, rel: number): GroundPoint {
  const ang = plan.start + rel;
  const r = reach * zoneWander(plan, ang);
  return { x: centre.x + Math.cos(ang) * r, z: centre.z + Math.sin(ang) * r };
}

/**
 * The dabs round the whole turn, as angles from the plan's start, measured along the curve itself:
 * each DAB_MIN to DAB_MAX long, each gap DAB_GAP_MIN to DAB_GAP_MAX, each with a strength (0.6 to 1)
 * and a width (0.75 to 1) of its own, all from the plan's dab seed. The strokes and their cuts take
 * their dabs from this one pattern, so exploring land never moves a dab.
 */
export function zoneDabPattern(centre: GroundPoint, reach: number, plan: ZonePlan): DabSpan[] {
  const rnd = generator(plan.dabSeed);
  const out: DabSpan[] = [];
  const dA = 0.001 / Math.max(0.05, reach);
  let ang = 0;
  let prev = curveAt(centre, reach, plan, 0);
  // Walks along the curve by arc length.
  const walk = (length: number): number => {
    let s = 0;
    while (s < length && ang < TAU) {
      ang += dA;
      const p = curveAt(centre, reach, plan, ang);
      s += Math.hypot(p.x - prev.x, p.z - prev.z);
      prev = p;
    }
    return ang;
  };
  walk(DAB_GAP_MAX * rnd());
  while (ang < TAU) {
    const a0 = ang;
    const len = DAB_MIN + (DAB_MAX - DAB_MIN) * rnd();
    const a1 = walk(len);
    out.push({ a0, a1: Math.min(TAU, a1), strength: DAB_STRENGTH[0] + (DAB_STRENGTH[1] - DAB_STRENGTH[0]) * rnd(), width: DAB_WIDTH[0] + (DAB_WIDTH[1] - DAB_WIDTH[0]) * rnd() });
    walk(DAB_GAP_MIN + (DAB_GAP_MAX - DAB_GAP_MIN) * rnd());
  }
  return out;
}

/** A dab as drawn: its line of points, its strength and width (shares), and how much of it the stroke's end taper leaves (0 to 1). */
export interface Dab {
  readonly line: GroundPoint[];
  readonly strength: number;
  readonly width: number;
}

/** Dabs shorter than this after a cut are left out (world units: 0.4 m): no specks. */
const DAB_LEAST = 0.02;

/**
 * The dabs of a zone's strokes (zoneStrokes, after the cuts): each piece of a stroke takes the dabs
 * of the pattern that fall on it, cut at its ends, and fades out over TAPER towards its ends.
 */
export function zoneDabs(centre: GroundPoint, reach: number, plan: ZonePlan, pieces: readonly (readonly GroundPoint[])[], pattern: readonly DabSpan[]): Dab[] {
  const out: Dab[] = [];
  const rel = (p: GroundPoint): number => {
    const a = Math.atan2(p.z - centre.z, p.x - centre.x) - plan.start;
    return ((a % TAU) + TAU) % TAU;
  };
  for (const piece of pieces) {
    if (piece.length < 2) continue;
    const s0 = rel(piece[0] as GroundPoint);
    const s1 = rel(piece[piece.length - 1] as GroundPoint);
    if (s1 <= s0) continue;
    const pieceLen = lengthOf(piece);
    const taper = Math.min(TAPER, pieceLen / 3);
    for (const d of pattern) {
      if (d.a1 <= s0 || d.a0 >= s1) continue;
      const a0 = Math.max(s0, d.a0);
      const a1 = Math.min(s1, d.a1);
      const p0 = curveAt(centre, reach, plan, a0);
      const p1 = curveAt(centre, reach, plan, a1);
      const chord = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      if (chord < DAB_LEAST) continue;
      const n = Math.max(2, Math.ceil(chord / DAB_STEP) + 1);
      const line: GroundPoint[] = [];
      for (let i = 0; i < n; i++) line.push(curveAt(centre, reach, plan, a0 + ((a1 - a0) * i) / (n - 1)));
      // The stroke's end taper, at the dab's middle: the dabs fade out towards a stroke's ends.
      const mid = (a0 + a1) / 2;
      const along = (pieceLen * (mid - s0)) / (s1 - s0);
      const end = smoothstep(0, taper, along) * smoothstep(0, taper, pieceLen - along);
      if (end <= 0.05) continue;
      out.push({ line, strength: d.strength * end, width: d.width * (0.6 + 0.4 * end) });
    }
  }
  return out;
}

/**
 * A faint darker edge along both sides of each dab, so a pale dab is found on pale ground (an amber
 * wash, dry grass) as on dark: its colour as a share of the dab's, its strength, and how far out it
 * reaches (a share of the dab's half-width). Faint and broken with the dabs, it never makes a line of
 * its own.
 */
export const ZONE_EDGE = { shade: 0.3, alpha: 0.4, reach: 1.5 } as const;
/** Rows across a dab, as shares of its half-width, their colour (1 the dab's, ZONE_EDGE.shade its edge) and strength: soft at both edges, no hard rim. */
const ACROSS = [-ZONE_EDGE.reach, -1.12, -0.82, -0.4, 0, 0.4, 0.82, 1.12, ZONE_EDGE.reach] as const;
const ACROSS_SHADE = [ZONE_EDGE.shade, ZONE_EDGE.shade, 1, 1, 1, 1, 1, ZONE_EDGE.shade, ZONE_EDGE.shade] as const;
const ACROSS_ALPHA = [0, ZONE_EDGE.alpha, 0.9, 1, 1, 1, 0.9, ZONE_EDGE.alpha, 0] as const;
/** A dab fades in and out over this share of its length at each end. */
const DAB_FADE = 0.35;

/** The ribbons of the dabs: positions (x, y, z), normals (of the land if given, else up), colours with alpha (r, g, b, a) and indices; the same counts for the same dabs at every width. */
export function dabRibbons(dabs: readonly Dab[], halfWidth: number, y: (x: number, z: number) => number, normal: ((x: number, z: number) => [number, number, number]) | null = null): { position: Float32Array; normal: Float32Array; color: Float32Array; index: number[] } {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  for (const dab of dabs) {
    const line = dab.line;
    const n = line.length;
    if (n < 2) continue;
    const len = lengthOf(line);
    const base = pos.length / 3;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const p = line[i] as GroundPoint;
      if (i > 0) {
        const q = line[i - 1] as GroundPoint;
        s += Math.hypot(p.x - q.x, p.z - q.z);
      }
      const a = line[Math.max(0, i - 1)] as GroundPoint;
      const b = line[Math.min(n - 1, i + 1)] as GroundPoint;
      const tl = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / tl;
      const nz = (b.x - a.x) / tl;
      const fade = smoothstep(0, DAB_FADE * len, s) * smoothstep(0, DAB_FADE * len, len - s);
      const hw = halfWidth * dab.width * (0.55 + 0.45 * fade);
      const alpha = dab.strength * fade;
      ACROSS.forEach((share, k) => {
        const x = p.x + nx * hw * share;
        const z = p.z + nz * hw * share;
        pos.push(x, y(x, z), z);
        const nn = normal ? normal(x, z) : ([0, 1, 0] as [number, number, number]);
        nor.push(nn[0], nn[1], nn[2]);
        const shade = ACROSS_SHADE[k] as number;
        col.push(shade, shade, shade, alpha * (ACROSS_ALPHA[k] as number));
      });
      if (i > 0) {
        const r0 = base + (i - 1) * ACROSS.length;
        const r1 = base + i * ACROSS.length;
        // Wound to face up, so that the light falls on their front (a face seen from behind is lit as from below).
        for (let k = 0; k + 1 < ACROSS.length; k++) index.push(r0 + k, r1 + k + 1, r1 + k, r0 + k, r0 + k + 1, r1 + k + 1);
      }
    }
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nor), color: new Float32Array(col), index };
}

/**
 * The zone's band, half its width, world units (0.34 m), held on the screen between ZONE_PX.min and
 * ZONE_PX.max wide (CSS pixels). A little wider than before the cure round of step 24 (0.014, 3 to
 * 7 px), with the dark edge outside it.
 */
export const ZONE_HALF_WIDTH = 0.017;
export const ZONE_PX = { min: 4, max: 9 } as const;
export const ZONE_FLAT_PX = ZONE_PX.min;

/** The zone's half-width at a scale (CSS pixels per world unit): ZONE_HALF_WIDTH, but never wider than ZONE_PX.max nor narrower than ZONE_PX.min on the screen. */
export function zoneHalfWidth(pxPerUnit: number): number {
  const ppu = Math.max(1e-6, pxPerUnit);
  const px = Math.min(ZONE_PX.max, Math.max(ZONE_PX.min, 2 * ZONE_HALF_WIDTH * ppu));
  return px / 2 / ppu;
}

/** The zone's half-width in the planning view at its scale: as zoneHalfWidth. */
export function zoneFlatHalfWidth(planPpu: number): number {
  return zoneHalfWidth(planPpu);
}

/**
 * How strongly the draped outline is drawn: `far` from the middle zoom out, easing to `close` between
 * `fromPx` and `toPx` CSS pixels per world unit, where it is wide on the screen. (Before the cure
 * round of step 24: 0.85 and 0.72, paler dabs with no edge.)
 */
export const ZONE_DRAPED = { far: 0.95, close: 0.82, fromPx: 150, toPx: 650 } as const;

/** How strongly the draped outline is drawn at a scale: fainter close up than far (ZONE_DRAPED). */
export function zoneDrapedStrength(pxPerUnit: number): number {
  return ZONE_DRAPED.far - (ZONE_DRAPED.far - ZONE_DRAPED.close) * smoothstep(ZONE_DRAPED.fromPx, ZONE_DRAPED.toPx, pxPerUnit);
}

// ----- Where an outline may lie -----

/**
 * Where a zone's outline may be drawn for a view: on the map, on land that is shown and clear of the
 * mist's edge (explored.ts `shownAtFor`), off the river's water as drawn (art/placement.ts
 * riverCourse, with a margin beyond its width), fords included, and off built ground (`builtGround`).
 */
export function zoneGround(map: GameMap, view: GroundView | null): ZoneGround {
  const shown = shownAtFor(map, view);
  const water = riverWater(map);
  const built = builtGround(map);
  const ways = wornWays(map);
  const at = (x: number, z: number): boolean => hexAtPoint(map, x, z) >= 0 && shown(x, z) && !water(x, z) && !built(x, z) && !ways.on(x, z);
  // What it answers depends on the map and on the mist's fields alone (one object per set of flags).
  return Object.assign(at, { source: { map, fields: fieldsFor(map, view), shown } });
}

/**
 * Where an outline may lie, with what it was made from: the same map and fields give the same answers, so the marks need not cut the
 * outline again. `shown` is the land that is shown and clear of the mist's edge, which the zone's wash may lie on (zonewash.ts).
 */
export type ZoneGround = ((x: number, z: number) => boolean) & { readonly source?: { readonly map: GameMap; readonly fields: object; readonly shown?: (x: number, z: number) => boolean } };

/**
 * Where the zone's wash may lie (zonewash.ts): on the map, on shown land clear of the mist's edge and off the river's water as drawn
 * (with its bank). Built ground and worn paths are no gap for it: it lies under what stands there. Without what the ground was made
 * from (a test's own rule), where the outline may lie.
 */
export function washGround(ground: ZoneGround): (x: number, z: number) => boolean {
  const src = ground.source;
  if (!src || !src.shown) return ground;
  const { map, shown } = src;
  const water = riverWater(map);
  return (x, z) => hexAtPoint(map, x, z) >= 0 && shown(x, z) && !water(x, z);
}

/** Beyond a worn path's edge, how far it counts as the path for an outline that crosses it (world units: 1.2 m). */
export const WAY_BANK = 0.06;
/** Within this distance of a worn path's line (world units: 7 m), an outline that runs along it (within WAY_ALONG_DEG) is cut: no second track. */
export const WAY_BESIDE = 0.35;
export const WAY_ALONG_DEG = 35;

interface WaySeg {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}
const WAY_CELL = 0.5;
const wayCache = new WeakMap<Features, { on(x: number, z: number): boolean; beside(x: number, z: number, tx: number, tz: number): boolean; near(x: number, z: number): { d: number; dx: number; dz: number; px: number; pz: number } }>();

/**
 * The worn paths (art/features.ts) for an outline: `on` where it would cross one (the path's width and
 * WAY_BANK), `beside` where, running in direction (tx, tz), it would run along one within WAY_BESIDE.
 */
export function wornWays(map: GameMap): { on(x: number, z: number): boolean; beside(x: number, z: number, tx: number, tz: number): boolean; near(x: number, z: number): { d: number; dx: number; dz: number; px: number; pz: number } } {
  // The paths as the land is told now (art/features.ts, step 26i: over told land only).
  const f = features(map);
  const hit = wayCache.get(f);
  if (hit) return hit;
  const cells = new Map<number, WaySeg[]>();
  const key = (i: number, j: number): number => i * 4096 + j;
  for (const c of f.paths) {
    for (let i = 0; i + 1 < c.xs.length; i++) {
      const seg = { ax: c.xs[i] as number, az: c.ys[i] as number, bx: c.xs[i + 1] as number, bz: c.ys[i + 1] as number };
      const pad = WAY_BESIDE + PATH_WIDTH;
      for (let ci = Math.floor((Math.min(seg.ax, seg.bx) - pad) / WAY_CELL); ci <= Math.floor((Math.max(seg.ax, seg.bx) + pad) / WAY_CELL); ci++) {
        for (let cj = Math.floor((Math.min(seg.az, seg.bz) - pad) / WAY_CELL); cj <= Math.floor((Math.max(seg.az, seg.bz) + pad) / WAY_CELL); cj++) {
          const k = key(ci, cj);
          const list = cells.get(k);
          if (list) list.push(seg);
          else cells.set(k, [seg]);
        }
      }
    }
  }
  const near = (x: number, z: number): { d: number; dx: number; dz: number; px: number; pz: number } => {
    let best = { d: Infinity, dx: 1, dz: 0, px: x, pz: z };
    for (const s of cells.get(key(Math.floor(x / WAY_CELL), Math.floor(z / WAY_CELL))) ?? []) {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const l2 = dx * dx + dz * dz || 1e-12;
      const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      const px = s.ax + dx * t;
      const pz = s.az + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < best.d) best = { d, dx, dz, px, pz };
    }
    return best;
  };
  const cosAlong = Math.cos((WAY_ALONG_DEG * Math.PI) / 180);
  const ways = {
    near,
    on: (x: number, z: number): boolean => near(x, z).d < PATH_WIDTH / 2 + WAY_BANK,
    beside: (x: number, z: number, tx: number, tz: number): boolean => {
      const n = near(x, z);
      if (n.d >= WAY_BESIDE) return false;
      const cos = Math.abs(tx * n.dx + tz * n.dz) / ((Math.hypot(tx, tz) || 1) * (Math.hypot(n.dx, n.dz) || 1));
      return cos > cosAlong;
    },
  };
  wayCache.set(f, ways);
  return ways;
}

/** How far round the middle of a place with buildings the ground counts as built (world units: 12 m; it covers the place's hex, with no hex-shaped edge). */
export const BUILT_REACH = 0.6;

/** Whether a ground point lies on built ground: within BUILT_REACH of home, of a hex of the ark's ground or of a settlement. */
export function builtGround(map: GameMap): (x: number, z: number) => boolean {
  const centres = [...new Set([map.home, map.ark, ...(map.arkFootprint ?? []), ...map.settlements])].map((h) => hexCentre(map, h));
  return (x, z) => centres.some((c) => Math.abs(c.x - x) < BUILT_REACH && Math.abs(c.z - z) < BUILT_REACH && Math.hypot(c.x - x, c.z - z) < BUILT_REACH);
}

/** Beyond the river's water, how far its bank counts as water for an outline (world units: 1 m). */
const BANK = 0.05;
const rivers = new WeakMap<Features, (x: number, z: number) => boolean>();

/** Whether a ground point lies on the river's water (or within BANK of it): the river as the land is told now (art/features.ts). */
export function riverWater(map: GameMap): (x: number, z: number) => boolean {
  const f = features(map);
  const known = rivers.get(f);
  if (known) return known;
  const segs: { ax: number; az: number; bx: number; bz: number; half: number }[] = [];
  for (const river of riverCourse(map).rivers) {
    for (let i = 1; i < river.length; i++) {
      const a = river[i - 1] as { x: number; y: number; width: number };
      const b = river[i] as { x: number; y: number; width: number };
      segs.push({ ax: a.x, az: a.y, bx: b.x, bz: b.y, half: Math.max(a.width, b.width) / 2 + BANK });
    }
  }
  const test = (x: number, z: number): boolean => {
    for (const s of segs) {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      // A quick test on the box round the segment first.
      if (x < Math.min(s.ax, s.bx) - s.half || x > Math.max(s.ax, s.bx) + s.half || z < Math.min(s.az, s.bz) - s.half || z > Math.max(s.az, s.bz) + s.half) continue;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
      if (Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) < s.half) return true;
    }
    return false;
  };
  rivers.set(f, test);
  return test;
}

// ----- The flat diamonds and the ark's outline -----

/** The ark on the planning view: its footprint (world rectangle) and where its fill ends (world x), as planning.ts draws them. */
export interface OutlineBox {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  /** Where the fill from the west ends; null when there is no such line (nothing built, or all of it). */
  readonly fill: number | null;
}

/**
 * The ark's outline in the planning view, CSS pixels: its line inside the footprint (solid for all
 * but its last pixel, which fades), the line where its fill ends, and the clearance the flat
 * diamonds keep from both. One measure: planning.ts draws the outline with it.
 */
export const OUTLINE_PX = { line: 2.5, fill: 1, clear: 1.5 } as const;

/**
 * Where a flat diamond (its outer corners `extent` from its middle, facing `yaw`) stands clear of the
 * ark's outline and of the line where its fill ends, at the planning view's scale: the point itself if
 * it already is (tested on the diamond itself), else the nearest of the points that are, by the
 * diamond's square bounds, straight out across one of the footprint's sides or into it.
 */
export function clearOfOutline(p: GroundPoint, extent: number, yaw: number, planPpu: number, box: OutlineBox | null): GroundPoint {
  if (!box) return p;
  const px = 1 / Math.max(1e-6, planPpu);
  const sup = extent * Math.max(Math.abs(Math.cos(yaw)), Math.abs(Math.sin(yaw)));
  const line = OUTLINE_PX.line * px;
  const clear = OUTLINE_PX.clear * px;
  const fillHalf = (OUTLINE_PX.fill / 2) * px;
  const out = { x0: box.x0 - clear - sup, x1: box.x1 + clear + sup, z0: box.z0 - clear - sup, z1: box.z1 + clear + sup };
  const inner = { x0: box.x0 + line + clear + sup, x1: box.x1 - line - clear - sup, z0: box.z0 + line + clear + sup, z1: box.z1 - line - clear - sup };
  const fillClear = (q: GroundPoint): boolean => box.fill === null || Math.abs(q.x - box.fill) >= fillHalf + clear + sup;
  // Whether the diamond itself (not its square bounds) is clear already: wholly outside the footprint
  // with the clearance (separated along the footprint's sides or the diamond's own), or wholly inside
  // within the line and clear of the fill's end.
  const ux = Math.cos(yaw);
  const uz = Math.sin(yaw);
  const corners = (q: GroundPoint): GroundPoint[] => [
    { x: q.x + extent * ux, z: q.z + extent * uz },
    { x: q.x + extent * uz, z: q.z - extent * ux },
    { x: q.x - extent * ux, z: q.z - extent * uz },
    { x: q.x - extent * uz, z: q.z + extent * ux },
  ];
  const clearAlready = (q: GroundPoint): boolean => {
    const cs = corners(q);
    const bx0 = box.x0 - clear;
    const bx1 = box.x1 + clear;
    const bz0 = box.z0 - clear;
    const bz1 = box.z1 + clear;
    const boxPts = [
      { x: bx0, z: bz0 },
      { x: bx1, z: bz0 },
      { x: bx1, z: bz1 },
      { x: bx0, z: bz1 },
    ];
    const apart = (nx: number, nz: number): boolean => {
      const a = cs.map((c) => c.x * nx + c.z * nz);
      const b = boxPts.map((c) => c.x * nx + c.z * nz);
      return Math.max(...a) <= Math.min(...b) || Math.min(...a) >= Math.max(...b);
    };
    const h = Math.SQRT1_2;
    if (apart(1, 0) || apart(0, 1) || apart((ux + uz) * h, (uz - ux) * h) || apart((ux - uz) * h, (uz + ux) * h)) return true;
    const within = cs.every((c) => c.x >= box.x0 + line + clear && c.x <= box.x1 - line - clear && c.z >= box.z0 + line + clear && c.z <= box.z1 - line - clear);
    if (!within) return false;
    if (box.fill === null) return true;
    const f = box.fill;
    return cs.every((c) => c.x - f >= fillHalf + clear) || cs.every((c) => f - c.x >= fillHalf + clear);
  };
  if (clearAlready(p)) return p;
  const options: GroundPoint[] = [
    { x: out.x0, z: p.z },
    { x: out.x1, z: p.z },
    { x: p.x, z: out.z0 },
    { x: p.x, z: out.z1 },
  ];
  if (inner.x0 <= inner.x1 && inner.z0 <= inner.z1) {
    const q = { x: Math.min(inner.x1, Math.max(inner.x0, p.x)), z: Math.min(inner.z1, Math.max(inner.z0, p.z)) };
    if (box.fill !== null && !fillClear(q)) {
      const off = fillHalf + clear + sup;
      for (const x of [box.fill - off, box.fill + off]) if (x >= inner.x0 && x <= inner.x1) options.push({ x, z: q.z });
    } else options.push(q);
  }
  let best = options[0] as GroundPoint;
  for (const o of options) if (Math.hypot(o.x - p.x, o.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z)) best = o;
  return best;
}

// ----- The meshes -----

interface MarkMeshes {
  readonly draped: Mesh;
  readonly through: Mesh;
  readonly flat: Mesh;
}

/** Strength of each form: draped, seen through what stands in front, flat (planning view). */
interface Strength {
  readonly draped: number;
  readonly through: number;
  readonly flat: number;
}

/**
 * The scale (CSS pixels per world unit, at the view's middle) from which the seen-through form fades
 * out, and the one at which it is gone: from about the middle zoom down to the people's scale, where a
 * figure is some 20 to 40 pixels tall and a faint line across it could read as a cross.
 */
export const SEE_THROUGH_PX = { full: 250, gone: 450 } as const;

/** How strongly the seen-through form is drawn at a scale (1 far out, 0 close up). */
export function seeThrough(pxPerUnit: number): number {
  return 1 - smoothstep(SEE_THROUGH_PX.full, SEE_THROUGH_PX.gone, pxPerUnit);
}

/**
 * How strongly each form of a mark is drawn: on the land (draped), seen through what stands in front
 * of it (crowns, roofs; it fades out towards the people's scale, SEE_THROUGH_PX), and in the planning
 * view (flat). The seen-through forms are stronger than before the cure round of step 24 (diamond
 * 0.32, zone 0.22), so the member's diamond and the outline are found through the crowns at the
 * middle zoom.
 */
export const DIAMOND_STRENGTH: Strength = { draped: 0.95, through: 0.5, flat: 0.95 };
/** The zone's outline: its draped form fainter close up (zoneDrapedStrength). */
export const ZONE_STRENGTH: Strength = { draped: 1, through: 0.34, flat: 0.85 };

/** A fade: where it is (0 to 1) and where it goes. */
class Fade {
  level = 0;
  on = false;
  step(dt: number, instant: boolean): boolean {
    const target = this.on ? 1 : 0;
    if (this.level === target) return false;
    if (instant) this.level = target;
    else this.level = target > this.level ? Math.min(1, this.level + dt / FADE_TIME) : Math.max(0, this.level - dt / FADE_TIME);
    return this.level !== target;
  }
}

/**
 * How far above the outline its shadow is looked up (world units: 1.6 m). The outline lies a hand
 * above the land, under the land's own depth in the sun's shadow map in places, where it would be
 * drawn in shadow everywhere; looked up above it, it is in shadow where the land is.
 */
export const SHADOW_LIFT = 0.08;

/** The lit material of the outline on the land: as the ground's, with its shadow looked up SHADOW_LIFT higher. */
function litMaterial(colour: Color, depthTest: boolean): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: colour, vertexColors: true, transparent: true, opacity: 0, depthTest, depthWrite: false, roughness: 1, metalness: 0, fog: false, side: DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <shadowmap_vertex>', `#ifdef USE_SHADOWMAP\nworldPosition.y += ${SHADOW_LIFT.toFixed(3)};\n#endif\n#include <shadowmap_vertex>\n#ifdef USE_SHADOWMAP\nworldPosition.y -= ${SHADOW_LIFT.toFixed(3)};\n#endif`);
  };
  m.customProgramCacheKey = () => 'zone-outline-lit';
  return m;
}

function diamondGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(DIAMOND_VERTS * 3), 3));
  const c = new Float32Array(DIAMOND_VERTS * 4).fill(1);
  g.setAttribute('color', new BufferAttribute(c, 4));
  return g;
}

/**
 * The aim's diamond in the planning view has a thin dark rim outside and inside its pale line
 * (FLAT_RIM: CSS pixels, its tone and strength), so it stands out from the palest painted land too
 * (ripe grain under the threatened wash: L* 79.5 against the line's 97). The rim is part of its one
 * mesh: the pale line's band, then the outer rim, then the inner.
 */
export const FLAT_RIM = { px: 1.2, alpha: 0.7 } as const;

function rimmedDiamondGeometry(colour: Color): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(DIAMOND_VERTS * 3 * 3), 3));
  const c = new Float32Array(DIAMOND_VERTS * 3 * 4).fill(1);
  // The material's colour multiplies the vertices': the rim's vertices carry the rim's tone over it.
  const rim = tone('tar', 'base');
  for (let i = DIAMOND_VERTS; i < DIAMOND_VERTS * 3; i++) {
    c[i * 4] = rim.r / Math.max(1e-4, colour.r);
    c[i * 4 + 1] = rim.g / Math.max(1e-4, colour.g);
    c[i * 4 + 2] = rim.b / Math.max(1e-4, colour.b);
    c[i * 4 + 3] = FLAT_RIM.alpha;
  }
  g.setAttribute('color', new BufferAttribute(c, 4));
  return g;
}

/** Where a diamond is drawn: its middle and its outer corners' reach, draped and flat. */
interface DiamondPlace {
  readonly near: GroundPoint;
  readonly nearExtent: number;
  readonly flat: GroundPoint;
  readonly flatExtent: number;
}

/** The least gap kept between the aim's and the member's diamonds before the aim's gives way (CSS pixels). */
export const DIAMONDS_APART_PX = 2;

/** What the marks hold now, for the tests and the page's hook. */
export interface GroundMarksState {
  readonly member: GroundPoint | null;
  readonly aim: GroundPoint | null;
  readonly zone: { readonly centre: GroundPoint; readonly reach: number; readonly strokes: number } | null;
  /** How far each has come up, 0 to 1. */
  readonly levels: { readonly member: number; readonly zone: number; readonly aim: number };
}

/** What a test reads of the marks' state: how far each mark has come up (0 to 1) and the strokes of the zone's outline (0 without a zone). */
export interface MarksReading {
  readonly levels: { readonly member: number; readonly zone: number; readonly aim: number };
  readonly zoneStrokes: number;
}

export function readMarks(state: GroundMarksState): MarksReading {
  return { levels: { member: state.levels.member, zone: state.levels.zone, aim: state.levels.aim }, zoneStrokes: state.zone ? state.zone.strokes : 0 };
}

export class GroundMarks {
  readonly group = new Group();
  private readonly heights: HeightGrid;
  private readonly flatY: number;
  private readonly member: MarkMeshes;
  private readonly aim: MarkMeshes;
  private readonly zone: MarkMeshes;
  /** The faint wash of the zone's area (decision 256), shown and hidden with the outline. */
  private readonly wash: ZoneWash;
  private readonly fades = { member: new Fade(), zone: new Fade(), aim: new Fade() };
  /**
   * The aim's diamond gives way where it would lie on the member's (two hollow diamonds over each
   * other cross at right angles): it goes at once there and fades back in when they part, draped and
   * flat apart.
   */
  private readonly aimClear = { near: Object.assign(new Fade(), { on: true, level: 1 }), flat: Object.assign(new Fade(), { on: true, level: 1 }) };
  /** Where each diamond was last drawn, draped and flat, with its outer corners' reach. */
  private readonly placed: { member: DiamondPlace | null; aim: DiamondPlace | null } = { member: null, aim: null };
  private memberAt: GroundPoint | null = null;
  private aimAt: GroundPoint | null = null;
  private zoneAt: { centre: GroundPoint; reach: number; plan: ZonePlan; pattern: DabSpan[] } | null = null;
  private zoneLines: GroundPoint[][] = [];
  private zoneDabList: Dab[] = [];
  /** The draped outline's half-width as last built (it follows the scale, zoneHalfWidth). */
  private zoneHalf = ZONE_HALF_WIDTH;
  private readonly beside: ((x: number, z: number, tx: number, tz: number) => boolean) | null;
  private outline: OutlineBox | null = null;
  private zoneKey = '';
  private ground: ZoneGround;
  private yaw = 0;
  private ppu = 100;
  private planPpu = 60;
  private planning = 0;
  /** How strongly the seen-through forms are drawn at the present scale (seeThrough). */
  private through = 1;
  private readonly scratch = new Float32Array(DIAMOND_VERTS * 2);
  /** Geometries made since the marks were built (tests: moving a mark makes none). */
  built = 0;
  /** How often the outline was cut against the land (tests: a refresh with nothing changed cuts nothing). */
  cuts = 0;

  constructor(heights: HeightGrid, flatY: number, ground: ZoneGround, beside: ((x: number, z: number, tx: number, tz: number) => boolean) | null = null) {
    this.heights = heights;
    this.flatY = flatY;
    this.ground = ground;
    this.beside = beside;
    this.zone = this.meshes(tone('paper', 'pale'), 14, false);
    this.aim = this.meshes(tone('paper', 'pale'), 16, true, true);
    this.member = this.meshes(tone('household', 'base'), 18, true);
    for (const m of [this.zone, this.aim, this.member]) this.group.add(m.draped, m.through, m.flat);
    this.wash = new ZoneWash(flatY, tone('paper', 'pale'), washGround(ground));
    this.group.add(...this.wash.flats);
    this.group.name = 'ground-marks';
  }

  private meshes(colour: Color, order: number, diamond: boolean, rimmed = false): MarkMeshes {
    const mk = (geometry: BufferGeometry, depthTest: boolean, ro: number, lit: boolean): Mesh => {
      // The zone's outline on the land is lit as the ground is and takes its shadows, so a tree's
      // shadow passes over it; the diamonds and every flat form are drawn as they are.
      const material = lit ? litMaterial(colour, depthTest) : new MeshBasicMaterial({ color: colour, vertexColors: true, transparent: true, opacity: 0, depthTest, depthWrite: false, toneMapped: false, fog: false, side: DoubleSide });
      const m = new Mesh(geometry, material);
      m.receiveShadow = lit;
      m.renderOrder = ro;
      m.frustumCulled = false;
      m.visible = false;
      return m;
    };
    const draped = diamond ? diamondGeometry() : new BufferGeometry();
    const flat = diamond ? (rimmed ? rimmedDiamondGeometry(colour) : diamondGeometry()) : new BufferGeometry();
    this.built += 2;
    return { draped: mk(draped, true, order, !diamond), through: mk(draped, false, order + 1, !diamond), flat: mk(flat, false, 20 + order, false) };
  }

  /** The member's mark at a point (null: none). Moving it while shown writes into the same buffers and keeps its fade. */
  setMember(p: GroundPoint | null): void {
    this.memberAt = p;
    this.fades.member.on = p !== null;
    if (p) this.placeDiamond(this.member, p, MEMBER_DIAMOND);
    else this.placed.member = null;
    this.apply();
  }

  /** The aim's diamond at a point (null: none); as the member's mark. */
  setAim(p: GroundPoint | null): void {
    this.aimAt = p;
    this.fades.aim.on = p !== null;
    if (p) this.placeDiamond(this.aim, p, AIM_DIAMOND);
    else this.placed.aim = null;
    this.apply();
  }

  /**
   * A zone's outline round `centre` at `reach` (world units), its form from `seed` (zoneSeed), or
   * none. The same zone again changes nothing; another one comes up from nothing.
   */
  setZone(zone: { readonly centre: GroundPoint; readonly reach: number; readonly seed: number } | null): void {
    if (!zone) {
      this.fades.zone.on = false;
      this.zoneAt = null;
      this.wash.set(null);
      this.apply();
      return;
    }
    const same = this.zoneAt && this.zoneAt.centre.x === zone.centre.x && this.zoneAt.centre.z === zone.centre.z && this.zoneAt.reach === zone.reach && this.fades.zone.level > 0;
    if (same && this.fades.zone.on) return;
    if (!same) this.fades.zone.level = 0;
    const map = (this.ground as ZoneGround).source?.map;
    const plan = map ? zoneSettled(zone.centre, zone.reach, zonePlan(zone.seed), map) : zonePlan(zone.seed);
    this.zoneAt = { centre: zone.centre, reach: zone.reach, plan, pattern: zoneDabPattern(zone.centre, zone.reach, plan) };
    // The wash ends at the outline's own curve as the marks draw it (moved off the paths), smoothed so that it never follows a path's line.
    this.wash.set({ centre: zone.centre, rim: smoothRim((angle) => zone.reach * zoneWander(plan, angle)) });
    this.fades.zone.on = true;
    this.zoneKey = '';
    this.buildZone();
    this.apply();
  }

  /**
   * Where an outline may lie has changed (land explored, or the land's shape after exploring):
   * the outline is cut again (its geometry made anew only if its strokes changed, or with `reshaped`),
   * and the diamonds are draped again.
   */
  refresh(ground: ZoneGround, reshaped: boolean): void {
    // The same land and mist as before, and the land's shape unchanged: nothing to cut again (a view's
    // path may call this many times a second).
    const was = (this.ground as ZoneGround).source;
    const now = ground.source;
    if (!reshaped && was && now && was.map === now.map && was.fields === now.fields) return;
    this.ground = ground;
    if (reshaped) this.zoneKey = '';
    if (this.zoneAt) this.buildZone();
    this.wash.remask(washGround(ground));
    if (reshaped) {
      if (this.memberAt) this.placeDiamond(this.member, this.memberAt, MEMBER_DIAMOND);
      if (this.aimAt) this.placeDiamond(this.aim, this.aimAt, AIM_DIAMOND);
    }
  }

  /** The view's yaw and its scale at the middle (CSS pixels per world unit): the diamonds face the view and keep their least size. */
  setCamera(yaw: number, pxPerUnit: number): void {
    const turned = Math.abs(yaw - this.yaw) > 1e-4;
    const scaled = Math.abs(pxPerUnit - this.ppu) > this.ppu * 0.01;
    if (!turned && !scaled) return;
    this.yaw = yaw;
    this.ppu = pxPerUnit;
    this.through = seeThrough(pxPerUnit);
    if (this.memberAt) this.placeDiamond(this.member, this.memberAt, MEMBER_DIAMOND);
    if (this.aimAt) this.placeDiamond(this.aim, this.aimAt, AIM_DIAMOND);
    this.apply();
    // The outline's width follows the scale (held in pixels): its places are written again, no new geometry.
    const half = zoneHalfWidth(pxPerUnit);
    if (this.zoneAt && Math.abs(half - this.zoneHalf) > this.zoneHalf * 0.05) this.writeDraped(half);
  }

  /** The ark's outline in the planning view, which the flat diamonds stand clear of (null: none). */
  setOutline(box: OutlineBox | null): void {
    const same = box === this.outline || (box && this.outline && box.x0 === this.outline.x0 && box.x1 === this.outline.x1 && box.z0 === this.outline.z0 && box.z1 === this.outline.z1 && box.fill === this.outline.fill);
    if (same) return;
    this.outline = box;
    if (this.memberAt) this.placeDiamond(this.member, this.memberAt, MEMBER_DIAMOND);
    if (this.aimAt) this.placeDiamond(this.aim, this.aimAt, AIM_DIAMOND);
    this.apply();
  }

  /** The planning view's scale (CSS pixels per world unit when it is complete): its marks keep their least size there. */
  setPlanningScale(pxPerUnit: number): void {
    if (Math.abs(pxPerUnit - this.planPpu) < this.planPpu * 0.01) return;
    this.planPpu = pxPerUnit;
    if (this.memberAt) this.placeDiamond(this.member, this.memberAt, MEMBER_DIAMOND);
    if (this.aimAt) this.placeDiamond(this.aim, this.aimAt, AIM_DIAMOND);
    this.apply();
    if (this.zoneAt) {
      this.zoneKey = '';
      this.buildZone();
    }
  }

  setPlanning(p: number): void {
    if (p === this.planning) return;
    this.planning = p;
    this.apply();
  }

  /** Advances the fades; true while one still changes. */
  step(dt: number, instant: boolean): boolean {
    let changing = false;
    for (const f of [this.fades.member, this.fades.zone, this.fades.aim, this.aimClear.near, this.aimClear.flat]) if (f.step(dt, instant)) changing = true;
    if (this.wash.step(dt, instant)) changing = true;
    this.apply();
    return changing;
  }

  get state(): GroundMarksState {
    return {
      member: this.fades.member.on ? this.memberAt : null,
      aim: this.fades.aim.on ? this.aimAt : null,
      zone: this.zoneAt && this.fades.zone.on ? { centre: this.zoneAt.centre, reach: this.zoneAt.reach, strokes: this.zoneLines.length } : null,
      levels: { member: this.fades.member.level, zone: this.fades.zone.level, aim: this.fades.aim.level },
    };
  }

  /** The zone's strokes as drawn now (world units), after the cuts. */
  get strokes(): readonly (readonly GroundPoint[])[] {
    return this.zoneLines;
  }

  /** The dabs the strokes are drawn in. */
  get dabs(): readonly Dab[] {
    return this.zoneDabList;
  }

  /** The draped outline's half-width now (world units). */
  get zoneHalfWidth(): number {
    return this.zoneHalf;
  }

  /** The meshes, for the tests. */
  get parts(): { readonly member: MarkMeshes; readonly aim: MarkMeshes; readonly zone: MarkMeshes } {
    return { member: this.member, aim: this.aim, zone: this.zone };
  }

  /** The zone's wash as drawn now: how far it has come up, and the points of the land it tints (0 when none is drawn). */
  get washReading(): WashReading {
    return this.wash.reading;
  }

  /** The zone's wash, for the tests and the map's counts: the washes drawn now (washParts.drawn: one, two while one place gives way to another) and its pictures made. */
  get washParts(): ZoneWash {
    return this.wash;
  }

  /** How many of the marks' meshes are drawn now (the wash's apart: washParts.drawn). */
  get drawn(): number {
    let n = 0;
    for (const m of [this.member, this.aim, this.zone]) for (const mesh of [m.draped, m.through, m.flat]) if (mesh.visible) n++;
    return n;
  }

  private placeDiamond(m: MarkMeshes, p: GroundPoint, spec: DiamondSpec): void {
    const near = diamondSize(spec, this.ppu);
    const far = diamondSize(spec, this.planPpu);
    // In the planning view the diamond stands clear of the ark's outline (clearOfOutline), its rim too.
    const rim = m === this.aim ? FLAT_RIM.px / Math.max(1e-6, this.planPpu) : 0;
    const flatExtent = far.radius + (far.width / 2 + rim) * Math.SQRT2;
    const flatAt = clearOfOutline(p, flatExtent, this.yaw, this.planPpu, this.outline);
    this.placed[m === this.member ? 'member' : 'aim'] = { near: p, nearExtent: near.radius + (near.width / 2) * Math.SQRT2, flat: flatAt, flatExtent };
    for (const [mesh, size, flat] of [
      [m.draped, near, false],
      [m.flat, far, true],
    ] as const) {
      const c = flat ? flatAt : p;
      diamondTriangles(c.x, c.z, size.radius, size.width, this.yaw, this.scratch);
      const attr = mesh.geometry.getAttribute('position') as BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0, k = 0; i < DIAMOND_VERTS; i++, k += 3) {
        const x = this.scratch[i * 2] as number;
        const z = this.scratch[i * 2 + 1] as number;
        arr[k] = x;
        arr[k + 1] = flat ? this.flatY + 0.002 : this.heights.at(x, z) + LIFT;
        arr[k + 2] = z;
      }
      if (flat && rim > 0) {
        // The rim: a band just outside the line and one just inside it, after the line's vertices.
        for (const [band, r] of [
          // A side's offset of d moves a corner by d · √2 (diamondTriangles).
          [1, size.radius + (size.width / 2 + rim / 2) * Math.SQRT2],
          [2, Math.max(rim, size.radius - (size.width / 2 + rim / 2) * Math.SQRT2)],
        ] as const) {
          diamondTriangles(c.x, c.z, r, rim, this.yaw, this.scratch);
          for (let i = 0, k = band * DIAMOND_VERTS * 3; i < DIAMOND_VERTS; i++, k += 3) {
            arr[k] = this.scratch[i * 2] as number;
            arr[k + 1] = this.flatY + 0.002;
            arr[k + 2] = this.scratch[i * 2 + 1] as number;
          }
        }
      }
      attr.needsUpdate = true;
    }
  }

  private buildZone(): void {
    const z = this.zoneAt;
    if (!z) return;
    this.cuts++;
    const flatHalf = zoneFlatHalfWidth(this.planPpu);
    const lines = zoneStrokes(z.centre, z.reach, z.plan, this.ground, Math.max(ZONE_HALF_WIDTH, flatHalf), this.beside);
    const key = lines.map((l) => `${l.length}:${(l[0] as GroundPoint).x.toFixed(4)},${(l[0] as GroundPoint).z.toFixed(4)}`).join('|') + `@${z.centre.x},${z.centre.z},${z.reach},${this.planPpu.toFixed(2)}`;
    this.zoneLines = lines;
    if (key === this.zoneKey) return;
    this.zoneKey = key;
    this.zoneDabList = zoneDabs(z.centre, z.reach, z.plan, lines, z.pattern);
    this.zoneHalf = zoneHalfWidth(this.ppu);
    const draped = this.drapedRibbons(this.zoneHalf);
    const flat = dabRibbons(this.zoneDabList, flatHalf, () => this.flatY + 0.002);
    const make = (r: { position: Float32Array; normal: Float32Array; color: Float32Array; index: number[] }): BufferGeometry => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(r.position, 3));
      g.setAttribute('normal', new BufferAttribute(r.normal, 3));
      g.setAttribute('color', new BufferAttribute(r.color, 4));
      g.setIndex(r.index);
      this.built++;
      return g;
    };
    this.zone.draped.geometry.dispose();
    this.zone.flat.geometry.dispose();
    const g = make(draped);
    this.zone.draped.geometry = g;
    this.zone.through.geometry = g;
    this.zone.flat.geometry = make(flat);
  }

  /** The draped outline's ribbons at a half-width: on the land, with the land's normals. */
  private drapedRibbons(half: number): { position: Float32Array; normal: Float32Array; color: Float32Array; index: number[] } {
    const h = this.heights;
    const e = 0.02;
    return dabRibbons(
      this.zoneDabList,
      half,
      (x, zz) => h.at(x, zz) + LIFT,
      (x, zz) => {
        const nx = -(h.at(x + e, zz) - h.at(x - e, zz)) / (2 * e);
        const nz = -(h.at(x, zz + e) - h.at(x, zz - e)) / (2 * e);
        const l = Math.hypot(nx, 1, nz);
        return [nx / l, 1 / l, nz / l];
      },
    );
  }

  /** Writes the draped outline again at another half-width, into the same buffers. */
  private writeDraped(half: number): void {
    this.zoneHalf = half;
    const g = this.zone.draped.geometry;
    const pos = g.getAttribute('position') as BufferAttribute | undefined;
    const r = this.drapedRibbons(half);
    if (!pos || pos.array.length !== r.position.length) return;
    (pos.array as Float32Array).set(r.position);
    pos.needsUpdate = true;
    const nor = g.getAttribute('normal') as BufferAttribute;
    (nor.array as Float32Array).set(r.normal);
    nor.needsUpdate = true;
  }

  private apply(): void {
    const p = this.planning;
    const t = this.through;
    const show = (m: MarkMeshes, k: number, s: Strength): void => {
      const on = k > 0;
      m.draped.visible = on && p < 1;
      m.through.visible = on && p < 1 && t > 0;
      m.flat.visible = on && p > 0;
      (m.draped.material as MeshBasicMaterial).opacity = s.draped * k * (1 - p);
      (m.through.material as MeshBasicMaterial).opacity = s.through * k * (1 - p) * t;
      (m.flat.material as MeshBasicMaterial).opacity = s.flat * k * p;
    };
    show(this.member, this.fades.member.level, DIAMOND_STRENGTH);
    show(this.aim, this.fades.aim.level, DIAMOND_STRENGTH);
    // The aim's diamond gives way where it would lie on the member's.
    const a = this.fades.aim.on ? this.placed.aim : null;
    const b = this.fades.member.on ? this.placed.member : null;
    this.aimClear.near.on = !(a && b && Math.hypot(a.near.x - b.near.x, a.near.z - b.near.z) < a.nearExtent + b.nearExtent + DIAMONDS_APART_PX / Math.max(1e-6, this.ppu));
    this.aimClear.flat.on = !(a && b && Math.hypot(a.flat.x - b.flat.x, a.flat.z - b.flat.z) < a.flatExtent + b.flatExtent + DIAMONDS_APART_PX / Math.max(1e-6, this.planPpu));
    // Where they would overlap the aim's is taken away at once, so their sides never cross even for
    // a moment (a small mark that goes is no brightening); it comes back over the fade where it
    // overlaps nothing.
    if (!this.aimClear.near.on) this.aimClear.near.level = 0;
    if (!this.aimClear.flat.on) this.aimClear.flat.level = 0;
    const near = this.aimClear.near.level;
    const flat = this.aimClear.flat.level;
    (this.aim.draped.material as MeshBasicMaterial).opacity *= near;
    (this.aim.through.material as MeshBasicMaterial).opacity *= near;
    (this.aim.flat.material as MeshBasicMaterial).opacity *= flat;
    if (near <= 0) this.aim.draped.visible = this.aim.through.visible = false;
    if (flat <= 0) this.aim.flat.visible = false;
    show(this.zone, this.zoneAt || this.fades.zone.level > 0 ? this.fades.zone.level : 0, { ...ZONE_STRENGTH, draped: ZONE_STRENGTH.draped * zoneDrapedStrength(this.ppu) });
    this.wash.apply(p, this.ppu);
  }

  dispose(): void {
    for (const m of [this.member, this.aim, this.zone]) {
      m.draped.geometry.dispose();
      m.flat.geometry.dispose();
      for (const mesh of [m.draped, m.through, m.flat]) (mesh.material as MeshBasicMaterial).dispose();
    }
    this.wash.dispose();
  }
}
