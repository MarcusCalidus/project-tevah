import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { FORMAT3_FOREST, FORMAT3_TERRAIN_ROWS } from '../../../src/sim/data/map-format3.ts';
import { MAP_COLS, MAP_ROWS } from '../../../src/sim/data/map.ts';
import { distance, HEX_COUNT } from '../../../src/sim/hex.ts';
import { startExplored } from '../../../src/sim/newgame.ts';
import { reseat } from '../../../src/sim/reseat.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { invalidStateField } from '../../../src/sim/validate.ts';
import { map } from './helpers.ts';

/*
 * Saves, format 3 to 4 (decision 79): an old campaign is re-seated on the map that makes room for
 * the ark's footprint. The format-3 save below is real: it was written by the code of `main` before
 * this change (commit ffc4c87), from seed 5 after 22 seasons of the reference strategy.
 */

// A save as plain JSON, to be edited by hand.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const SAVE_3 = readFileSync(new URL('./saves/format3-seed5-turn22.json', import.meta.url), 'utf8');
const old = (): Json => JSON.parse(SAVE_3) as Json;
const oldTerrain = (hex: number) => FORMAT3_TERRAIN_ROWS[Math.floor(hex / MAP_COLS)]![hex % MAP_COLS]!;

function eachState(data: Json, change: (s: Json) => Json): Json {
  return { ...data, current: change(data.current), seasonStart: change(data.seasonStart), restorePoints: data.restorePoints.map(change) };
}

/** Format 3 to 2: `warn_response` events lose the member (the reverse of MIGRATIONS[2]). */
function toFormat2(data: Json): Json {
  const state = (s: Json) => ({
    ...s,
    lastEvents: s.lastEvents.map((e: Json) => {
      if (e.id !== 'warn_response') return e;
      const params = { ...e.params };
      delete params.member;
      return { ...e, params };
    }),
  });
  return eachState({ ...data, formatVersion: 2 }, state);
}

/** Format 2 to 1: the states lose the tools and the smith's flag (the reverse of MIGRATIONS[1]). */
function toFormat1(data: Json): Json {
  const state = (s: Json) => {
    const copy = { ...s };
    delete copy.tools;
    delete copy.smithOfferTold;
    return copy;
  };
  return eachState({ ...toFormat2(data), formatVersion: 1 }, state);
}

function load(text: string): sim.Campaign {
  const loaded = sim.deserializeCampaign(text);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded));
  return loaded.campaign;
}

describe('the map of formats 1 to 3, as recorded', () => {
  it('has 16 rows of 24 hexes, with home, the site and the fields of the real save where they were', () => {
    expect(FORMAT3_TERRAIN_ROWS).toHaveLength(MAP_ROWS);
    for (const row of FORMAT3_TERRAIN_ROWS) expect(row).toHaveLength(MAP_COLS);
    expect(oldTerrain(201)).toBe('H');
    expect(oldTerrain(202)).toBe('A');
    const save = old();
    for (const f of save.current.fields) expect(oldTerrain(f.hex), `field ${f.hex}`).toBe('f');
    // Standing timber in the old save lies only on old forest.
    save.current.timber.forEach((t: number, i: number) => {
      if (t > 0) expect(oldTerrain(i), `hex ${i}`).toBe(FORMAT3_FOREST);
    });
    expect(FORMAT3_TERRAIN_ROWS.join('').split(FORMAT3_FOREST).length - 1).toBe(68);
  });
});

