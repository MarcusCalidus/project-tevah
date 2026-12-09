import { describe, expect, it } from 'vitest';
import { RT_TICK_LIMIT } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT } from '../../../../src/sim/hex.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { tickCampaign } from '../../../../src/sim/rt/campaign.ts';
import type { RtCampaign } from '../../../../src/sim/rt/campaign.ts';
import { loadRtCampaign, serializeRtCampaign } from '../../../../src/sim/rt/saves.ts';
import { playRandom } from './random-play.ts';

/*
 * Step 21, the review of step 21 (point 4): seeded single-field mutations of valid saves. Each mutated
 * save is either refused cleanly or loads and then plays 900 ticks without a throw (or until the
 * campaign is complete; a failure returns to its restore point and play goes on). The saves come from
 * random campaigns, taken at the first moment after tick 2000 with: an alert that concerns members; a
 * talk under way; a stay of the routine; loads carried; an order under way.
 */

/** The saves mutated: one for each of the moments above. */
export const SAVES: readonly string[] = (() => {
  const wanted: ((c: RtCampaign) => boolean)[] = [
    (c) => c.current.alerts.some((a) => a.members.length > 0),
    (c) => c.current.talk !== null,
    (c) => c.current.routine.stay !== 'none',
    (c) => c.current.members.some((m) => m.load !== null),
    (c) => c.current.members.some((m) => m.order !== null && m.order.stage !== 'waiting'),
  ];
  const found: (string | null)[] = wanted.map(() => null);
  for (const [seed, options] of [
    [12, { reckless: true }],
    [2, { farEast: true }],
  ] as const) {
    playRandom(seed, 6, {
      ...options,
      each: (c) => {
        if (c.current.tick < 2000) return;
        for (const [k, ok] of wanted.entries()) if (found[k] === null && ok(c)) found[k] = serializeRtCampaign(c);
      },
    });
  }
  if (found.some((x) => x === null)) throw new Error('a moment was not found');
  return found as string[];
})();

/** A small seeded generator of numbers in [0, 1) (a test's own, not the core's draw). */
function lcg(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Path = (string | number)[];

/** Every path in a value, to a leaf or to a list or record, by pattern (list indices written as `*`). */
function paths(value: Json, at: Path = [], out = new Map<string, Path[]>()): Map<string, Path[]> {
  const key = at.map((p) => (typeof p === 'number' ? '*' : p)).join('.');
  if (at.length > 0) out.set(key, [...(out.get(key) ?? []), at]);
  if (Array.isArray(value)) value.forEach((v, i) => paths(v, [...at, i], out));
  else if (value !== null && typeof value === 'object') for (const [k, v] of Object.entries(value)) paths(v, [...at, k], out);
  return out;
}

/** Numbers that matter on this map: a water hex, its land neighbour, home, the hex count, the tick limit. */
const WATER = getMap().hexes.findIndex((h) => h.terrain === 'water');
const SPECIAL = [WATER, getMap().home, HEX_COUNT - 1, HEX_COUNT, RT_TICK_LIMIT, RT_TICK_LIMIT + 1, 2 ** 31, 2 ** 53];

const ENUMS = ['place', 'way', 'feller', 'hauler', 'farmer', 'hewer', 'warn', 'explore', 'visit_smith', 'waiting', 'going', 'there', 'returning', 'called', 'together', 'done', 'put_off', 'none', 'evening', 'rest', 'safe', 'threatened', 'unsafe', 'river_bend', 'eastern_plain', 'noah', 'japheth', 'logs', 'food', 'rawTar', 'idle', 'walk_home', 'hurry_home', 'cut_off', 'prepare', 'ridicule'];

/** A replacement for a value, drawn by its kind. */
function replacement(v: Json, rand: () => number): Json | undefined {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)] as T;
  if (typeof v === 'number') return pick([v + 1, v - 1, -1, 0, 1, -v, v * 2, 0.5, v + 0.5, 1e9, 9e15, 20, 213, 1199, ...SPECIAL, 'x', null, true]);
  if (typeof v === 'string') return pick([...ENUMS, ENUMS[Math.floor(rand() * ENUMS.length)] as string, '', 'x', null, 1]);
  if (typeof v === 'boolean') return pick([!v, null, 0, 'true']);
  if (v === null) return pick([0, -1, 'x', {}, [], true, { stage: 'together', ends: 0 }]);
  if (Array.isArray(v)) {
    const kind = Math.floor(rand() * 4);
    if (kind === 0) return [];
    if (kind === 1) return v.slice(1);
    if (kind === 2 && v.length > 0) return [...v, v[0] as Json];
    return pick([null, {}, [1], [-1], ['x']]);
  }
  const keys = Object.keys(v);
  const kind = Math.floor(rand() * 3);
  if (kind === 0 && keys.length > 0) {
    const copy = { ...v };
    delete copy[pick(keys)];
    return copy;
  }
  if (kind === 1) return { ...v, extra: 1 };
  return pick([null, [], 0]);
}

