/**
 * Round things behind heads (CONTRIBUTING section 3): a jar, a pot or a ring that lies on screen just
 * behind a head reads as a ring round it. The camera tilts from 26 degrees at the closest zoom to
 * about 48 at the middle zoom (checked here up to 50), and it turns (step 26e: `PEOPLE_YAWS`, eight
 * directions); the settlements' people are placed where no round thing lies within a head and a half
 * of their head and behind it, at any of those tilts, from every one of those directions. Callers
 * that place for the published camera alone (it looks north) pass `NORTH_ONLY`, the default.
 *
 * The settlement pieces bring no round thing since step 26e (`roundThingsAt` says what the family
 * still keeps clear of); what people hold (a bowl, a jar) still is one. The unit test
 * tests/unit/art/heads.test.ts checks every placement against the files themselves. The pen is not a
 * round thing: its wall is straight runs that meet at blunt corners (`PEN_WALL`), kept from closing
 * round a head (`lineRoundHead`, tests/unit/art/pen.test.ts); a stall's corner posts are kept from
 * rising behind a head (`uprightBehindHead`).
 */

import type { GameMap } from '../sim/index.ts';
import { groundModel, heightAt, newSample, sampleGround } from './ground.ts';
import { settlementLayout } from './placement.ts';
import type { FencePlace, ThingPlace } from './placement.ts';

/** Metres per world unit. */
const W = 20;
/** The ground's heights as the 3D scene shows them (render/heights.ts HEIGHT_SCALE). */
const RELIEF = 1.25;
/** A head's width, and how far clear of it (on screen, metres) a round thing must stay. */
export const HEAD_WIDTH = 0.2;
export const ROUND_CLEAR = 1.5 * HEAD_WIDTH;
const PLACING_MARGIN = 0.05;
/** The tilts the camera passes through at the zooms where people show (radians): 26 degrees up to a little past the middle zoom's. */
export const PEOPLE_TILTS = [26, 30, 34, 38, 42, 46, 50].map((d) => (d * Math.PI) / 180);
/** The directions the camera faces (radians from north towards east): the published camera's, and eight round. */
export const NORTH_ONLY: readonly number[] = [0];
export const PEOPLE_YAWS: readonly number[] = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => (d * Math.PI) / 180);

/** A round thing: where (metres, x east, y up, z south) and how big across (radius, metres). */
export interface RoundThing {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
}

/** Points of a model's goods in its own frame (metres; x across, y up, z towards the viewer). */
const STALL_WARES: readonly (readonly [number, number, number])[] = (() => {
  // The goods on and in front of a stall's table: the zone they fill, sampled.
  const out: [number, number, number][] = [];
  for (let x = -1.6; x <= 1.61; x += 0.4) for (let z = -0.35; z <= 1.21; z += 0.39) out.push([x, 0.45, z]);
  return out;
})();
const SMITHY_POT: readonly [number, number, number] = [1.43, 0.28, 0.55];
/**
 * The pen's footprint (pen_stone.glb, metres at full size, glTF axes: x east, z south): an ellipse
 * round its middle with half extents rx and rz, and the band, as shares of those extents, in which its
 * wall stands (`inner`: the open middle where the animals stand ends there; `outer`: the ground beyond
 * it, where the herder walks and the cattle graze, begins there). These are the numbers of the ring of
 * stones the pen was until step 26e; its wall of straight runs (`PEN_WALL`) keeps inside that band, so
 * the herd's places still fit. tests/unit/art/herds.test.ts checks the file against them.
 */
export const PEN_RING = { cx: 0.247, cz: -0.201, rx: 5.399, rz: 3.892, y: 0.5, inner: 0.733, outer: 1.153 } as const;
/**
 * The pen's wall (pen_stone.glb, tools/blender/models_camp.py PEN_CORNERS): the corners of its middle
 * line, metres at full size in the file's frame (x east, z south), the opening between the last and
 * the first; its half thickness, and the lowest and highest top of a run. tests/unit/art/pen.test.ts
 * checks them against the file.
 */
export const PEN_WALL = {
  corners: [
    [1.5, 3.45],
    [4.4, 2.3],
    [5.15, -0.4],
    [3.2, -3.35],
    [-1.0, -3.7],
    [-4.6, -1.9],
    [-4.85, 1.6],
    [-1.4, 3.5],
  ] as readonly (readonly [number, number])[],
  half: 0.3,
  top: [0.74, 0.97] as const,
} as const;

