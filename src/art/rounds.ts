/**
 * Round things behind heads (CONTRIBUTING section 3): a jar, a pot or a ring that lies on screen just
 * behind a head reads as a ring round it. The camera looks north (its yaw is fixed) and tilts from 26
 * degrees at the closest zoom to about 48 at the middle zoom (checked here up to 50); people are placed where no round thing
 * lies within a head and a half of their head and behind it, at any of those tilts.
 *
 * The round things of the model set's settlement pieces are given here as measured from the files
 * (the market stalls' pots, the smithy's water pot, the pen's ring of stones); the unit test
 * tests/unit/art/heads.test.ts checks every placement against the files themselves.
 */

import type { GameMap } from '../sim/index.ts';
import { heightAt } from './ground.ts';
import { settlementLayout } from './placement.ts';
import type { ThingPlace } from './placement.ts';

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

/** A round thing: where (metres, x east, y up, z south) and how big across (radius, metres). */
export interface RoundThing {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
}

/** Points of a model's round things in its own frame (metres; x across, y up, z towards the viewer). */
const STALL_WARES: readonly (readonly [number, number, number])[] = (() => {
  // Pots and baskets on and in front of a stall's table: the zone they fill, sampled.
  const out: [number, number, number][] = [];
  for (let x = -1.6; x <= 1.61; x += 0.4) for (let z = -0.35; z <= 1.21; z += 0.39) out.push([x, 0.45, z]);
  return out;
})();
const SMITHY_POT: readonly [number, number, number] = [1.43, 0.28, 0.55];
/**
 * The pen's ring of stones (pen_stone.glb, metres at full size): its middle, its half extents across
 * and front to back, the wall's height, and how far in and out its stones reach as shares of those
 * extents (the open middle where the animals stand; the stones' outermost reach). Measured from the file; tests/unit/art/herds.test.ts
 * checks them against it.
 */
export const PEN_RING = { cx: 0.247, cz: -0.201, rx: 5.399, rz: 3.892, y: 0.5, inner: 0.733, outer: 1.153 } as const;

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

/** The round things of a settlement hex's pieces. */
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
    if (l.pen) {
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        out.push(inPlace(map, l.pen, [PEN_RING.cx + Math.cos(a) * PEN_RING.rx, PEN_RING.y, PEN_RING.cz + Math.sin(a) * PEN_RING.rz], 0.25));
      }
    }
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

/** Where a point shows for the camera (looking north, tilted down by `tilt`): across, up, and how far back. */
export function onScreen(x: number, y: number, z: number, tilt: number): { u: number; v: number; depth: number } {
  return { u: x, v: y * Math.cos(tilt) - z * Math.sin(tilt), depth: -y * Math.sin(tilt) - z * Math.cos(tilt) };
}

/** Whether a head at world point (wx, wy), `head` metres above the ground, would have one of `things` just behind it at some tilt. */
export function roundBehindHead(map: GameMap, wx: number, wy: number, head: number, things: readonly RoundThing[]): boolean {
  const hx = wx * W;
  const hz = wy * W;
  const hy = ground(map, wx, wy) + head;
  for (const tilt of PEOPLE_TILTS) {
    const a = onScreen(hx, hy, hz, tilt);
    for (const t of things) {
      const b = onScreen(t.x, t.y, t.z, tilt);
      if (b.depth <= a.depth + 0.05) continue;
      // A little more room than the rule asks, for what the measures here leave out.
      if (Math.hypot(a.u - b.u, a.v - b.v) - t.r < ROUND_CLEAR + PLACING_MARGIN) return true;
    }
  }
  return false;
}
