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
 * - **The zone mark**: the outline of a work zone round its point at its reach. Soft (a feathered band
 *   whose strokes taper to nothing at both ends), uneven (its distance from the point wanders a little
 *   with a few slow waves), broken into strokes of unequal length with gaps of unequal length, one of
 *   them wide, so that it is never closed and never a ring. All strokes are parts of one curve round
 *   the point whose distance never falls to zero, so no two cross or meet. The curve's form comes from
 *   the zone's point alone (seeded from it, never from `Math.random`) and is the same every time;
 *   where it would lie over water, over land that is not shown or off the map, it simply has a gap,
 *   so its shape tells nothing about hidden land. It has a gap over built ground too (home, the ark's
 *   ground, a settlement), so that it never runs through a house or under the ark, where its faint
 *   seen-through form would lie across a wall or the hull.
 *
 * Both diamonds lie with a corner towards the view whichever way the view faces, so that they read
 * as diamonds at every yaw and none of their sides runs level behind a figure's legs; they keep a
 * least size on the screen (a few pixels drawn as a speck could read as a plus sign, CONTRIBUTING
 * section 3). Each mark exists three times, as the old ones: draped on the land, seen faintly
 * through what stands in front of it, and flat for the planning view. The seen-through form is drawn
 * over everything, figures too, so it fades out towards the people's scale (SEE_THROUGH_PX): close up
 * a stroke or a diamond's far side behind a standing figure would be drawn across its body. Each comes up and goes over
 * FADE_TIME (never faster than 0.4 s; at once for reduced motion and a still map); nothing pulses
 * or spins. Moving a shown mark (a member walks, the aim follows the pointer) writes the new place
 * into the same buffers: no new geometry, no new fade.
 */

import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial } from 'three';
import type { Color } from 'three';
import { riverCourse } from '../art/placement.ts';
import type { GameMap, PlayerView } from '../sim/index.ts';
import { hexAtPoint, hexCentre } from './coords.ts';
import { shownAtFor } from './explored.ts';
import type { HeightGrid } from './heights.ts';
import { tone } from './standins.ts';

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
export const WANDER_MIN = 0.8;
export const WANDER_MAX = 1.2;

export function zonePlan(seed: number): ZonePlan {
  const rnd = generator(seed);
  // Four slow waves (two to five per turn) and two small ripples: a soft, uneven line, never a circle.
  const waves: Wave[] = [
    { k: 2, a: 0.04 + 0.03 * rnd(), phase: rnd() * TAU },
    { k: 3, a: 0.02 + 0.025 * rnd(), phase: rnd() * TAU },
    { k: 4, a: 0.01 + 0.015 * rnd(), phase: rnd() * TAU },
    { k: 5, a: 0.01 + 0.015 * rnd(), phase: rnd() * TAU },
  ];
  for (const k of [7, 11]) waves.push({ k, a: 0.003 + 0.005 * rnd(), phase: rnd() * TAU });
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
  return { waves, start, strokes };
}

