/**
 * The people who are not the family: the village people at the settlements (decision 77) and the
 * Nephilim in threatened and unsafe regions (decisions 75 and 76). Pure functions of the map and the
 * player's view: the same view gives the same places. Nothing is drawn here (src/render/figures.ts
 * draws them, only on explored hexes).
 *
 * The village people go about their daily life: the smith at his anvil, a seller at each market
 * stall with one or two people at the goods, two talking (turned to each other, side-on to the
 * view), one eating, one passing with a jar, and a herder with the animals where the settlement has
 * tents. Where they stand never depends on the family: when a member of the family is on the
 * settlement's hex, nothing about them changes, and nobody turns to the family.
 *
 * The Nephilim stand or walk slowly on open ground in a region whose state in the view is
 * threatened or unsafe, two or three per region by hash, and nowhere else: never on or beside a
 * settlement's hex, nor on the ark's footprint or a path, never within two steps of a family member (such a figure is left out
 * for that season), never moving towards anyone. They change no rule; they show the region's state.
 */

import type { GameMap, PlayerView } from '../sim/index.ts';
import { groundModel, hexDistance, MAT, newSample, sampleGround } from './ground.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { settlementLayout } from './placement.ts';
import { besidePen } from './herds.ts';
import { heldThing, lineRoundHead, penTopLine, PEOPLE_YAWS, roundBehindHead, stallPosts, stallPots, uprightBehindHead } from './rounds.ts';
import type { RoundThing, Upright } from './rounds.ts';
import type { ThingPlace } from './placement.ts';

/** A figure of the model set placed on the map: which body, which movement, where. */
export interface PersonPlace {
  /** Unique among all people on the map (the renderer keeps a figure per key). */
  readonly key: string;
  /** The model's file name without `.glb` (`villager_smith`, `nephilim_b`, `figure_noah`). */
  readonly body: string;
  readonly hex: number;
  readonly move: string;
  readonly x: number;
  readonly y: number;
  /** The figure looks along (sin rotation, cos rotation) in (x, y): 0 is south, towards the view. */
  readonly rotation: number;
  /** For a walking movement: the stretch it walks to and fro along; null otherwise. */
  readonly route: readonly Point[] | null;
  /** 0–1: where in its movement the figure starts. */
  readonly phase: number;
}

/** The village people's bodies other than the smith and the herder. */
const VILLAGERS = ['villager_man_a', 'villager_man_b', 'villager_man_c', 'villager_man_d', 'villager_woman_a', 'villager_woman_b', 'villager_woman_c', 'villager_woman_d'] as const;
const NEPHILIM = ['nephilim_a', 'nephilim_b', 'nephilim_c'] as const;
/** Least distance between two people (world units; a hex is 20 m). */
const APART = 0.04;
/** A standing head's height (metres). */
const STANDING_HEAD = 1.62;
/** A buyer at a stall: out beyond the table's end, a little forward of its middle (world units at the stall's real size). */
const BUYER_ASIDE = 0.105;
/**
 * How far behind a stall's middle its seller stands (world units: 1.1 m, just behind the row of back
 * posts, between the two pots under the awning's back edge; under the awning, between the posts, a
 * corner post would stand behind the head seen from a diagonal).
 */
const STALL_SELLER_BACK = 0.055;
const BUYER_FORWARD = 0.025;
/** How far the herder keeps from the pen's stones, metres (a body's width and a little). */
const HERDER_OFF_WALL = 0.6;
/** Round things held in the hands (forward of the figure and up, metres; radius): the bowl of one eating, the jar of one carrying it. */
export const BOWL = { fwd: 0.3, up: 1.15, r: 0.1 } as const;
export const JAR = { fwd: 0.3, up: 1.0, r: 0.16 } as const;