describe('save format 3 to 4 (decision 79): an old campaign is re-seated on today’s map', () => {
  it('a real format-3 save loads, through format 4, as today’s format; every state valid; the save itself is not changed', () => {
    // Format 5 (decisions 90 and 91) follows; format5.test.ts tests that migration.
    expect(sim.FORMAT_VERSION).toBe(5);
    expect(Object.keys(sim.MIGRATIONS).sort()).toEqual(['1', '2', '3', '4']);
    const text = SAVE_3;
    const before = old();
    expect(before.formatVersion).toBe(3);
    // On today's map the old save is not valid as it stands: its fields are the old ones.
    expect(invalidStateField(before.current, 'current')).toMatch(/^current\.fields/);
    const campaign = load(text);
    expect(campaign.formatVersion).toBe(5);
    expect(campaign.restorePoints).toHaveLength(6);
    for (const s of [campaign.current, campaign.seasonStart, ...campaign.restorePoints]) expect(invalidStateField(s)).toBeNull();
    expect(SAVE_3).toBe(text);
    const input = old();
    const copy = JSON.stringify(input);
    sim.MIGRATIONS[3]!(input);
    expect(JSON.stringify(input)).toBe(copy);
  });

  it('re-seats each state: members, timber, fields, explored hexes and piles; everything else is kept', () => {
    const before = old();
    const after = load(SAVE_3);
    const pairs: [Json, GameState][] = [
      [before.current, after.current],
      [before.seasonStart, after.seasonStart],
      ...before.restorePoints.map((s: Json, k: number): [Json, GameState] => [s, after.restorePoints[k]!]),
    ];
    for (const [was, now] of pairs) {
      // Members: on water or on the building ground they stand at home; at the site and elsewhere they stay.
      was.members.forEach((m: Json, k: number) => {
        const h = map.hexes[m.position]!;
        const moved = h.terrain === 'water' || (map.arkFootprint.includes(m.position) && m.position !== map.ark);
        expect(now.members[k]!.position).toBe(moved ? map.home : m.position);
        expect(now.members[k]!.practice).toEqual(m.practice);
      });
      // Timber: kept where forest stays forest; full on new forest; none elsewhere.
      for (let i = 0; i < HEX_COUNT; i++) {
        const h = map.hexes[i]!;
        const want = h.terrain !== 'forest' ? 0 : oldTerrain(i) === FORMAT3_FOREST ? was.timber[i] : h.fullTimber;
        expect(now.timber[i], `hex ${i}`).toBe(want);
      }
      // Fields: today's list; crops are kept where a household field stays one, and move to new household fields.
      expect(now.fields.map((f) => f.hex)).toEqual([...map.fields]);
      const sown = (list: readonly Json[]) => list.reduce((sum, f) => sum + f.sown, 0);
      const household = now.fields.filter((f) => map.householdFields.includes(f.hex));
      expect(sown(household)).toBe(sown(was.fields));
      for (const f of now.fields) if (map.settlementFields.includes(f.hex)) expect(f).toMatchObject({ sown: 0, tended: 0 });
      // Explored: what was explored stays so, and the start's hexes (round home and the footprint) are added.
      const start = startExplored();
      now.explored.forEach((e, i) => expect(e).toBe(start.has(i) ? 1 : was.explored[i]));
      // Piles: nothing is lost, and each lies on terrain that fits.
      const total = (list: readonly Json[], k: string) => list.reduce((sum, p) => sum + p[k], 0);
      expect(total(now.piles, 'logs')).toBeCloseTo(total(was.piles, 'logs'), 9);
      expect(total(now.piles, 'rawTar')).toBeCloseTo(total(was.piles, 'rawTar'), 9);
      for (const p of now.piles) {
        if (p.logs > 0) expect(map.hexes[p.hex]!.terrain).toBe('forest');
        if (p.rawTar > 0) expect(map.hexes[p.hex]!.terrain).toBe('tarpit');
      }
      // Format 4 to 5 (decision 90): each stage keeps its built share (the save's frame is under way).
      expect(now.built.frame).toBeCloseTo(was.built.frame * 1.2, 9);
      // Everything else is as it was.
      const rest = (s: Json) => {
        const copy = { ...s };
        for (const k of ['members', 'timber', 'fields', 'explored', 'piles', 'built']) delete copy[k];
        return copy;
      };
      expect(rest(now)).toEqual(rest(was));
    }
    expect(before.current.built.frame).toBeGreaterThan(0);
    // The real save has a member on a field that is now building ground, and a sown and tended field that is gone.
    expect(before.current.members.some((m: Json) => m.position === 174)).toBe(true);
    expect(map.arkFootprint).toContain(174);
    expect(before.current.fields.find((f: Json) => f.hex === 174)).toMatchObject({ sown: 20, tended: 20 });
    expect(map.fields).not.toContain(174);
    const gained = map.householdFields.filter((h) => !before.current.fields.some((f: Json) => f.hex === h));
    expect(after.current.fields.find((f) => f.hex === gained[0])).toMatchObject({ sown: 20, tended: 20 });
  });

  it('formats 1, 2 and 3 load and play on for 12 seasons with the reference strategy, every state valid', () => {
    const saves = { 3: SAVE_3, 2: JSON.stringify(toFormat2(old())), 1: JSON.stringify(toFormat1(old())) };
    const loadedFrom3 = load(SAVE_3);
    for (const [version, text] of Object.entries(saves)) {
      expect(JSON.parse(text).formatVersion).toBe(Number(version));
      let campaign = load(text);
      // Formats 1 and 2 lose the tools and who warned; what lies on the map is re-seated the same way.
      for (const k of ['members', 'timber', 'fields', 'explored', 'piles'] as const) {
        expect(campaign.restorePoints.map((s) => s[k])).toEqual(loadedFrom3.restorePoints.map((s) => s[k]));
        expect(campaign.current[k]).toEqual(loadedFrom3.current[k]);
      }
      for (let k = 0; k < 12; k++) {
        const result = sim.referenceSeason(campaign);
        if (!result.ok) throw new Error(`format ${version}, season ${k}: ${JSON.stringify('failure' in result ? result.failure : result.refusal)}`);
        campaign = result.campaign;
        expect(invalidStateField(campaign.current), `format ${version}, season ${k}`).toBeNull();
        expect(load(sim.serializeCampaign(campaign))).toEqual(campaign);
      }
      expect(campaign.current.turn).toBe(34);
      expect(campaign.restorePoints).toHaveLength(9);
      // Returning to a migrated year works too.
      const back = sim.returnToYear(campaign, 2);
      expect(back && invalidStateField(back.current)).toBeNull();
    }
  });

  it('a pile on terrain that no longer fits moves to the nearest fitting hex, an explored one first, and joins a pile there', () => {
    const base = old().current as Json;
    // Old tar pits that are no longer tar pits, and an old forest that is no longer forest.
    const goneTar = [...Array(HEX_COUNT).keys()].find((i) => oldTerrain(i) === 't' && map.hexes[i]!.terrain !== 'tarpit')!;
    const goneForest = [...Array(HEX_COUNT).keys()].find((i) => oldTerrain(i) === 'T' && map.hexes[i]!.terrain !== 'forest')!;
    expect(goneTar).toBeDefined();
    expect(goneForest).toBeDefined();
    const explored = base.explored.map(() => 1);
    const nearestTar = [...map.tarpits].sort((a, b) => distance(a, goneTar) - distance(b, goneTar) || a - b)[0]!;
    const nearestForest = [...map.forests].sort((a, b) => distance(a, goneForest) - distance(b, goneForest) || a - b)[0]!;
    const state = { ...base, explored, piles: [{ hex: goneTar, logs: 0, rawTar: 7 }, { hex: goneForest, logs: 12, rawTar: 0 }, { hex: nearestTar, logs: 0, rawTar: 1 }] };
    const now = reseat(state) as Json;
    expect(now.piles).toEqual([
      { hex: nearestTar, logs: 0, rawTar: 8 },
      { hex: nearestForest, logs: 12, rawTar: 0 },
    ]);
    // Unexplored places are taken only when no explored one fits.
    const dark = reseat({ ...state, explored: base.explored.map(() => 0), piles: [{ hex: goneTar, logs: 0, rawTar: 7 }] }) as Json;
    expect(dark.piles).toEqual([{ hex: nearestTar, logs: 0, rawTar: 7 }]);
  });

  it('a member on water, on the building ground or in an unsafe region stands at home; one at the site stays', () => {
    const base = old().current as Json;
    const water = map.hexes.find((h) => h.terrain === 'water')!.index;
    const ground = map.arkFootprint.find((h) => h !== map.ark)!;
    const forest = map.forests.find((h) => map.hexes[h]!.region === 'upper_river')!;
    const safeForest = map.forests.find((h) => map.hexes[h]!.region === 'western_woods')!;
    expect(base.regions.find((r: Json) => r.id === 'upper_river').status).toBe('unsafe');
    const positions = [water, ground, forest, map.ark, safeForest, map.home, water, ground];
    const state = { ...base, members: base.members.map((m: Json, k: number) => ({ ...m, position: positions[k] })) };
    const now = reseat(state) as Json;
    expect(now.members.map((m: Json) => m.position)).toEqual([map.home, map.home, map.home, map.ark, safeForest, map.home, map.home, map.home]);
  });

  it('a broken state stays broken: what does not have the expected shape is left for the checks', () => {
    const broken = old();
    broken.current.timber[5] = 'x';
    expect(sim.deserializeCampaign(JSON.stringify(broken))).toEqual({ ok: false, reason: 'invalid_state', field: 'current.timber' });
    const pile = old();
    pile.current.piles = [{ hex: 246, logs: 1, rawTar: 0, extra: 1 }];
    expect(sim.deserializeCampaign(JSON.stringify(pile))).toEqual({ ok: false, reason: 'invalid_state', field: 'current.piles[0]' });
    expect(reseat(null)).toBeNull();
    expect(reseat([1])).toEqual([1]);
    expect(reseat('x')).toBe('x');
  });

  it('a new campaign survives the migration unchanged (it is already on today’s map)', () => {
    const campaign = sim.newCampaign(3);
    const text = JSON.stringify({ ...JSON.parse(sim.serializeCampaign(campaign)), formatVersion: 3 });
    expect(load(text)).toEqual(campaign);
  });
});