const ground = (map: GameMap, x: number, y: number): number => heightAt(map, x, y) * RELIEF * W;

/** A point of a model placed as the map places it (turned by −rotation about the upright, real size × scale). */
function inPlace(map: GameMap, t: ThingPlace, p: readonly [number, number, number], r: number): RoundThing {
  const yaw = -t.rotation;
  const px = p[0] * t.scale;
  const pz = p[2] * t.scale;
  const x = t.x * W + px * Math.cos(yaw) + pz * Math.sin(yaw);
  const z = t.y * W - px * Math.sin(yaw) + pz * Math.cos(yaw);
  return { x, y: ground(map, t.x, t.y) + p[1] * t.scale, z, r };
}

const cache = new WeakMap<GameMap, Map<number, RoundThing[]>>();

/**
 * What the family keeps its heads clear of at a settlement, as the published camera sees it
 * (family.ts, north only): the zone of a stall's goods and the smithy's clay nozzle, as before step
 * 26e. Since then the goods are square baskets and oblong clay troughs and dishes, with corners
 * (tools/blender/models_camp.py `pot`), and the nozzle is a tapering tube lying level, so none of
 * them is a round thing any more and the settlement people no longer keep from them (people.ts);
 * the family's places are left as they were (their placement is step 29b's). The pen is not among
 * them: its wall is straight runs (`PEN_WALL`, `lineRoundHead`).
 */
export function roundThingsAt(map: GameMap, hex: number): RoundThing[] {
  let byHex = cache.get(map);
  if (!byHex) cache.set(map, (byHex = new Map()));
  const hit = byHex.get(hex);
  if (hit) return hit;
  const out: RoundThing[] = [];
  if (map.hexes[hex]?.terrain === 'settlement') {
    const l = settlementLayout(map, hex);
    for (const t of l.stalls) for (const p of STALL_WARES) out.push(inPlace(map, t, p, 0.2));
    if (l.smithy) out.push(inPlace(map, l.smithy, SMITHY_POT, 0.25));
  }
  byHex.set(hex, out);
  return out;
}

/** A round thing standing on the ground at world point (x, y), its middle `up` metres high, `r` metres across (half). */
export function groundThing(map: GameMap, x: number, y: number, up: number, r: number): RoundThing {
  return { x: x * W, y: ground(map, x, y) + up, z: y * W, r };
}

/** A round thing held in the hands of someone standing at `at` (world units), facing `rotation`. */
export function heldThing(map: GameMap, at: { x: number; y: number }, rotation: number, held: { fwd: number; up: number; r: number }): RoundThing {
  return { x: at.x * W + Math.sin(rotation) * held.fwd, y: ground(map, at.x, at.y) + held.up, z: at.y * W + Math.cos(rotation) * held.fwd, r: held.r };
}

/**
 * Where a point shows for the camera facing `yaw` (radians from north towards east; 0 looks north)
 * and tilted down by `tilt`: across, up, and how far back.
 */
export function onScreen(x: number, y: number, z: number, tilt: number, yaw = 0): { u: number; v: number; depth: number } {
  const u = x * Math.cos(yaw) + z * Math.sin(yaw);
  const fwd = x * Math.sin(yaw) - z * Math.cos(yaw);
  return { u, v: y * Math.cos(tilt) + fwd * Math.sin(tilt), depth: -y * Math.sin(tilt) + fwd * Math.cos(tilt) };
}

/** Whether a head at world point (wx, wy), `head` metres above the ground, would have one of `things` just behind it at some tilt, from any of `yaws`. */
export function roundBehindHead(map: GameMap, wx: number, wy: number, head: number, things: readonly RoundThing[], yaws: readonly number[] = NORTH_ONLY): boolean {
  const hx = wx * W;
  const hz = wy * W;
  const hy = ground(map, wx, wy) + head;
  for (const yaw of yaws) {
    for (const tilt of PEOPLE_TILTS) {
      const a = onScreen(hx, hy, hz, tilt, yaw);
      for (const t of things) {
        const b = onScreen(t.x, t.y, t.z, tilt, yaw);
        if (b.depth <= a.depth + 0.05) continue;
        // A little more room than the rule asks, for what the measures here leave out.
        if (Math.hypot(a.u - b.u, a.v - b.v) - t.r < ROUND_CLEAR + PLACING_MARGIN) return true;
      }
    }
  }
  return false;
}