/** Steps between two hexes. */
export function hexSteps(map: GameMap, a: number, b: number): number {
  const x = map.hexes[a];
  const y = map.hexes[b];
  if (!x || !y) return Infinity;
  const dq = x.q - y.q;
  const dr = x.r - y.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** A helper for one hex: clear ground (no plot, water, tar; none of the given pieces; nobody else) and a hash. */
function spotFinder(map: GameMap, hex: number, salt: number, pieces: readonly { x: number; y: number; r: number }[], placed: Point[], rounds: readonly RoundThing[] = [], wall: readonly (readonly [number, number, number])[] = [], posts: readonly Upright[] = []) {
  const h = map.hexes[hex] as { col: number; row: number };
  const c = worldCentre(h.col, h.row);
  const model = groundModel(map);
  const s = newSample();
  const v = new Variation(hashInts(h.col, h.row, SALT.people, salt));
  const clear = (x: number, y: number, keep = APART): boolean => {
    if (hexDistance(x - c.x, y - c.y) > 0.45) return false;
    sampleGround(model, x, y, 64, s);
    if (s.mat === MAT.soil || s.mat === MAT.bank || s.mat === MAT.bed || s.mat === MAT.wet || s.mat === MAT.tar || s.wear > 0.05) return false;
    if (pieces.some((p) => Math.hypot(x - p.x, y - p.y) < p.r)) return false;
    // No jar or pot just behind the head of whoever stands here, from any side (rounds.ts).
    if (rounds.length > 0 && roundBehindHead(map, x, y, STANDING_HEAD, rounds, PEOPLE_YAWS)) return false;
    // Nor a corner of the pen's wall closing round the head on the screen (rounds.ts).
    if (wall.length > 0 && lineRoundHead(map, x, y, STANDING_HEAD, wall)) return false;
    // Nor a stall's corner post rising behind the head (rounds.ts).
    if (posts.length > 0 && uprightBehindHead(map, x, y, STANDING_HEAD, posts)) return false;
    return !placed.some((p) => Math.hypot(x - p.x, y - p.y) < keep);
  };
  const around = (cx: number, cy: number, r0: number, r1: number): Point | null => {
    for (let k = 0; k < 40; k++) {
      const a = v.range(0, Math.PI * 2);
      const r = v.range(r0, r1);
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (clear(x, y)) return { x, y };
    }
    return null;
  };
  return { c, v, clear, around };
}

/** Where a thing of the model set faces (its +z, after the turn objects.ts gives it): (x, y) on the ground. */
function frontOf(t: ThingPlace): Point {
  return { x: Math.sin(-t.rotation), y: Math.cos(-t.rotation) };
}

/** What stands in a settlement's yard, as rough rounds (world units): houses, tents, the smithy and its wares, the pen, the stalls. Nobody stands on them. */
export function settlementPieces(map: GameMap, hex: number): { x: number; y: number; r: number }[] {
  const l = settlementLayout(map, hex);
  return [
    ...l.clusters.map((t) => ({ x: t.x, y: t.y - 0.14 * t.scale, r: 0.3 * t.scale })),
    ...l.dwellings.map((t) => ({ x: t.x, y: t.y, r: 0.14 })),
    ...l.tents.map((t) => ({ x: t.x, y: t.y, r: 0.16 })),
    ...(l.smithy ? [{ x: l.smithy.x, y: l.smithy.y, r: 0.15 }] : []),
    ...(l.wares ? [{ x: l.wares.x, y: l.wares.y, r: 0.09 }] : []),
    ...(l.pen ? [{ x: l.pen.x, y: l.pen.y, r: 0.15 }] : []),
    ...l.stalls.map((t) => ({ x: t.x, y: t.y, r: 0.07 })),
  ];
}

const villages = new WeakMap<GameMap, Map<number, readonly PersonPlace[]>>();

/** The village people of one settlement (a function of the map alone, so it is worked out once per hex). */
export function villageLayout(map: GameMap, hex: number): readonly PersonPlace[] {
  let byHex = villages.get(map);
  if (!byHex) villages.set(map, (byHex = new Map()));
  let hit = byHex.get(hex);
  if (!hit) byHex.set(hex, (hit = placeVillage(map, hex)));
  return hit;
}

function placeVillage(map: GameMap, hex: number): PersonPlace[] {
  const h = map.hexes[hex];
  if (!h || h.terrain !== 'settlement') return [];
  const l = settlementLayout(map, hex);
  const pieces = settlementPieces(map, hex);
  const placed: Point[] = [];
  const out: PersonPlace[] = [];
  // The stalls' clay pots (rounds.ts `stallPots`), and what people hold (heldBehind).
  const rounds: RoundThing[] = l.stalls.flatMap((t) => stallPots(map, t));
  const wall = l.pen ? penTopLine(map, l.pen) : [];
  const posts = l.stalls.flatMap((t) => stallPosts(map, t));
  const f = spotFinder(map, hex, 1, pieces, placed, rounds, wall, posts);
  const bodies = [...VILLAGERS].sort((a, b) => hashInts(hex, a.length + a.charCodeAt(a.length - 1)) - hashInts(hex, b.length + b.charCodeAt(b.length - 1)));
  let next = 0;
  const body = (): string => bodies[next++ % bodies.length] as string;
  /** Where the heads of those placed so far are: where each stands, or every point of a walk. */
  const heads: Point[] = [];
  const put = (key: string, b: string, move: string, x: number, y: number, rotation: number, route: Point[] | null = null): void => {
    placed.push({ x, y });
    if (route && route.length >= 2) {
      for (let i = 0; i + 1 < route.length; i++) {
        const p = route[i] as Point;
        const q = route[i + 1] as Point;
        for (let k = 0; k <= 10; k++) heads.push({ x: p.x + ((q.x - p.x) * k) / 10, y: p.y + ((q.y - p.y) * k) / 10 });
      }
    } else heads.push({ x, y });
    out.push({ key: `${hex}:${key}`, body: b, hex, move, x, y, rotation, route, phase: f.v.next() });
  };
  /** Whether a round thing in the hands of someone at `at`, facing `rotation`, would lie just behind a head already placed. */
  const heldBehind = (at: Point, rotation: number, held: { fwd: number; up: number; r: number }): boolean => {
    const thing = heldThing(map, at, rotation, held);
    return heads.some((p) => roundBehindHead(map, p.x, p.y, STANDING_HEAD, [thing], PEOPLE_YAWS));
  };
  // The smith inside his open shelter, side-on to the view, at his anvil.
  if (l.smithy) {
    const fr = frontOf(l.smithy);
    // At the anvil; if a round thing or a corner of the pen's wall would show round his head, a step along the anvil.
    let x = l.smithy.x + fr.x * 0.05;
    let y = l.smithy.y + fr.y * 0.05;
    for (const step of [-0.012, -0.024, -0.036, 0.012, 0.024]) {
      if (!roundBehindHead(map, x, y, STANDING_HEAD, rounds, PEOPLE_YAWS) && !(wall.length > 0 && lineRoundHead(map, x, y, STANDING_HEAD, wall))) break;
      x = l.smithy.x + fr.x * 0.05 + fr.y * step;
      y = l.smithy.y + fr.y * 0.05 - fr.x * step;
    }
    put('smith', 'villager_smith', 'smith', x, y, Math.atan2(fr.x, fr.y) + Math.PI / 2);
  }
  // At each stall: the seller behind it, one or two at the goods in front.
  l.stalls.forEach((t, i) => {
    const fr = frontOf(t);
    // The seller behind the stall, by its two pots (rounds.ts `stallPots`); if
    // a corner post would rise behind the head, or a pot lie just behind it, a short step along the
    // board or to or from it (a few centimetres: the pots stay at the seller's feet).
    const sellerAt = (along: number, back: number): Point => ({ x: t.x - fr.x * (STALL_SELLER_BACK + back) * t.scale + fr.y * along, y: t.y - fr.y * (STALL_SELLER_BACK + back) * t.scale - fr.x * along });
    const sellerFree = (p: Point): boolean => !uprightBehindHead(map, p.x, p.y, STANDING_HEAD, posts) && !roundBehindHead(map, p.x, p.y, STANDING_HEAD, rounds, PEOPLE_YAWS);
    const steps: readonly (readonly [number, number])[] = [[0, 0], [0.002, 0], [-0.002, 0], [0, 0.003], [0, -0.003], [0.002, 0.003], [-0.002, 0.003], [0.002, -0.003], [-0.002, -0.003], [0.004, 0], [-0.004, 0]];
    const seller = steps.map(([a, b]) => sellerAt(a, b)).find(sellerFree) ?? sellerAt(0, 0);
    const sx = seller.x;
    const sy = seller.y;
    put(`seller${i}`, body(), 'sell', sx, sy, Math.atan2(fr.x, fr.y));
    // The buyers at the table's ends, beside the line from the camera to the seller (never on it,
    // and never in front of the goods, which would then lie behind their heads), turned to the goods.
    const n = f.v.int(1, 2);
    const first = f.v.sign();
    for (let k = 0; k < n; k++) {
      const side = (k === 0 ? first : -first) * BUYER_ASIDE * t.scale;
      const x = t.x + fr.x * BUYER_FORWARD + fr.y * side;
      const y = t.y + fr.y * BUYER_FORWARD - fr.x * side;
      if (f.clear(x, y, 0.03)) put(`browse${i}.${k}`, body(), 'browse', x, y, Math.atan2(t.x - x, t.y - y));
    }
  });
  // Two talking, turned to each other, side-on to the view.
  let talk: Point | null = null;
  for (let k = 0; k < 40 && !talk; k++) {
    const p = f.around(f.c.x, f.c.y, 0.12, 0.38);
    if (p && f.clear(p.x + 0.035, p.y)) talk = p;
  }
  if (talk) {
    put('talk_a', body(), 'talk_a', talk.x, talk.y, Math.PI / 2);
    put('talk_b', body(), 'talk_b', talk.x + 0.035, talk.y, -Math.PI / 2);
  }
  // The herder with the animals: a slow walk of a few steps close beside the pen, behind it to the
  // north first, else along its open side to the south; never on its wall, never in another's way,
  // and no corner of the wall round the head (rounds.ts). Placed before the one eating and the one
  // with the jar, whose bowl and jar then keep from behind every point of the herder's walk.
  if (l.pen) {
    const pen = l.pen;
    let done = false;
    for (const out of [-0.17, -0.19, -0.22, 0.17, 0.2, 0.24, 0.28, 0.32]) {
      for (const dx of [0, -0.06, 0.06, -0.12, 0.12, -0.03, 0.03, -0.09, 0.09]) {
        const a = { x: pen.x + dx - 0.08, y: pen.y + out };
        const b = { x: pen.x + dx + 0.07, y: pen.y + out + 0.01 };
        let free = true;
        // Every few centimetres of the walk (a corner of the pen's wall shows round a head only over a short stretch).
        for (let k = 0; k <= 20 && free; k++) {
          const p = { x: a.x + ((b.x - a.x) * k) / 20, y: a.y + ((b.y - a.y) * k) / 20 };
          free = besidePen(pen, p, HERDER_OFF_WALL) && f.clear(p.x, p.y, 0.03);
        }
        if (!free) continue;
        put('herder', 'villager_herder', 'herd', (a.x + b.x) / 2, (a.y + b.y) / 2, Math.atan2(b.x - a.x, b.y - a.y), [a, b]);
        done = true;
        break;
      }
      if (done) break;
    }
  }
  // One eating, by a house: the bowl in their hands never just behind another's head.
  for (let k = 0; k < 24; k++) {
    const eat = f.around(f.c.x, f.c.y, 0.12, 0.38);
    if (!eat) break;
    const rotation = f.v.range(-1.2, 1.2);
    if (heldBehind(eat, rotation, BOWL)) continue;
    put('eat', body(), 'eat', eat.x, eat.y, rotation);
    break;
  }
  // One passing with a jar, to and fro across the yard.
  for (let k = 0; k < 24; k++) {
    const a = f.v.range(0, Math.PI);
    const p = f.around(f.c.x, f.c.y, 0.1, 0.3);
    if (!p) break;
    const q = { x: p.x + Math.cos(a) * 0.22, y: p.y + Math.sin(a) * 0.22 };
    let ok = true;
    for (let i = 1; i <= 8 && ok; i++) ok = f.clear(p.x + ((q.x - p.x) * i) / 8, p.y + ((q.y - p.y) * i) / 8, 0.03);
    if (!ok) continue;
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const rotation = Math.atan2(q.x - p.x, q.y - p.y);
    if (heldBehind(mid, rotation, JAR)) continue;
    put('jar', body(), 'carry_jar', mid.x, mid.y, rotation, [p, q]);
    break;
  }
  return out;
}

/** All village people on the map. */
export function villagersOf(map: GameMap): PersonPlace[] {
  return map.settlements.flatMap((s) => [...villageLayout(map, s)]);
}

/**
 * The Nephilim shown for a view: in threatened and unsafe regions only, never near the family. The
 * family's hexes are where the view puts the members and, when the map shows a plan, every hex a
 * figure of the family stands on (render/figures.ts `peopleOf` passes them).
 */
export function nephilimOf(map: GameMap, view: PlayerView, familyHexes: readonly number[] = []): PersonPlace[] {
  const out: PersonPlace[] = [];
  const family = [...view.members.map((m) => m.position), ...familyHexes];
  for (const region of view.regions) {
    if (region.status !== 'threatened' && region.status !== 'unsafe') continue;
    const { salt, candidates } = nephilimCandidates(map, region.id);
    const n = 2 + (salt % 2);
    candidates.slice(0, n).forEach((h, i) => {
      // Left out for the season when a member of the family is within two steps.
      if (family.some((p) => hexSteps(map, p, h.index) <= 2)) return;
      const spot = nephilimSpotIn(map, h.index, i, NEPHILIM[(salt + i) % NEPHILIM.length] as string);
      if (spot) out.push(spot);
    });
  }
  return out;
}

/** The hexes of open ground in a region where the Nephilim may stand, in an order fixed by the region and the hex, and the region's salt. */
function nephilimCandidates(map: GameMap, region: string): { salt: number; candidates: GameMap['hexes'][number][] } {
  const footprint = new Set(map.arkFootprint ?? []);
  const salt = [...region].reduce((a, ch) => hashInts(a, ch.charCodeAt(0)), 7);
  const candidates = map.hexes
    .filter((h) => h.region === region && (h.terrain === 'plain' || h.terrain === 'hill') && !footprint.has(h.index))
    // Off a settlement and the hexes round it (its smithy, its market, its yard's edge).
    .filter((h) => !map.settlements.some((s) => hexSteps(map, s, h.index) <= 1))
    .sort((a, b) => hashInts(salt, a.index) - hashInts(salt, b.index));
  return { salt, candidates };
}

/** The place of a figure of the Nephilim on a candidate hex (the `i`-th of its region), standing or walking slowly to and fro; null where the hex has no clear ground. */
function nephilimSpotIn(map: GameMap, hex: number, i: number, body: string): PersonPlace | null {
  const placed: Point[] = [];
  const f = spotFinder(map, hex, 2 + i, [], placed);
  const p = f.around(f.c.x, f.c.y, 0.08, 0.34);
  if (!p) return null;
  const walk = f.v.next() < 0.5;
  if (walk) {
    // A slow walk to and fro along a short stretch, across the hex: clear at every point of it
    // (in the hex, off paths, fields and water).
    const a = f.v.range(0, Math.PI);
    const q = { x: p.x + Math.cos(a) * 0.16, y: p.y + Math.sin(a) * 0.16 };
    const steps = 8;
    let free = true;
    for (let k = 1; k <= steps && free; k++) free = f.clear(p.x + ((q.x - p.x) * k) / steps, p.y + ((q.y - p.y) * k) / steps, 0);
    if (free) return { key: `neph:${hex}`, body, hex, move: 'walk_heavy', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, rotation: Math.atan2(q.x - p.x, q.y - p.y), route: [p, q], phase: f.v.next() };
  }
  return { key: `neph:${hex}`, body, hex, move: 'stand_heavy', x: p.x, y: p.y, rotation: f.v.range(0, Math.PI * 2), route: null, phase: f.v.next() };
}

/** Step 25b: the figures of the Nephilim of one region and every place each may take there. */
export interface NephilimRegion {
  /** How many figures the region shows (two or three, by its hash). */
  readonly count: number;
  /** The body of each figure, by its number. */
  readonly bodies: readonly string[];
  /** Every place in the region, in its fixed order: the first `count` are the places the turn-based map shows. */
  readonly spots: readonly PersonPlace[];
}

const nephilimRegions = new WeakMap<GameMap, Map<string, NephilimRegion>>();

/**
 * Step 25b, the game in real time: the figures of the Nephilim of a region and every place they may
 * take there, by the rules of `nephilimOf` (open ground in the region, off a settlement and the hexes
 * round it, off the ark's footprint, paths, fields and water). A function of the map alone, worked
 * out once per region. Which place a figure takes, away from the family at every tick, is the map's
 * (src/render/rt-nephilim.ts).
 */
export function nephilimRegion(map: GameMap, region: string): NephilimRegion {
  let byRegion = nephilimRegions.get(map);
  if (!byRegion) nephilimRegions.set(map, (byRegion = new Map()));
  const hit = byRegion.get(region);
  if (hit) return hit;
  const { salt, candidates } = nephilimCandidates(map, region);
  const count = 2 + (salt % 2);
  const bodies = Array.from({ length: count }, (_, k) => NEPHILIM[(salt + k) % NEPHILIM.length] as string);
  const spots: PersonPlace[] = [];
  candidates.forEach((h, i) => {
    const s = nephilimSpotIn(map, h.index, i, bodies[0] as string);
    if (s) spots.push(s);
  });
  const made: NephilimRegion = { count, bodies, spots };
  byRegion.set(region, made);
  return made;
}
