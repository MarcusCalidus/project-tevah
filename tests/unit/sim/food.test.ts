import { describe, expect, it } from 'vitest';
import { FOREST_REGROWTH_CAP } from '../../../src/sim/data/forest.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { forecast } from '../../../src/sim/queries.ts';
import { resolveSeason } from '../../../src/sim/resolve.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { pathTo } from '../../../src/sim/world.ts';
import { exploreAll, learn, map, patch, plan, quietGame, resolveOk } from './helpers.ts';

const field = map.fields.find((f) => map.hexes[f]!.region === 'home_valley')!;
const fertility = map.hexes[field]!.fertility;
const farm = { task: 'farm', hex: field } as const;
const withField = (state: GameState, sown: number, tended: number): GameState =>
  patch(state, { fields: state.fields.map((f) => (f.hex === field ? { ...f, sown, tended } : f)) });
const fieldOf = (state: GameState) => state.fields.find((f) => f.hex === field)!;
const food = (state: GameState, larder: number, stores: number): GameState => patch(state, { stock: { ...state.stock, larder, stores } });

describe('section 9: food', () => {
  it('starts with 60 food in the larder and empty ark stores', () => {
    expect(newGame(1).stock.larder).toBe(60);
    expect(newGame(1).stock.stores).toBe(0);
  });

  it('sowing: sown grows by the farmers’ work, up to 20 per field', () => {
    const state = quietGame();
    const one = resolveOk(state, plan({ shem: farm }));
    const work = forecast(state, plan({ shem: farm })).outputs.find((o) => o.member === 'shem')!.amount;
    expect(fieldOf(one.state).sown).toBeCloseTo(work, 9);
    const many = resolveOk(state, plan({ shem: farm, ham: farm, japheth: farm, noah: farm }));
    expect(fieldOf(many.state).sown).toBe(20);
  });

  it('growing: tended grows by the farmers’ work, up to the field’s sown', () => {
    const state = withField(patch(quietGame(), { turn: 1 }), 5, 0);
    const result = resolveOk(state, plan({ shem: farm, ham: farm }));
    expect(fieldOf(result.state).tended).toBe(5);
    expect(fieldOf(result.state).sown).toBe(5);
  });

  it('harvest: the crop is sown × (1 + tended ÷ sown) × fertility; farmers bring in up to 3 × work', () => {
    const state = food(withField(patch(quietGame(), { turn: 2 }), 20, 10), 50, 0);
    const crop = 20 * (1 + 10 / 20) * fertility;
    const one = resolveOk(state, plan({ shem: farm }));
    const work = forecast(state, plan({ shem: farm })).outputs.find((o) => o.member === 'shem')!.amount;
    const brought = Math.min(crop, work);
    const d = pathTo(state, field)!.cost;
    expect(work).toBeCloseTo(Math.min(crop, 3 * 10 * 0.9 * (1 - 0.02 * d)), 9);
    expect(one.report.find((r) => r.id === 'harvested')!.params.food).toBeCloseTo(Math.round(brought * 10) / 10, 9);
    const all = resolveOk(state, plan({ shem: farm, ham: farm, japheth: farm, noah: farm }));
    const total = all.report.filter((r) => r.id === 'harvested').reduce((s, r) => s + (r.params.food as number), 0);
    expect(total).toBeCloseTo(crop, 0);
  });

  it('fallow: no farming, and at its end both values return to 0; an unharvested crop is lost', () => {
    const state = withField(patch(quietGame(), { turn: 3 }), 20, 20);
    const result = resolveOk(state, plan());
    expect(fieldOf(result.state)).toEqual({ hex: field, sown: 0, tended: 0 });
    expect(result.report).toContainEqual({ id: 'fields_cleared', params: {} });
  });

  it('eating: 8 at the season’s end, from the larder first, then from the ark stores', () => {
    const result = resolveOk(food(quietGame(), 5, 50), plan());
    expect(result.report).toContainEqual({ id: 'food_eaten', params: { larder: 5, stores: 3 } });
    expect(result.state.stock.larder).toBe(0);
    expect(result.state.stock.stores).toBeCloseTo((50 - 3) * 0.96, 9);
  });

  it('fails with food_out when larder and stores hold less than 8', () => {
    expect(resolveSeason(food(quietGame(), 4, 3.9), plan())).toEqual({
      ok: false,
      failure: { id: 'food_out', params: { needed: 8, available: 7.9 } },
    });
    expect(resolveSeason(food(quietGame(), 4, 4), plan()).ok).toBe(true);
  });

  it('spoilage after eating: larder 10%, stores 4%; with store_keeping 6% and 1.5%', () => {
    const plain = resolveOk(food(quietGame(), 108, 100), plan());
    expect(plain.state.stock.larder).toBeCloseTo(100 * 0.9, 9);
    expect(plain.state.stock.stores).toBeCloseTo(100 * 0.96, 9);
    const kept = resolveOk(learn(food(quietGame(), 108, 100), 'field_care', 'food_drying', 'store_keeping'), plan());
    expect(kept.state.stock.larder).toBeCloseTo(100 * 0.94, 9);
    expect(kept.state.stock.stores).toBeCloseTo(100 * 0.985, 9);
  });

  it('forecast tells how many seasons the food lasts without more harvests', () => {
    expect(forecast(food(quietGame(), 0, 8), plan()).foodSeasons).toBe(1);
    expect(forecast(food(quietGame(), 0, 7), plan()).foodSeasons).toBe(0);
    // 40 → 28.8 → 18.72 → 9.648 → 1.48: four season ends.
    expect(forecast(food(quietGame(), 40, 0), plan()).foodSeasons).toBe(4);
    expect(forecast(food(quietGame(), 30, 0), plan()).foodSeasons).toBe(3);
  });
});

