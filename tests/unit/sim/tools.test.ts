import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { NAMED_EVENT_REGIONS, REGION_DEFS, SETTLEMENT_PLACEMENTS } from '../../../src/sim/data/map.ts';
import type { RegionId } from '../../../src/sim/ids.ts';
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

