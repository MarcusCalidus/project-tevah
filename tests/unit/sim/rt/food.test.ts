import { describe, expect, it } from 'vitest';
import { SMITH_PRICE } from '../../../../src/sim/data/tools.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { deserializeCampaign } from '../../../../src/sim/campaign.ts';
import { fixtureText } from '../../../../src/sim/fixture-records.ts';
import { FIXTURES } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { carryState } from '../../../../src/sim/rt/saves.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import { seasonOfTick } from '../../../../src/sim/rt/time.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import type { SeasonPlan } from '../../../../src/sim/types.ts';
import type { MemberId, ToolSet } from '../../../../src/sim/ids.ts';
import { acting, allExplored, fedGame, patchRt, run, runUntil, withMembers } from './helpers.ts';
import { frozenForecast } from './oracle.ts';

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

  it('agrees with the season engine’s forecast on its fixtures carried over, except the crop under way in harvest', async () => {
    for (const name of FIXTURES) {
      // The fixture as recorded (step 32a), and the season engine's forecast from the record of oracle.ts (held there to `forecast` until step 32d).
      const loaded = deserializeCampaign(await fixtureText(name));
      if (!loaded.ok) throw new Error(`fixture ${name}: ${loaded.reason}`);
      const g = loaded.campaign.current;
      if (g.complete) continue;
      const s = carryState(g);
      const ours = view(s).food;
      const theirs = frozenForecast(g, STAY);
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
    // 15 in the larder in harvest: one meal; five more at home would make it two, so the bundled 3 and the carried 2 would show.
    const base = patchRt(fedGame(1, 15), { tick: 2 * SEASON_TICKS + 5 });
    const fields = base.fields.map((f) => (f.hex === field ? { ...f, sown: 10, tended: 10, reaped: 4, bundled: 3 } : f));
    // A crop load names the field it came from (rules section 8).
    const s = withMembers(patchRt(base, { fields }), { noah: { load: { cargo: 'food', amount: 2 }, job: { claim: null, walkTicks: 0, field } } });
    const food = view(s).food;
    const crop = 10 * 2 * (map.hexes[field]?.fertility ?? 0) - 4;
    expect(food.expectedCrop).toBeCloseTo(crop + 3 + 2, 9);
    expect(food.foodSeasons).toBe(view(patchRt(base, { fields: base.fields })).food.foodSeasons);
    expect(view(patchRt(base, { stock: { ...base.stock, larder: 15 + 3 + 2 } })).food.foodSeasons).toBeGreaterThan(food.foodSeasons);
    expect(food.foodSeasonsWithCrop).toBeGreaterThan(food.foodSeasons);
  });

  it('decision 203: counts food on its way from the larder to the stores as if it were still in the larder, never as crop', () => {
    const base = patchRt(fedGame(1, 50), { tick: 3 * SEASON_TICKS + 5, stock: { ...fedGame(1, 50).stock, larder: 50, stores: 10 } });
    const carrying = withMembers(patchRt(base, { stock: { ...base.stock, larder: 20 } }), { japheth: { load: { cargo: 'food', amount: 30 }, job: { claim: null, walkTicks: 0, field: -1 } } });
    expect(view(carrying).food).toEqual(view(base).food);
    expect(view(carrying).food.expectedCrop).toBe(view(base).food.expectedCrop);
  });

  const visit = (s: RtState, member: MemberId, settlement: number, sets: readonly ToolSet[]) =>
    withMembers(s, { [member]: { order: { order: { kind: 'visit_smith', settlement, sets }, stage: 'going', waits: null, target: settlement, until: -1, consent: [] } } });

  it('counts the smith’s price of a visit under way at the season’s end that leaves the food lasting least', () => {
    // 30 in the larder: three meals without the price; with the price paid before the first season's end, two.
    const s = patchRt(fedGame(1, 30), { tick: 3 * SEASON_TICKS + 3 });
    const visiting = visit(s, 'ham', map.smiths[0] as number, ['felling']);
    expect(SMITH_PRICE).toBe(6);
    expect([view(s).food.foodSeasons, view(visiting).food.foodSeasons]).toEqual([3, 2]);
    // 23.1 and 8.5: three meals with the price paid before the first season's end, two with it paid before the second's.
    const later = (v: RtState) => patchRt(v, { stock: { ...v.stock, larder: 23.1, stores: 8.5 } });
    expect([view(later(s)).food.foodSeasons, view(later(visiting)).food.foodSeasons]).toEqual([3, 2]);
  });

  it('counts the price as paid even when the larder alone does not hold it beyond the meal: food coming home may make it payable', () => {
    // 12 and 8: two meals; food that comes home before the member arrives lets the smith take the larder down to the meal: one.
    const s = patchRt(fedGame(1, 12), { tick: 3 * SEASON_TICKS + 3, stock: { ...fedGame(1, 12).stock, larder: 12, stores: 8 } });
    expect(view(s).food.foodSeasons).toBe(2);
    expect(view(visit(s, 'ham', map.smiths[0] as number, ['felling'])).food.foodSeasons).toBe(1);
  });

  it('counts two visits under way each by itself, in any seasons: the reviewer’s 29.6 and 8.5 say two meals', () => {
    const s = patchRt(fedGame(1, 29.6), { tick: 3 * SEASON_TICKS + 3, stock: { ...fedGame(1).stock, larder: 29.6, stores: 8.5 } });
    const two = visit(visit(s, 'ham', map.smiths[0] as number, ['felling']), 'japheth', map.smiths[1] as number, ['shaping']);
    // Four meals without the prices; paid before the first and the second season's ends, or both before the second's, two.
    expect([view(s).food.foodSeasons, view(two).food.foodSeasons]).toEqual([4, 2]);
  });

  it.each([1, 2, 3, 4, 5])('seed %i: the reviewer’s case, a load of crop home before the smith takes his price, is not said to last (B1)', (seed) => {
    // Sowing of year 2, 13.9 in the larder and 5 in the stores; every field sown, one with 0.5 bundled; Shem farms, Ham goes to the smith.
    let s = allExplored(fedGame(seed));
    s = patchRt(s, { tick: 4 * SEASON_TICKS, stock: { ...s.stock, larder: 13.9, stores: 5 }, tools: { ...s.tools, felling: 50 } });
    const first = map.householdFields[0] as number;
    s = patchRt(s, { fields: s.fields.map((f) => (map.householdFields.includes(f.hex) ? { ...f, sown: 20, tended: 0, reaped: 0, bundled: f.hex === first ? 0.5 : 0 } : f)) });
    s = acting(s, { type: 'set_role', member: 'shem', role: 'farmer' }, { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: map.smiths[0] as number, sets: ['felling'] } });
    const food = view(s).food;
    expect(food).toMatchObject({ seasonsToHarvest: 2, foodLastsToHarvest: false });
    expect(food.foodSeasons).toBeLessThan(2);
    // The engine: the load comes home, the smith is paid, and the food runs out at the end of growing.
    const events: string[] = [];
    let at = s;
    let out: { tick: number; id: string } | null = null;
    while (at.tick < s.tick + 2 * SEASON_TICKS) {
      const r = tick(at);
      if (!r.ok) {
        out = { tick: at.tick, id: r.failure.id };
        break;
      }
      for (const e of r.events) if (e.id === 'tools_repaired') events.push(e.id);
      at = r.state;
    }
    expect(events).toEqual(['tools_repaired']);
    expect(out).toEqual({ tick: 6 * SEASON_TICKS - 1, id: 'food_out' });
  });

  describe('a visit to the smith that waits counts its price as one under way does (the second look, N4)', () => {
    /** The reviewer's case of B1, seed 1: the forecast does not say the food lasts; Ham's order to the smith set off. */
    function b1(): RtState {
      let s = allExplored(fedGame(1));
      s = patchRt(s, { tick: 4 * SEASON_TICKS, stock: { ...s.stock, larder: 13.9, stores: 5 }, tools: { ...s.tools, felling: 50 } });
      const first = map.householdFields[0] as number;
      s = patchRt(s, { fields: s.fields.map((f) => (map.householdFields.includes(f.hex) ? { ...f, sown: 20, tended: 0, reaped: 0, bundled: f.hex === first ? 0.5 : 0 } : f)) });
      return acting(s, { type: 'set_role', member: 'shem', role: 'farmer' }, { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: map.smiths[0] as number, sets: ['felling'] } });
    }
    /** Plays two seasons: the repairs told, and the failure. */
    function played(s: RtState): { readonly repaired: number; readonly out: { tick: number; id: string } | null } {
      let at = s;
      let repaired = 0;
      while (at.tick < 6 * SEASON_TICKS) {
        const r = tick(at);
        if (!r.ok) return { repaired, out: { tick: at.tick, id: r.failure.id } };
        repaired += r.events.filter((e) => e.id === 'tools_repaired').length;
        at = r.state;
      }
      return { repaired, out: null };
    }
    const smithRegion = map.hexes[map.smiths[0] as number]?.region as string;

    it('while the family is called home for a talk (`family_home`): the forecast does not say the food lasts, as it would without the price', () => {
      let s = run(b1(), 1);
      expect(s.members.find((m) => m.id === 'ham')?.order?.stage).toBe('going');
      s = acting(patchRt(s, { disagreement: { a: 'ham', b: 'shem', variant: 0 } }), { type: 'talk' });
      // At the end of the stretch he is on, the talk calls him home and the visit waits.
      s = runUntil(s, (x) => x.members.find((m) => m.id === 'ham')?.order?.stage === 'waiting', 200);
      expect(s.members.find((m) => m.id === 'ham')?.order).toMatchObject({ stage: 'waiting', waits: 'family_home' });
      expect(view(s).food).toMatchObject({ seasonsToHarvest: 2, foodLastsToHarvest: false });
      // It is the price that makes the difference: without the visit the forecast says the food lasts.
      expect(view(withMembers(s, { ham: { order: null } })).food.foodLastsToHarvest).toBe(true);
      // Here the talk keeps him long enough that he reaches the smith after the season's meal, when the
      // larder no longer holds the price beyond the next one, and nothing is paid (rules section 6); with
      // the visit under way the forecast cannot know which, so it counts the price.
      expect(played(s)).toEqual({ repaired: 0, out: null });
    });

    it('while no way leads to the smith (`no_way`): the forecast does not say the food lasts, and once a way opens the price is paid and the food runs out', () => {
      let s = run(b1(), 1);
      expect(s.members.find((m) => m.id === 'ham')?.order?.stage).toBe('going');
      const closed = patchRt(s, { regions: s.regions.map((r) => (r.id === smithRegion ? { ...r, status: 'unsafe' as const, changeAt: 99 } : r)) });
      // At the end of the stretch he is on, no way leads on to the smith and the visit waits.
      s = runUntil(closed, (x) => x.members.find((m) => m.id === 'ham')?.order?.stage === 'waiting', 200);
      expect(s.members.find((m) => m.id === 'ham')?.order).toMatchObject({ stage: 'waiting', waits: 'no_way' });
      expect(view(s).food).toMatchObject({ seasonsToHarvest: 2, foodLastsToHarvest: false });
      const open = patchRt(s, { regions: s.regions.map((r) => (r.id === smithRegion ? { ...r, status: 'safe' as const, changeAt: -1 } : r)) });
      expect(played(open)).toEqual({ repaired: 1, out: { tick: 6 * SEASON_TICKS - 1, id: 'food_out' } });
    });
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