/** The pen's wall's top line in the world (metres: x east, y up, z south), a point every `step` metres along its runs, at the runs' middle height. */
export function penTopLine(map: GameMap, pen: ThingPlace, step = 0.1): [number, number, number][] {
  const yaw = -pen.rotation;
  const base = ground(map, pen.x, pen.y);
  const top = base + ((PEN_WALL.top[0] + PEN_WALL.top[1]) / 2) * pen.scale;
  const out: [number, number, number][] = [];
  for (let k = 0; k + 1 < PEN_WALL.corners.length; k++) {
    const a = PEN_WALL.corners[k] as readonly [number, number];
    const b = PEN_WALL.corners[k + 1] as readonly [number, number];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    for (let i = 0; i <= n; i++) {
      const px = (a[0] + ((b[0] - a[0]) * i) / n) * pen.scale;
      const pz = (a[1] + ((b[1] - a[1]) * i) / n) * pen.scale;
      out.push([pen.x * W + px * Math.cos(yaw) + pz * Math.sin(yaw), top, pen.y * W - px * Math.sin(yaw) + pz * Math.cos(yaw)]);
    }
  }
  return out;
}

/**
 * Whether a line of the world (a wall's top, `penTopLine`) would show close behind a head at world
 * point (wx, wy), `head` metres up, and go more than `share` of the way round it on the screen, at
 * some tilt, from any of `yaws`: a straight run goes half way round at most, passing right behind
 * the head's middle (a wall behind a person, as at any house), and a blunt corner of the wall bends
 * it a little further round; more than that is kept from any head (190 degrees here; the test fails
 * from 200, tests/unit/art/pen.test.ts).
 */
export function lineRoundHead(map: GameMap, wx: number, wy: number, head: number, line: readonly (readonly [number, number, number])[], yaws: readonly number[] = PEOPLE_YAWS, share = 190 / 360): boolean {
  const hx = wx * W;
  const hz = wy * W;
  const hy = ground(map, wx, wy) + head;
  const angles: number[] = [];
  for (const yaw of yaws) {
    for (const tilt of PEOPLE_TILTS) {
      const a = onScreen(hx, hy, hz, tilt, yaw);
      angles.length = 0;
      for (const q of line) {
        const b = onScreen(q[0], q[1], q[2], tilt, yaw);
        if (b.depth <= a.depth + 0.05) continue;
        if (Math.hypot(b.u - a.u, b.v - a.v) > ROUND_CLEAR + 0.1) continue;
        angles.push(Math.atan2(b.v - a.v, b.u - a.u));
      }
      if (angles.length > 1 && coverage(angles) > share * 2 * Math.PI) return true;
    }
  }
  return false;
}

/** How much of a full turn a set of directions spans (radians): a turn less its widest gap. */
export function coverage(angles: readonly number[]): number {
  const s = [...angles].sort((a, b) => a - b);
  let gap = (s[0] as number) + 2 * Math.PI - (s[s.length - 1] as number);
  for (let i = 1; i < s.length; i++) gap = Math.max(gap, (s[i] as number) - (s[i - 1] as number));
  return 2 * Math.PI - gap;
}

/** An upright post in the world (metres: x east, z south; from y0 up to y1). */
export interface Upright {
  readonly x: number;
  readonly z: number;
  readonly y0: number;
  readonly y1: number;
}

/**
 * The corner posts of the market stalls (tools/blender/models_camp.py `stall`: a post at each corner,
 * ±w/2 across and ±d/2 front to back), by the variant objects.ts draws (the files in the manifest's
 * order, market_stall_a to _c), metres at full size: half the width, half the depth, the highest top.
 */
const STALL_POSTS: readonly (readonly [number, number, number])[] = [
  [1.2, 0.8, 2.15],
  [1.0, 0.75, 2.15],
  [1.3, 0.85, 2.15],
];

/**
 * Where each stall's two clay pots stand (tools/blender/models_camp.py STALL_POTS, glTF frame: x
 * across, z towards the front, so the back is negative), by variant as `STALL_POSTS`: on the ground
 * under the back edge of the awning, one at each side of the seller (decision 66: pots and baskets).
 * Within about 0.6 m of the seller's feet, a pot shows below the seller's head at every tilt the
 * camera reaches; further off, behind the seller, it would show round the head.
 */
export const STALL_POTS: readonly (readonly (readonly [number, number])[])[] = [
  [
    [-0.42, -0.72],
    [0.44, -0.7],
  ],
  [
    [-0.38, -0.72],
    [0.37, -0.73],
  ],
  [
    [-0.44, -0.76],
    [0.42, -0.76],
  ],
];
/** A stall pot's middle above the ground and its half size (metres; it is 0.37 m high, 0.27 m across). */
export const POT_MIDDLE = 0.183;
export const POT_R = 0.183;

