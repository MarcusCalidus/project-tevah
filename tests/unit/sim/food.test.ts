import { describe, expect, it } from 'vitest';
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
  it('starts with 40 food in the larder and empty voyage stores', () => {
    expect(newGame(1).stock.larder).toBe(40);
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

  it('eating: 8 at the season’s end, from the larder first, then from the voyage stores', () => {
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

  it('spoilage after eating: larder 15%, stores 4%; with store_keeping 8% and 1.5%', () => {
    const plain = resolveOk(food(quietGame(), 108, 100), plan());
    expect(plain.state.stock.larder).toBeCloseTo(100 * 0.85, 9);
    expect(plain.state.stock.stores).toBeCloseTo(100 * 0.96, 9);
    const kept = resolveOk(learn(food(quietGame(), 108, 100), 'field_care', 'food_drying', 'store_keeping'), plan());
    expect(kept.state.stock.larder).toBeCloseTo(100 * 0.92, 9);
    expect(kept.state.stock.stores).toBeCloseTo(100 * 0.985, 9);
  });

  it('forecast tells how many seasons the food lasts without more harvests', () => {
    expect(forecast(food(quietGame(), 0, 8), plan()).foodSeasons).toBe(1);
    expect(forecast(food(quietGame(), 0, 7), plan()).foodSeasons).toBe(0);
    expect(forecast(food(quietGame(), 40, 0), plan()).foodSeasons).toBe(3);
  });
});

describe('section 10: timber and tar', () => {
  const forest = map.forests[0]!;
  const full = map.hexes[forest]!.fullTimber;

  it('a forest grows back by 1.5% of its full amount per season, up to the full amount', () => {
    const state = patch(quietGame(), { timber: quietGame().timber.map((t, i) => (i === forest ? 10 : t)) });
    const result = resolveOk(state, plan());
    expect(result.state.timber[forest]).toBeCloseTo(10 + 0.015 * full, 9);
    const fullState = resolveOk(quietGame(), plan());
    expect(fullState.state.timber[forest]).toBe(full);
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