/** The outline's distance from its point at an angle, as a share of the reach. */
export function zoneWander(plan: ZonePlan, angle: number): number {
  let r = 1;
  for (const w of plan.waves) r += w.a * Math.sin(w.k * angle + w.phase);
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
 * before it, also where only the band's edge (`halfWidth` to either side) would reach it.
 */
export function zoneStrokes(centre: GroundPoint, reach: number, plan: ZonePlan, keep: (x: number, z: number) => boolean, halfWidth: number): GroundPoint[][] {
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
      ok.push(keep(x, z) && keep(x + cx * side, z + cz * side) && keep(x - cx * side, z - cz * side));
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
/** Rows across a stroke: the soft edge, the core, the core, the soft edge (shares of the half-width; the core is opaque). */
const ACROSS = [-1, -0.4, 0.4, 1] as const;
const ACROSS_ALPHA = [0, 1, 1, 0] as const;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** A soft band along each stroke, tapering at both ends: positions (x, y, z), colours with alpha (r, g, b, a) and indices. */
export function strokeRibbons(strokes: readonly (readonly GroundPoint[])[], halfWidth: number, y: (x: number, z: number) => number): { position: Float32Array; color: Float32Array; index: number[] } {
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  for (const line of strokes) {
    const n = line.length;
    if (n < 2) continue;
    const len = lengthOf(line);
    const taper = Math.min(TAPER, len / 3);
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
      // Tapered at both ends, and a little fuller and thinner along the way, as a soft hand-drawn stroke.
      const hw = halfWidth * smoothstep(0, taper, s) * smoothstep(0, taper, len - s) * (0.85 + 0.15 * Math.sin(s * 7 + line.length));
      ACROSS.forEach((share, k) => {
        const x = p.x + nx * hw * share;
        const z = p.z + nz * hw * share;
        pos.push(x, y(x, z), z);
        col.push(1, 1, 1, ACROSS_ALPHA[k] as number);
      });
      if (i > 0) {
        const r0 = base + (i - 1) * ACROSS.length;
        const r1 = base + i * ACROSS.length;
        for (let k = 0; k + 1 < ACROSS.length; k++) index.push(r0 + k, r1 + k, r1 + k + 1, r0 + k, r1 + k + 1, r0 + k + 1);
      }
    }
  }
  return { position: new Float32Array(pos), color: new Float32Array(col), index };
}

/** The zone's band, half its width, world units: 0.014 (0.28 m; its opaque core 0.11 m); in the planning view at least ZONE_FLAT_PX wide. */
export const ZONE_HALF_WIDTH = 0.014;
export const ZONE_FLAT_PX = 3;

/** The zone's half-width in the planning view at its scale (CSS pixels per world unit): 1.6 times the draped one, and at least ZONE_FLAT_PX wide. */
export function zoneFlatHalfWidth(planPpu: number): number {
  return Math.max(ZONE_HALF_WIDTH * 1.6, ZONE_FLAT_PX / 2 / Math.max(1e-6, planPpu));
}

// ----- Where an outline may lie -----

/**
 * Where a zone's outline may be drawn for a view: on the map, on land that is shown and clear of the
 * mist's edge (explored.ts `shownAtFor`), off the river's water as drawn (art/placement.ts
 * riverCourse, with a margin beyond its width), fords included, and off built ground (`builtGround`).
 */
export function zoneGround(map: GameMap, view: PlayerView | null): (x: number, z: number) => boolean {
  const shown = shownAtFor(map, view);
  const water = riverWater(map);
  const built = builtGround(map);
  return (x, z) => hexAtPoint(map, x, z) >= 0 && shown(x, z) && !water(x, z) && !built(x, z);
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
const rivers = new WeakMap<GameMap, (x: number, z: number) => boolean>();

/** Whether a ground point lies on the river's water (or within BANK of it). */
export function riverWater(map: GameMap): (x: number, z: number) => boolean {
  const known = rivers.get(map);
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
  rivers.set(map, test);
  return test;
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

const DIAMOND_STRENGTH: Strength = { draped: 0.95, through: 0.32, flat: 0.95 };
/** The zone's outline is lighter than a diamond: the land shows through it, so that it reads as a mark laid on the land and not as a pale road. */
const ZONE_STRENGTH: Strength = { draped: 0.62, through: 0.22, flat: 0.9 };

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

function diamondGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(DIAMOND_VERTS * 3), 3));
  const c = new Float32Array(DIAMOND_VERTS * 4).fill(1);
  g.setAttribute('color', new BufferAttribute(c, 4));
  return g;
}

/** What the marks hold now, for the tests and the page's hook. */
export interface GroundMarksState {
  readonly member: GroundPoint | null;
  readonly aim: GroundPoint | null;
  readonly zone: { readonly centre: GroundPoint; readonly reach: number; readonly strokes: number } | null;
  /** How far each has come up, 0 to 1. */
  readonly levels: { readonly member: number; readonly zone: number; readonly aim: number };
}