/** A stall's clay pots where the map places it: round things the people keep from behind their heads. */
export function stallPots(map: GameMap, t: ThingPlace): RoundThing[] {
  const v = Math.floor(t.variation * 37) % STALL_POTS.length;
  const pots = STALL_POTS[v] as readonly (readonly [number, number])[];
  // Seated as objects.ts seats a thing of the set (`real`): on the lowest ground within 0.35 of its
  // size from its middle, 0.002 world units down.
  const base = seatLowest(map, t.x, t.y, ((STALL_SIZE[v] as number) * 0.35 * t.scale) / W) - 0.002 * W;
  return pots.map(([x, z]) => ({ ...inPlace(map, t, [x, POT_MIDDLE, z], POT_R * t.scale), y: base + POT_MIDDLE * t.scale }));
}

/** The stalls' widest extent in plan, metres (the built files), by variant. */
export const STALL_SIZE: readonly number[] = [2.6, 2.2, 2.8];

/** The lowest ground (metres) at nine points within `r` world units of (x, y), as render/heights.ts `lowest` samples. */
export function seatLowest(map: GameMap, x: number, y: number, r: number): number {
  let low = Infinity;
  for (const [dx, dz] of [
    [0, 0],
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
    [r * 0.7, r * 0.7],
    [-r * 0.7, r * 0.7],
    [r * 0.7, -r * 0.7],
    [-r * 0.7, -r * 0.7],
  ] as const) {
    low = Math.min(low, ground(map, x + dx, y + dz));
  }
  return low;
}

/** A stall's four corner posts where the map places it. */
export function stallPosts(map: GameMap, t: ThingPlace): Upright[] {
  const [hw, hd, top] = STALL_POSTS[Math.floor(t.variation * 37) % STALL_POSTS.length] as readonly [number, number, number];
  const yaw = -t.rotation;
  const base = ground(map, t.x, t.y);
  const out: Upright[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * hw * t.scale;
      const pz = sz * hd * t.scale;
      out.push({ x: t.x * W + px * Math.cos(yaw) + pz * Math.sin(yaw), z: t.y * W - px * Math.sin(yaw) + pz * Math.cos(yaw), y0: base, y1: base + top * t.scale });
    }
  }
  return out;
}

/** Half a head's width and a little (metres on the screen): a post this close behind a head's middle rises out of it. */
const POST_CLEAR = 0.15;

/**
 * Whether an upright post would stand just behind a head at world point (wx, wy), `head` metres up,
 * and rise above it on the screen, at some tilt, from any of `yaws`: with the shoulders it would make a
 * T or a cross (CONTRIBUTING section 3; step 26e, a stall's corner post behind a buyer's head).
 */
export function uprightBehindHead(map: GameMap, wx: number, wy: number, head: number, posts: readonly Upright[], yaws: readonly number[] = PEOPLE_YAWS): boolean {
  const hx = wx * W;
  const hz = wy * W;
  const hy = ground(map, wx, wy) + head;
  for (const yaw of yaws) {
    for (const tilt of PEOPLE_TILTS) {
      const a = onScreen(hx, hy, hz, tilt, yaw);
      for (const p of posts) {
        const lo = onScreen(p.x, p.y0, p.z, tilt, yaw);
        const hi = onScreen(p.x, p.y1, p.z, tilt, yaw);
        // Behind the head where it passes it, and rising above it.
        if (hi.v < a.v + POST_CLEAR || lo.v > a.v) continue;
        const f = (a.v - lo.v) / (hi.v - lo.v || 1);
        const depth = lo.depth + (hi.depth - lo.depth) * f;
        if (depth <= a.depth + 0.05) continue;
        if (Math.abs(lo.u + (hi.u - lo.u) * f - a.u) < POST_CLEAR + PLACING_MARGIN) return true;
      }
    }
  }
  return false;
}

/**
 * Whether a fence piece from p to q (world units) would run through a market stall: through the
 * ground between its corner posts or its goods in front (step 26e: at settlement 187 the front fence
 * ran under a stall's table and behind its corner posts, and seen from the side a post stood across
 * the band). The renderer leaves such a piece out: the stall stands in the gap.
 */
