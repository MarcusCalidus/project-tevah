/**
 * The cattle of a settlement with a pen (decision 102: cattle from the pack beside our own sheep and
 * goats): one or two head grazing on open ground near the pen and its herder, within a short walk of
 * the herder so they read as tended. They are too long for the pen (art/herds.ts), so they stand
 * outside it: on the settlement's own open ground (meadow, hill or the trodden yard), never on a field
 * or a worn path, never on water or tar, never through a house, a tent, a stall, the smithy or the
 * pen's stones, never in anyone's way and never through one another. They do what the pen's animals do
 * (rest, lower their heads, eat, turn and walk a few steps), by the same timetable (`herdPose`), from
 * the map's hashes and each animal's index.
 *
 * `allHerdsOf` is every animal of the map's herds: the pens' and the cattle.
 */

import type { GameMap } from '../sim/index.ts';
import { groundModel, hexDistance, MAT, newSample, sampleGround } from './ground.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { ANIMAL_GAP, besidePen, bodyRadius, DRIFT_REST, DRIFT_START, herdAt, HORNED, standingFacing, walkDirection } from './herds.ts';
import type { HerdAnimal, HerdAnimalPlace, HerdClip } from './herds.ts';
import { settlementPieces, villageLayout } from './people.ts';
import { settlementLayout } from './placement.ts';

/** Metres per world unit. */
const W = 20;
/** How far from the herder the cattle graze (world units): a short walk. */
export const CATTLE_NEAR_HERDER = { min: 0.12, max: 0.5 } as const;
/** How far a head of cattle keeps from the pen's stones and from anyone standing or walking, metres. */
const OFF_STONES = 0.3;
/** How far out in its own hex a head of cattle may reach (0.5 is the hex's edge). */
const IN_HEX = 0.49;
const OFF_PEOPLE = 0.6;
/** How far the cattle keep from a market stall (world units: 5 m), and how far from the pen's middle they may graze (7 m). */
const MARKET_CLEAR = 0.25;
const NEAR_PEN = 0.4;
/** A few steps from one spot to the next, metres. */
const STEP = [0.6, 1.4] as const;
const REST_CLIPS: readonly HerdClip[] = ['idle', 'idle_headlow', 'eating'];

/** Ground cattle may stand on: open meadow and hill, the trodden yard; never a field, a path, water or tar. */
function openGround(map: GameMap, x: number, y: number): boolean {
  const s = newSample();
  sampleGround(groundModel(map), x, y, 64, s);
  return (s.mat === MAT.meadow || s.mat === MAT.hill || s.mat === MAT.clay) && s.wear <= 0.05;
}

/** Distance from a point to a segment (world units). */
function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/** Least distance between two segments (world units); 0 where they cross. */
function segmentGap(a: Point, b: Point, c: Point, d: Point): number {
  const cross = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  if (cross(c, d, a) * cross(c, d, b) < 0 && cross(a, b, c) * cross(a, b, d) < 0) return 0;
  return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
}

/** The ways an animal goes between its spots, and each spot alone. */
const ways = (spots: readonly Point[]): [Point, Point][] => [...spots.map((p) => [p, p] as [Point, Point]), ...spots.slice(1).map((p, i) => [spots[i] as Point, p] as [Point, Point])];

const cache = new WeakMap<GameMap, Map<number, HerdAnimalPlace[]>>();