describe('section 9: the forecast counts the stock and the expected crop', () => {
  const at = (turn: number, l: number, sown = 0, tended = 0, stores = 0) => food(withField(patch(quietGame(), { turn }), sown, tended), l, stores);
  /** Season ends that `larder` lasts when `crop` comes in before the eating of season end `cropAt` (larder 10 %). */
  const lasts = (larder: number, crop: number, cropAt: number) => {
    let n = 0;
    for (;;) {
      if (n + 1 === cropAt) larder += crop;
      if (larder < 8 - 1e-9) return n;
      larder = (larder - 8) * 0.9;
      n++;
    }
  };

  it('names the season ends before the next harvest brings food in: sowing 2, growing 1, harvest 4, fallow 3', () => {
    expect([0, 1, 2, 3, 4].map((t) => forecast(at(t, 50), plan()).seasonsToHarvest)).toEqual([2, 1, 4, 3, 2]);
  });

  it('expects the crop of the sown and tended fields as they are after this season’s work', () => {
    expect(forecast(at(1, 50, 20, 20), plan()).expectedCrop).toBeCloseTo(40 * fertility, 9);
    expect(forecast(at(1, 50, 20, 5), plan()).expectedCrop).toBeCloseTo(25 * fertility, 9);
    expect(forecast(learn(at(1, 50, 20, 20), 'field_care'), plan()).expectedCrop).toBeCloseTo(50 * fertility, 9);
    // This season's sowing counts.
    const sowing = at(0, 50);
    const sown = forecast(sowing, plan({ shem: farm })).outputs.find((o) => o.member === 'shem')!.amount;
    expect(forecast(sowing, plan({ shem: farm })).expectedCrop).toBeCloseTo(sown * fertility, 9);
    expect(forecast(sowing, plan()).expectedCrop).toBe(0);
    // In harvest and fallow the next harvest is a year away and nothing is sown for it.
    expect(forecast(at(2, 50, 20, 20), plan()).expectedCrop).toBe(0);
    expect(forecast(at(3, 50, 20, 20), plan()).expectedCrop).toBe(0);
  });

  it('says whether the food in stock lasts until the next harvest', () => {
    expect(forecast(at(1, 8), plan()).foodLastsToHarvest).toBe(true);
    expect(forecast(at(1, 7.9), plan()).foodLastsToHarvest).toBe(false);
    // Sowing: two season ends. 17 → 8.1 lasts; 16.8 → 7.92 does not.
    expect(forecast(at(0, 17), plan()).foodLastsToHarvest).toBe(true);
    expect(forecast(at(0, 16.8), plan()).foodLastsToHarvest).toBe(false);
    // The ark stores count: the household eats from them too.
    expect(forecast(at(0, 0, 0, 0, 17), plan()).foodLastsToHarvest).toBe(true);
  });

  it('counts the expected crop at the next harvest, so it warns seasons before the household runs out', () => {
    const growing = at(1, 8, 20, 20);
    const f = forecast(growing, plan());
    expect(f.foodSeasons).toBe(1);
    expect(f.foodSeasonsWithCrop).toBe(lasts(8, 40 * fertility, 2));
    expect(f.foodSeasonsWithCrop).toBeGreaterThan(f.foodSeasons + 1);
    // A thin crop: the forecast shows, a year ahead, that the food will not last to the harvest after.
    const thin = forecast(at(1, 8, 5, 5), plan());
    expect(thin.foodSeasonsWithCrop).toBe(lasts(8, 10 * fertility, 2));
    expect(thin.foodSeasonsWithCrop).toBeLessThan(f.foodSeasonsWithCrop);
    // Without a crop it is the stock alone.
    expect(forecast(at(3, 30), plan()).foodSeasonsWithCrop).toBe(forecast(at(3, 30), plan()).foodSeasons);
  });
});