export function fenceMeetsStall(p: { x: number; y: number }, q: { x: number; y: number }, stalls: readonly ThingPlace[]): boolean {
  return stalls.some((t) => {
    const [hw, hd] = STALL_POSTS[Math.floor(t.variation * 37) % STALL_POSTS.length] as readonly [number, number, number];
    // Into the stall's own frame (metres; x across, z front to back), as stallPosts places it.
    const yaw = -t.rotation;
    const frame = (w: { x: number; y: number }): [number, number] => {
      const x = ((w.x - t.x) * W) / t.scale;
      const z = ((w.y - t.y) * W) / t.scale;
      return [x * Math.cos(yaw) - z * Math.sin(yaw), x * Math.sin(yaw) + z * Math.cos(yaw)];
    };
    const a = frame(p);
    const b = frame(q);
    // The posts and the band's half thickness; the goods on the ground reach 1.1 m out in front.
    const lo = [-hw - 0.1, -hd - 0.1];
    const hi = [hw + 0.1, Math.max(hd, 1.1) + 0.1];
    // The segment against the box (Liang and Barsky's clipping).
    let t0 = 0;
    let t1 = 1;
    for (let k = 0; k < 2; k++) {
      const d = (b[k] as number) - (a[k] as number);
      if (Math.abs(d) < 1e-12) {
        if ((a[k] as number) < (lo[k] as number) || (a[k] as number) > (hi[k] as number)) return false;
        continue;
      }
      let u0 = ((lo[k] as number) - (a[k] as number)) / d;
      let u1 = ((hi[k] as number) - (a[k] as number)) / d;
      if (u0 > u1) [u0, u1] = [u1, u0];
      t0 = Math.max(t0, u0);
      t1 = Math.min(t1, u1);
      if (t0 > t1) return false;
    }
    return true;
  });
}

/** A fence piece to lay: its ends and its middle (world units), which way it runs and its length. */
export interface FencePiece {
  readonly a: { x: number; y: number };
  readonly b: { x: number; y: number };
  readonly x: number;
  readonly y: number;
  readonly yaw: number;
  readonly len: number;
}

/** The fewest pieces joined end to end that are laid as a fence: fewer fence nothing. */
export const FENCE_MIN_RUN = 3;

/**
 * The pieces of a wattle fence that the renderer lays (objects.ts `fence`), `pieceLen` world units
 * each, fitted to each stretch of the layout's points:
 * - only stretches within 30 degrees of east and west. The fence itself would hold from every side
 *   (step 26e: one woven band with its stakes inside, tests/unit/art/fence.test.ts); but no
 *   placement keeps off a fence's line yet (`settlementPieces` in people.ts has no fence, and neither
 *   people.ts nor family.ts checks one), and the steep stretches at a settlement's ends run where
 *   people stand (Noah warning at 187 would stand in one). The filter can go when the placements
 *   keep off fence lines;
 * - not the piece at the layout's `gap`, none through a market stall (`fenceMeetsStall`), none across a
 *   path (worn ground);
 * - and only runs of at least FENCE_MIN_RUN pieces joined end to end: a piece or two left alone fence
 *   nothing (step 26e: after the filters one lone piece stood by the smithy at 187, the only fence
 *   piece left on the map; so for now no fence is laid at all). `minRun` is for the tests.
 */
export function laidFencePieces(map: GameMap, f: FencePlace, stalls: readonly ThingPlace[], pieceLen: number, minRun = FENCE_MIN_RUN): FencePiece[] {
  const runs: FencePiece[][] = [];
  let run: FencePiece[] = [];
  const close = (): void => {
    if (run.length > 0) runs.push(run);
    run = [];
  };
  const sample = newSample();
  let piece = 0;
  for (let i = 0; i + 1 < f.points.length; i++) {
    const a = f.points[i] as { x: number; y: number };
    const b = f.points[i + 1] as { x: number; y: number };
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const yaw = Math.atan2(-(b.y - a.y), b.x - a.x);
    const n = Math.max(1, Math.round(len / pieceLen));
    if (Math.abs(Math.sin(yaw)) > Math.sin((30 * Math.PI) / 180)) {
      piece += n;
      close();
      continue;
    }
    for (let k = 0; k < n; k++, piece++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
      const q = { x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n };
      const x = (p.x + q.x) / 2;
      const y = (p.y + q.y) / 2;
      sampleGround(groundModel(map), x, y, 64, sample);
      if (piece === f.gap || fenceMeetsStall(p, q, stalls) || sample.wear > 0.02) {
        close();
        continue;
      }
      run.push({ a: p, b: q, x, y, yaw, len: len / n });
    }
  }
  close();
  return runs.filter((r) => r.length >= minRun).flat();
}
