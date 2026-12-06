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
function spotFinder(map: GameMap, hex: number, salt: number, pieces: readonly { x: number; y: number; r: number }[], placed: Point[]) {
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

/** The village people of one settlement. */
export function villageLayout(map: GameMap, hex: number): PersonPlace[] {
  const h = map.hexes[hex];
  if (!h || h.terrain !== 'settlement') return [];
  const l = settlementLayout(map, hex);
  const pieces = [
    ...l.clusters.map((t) => ({ x: t.x, y: t.y - 0.14 * t.scale, r: 0.3 * t.scale })),
    ...l.dwellings.map((t) => ({ x: t.x, y: t.y, r: 0.14 })),
    ...l.tents.map((t) => ({ x: t.x, y: t.y, r: 0.16 })),
    ...(l.smithy ? [{ x: l.smithy.x, y: l.smithy.y, r: 0.15 }] : []),
    ...(l.wares ? [{ x: l.wares.x, y: l.wares.y, r: 0.09 }] : []),
    ...(l.pen ? [{ x: l.pen.x, y: l.pen.y, r: 0.15 }] : []),
    ...l.stalls.map((t) => ({ x: t.x, y: t.y, r: 0.07 })),
  ];
  const placed: Point[] = [];
  const out: PersonPlace[] = [];
  const f = spotFinder(map, hex, 1, pieces, placed);
  const bodies = [...VILLAGERS].sort((a, b) => hashInts(hex, a.length + a.charCodeAt(a.length - 1)) - hashInts(hex, b.length + b.charCodeAt(b.length - 1)));
  let next = 0;
  const body = (): string => bodies[next++ % bodies.length] as string;
  const put = (key: string, b: string, move: string, x: number, y: number, rotation: number, route: Point[] | null = null): void => {
    placed.push({ x, y });
    out.push({ key: `${hex}:${key}`, body: b, hex, move, x, y, rotation, route, phase: f.v.next() });
  };
  // The smith inside his open shelter, side-on to the view, at his anvil.
  if (l.smithy) {
    const fr = frontOf(l.smithy);
    const x = l.smithy.x + fr.x * 0.05;
    const y = l.smithy.y + fr.y * 0.05;
    put('smith', 'villager_smith', 'smith', x, y, Math.atan2(fr.x, fr.y) + Math.PI / 2);
  }
  // At each stall: the seller behind it, one or two at the goods in front.
  l.stalls.forEach((t, i) => {
    const fr = frontOf(t);
    put(`seller${i}`, body(), 'sell', t.x - fr.x * 0.055, t.y - fr.y * 0.055, Math.atan2(fr.x, fr.y));
    const n = f.v.int(1, 2);
    for (let k = 0; k < n; k++) {
      const side = (k - (n - 1) / 2) * 0.05;
      const x = t.x + fr.x * 0.075 + fr.y * side;
      const y = t.y + fr.y * 0.075 - fr.x * side;
      if (f.clear(x, y, 0.03)) put(`browse${i}.${k}`, body(), 'browse', x, y, Math.atan2(-fr.x, -fr.y));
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
  // One eating, by a house.
  const eat = f.around(f.c.x, f.c.y, 0.12, 0.38);
  if (eat) put('eat', body(), 'eat', eat.x, eat.y, f.v.range(-1.2, 1.2));
  // One passing with a jar, to and fro across the yard.
  for (let k = 0; k < 24; k++) {
    const a = f.v.range(0, Math.PI);
    const p = f.around(f.c.x, f.c.y, 0.1, 0.3);
    if (!p) break;
    const q = { x: p.x + Math.cos(a) * 0.22, y: p.y + Math.sin(a) * 0.22 };
    let ok = true;
    for (let i = 1; i <= 8 && ok; i++) ok = f.clear(p.x + ((q.x - p.x) * i) / 8, p.y + ((q.y - p.y) * i) / 8, 0.03);
    if (!ok) continue;
    put('jar', body(), 'carry_jar', (p.x + q.x) / 2, (p.y + q.y) / 2, Math.atan2(q.x - p.x, q.y - p.y), [p, q]);
    break;
  }
  // The herder with the animals, slowly along the pen's open side.
  if (l.pen) {
    const a = { x: l.pen.x - 0.16, y: l.pen.y + 0.14 };
    const b = { x: l.pen.x + 0.12, y: l.pen.y + 0.16 };
    put('herder', 'villager_herder', 'herd', (a.x + b.x) / 2, (a.y + b.y) / 2, Math.atan2(b.x - a.x, b.y - a.y), [a, b]);
  }
  return out;
}

/** All village people on the map. */
export function villagersOf(map: GameMap): PersonPlace[] {
  return map.settlements.flatMap((s) => villageLayout(map, s));
}

/** The Nephilim shown for a view: in threatened and unsafe regions only, never near the family. */
export function nephilimOf(map: GameMap, view: PlayerView): PersonPlace[] {
  const out: PersonPlace[] = [];
  const family = view.members.map((m) => m.position);
  const footprint = new Set(map.arkFootprint ?? []);
  for (const region of view.regions) {
    if (region.status !== 'threatened' && region.status !== 'unsafe') continue;
    // Candidate hexes of open ground in the region, in an order fixed by the region and the hex.
    const salt = [...region.id].reduce((a, ch) => hashInts(a, ch.charCodeAt(0)), 7);
    const candidates = map.hexes
      .filter((h) => h.region === region.id && (h.terrain === 'plain' || h.terrain === 'hill') && !footprint.has(h.index))
      // Off a settlement and the hexes round it (its smithy, its market, its yard's edge).
      .filter((h) => !map.settlements.some((s) => hexSteps(map, s, h.index) <= 1))
      .sort((a, b) => hashInts(salt, a.index) - hashInts(salt, b.index));
    const n = 2 + (salt % 2);
    candidates.slice(0, n).forEach((h, i) => {
      // Left out for the season when a member of the family is within two steps.
      if (family.some((p) => hexSteps(map, p, h.index) <= 2)) return;
      const placed: Point[] = [];
      const f = spotFinder(map, h.index, 2 + i, [], placed);
      const p = f.around(f.c.x, f.c.y, 0.08, 0.34);
      if (!p) return;
      const body = NEPHILIM[(salt + i) % NEPHILIM.length] as string;
      const walk = f.v.next() < 0.5;
      if (walk) {
        // A slow walk to and fro along a short stretch, across the hex: clear at every point of it
        // (in the hex, off paths, fields and water).
        const a = f.v.range(0, Math.PI);
        const q = { x: p.x + Math.cos(a) * 0.16, y: p.y + Math.sin(a) * 0.16 };
        const steps = 8;
        let free = true;
        for (let k = 1; k <= steps && free; k++) free = f.clear(p.x + ((q.x - p.x) * k) / steps, p.y + ((q.y - p.y) * k) / steps, 0);
        if (free) {
          out.push({ key: `neph:${h.index}`, body, hex: h.index, move: 'walk_heavy', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, rotation: Math.atan2(q.x - p.x, q.y - p.y), route: [p, q], phase: f.v.next() });
          return;
        }
      }
      out.push({ key: `neph:${h.index}`, body, hex: h.index, move: 'stand_heavy', x: p.x, y: p.y, rotation: f.v.range(0, Math.PI * 2), route: null, phase: f.v.next() });
    });
  }
  return out;
}