/** The value with the one field at `path` replaced. */
function withField(value: Json, path: Path, next: Json): Json {
  if (path.length === 0) return next;
  const [head, ...rest] = path as [string | number, ...Path];
  if (Array.isArray(value)) return value.map((v, i) => (i === head ? withField(v, rest, next) : v));
  const rec = value as { [key: string]: Json };
  return { ...rec, [head]: withField(rec[head] as Json, rest, next) };
}

/** What a mutation did: refused, or played (and how far), or threw (with the message). */
export interface MutationResult {
  readonly index: number;
  readonly path: string;
  readonly outcome: 'refused' | 'played' | 'threw';
  readonly detail: string;
}

/** Runs the mutations from `from` to `to` (of a seeded sequence shared by every part), each on one of `SAVES`. */
export function mutate(from: number, to: number, ticks = 900): MutationResult[] {
  const out: MutationResult[] = [];
  const parsed = SAVES.map((t) => JSON.parse(t) as Json);
  const patterns = parsed.map((p) => {
    const all = paths(p);
    // Most mutations hit the state played (`current`); the rest anywhere in the save.
    const current = [...all.entries()].filter(([k]) => k.startsWith('current'));
    return { current, all: [...all.entries()] };
  });
  for (let index = from; index < to; index++) {
    const rand = lcg(index * 7919 + 17);
    const k = Math.floor(rand() * parsed.length);
    const source = patterns[k] as (typeof patterns)[number];
    const list = rand() < 0.8 ? source.current : source.all;
    const [pattern, concrete] = list[Math.floor(rand() * list.length)] as [string, Path[]];
    const path = concrete[Math.floor(rand() * concrete.length)] as Path;
    let field: Json = parsed[k] as Json;
    for (const p of path) field = (field as { [key: string]: Json })[p as string] as Json;
    const next = replacement(field, rand);
    if (next === undefined) continue;
    const text = JSON.stringify(withField(parsed[k] as Json, path, next));
    const where = `${k}:${path.join('.')}=${JSON.stringify(next).slice(0, 40)}`;
    try {
      const read = loadRtCampaign(text);
      if (!read.ok) {
        out.push({ index, path: pattern, outcome: 'refused', detail: where });
        continue;
      }
      let c = read.campaign;
      let played = 0;
      for (; played < ticks; played++) {
        const r = tickCampaign(c);
        if (!r.ok && !('failure' in r)) break;
        c = r.campaign;
      }
      out.push({ index, path: pattern, outcome: 'played', detail: `${where} ${played}` });
    } catch (e) {
      out.push({ index, path: pattern, outcome: 'threw', detail: `${where}: ${(e as Error).message}` });
    }
  }
  return out;
}

/** How many mutations in all, and how many parts (and test files, mutation-a to mutation-h.test.ts) they are cut into. */
export const MUTATIONS = 2000;
export const MUTATION_PARTS = 8;

/** The test of part `p`: its share of the mutations, each refused cleanly or played without a throw. */
export function describeMutations(p: number): void {
  const size = MUTATIONS / MUTATION_PARTS;
  const [from, to] = [p * size, (p + 1) * size];
  describe(`loading a save changed in one field (the review of step 21, point 4): mutations ${from} to ${to - 1} of ${MUTATIONS}`, () => {
    it('refuses it cleanly, or loads it and plays 900 ticks without a throw', () => {
      const results = mutate(from, to);
      expect(results.length).toBe(size);
      expect(results.filter((r) => r.outcome === 'threw').map((r) => r.detail)).toEqual([]);
      // Both kinds occur: the mutations reach what loads as well as what is refused.
      expect(results.filter((r) => r.outcome === 'refused').length).toBeGreaterThan(size / 5);
      expect(results.filter((r) => r.outcome === 'played').length).toBeGreaterThan(size / 5);
    });
  });
}
