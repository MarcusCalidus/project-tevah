import { describe, expect, it } from 'vitest';
import { SMITH_PRICE } from '../../../../src/sim/data/tools.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { fixtureState } from '../../../../src/sim/fixtures.ts';
import { FIXTURES } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { forecast } from '../../../../src/sim/queries.ts';
import { carryState } from '../../../../src/sim/rt/saves.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import { seasonOfTick } from '../../../../src/sim/rt/time.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import type { SeasonPlan } from '../../../../src/sim/types.ts';
import { fedGame, patchRt, withMembers } from './helpers.ts';

/*
 * Step 22c (rules sections 8 and 17): the food forecast in the view of the game in real time, from the
 * stocks and the fields as they stand and from nothing hidden (src/sim/rt/food.ts).
 */

const map = getMap();
const STAY: SeasonPlan = { worship: 'none', prepareTopic: null, rest: false, talk: false, comfort: false, focusSkill: null, orders: {} };

/** Plays with nobody given anything until tick `until`; the tick of a failure and its id, or null. */
function failsBy(start: RtState, until: number): { tick: number; id: string } | null {
  let s = start;
  while (s.tick < until) {
    const r = tick(s);
    if (!r.ok) return { tick: s.tick, id: r.failure.id };
    s = r.state;
  }
  return null;
}

describe('step 22c: the food forecast of the view', () => {
  it('counts the meals before the next harvest as tier 1 does: sowing 2, growing 1, harvest 4, fallow 3', () => {
    const counts = [0, 1, 2, 3].map((k) => view(patchRt(fedGame(1), { tick: k * SEASON_TICKS + 7 })).food.seasonsToHarvest);
    expect(counts).toEqual([2, 1, 4, 3]);
  });

  it('agrees with the season engine’s forecast on its fixtures carried over, except the crop under way in harvest', () => {
    for (const name of FIXTURES) {
      const g = fixtureState(name);
      if (g.complete) continue;
      const s = carryState(g);
      const ours = view(s).food;
      const theirs = forecast(g, STAY);
      const at = `${name} (${seasonOfTick(s.tick)})`;
      expect(ours.foodSeasons, at).toBe(theirs.foodSeasons);
      expect(ours.seasonsToHarvest, at).toBe(theirs.seasonsToHarvest);
      expect(ours.foodLastsToHarvest, at).toBe(theirs.foodLastsToHarvest);
      if (seasonOfTick(s.tick) === 'harvest') {
        // Tier 1 counts no crop in harvest (it comes in with the season's work); here the crop still to be reaped is counted.
        expect(theirs.expectedCrop, at).toBe(0);
        expect(ours.expectedCrop, at).toBeGreaterThanOrEqual(0);
      } else {
        expect(ours.expectedCrop, at).toBeCloseTo(theirs.expectedCrop, 9);
        expect(ours.foodSeasonsWithCrop, at).toBe(theirs.foodSeasonsWithCrop);
      }
    }
  });

  it.each([1, 2, 3])('seed %i: says the food lasts exactly when a household that does nothing does not run out before the harvest', (seed) => {
    // In sowing, nobody farming: the larder must cover the meals at the ends of sowing and growing.
    const at = (larder: number) => patchRt(fedGame(seed, larder), { tick: 0 });
    let low = 0;
    let high = 40;
    for (let k = 0; k < 40; k++) {
      const mid = (low + high) / 2;
      if (view(at(mid)).food.foodLastsToHarvest) high = mid;
      else low = mid;
    }
    // Just above the least larder it is said, and the household eats until the harvest; just below, it is not, and it runs out.
    expect(view(at(high)).food).toMatchObject({ foodLastsToHarvest: true, foodSeasons: 2 });
    expect(failsBy(at(high), 2 * SEASON_TICKS)).toBeNull();
    expect(view(at(low)).food.foodLastsToHarvest).toBe(false);
    expect(failsBy(at(low), 2 * SEASON_TICKS)).toMatchObject({ id: 'food_out', tick: 2 * SEASON_TICKS - 1 });
  });

  it('counts the crop not yet home only in what the crop brings: still to reap, bundled, carried', () => {
    const field = map.householdFields[0] as number;
    const base = patchRt(fedGame(1, 20), { tick: 2 * SEASON_TICKS + 5 });
    const fields = base.fields.map((f) => (f.hex === field ? { ...f, sown: 10, tended: 10, reaped: 4, bundled: 3 } : f));
    const s = withMembers(patchRt(base, { fields }), { noah: { load: { cargo: 'food', amount: 2 } } });
    const food = view(s).food;
    const crop = 10 * 2 * (map.hexes[field]?.fertility ?? 0) - 4;
    expect(food.expectedCrop).toBeCloseTo(crop + 3 + 2, 9);
    expect(food.foodSeasons).toBe(view(patchRt(base, { fields: base.fields })).food.foodSeasons);
    expect(food.foodSeasonsWithCrop).toBeGreaterThan(food.foodSeasons);
  });

  it('counts the smith’s price of a visit under way at the season’s end that leaves the food lasting least', () => {
    // 30 in the larder: three meals without the price; with the price paid before the first season's end, two.
    const s = patchRt(fedGame(1, 30), { tick: 3 * SEASON_TICKS + 3 });
    const order = { kind: 'visit_smith', settlement: map.smiths[0] as number, sets: ['felling'] } as const;
    const visiting = withMembers(s, { ham: { order: { order, stage: 'going', waits: null, target: map.smiths[0] as number, until: -1, consent: [] } } });
    const without = view(s).food.foodSeasons;
    const withVisit = view(visiting).food.foodSeasons;
    expect(SMITH_PRICE).toBe(6);
    expect([without, withVisit]).toEqual([3, 2]);
    // Paid only from what the larder holds beyond the season's meal: a larder that holds less is not counted as paid.
    const poor = patchRt(visiting, { stock: { ...visiting.stock, larder: 12 } });
    expect(view(poor).food.foodSeasons).toBe(view(patchRt(s, { stock: { ...s.stock, larder: 12 } })).food.foodSeasons);
  });

  it('is the same for two states that differ only in hidden values', () => {
    const s = patchRt(fedGame(4, 37), { tick: SEASON_TICKS + 11 });
    const hidden = patchRt(s, {
      seed: 99,
      violence: 61,
      unity: s.unity === 100 ? 99 : s.unity + 1,
      lastWarnSeason: 0,
      namedEvents: 2,
      // A pile and crop on land that is not explored.
      piles: [{ hex: s.explored.findIndex((e) => e !== 1), logs: 30, rawTar: 0 }],
    });
    expect(view(hidden).food).toEqual(view(s).food);
  });

  it('is plain data that survives a JSON round trip, and the same state gives the same forecast', () => {
    const s = patchRt(fedGame(2, 31), { tick: 5 });
    const food = view(s).food;
    expect(JSON.parse(JSON.stringify(food))).toEqual(food);
    expect(view(JSON.parse(JSON.stringify(s)) as RtState).food).toEqual(food);
  });
});