export class GroundMarks {
  readonly group = new Group();
  private readonly heights: HeightGrid;
  private readonly flatY: number;
  private readonly member: MarkMeshes;
  private readonly aim: MarkMeshes;
  private readonly zone: MarkMeshes;
  private readonly fades = { member: new Fade(), zone: new Fade(), aim: new Fade() };
  private memberAt: GroundPoint | null = null;
  private aimAt: GroundPoint | null = null;
  private zoneAt: { centre: GroundPoint; reach: number; plan: ZonePlan } | null = null;
  private zoneLines: GroundPoint[][] = [];
  private zoneKey = '';
  private ground: (x: number, z: number) => boolean;
  private yaw = 0;
  private ppu = 100;
  private planPpu = 60;
  private planning = 0;
  /** How strongly the seen-through forms are drawn at the present scale (seeThrough). */
  private through = 1;
  private readonly scratch = new Float32Array(DIAMOND_VERTS * 2);
  /** Geometries made since the marks were built (tests: moving a mark makes none). */
  built = 0;

  constructor(heights: HeightGrid, flatY: number, ground: (x: number, z: number) => boolean) {
    this.heights = heights;
    this.flatY = flatY;
    this.ground = ground;
    this.zone = this.meshes(tone('paper', 'pale'), 14, false);
    this.aim = this.meshes(tone('paper', 'pale'), 16, true);
    this.member = this.meshes(tone('household', 'base'), 18, true);
    for (const m of [this.zone, this.aim, this.member]) this.group.add(m.draped, m.through, m.flat);
    this.group.name = 'ground-marks';
  }

  private meshes(colour: Color, order: number, diamond: boolean): MarkMeshes {
    const mk = (geometry: BufferGeometry, depthTest: boolean, ro: number): Mesh => {
      const m = new Mesh(geometry, new MeshBasicMaterial({ color: colour, vertexColors: true, transparent: true, opacity: 0, depthTest, depthWrite: false, toneMapped: false, fog: false, side: DoubleSide }));
      m.renderOrder = ro;
      m.frustumCulled = false;
      m.visible = false;
      return m;
    };
    const draped = diamond ? diamondGeometry() : new BufferGeometry();
    const flat = diamond ? diamondGeometry() : new BufferGeometry();
    this.built += 2;
    return { draped: mk(draped, true, order), through: mk(draped, false, order + 1), flat: mk(flat, false, 20 + order) };
  }

  /** The member's mark at a point (null: none). Moving it while shown writes into the same buffers and keeps its fade. */
  setMember(p: GroundPoint | null): void {
    this.memberAt = p;
    this.fades.member.on = p !== null;
    if (p) this.placeDiamond(this.member, p, MEMBER_DIAMOND);
    this.apply();
  }

  /** The aim's diamond at a point (null: none); as the member's mark. */
  setAim(p: GroundPoint | null): void {
    this.aimAt = p;
    this.fades.aim.on = p !== null;
    if (p) this.placeDiamond(this.aim, p, AIM_DIAMOND);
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
      this.apply();
      return;
    }
    const same = this.zoneAt && this.zoneAt.centre.x === zone.centre.x && this.zoneAt.centre.z === zone.centre.z && this.zoneAt.reach === zone.reach && this.fades.zone.level > 0;
    if (same && this.fades.zone.on) return;
    if (!same) this.fades.zone.level = 0;
    this.zoneAt = { centre: zone.centre, reach: zone.reach, plan: zonePlan(zone.seed) };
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
  refresh(ground: (x: number, z: number) => boolean, reshaped: boolean): void {
    this.ground = ground;
    if (reshaped) this.zoneKey = '';
    if (this.zoneAt) this.buildZone();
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
    const through = seeThrough(pxPerUnit);
    if (through !== this.through) {
      this.through = through;
      this.apply();
    }
    if (this.memberAt) this.placeDiamond(this.member, this.memberAt, MEMBER_DIAMOND);
    if (this.aimAt) this.placeDiamond(this.aim, this.aimAt, AIM_DIAMOND);
  }

