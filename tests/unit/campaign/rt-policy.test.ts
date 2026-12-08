import { describe, expect, it } from 'vitest';
import { getMap, rt, rtEngine } from '../../../src/sim/index.ts';
import type { RtState } from '../../../src/sim/index.ts';
import { internals } from '../../../tools/campaign/rt-policy.ts';

/*
 * The careful player's own rules, each on the smallest state that shows the fault it cures (balance passes 3 and 4,
 * 2026-12-08). The states are the game's start with a few values set, as a player would meet them later.
 */

const SEASON = rt.SEASON_TICKS;
const YEAR = 4 * SEASON;
const map = getMap();
const start = rtEngine.newRtGame(1);
/** The game's start with all land explored and rest days off, so that no coming home is on the calendar. */
const base: RtState = { ...start, explored: start.explored.map(() => 1), routine: { ...start.routine, rest: false } };
const sightOf = (state: RtState) => new internals.Sight(rtEngine.view(state));

/** The explored hex farthest from home by the ways, within a season's walk. */
function farHex(state: RtState): { hex: number; ticks: number } {
  const sight = sightOf(state);
  let best = { hex: -1, ticks: 0 };
  for (let hex = 0; hex < map.hexes.length; hex++) {
    const t = sight.ticks(hex, map.home);
    if (t !== null && t > best.ticks && t < SEASON) best = { hex, ticks: t };
  }
  return best;
}

describe('comfort after Lamech’s death is taken only if the food lasts until a crop sown after the stay', () => {
  // Year 11, the first tick of `harvest`; Lamech's death was told at the end of `growing`.
  const harvest = 10 * YEAR + 2 * SEASON;
  const offered: RtState = { ...base, tick: harvest, lamechDeathSeason: harvest / SEASON - 1, stock: { ...base.stock, larder: 75, stores: 0 } };

  it('with everybody at home the stay ends as `sowing` begins, and the larder feeds the household until that crop', () => {
    expect(internals.planComfort(sightOf(offered))).toEqual([{ type: 'comfort' }]);
  });

  it('with somebody far off the stay runs into `sowing`, the crop is a year later, and the same larder is not enough', () => {
    const far = farHex(offered);
    expect(far.ticks).toBeGreaterThan(SEASON / 2);
    const away: RtState = { ...offered, members: offered.members.map((m, i) => (i === 7 ? { ...m, where: { kind: 'place', hex: far.hex } } : m)) };
    expect(internals.planComfort(sightOf(away))).toEqual([]);
  });
});