describe('section 10: timber and tar', () => {
  const forest = map.forests[0]!;
  const full = map.hexes[forest]!.fullTimber;

  /** The timber on `forest` after `seasons` seasons of nobody felling, from `start`. */
  const after = (start: number, seasons: number): number[] => {
    let state = patch(quietGame(), { timber: quietGame().timber.map((t, i) => (i === forest ? start : t)) });
    const out: number[] = [];
    for (let k = 0; k < seasons; k++) {
      state = resolveOk(patch(state, { turn: 0, disagreement: null, unity: 95, stock: { ...state.stock, larder: 100 } }), plan()).state;
      out.push(state.timber[forest]!);
    }
    return out;
  };

  it('a forest grows back by 1.5% of its full amount per season', () => {
    expect(after(10, 1)[0]).toBeCloseTo(10 + 0.015 * full, 9);
  });

  it('decision 54: a hex felled to zero grows to half of its full amount and stops there', () => {
    const grown = after(0, 40);
    expect(grown[0]).toBeCloseTo(0.015 * full, 9);
    // 0.5 ÷ 0.015 = 33.3: half is reached in the 34th season and kept.
    expect(grown[32]).toBeLessThan(full / 2);
    expect(grown[33]).toBe(full / 2);
    for (const t of grown.slice(33)) expect(t).toBe(full / 2);
    for (let k = 1; k < grown.length; k++) expect(grown[k]).toBeGreaterThanOrEqual(grown[k - 1]!);
  });

  it('decision 54: a hex at 60% stays where it is; a hex at 40% grows to 50% and stops', () => {
    for (const t of after(0.6 * full, 10)) expect(t).toBe(0.6 * full);
    const from40 = after(0.4 * full, 10);
    expect(from40[0]).toBeCloseTo(0.415 * full, 9);
    expect(from40[6]).toBe(0.5 * full);
    expect(from40[9]).toBe(0.5 * full);
    expect(Math.max(...from40)).toBe(0.5 * full);
  });

  it('decision 54: an untouched hex does not change', () => {
    for (const t of after(full, 6)) expect(t).toBe(full);
    const r = resolveOk(quietGame(), plan());
    expect(r.state.timber).toEqual(quietGame().timber);
    expect(FOREST_REGROWTH_CAP).toBe(0.5);
  });

  it('logs, raw tar, beams and pitch do not spoil', () => {
    const stock = { logs: 10, beams: 20, rawTar: 30, pitch: 40, larder: 40, stores: 0 };
    const state = patch(quietGame(), { stock, piles: [{ hex: forest, logs: 5, rawTar: 0 }] });
    const result = resolveOk(state, plan());
    expect(result.state.stock).toMatchObject({ logs: 10, beams: 20, rawTar: 30, pitch: 40 });
    expect(result.state.piles).toEqual([{ hex: forest, logs: 5, rawTar: 0 }]);
  });

  it('a pile in an unsafe region cannot be reached until the region is safe again', () => {
    const base = exploreAll(quietGame());
    const region = map.hexes[forest]!.region;
    const state = patch(base, {
      piles: [{ hex: forest, logs: 50, rawTar: 0 }],
      regions: base.regions.map((r) => (r.id === region ? { ...r, status: 'unsafe', safeAfter: 5 } : r)),
    });
    const result = resolveOk(state, plan({ shem: { task: 'haul', hex: forest, cargo: 'logs' } }));
    expect(result.state.stock.logs).toBe(0);
    expect(result.report).toContainEqual({ id: 'order_refused', params: { member: 'shem', task: 'haul', reason: 'region_unsafe' } });
  });
});