  /** The planning view's scale (CSS pixels per world unit when it is complete): its marks keep their least size there. */
  setPlanningScale(pxPerUnit: number): void {
    if (Math.abs(pxPerUnit - this.planPpu) < this.planPpu * 0.01) return;
    this.planPpu = pxPerUnit;
    if (this.memberAt) this.placeDiamond(this.member, this.memberAt, MEMBER_DIAMOND);
    if (this.aimAt) this.placeDiamond(this.aim, this.aimAt, AIM_DIAMOND);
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
    for (const f of [this.fades.member, this.fades.zone, this.fades.aim]) if (f.step(dt, instant)) changing = true;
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

  /** The zone's strokes as drawn now (world units). */
  get strokes(): readonly (readonly GroundPoint[])[] {
    return this.zoneLines;
  }

  /** The meshes, for the tests. */
  get parts(): { readonly member: MarkMeshes; readonly aim: MarkMeshes; readonly zone: MarkMeshes } {
    return { member: this.member, aim: this.aim, zone: this.zone };
  }

  /** How many of the marks' meshes are drawn now. */
  get drawn(): number {
    let n = 0;
    for (const m of [this.member, this.aim, this.zone]) for (const mesh of [m.draped, m.through, m.flat]) if (mesh.visible) n++;
    return n;
  }

  private placeDiamond(m: MarkMeshes, p: GroundPoint, spec: DiamondSpec): void {
    const near = diamondSize(spec, this.ppu);
    const far = diamondSize(spec, this.planPpu);
    for (const [mesh, size, flat] of [
      [m.draped, near, false],
      [m.flat, far, true],
    ] as const) {
      diamondTriangles(p.x, p.z, size.radius, size.width, this.yaw, this.scratch);
      const attr = mesh.geometry.getAttribute('position') as BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0, k = 0; i < DIAMOND_VERTS; i++, k += 3) {
        const x = this.scratch[i * 2] as number;
        const z = this.scratch[i * 2 + 1] as number;
        arr[k] = x;
        arr[k + 1] = flat ? this.flatY + 0.002 : this.heights.at(x, z) + LIFT;
        arr[k + 2] = z;
      }
      attr.needsUpdate = true;
    }
  }

  private buildZone(): void {
    const z = this.zoneAt;
    if (!z) return;
    const flatHalf = zoneFlatHalfWidth(this.planPpu);
    const lines = zoneStrokes(z.centre, z.reach, z.plan, this.ground, Math.max(ZONE_HALF_WIDTH, flatHalf));
    const key = lines.map((l) => `${l.length}:${(l[0] as GroundPoint).x.toFixed(4)},${(l[0] as GroundPoint).z.toFixed(4)}`).join('|') + `@${z.centre.x},${z.centre.z},${z.reach},${this.planPpu.toFixed(2)}`;
    this.zoneLines = lines;
    if (key === this.zoneKey) return;
    this.zoneKey = key;
    const draped = strokeRibbons(lines, ZONE_HALF_WIDTH, (x, zz) => this.heights.at(x, zz) + LIFT);
    const flat = strokeRibbons(lines, flatHalf, () => this.flatY + 0.002);
    const make = (r: { position: Float32Array; color: Float32Array; index: number[] }): BufferGeometry => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(r.position, 3));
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
    show(this.zone, this.zoneAt || this.fades.zone.level > 0 ? this.fades.zone.level : 0, ZONE_STRENGTH);
  }

  dispose(): void {
    for (const m of [this.member, this.aim, this.zone]) {
      m.draped.geometry.dispose();
      m.flat.geometry.dispose();
      for (const mesh of [m.draped, m.through, m.flat]) (mesh.material as MeshBasicMaterial).dispose();
    }
  }
}
