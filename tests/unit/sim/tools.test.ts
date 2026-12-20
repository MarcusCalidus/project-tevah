import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { NAMED_EVENT_REGIONS, REGION_DEFS, SETTLEMENT_PLACEMENTS } from '../../../src/sim/data/map.ts';
import * as idLists from '../../../src/sim/ids.ts';
import type { RegionId } from '../../../src/sim/ids.ts';
import { TASK_OF } from '../../../src/sim/rt/labour.ts';
import { WORK_DOINGS } from '../../../src/sim/rt/loops.ts';
import { RT_STATE_KEYS } from '../../../src/sim/rt/validate.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { toolFactor, toolWordOf } from '../../../src/sim/work.ts';
import { exploreAll, map, patch, quietSeed } from './helpers.ts';

/*
 * Section 22: tools and the smith. One test (or more) for every sentence of the section.
 */

const game = (seed = quietSeed()) => exploreAll(sim.newGame(seed));
const tools = (state: GameState, felling: number, shaping: number): GameState => patch(state, { tools: { felling, shaping } });

describe('section 22: two sets of tools with a condition', () => {
  it('felling tools and shaping tools, each from 0 to 100, start at 100', () => {
    expect(sim.TOOL_SETS).toEqual(['felling', 'shaping']);
    expect(sim.newGame(1).tools).toEqual({ felling: 100, shaping: 100 });
  });

  it('the player sees each set as a word: sharp 60 to 100, worn 30 to 59, blunt 0 to 29', () => {
    expect(sim.TOOL_CONDITIONS).toEqual(['sharp', 'worn', 'blunt']);
    expect([100, 60, 59.9, 59, 30, 29.9, 29, 0].map(toolWordOf)).toEqual(['sharp', 'sharp', 'worn', 'worn', 'worn', 'blunt', 'blunt', 'blunt']);
    const view = sim.playerView(tools(game(), 59, 12));
    expect(view.tools).toEqual({ felling: 'worn', shaping: 'blunt' });
    // Nothing but the word: the view is the same for two conditions with the same word.
    expect(sim.playerView(tools(game(), 31, 0))).toEqual(view);
  });

  it('the tools factor is 1.00, 0.90 and 0.75; felling tools serve fell, shaping tools hew and join', () => {
    const at = (felling: number, shaping: number) => tools(game(), felling, shaping);
    expect([100, 60, 59, 30, 29, 0].map((c) => toolFactor(at(c, 100), 'fell'))).toEqual([1, 1, 0.9, 0.9, 0.75, 0.75]);
    expect(toolFactor(at(100, 40), 'hew')).toBe(0.9);
    expect(toolFactor(at(100, 10), 'join')).toBe(0.75);
    expect(toolFactor(at(100, 10), 'fell')).toBe(1);
    expect(toolFactor(at(10, 100), 'hew')).toBe(1);
    for (const task of ['haul', 'gather_tar', 'boil_tar', 'coat', 'farm', 'store', 'explore', 'warn', 'visit_smith', 'stay'] as const) {
      expect(toolFactor(at(0, 0), task), task).toBe(1);
    }
  });

});

describe('section 22: the smith', () => {
  it('map data: one or two settlements have a smith, one or two have tents; a smith lies outside the most dangerous region', () => {
    expect(map.smiths.length).toBeGreaterThanOrEqual(1);
    expect(map.smiths.length).toBeLessThanOrEqual(2);
    expect(map.tents.length).toBeGreaterThanOrEqual(1);
    expect(map.tents.length).toBeLessThanOrEqual(2);
    for (const h of [...map.smiths, ...map.tents]) expect(map.settlements).toContain(h);
    expect(new Set(map.smiths).size).toBe(map.smiths.length);
    // Every settlement region has the highest weight (section 2), so the most dangerous one is the
    // one hit first by a named event (section 11); at least one smith lies in another region.
    const regions = map.settlements.map((h) => map.hexes[h]!.region);
    const top = Math.max(...regions.map((r) => REGION_DEFS[r].weight));
    const firstHit = (r: RegionId) => (NAMED_EVENT_REGIONS.includes(r) ? NAMED_EVENT_REGIONS.indexOf(r) : Infinity);
    const mostDangerous = regions.filter((r) => REGION_DEFS[r].weight === top).sort((a, b) => firstHit(a) - firstHit(b))[0];
    expect(mostDangerous).toBe('eastern_plain');
    expect(map.smiths.some((h) => map.hexes[h]!.region !== mostDangerous)).toBe(true);
    // The facts come from the map data.
    expect(SETTLEMENT_PLACEMENTS.filter((p) => p.smith).map((p) => p.region).sort()).toEqual(map.smiths.map((h) => map.hexes[h]!.region).sort());
    expect(SETTLEMENT_PLACEMENTS.filter((p) => p.tents).map((p) => p.region).sort()).toEqual(map.tents.map((h) => map.hexes[h]!.region).sort());
  });

});

/** An id about a weapon or about harming anyone (CONTRIBUTING section 2: the household never fights). */
const WEAPON = /(^|_)(weapons?|swords?|spears?|blades?|bows?|arrows?|fight|attack|kill|combat|armou?r|arms)(_|$)/;

describe('section 22: no weapon', () => {
  it('no order, id or report entry is about a weapon or about harming anyone', () => {
    const ids = [...sim.TASKS, ...sim.REPORT_IDS, ...sim.EVENT_IDS, ...sim.REFUSAL_REASONS, ...sim.TOOL_SETS, ...sim.TOOL_CONDITIONS, ...sim.RESOURCES];
    for (const id of ids) expect(id).not.toMatch(WEAPON);
  });

  // Step 32d: the half that asked the season engine's ordersAt which orders a smith's hex offers went with it. The game in real time
  // has its own id lists, which ids.ts holds beside the old ones, and a few of its own in src/sim/rt.
  it('nor is any id of the game in real time: every id list of ids.ts, the doings of work, the tasks they are and the state\'s fields', () => {
    const lists = Object.entries(idLists as Readonly<Record<string, unknown>>).filter((entry): entry is [string, readonly unknown[]] => Array.isArray(entry[1]));
    const names = lists.map(([name]) => name);
    for (const name of ['RT_EVENT_IDS', 'ROLES', 'MEMBER_DOINGS', 'IDLE_REASONS', 'ROLE_REFUSALS', 'ORDER_KINDS', 'ORDER_REFUSALS', 'ORDER_NOTES', 'RECALL_REFUSALS', 'ROUTINE_REFUSALS', 'OUTLOOK_RESOURCES']) {
      expect(names, name).toContain(name);
    }
    const ids = [...lists.flatMap(([, list]) => list), ...WORK_DOINGS, ...Object.keys(TASK_OF), ...Object.values(TASK_OF), ...RT_STATE_KEYS];
    expect(ids.length).toBeGreaterThan(300);
    for (const id of ids) {
      expect(typeof id).toBe('string');
      expect(id).not.toMatch(WEAPON);
    }
    // The only errands: warning, a visit to the smith (who repairs the two sets of tools) and exploring.
    expect(idLists.ORDER_KINDS).toEqual(['warn', 'visit_smith', 'explore']);
  });
});