/** The cattle of a settlement hex (none without a pen and its herder). */
export function cattleAt(map: GameMap, hex: number): HerdAnimalPlace[] {
  let byHex = cache.get(map);
  if (!byHex) cache.set(map, (byHex = new Map()));
  const hit = byHex.get(hex);
  if (hit) return hit;
  const out: HerdAnimalPlace[] = [];
  const h = map.hexes[hex];
  const pen = h && h.terrain === 'settlement' ? settlementLayout(map, hex).pen : null;
  const people = h ? villageLayout(map, hex) : [];
  const herder = people.find((p) => p.move === 'herd');
  if (h && pen && herder) {
    const c = worldCentre(h.col, h.row);
    const pieces = settlementPieces(map, hex).filter((p) => !(Math.abs(p.x - pen.x) < 1e-9 && Math.abs(p.y - pen.y) < 1e-9));
    // Everyone standing or walking: their places and their ways.
    const walkers: [Point, Point][] = people.map((p) => (p.route && p.route.length >= 2 ? [p.route[0] as Point, p.route[p.route.length - 1] as Point] : [{ x: p.x, y: p.y }, { x: p.x, y: p.y }]));
    const v = new Variation(hashInts(h.col, h.row, SALT.herds, 101));
    // A cow, at every other settlement with a pen a bull (so both are seen).
    const order = map.settlements.filter((x) => map.hexes[x]?.terrain === 'settlement' && settlementLayout(map, x).pen !== null).indexOf(hex);
    const first: HerdAnimal = order % 2 === 0 ? 'cow' : 'bull';
    // A billy goat grazes beside the cow (two goats do not fit a pen with a nanny).
    const herd: HerdAnimal[] = first === 'bull' ? ['bull'] : ['cow', 'billy'];
    const taken: { r: number; ways: [Point, Point][] }[] = [];
    // Clear for a footprint of radius r (world units) whose middle is at p.
    const fits = (p: Point, r: number): boolean => {
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const q = k === 12 ? p : { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
        if (hexDistance(q.x - c.x, q.y - c.y) > IN_HEX) return false;
        if (!openGround(map, q.x, q.y)) return false;
        if (!besidePen(pen, q, OFF_STONES)) return false;
      }
      if (pieces.some((s) => Math.hypot(p.x - s.x, p.y - s.y) < s.r + r)) return false;
      // Out by the pen, away from the market and the yard's houses: grazing ground, not the yard.
      if (stalls.some((s) => Math.hypot(p.x - s.x, p.y - s.y) < MARKET_CLEAR + r)) return false;
      if (Math.hypot(p.x - pen.x, p.y - pen.y) > NEAR_PEN) return false;
      return true;
    };
    const herderAt = { x: herder.x, y: herder.y };
    const stalls = settlementLayout(map, hex).stalls;
    herd.forEach((animal, i) => {
      const r = bodyRadius(animal) / W;
      const a = new Variation(hashInts(h.col, h.row, SALT.herds, 200 + i));
      for (let attempt = 0; attempt < 600; attempt++) {
        const ang = a.range(0, Math.PI * 2);
        const dist = a.range(CATTLE_NEAR_HERDER.min, CATTLE_NEAR_HERDER.max);
        const first = { x: herderAt.x + Math.cos(ang) * dist, y: herderAt.y + Math.sin(ang) * dist };
        if (!fits(first, r)) continue;
        const spots: Point[] = [first];
        const drift = walkDirection(a, animal);
        for (let k = 0; k < 2 && spots.length === k + 1; k++) {
          for (let tries = 0; tries < 12; tries++) {
            const last = spots[spots.length - 1] as Point;
            // Horned: one way only, never turning round (herds.ts HORNED).
            const t = HORNED.has(animal) ? drift : walkDirection(a, animal);
            const step = a.range(STEP[0], STEP[1]) / W;
            const next = { x: last.x + Math.cos(t) * step, y: last.y + Math.sin(t) * step };
            const near = Math.hypot(next.x - herderAt.x, next.y - herderAt.y);
            if (near < CATTLE_NEAR_HERDER.min || near > CATTLE_NEAR_HERDER.max) continue;
            // Every point of the way there clear too.
            let ok = fits(next, r);
            for (let s = 1; s < 4 && ok; s++) ok = fits({ x: last.x + ((next.x - last.x) * s) / 4, y: last.y + ((next.y - last.y) * s) / 4 }, r);
            if (ok) {
              spots.push(next);
              break;
            }
          }
        }
        if (spots.length < 2) continue;
        const mine = ways(spots);
        if (!mine.every(([p, q]) => walkers.every(([s, u]) => segmentGap(p, q, s, u) >= r + OFF_PEOPLE / W))) continue;
        if (!taken.every((tk) => mine.every(([p, q]) => tk.ways.every(([s, u]) => segmentGap(p, q, s, u) >= r + tk.r + ANIMAL_GAP / W)))) continue;
        taken.push({ r, ways: mine });
        const rests = spots.map(() => ({ clip: REST_CLIPS[a.int(0, REST_CLIPS.length - 1)] as HerdClip, seconds: HORNED.has(animal) ? a.range(DRIFT_REST[0], DRIFT_REST[1]) : a.range(7, 18) }));
        out.push({ key: `${hex}:cattle${i}`, hex, animal, spots, rests, turnSeconds: a.range(1.2, 1.8), offset: HORNED.has(animal) ? a.range(0, DRIFT_START) : a.range(0, 60), facing: HORNED.has(animal) ? Math.atan2((spots[1] as Point).x - first.x, (spots[1] as Point).y - first.y) : standingFacing(a, animal) });
        break;
      }
    });
  }
  byHex.set(hex, out);
  return out;
}

/** Every animal of the map's herds: the pens' sheep and goats and the cattle grazing beside them. */
export function allHerdsOf(map: GameMap): HerdAnimalPlace[] {
  return map.settlements.flatMap((s) => [...herdAt(map, s), ...cattleAt(map, s)]);
}
