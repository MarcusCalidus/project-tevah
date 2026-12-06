import { describe, expect, it } from 'vitest';
import { STORES_TARGET } from '../../../src/sim/data/food.ts';
import { stageList } from '../../../src/sim/design.ts';
import { distance, neighbours } from '../../../src/sim/hex.ts';
import { SEASONS } from '../../../src/sim/ids.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { resolveSeason } from '../../../src/sim/resolve.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { seasonOf, yearOf } from '../../../src/sim/world.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietGame, quietSeed, resolveOk } from './helpers.ts';

describe('section 1: time', () => {
  it('has four seasons a year in this order, starting in sowing of year 1', () => {
    expect(SEASONS).toEqual(['sowing', 'growing', 'harvest', 'fallow']);
    const state = newGame(1);
    expect(state.turn).toBe(0);
    expect(seasonOf(state.turn)).toBe('sowing');
    expect(yearOf(state.turn)).toBe(1);
    expect([0, 1, 2, 3, 4, 7, 8].map(seasonOf)).toEqual(['sowing', 'growing', 'harvest', 'fallow', 'sowing', 'fallow', 'sowing']);
    expect([3, 4, 7, 8].map(yearOf)).toEqual([1, 2, 2, 3]);
    expect(resolveOk(quietGame(), plan()).state.turn).toBe(1);
  });

  it('shows the commission once, at turn 0', () => {
    expect(newGame(1).lastEvents).toEqual([{ id: 'commission', params: {} }]);
    expect(resolveOk(quietGame(), plan()).events.some((e) => e.id === 'commission')).toBe(false);
  });
});

describe('section 4: the season plan', () => {
  it('uses prepareTopic only with prepare', () => {
    const result = resolveOk(quietGame(), plan({}, { worship: 'account', prepareTopic: 'violence' }));
    expect(result.state.preparedUntil).toEqual({ ridicule: -1, violence: -1 });
  });

  it('design changes are not part of the season’s resolution', () => {
    const result = resolveOk(quietGame(), plan());
    expect(result.state.design).toEqual(quietGame().design);
  });
});

describe('section 16: order of one season’s resolution', () => {
  it('1: orders are checked before any work, so an explore does not make another order possible that season', () => {
    const state = quietGame();
    const frontiers = map.hexes.filter(
      (h) => state.explored[h.index] === 0 && h.terrain !== 'water' && neighbours(h.index).some((n) => state.explored[n] === 1),
    );
    const pair = frontiers
      .map((f) => ({ f, forest: map.forests.find((t) => state.explored[t] === 0 && distance(t, f.index) <= 4) }))
      .find((x) => x.forest !== undefined)!;
    expect(pair).toBeDefined();
    const result = resolveOk(state, plan({ noah: { task: 'explore', hex: pair.f.index }, shem: { task: 'fell', hex: pair.forest! } }));
    expect(result.report).toContainEqual({ id: 'order_refused', params: { member: 'shem', task: 'fell', reason: 'unexplored' } });
    expect(result.state.explored[pair.forest!]).toBe(1);
  });

  it('3 before 7: a design mismatch is found before the household eats', () => {
    const frame = learn(atStage(exploreAll(quietGame()), 'frame'), 'carpentry');
    const state = patch(frame, {
      design: { ...frame.design, hull_width: 40 },
      built: { ...frame.built, frame: 672 },
      passed: [],
      stock: { ...frame.stock, beams: 50, larder: 0 },
    });
    const result = resolveSeason(state, plan({ shem: { task: 'join', hex: map.ark } }));
    expect(result.ok === false && result.failure.id).toBe('design_mismatch');
  });

  it('6 before 7: unity is lost before food runs out', () => {
    const state = patch(quietGame(), { unity: 2, stock: { ...quietGame().stock, larder: 0 } });
    const result = resolveSeason(state, plan({}, { worship: 'none', rest: false }));
    expect(result.ok === false && result.failure.id).toBe('unity_lost');
  });

  it('7 before 8: food runs out before the safety check', () => {
    const base = exploreAll(quietGame());
    const forest = map.forests.find((f) => map.hexes[f]!.region === 'southern_hills')!;
    const state = patch(base, {
      stock: { ...base.stock, larder: 0 },
      regions: base.regions.map((r) => (r.id === 'southern_hills' ? { ...r, status: 'threatened' } : r)),
    });
    const result = resolveSeason(state, plan({ shem: { task: 'fell', hex: forest } }));
    expect(result.ok === false && result.failure.id).toBe('food_out');
  });

  it('4: practice is added after the work, so this season’s work uses last season’s practice', () => {
    const base = patch(exploreAll(quietGame()), { stock: { ...quietGame().stock, logs: 100 } });
    const state = patch(base, {
      members: base.members.map((m) => (m.id === 'shem' ? { ...m, practice: { ...m.practice, hew: 3 } } : m)),
    });
    const result = resolveOk(state, plan({ shem: { task: 'hew', hex: map.ark } }));
    expect(result.state.stock.beams).toBeCloseTo(9, 9);
    expect(result.state.members.find((m) => m.id === 'shem')!.practice.hew).toBe(4);
  });

  it('9: fog lifts within 2 steps of every member’s position at the season’s end', () => {
    const state = exploreAll(quietGame());
    const fresh = patch(state, { explored: quietGame().explored });
    const forest = map.forests.find((f) => fresh.explored[f] === 1 && neighbours(f).some((n) => fresh.explored[n] === 0))!;
    const result = resolveOk(fresh, plan({ shem: { task: 'fell', hex: forest } }));
    for (const n of neighbours(forest)) expect(result.state.explored[n]).toBe(1);
  });
});

describe('section 19: the end of tier 1', () => {
  const finished = (stores: number): GameState => {
    const all = atStage(learn(exploreAll(newGame(quietSeed(100))), 'field_care', 'food_drying', 'store_keeping'), 'window');
    // Decision 91: the window is the last stage; the entrance was built second.
    const last = stageList(all.design).at(-1)!;
    expect(last).toBe('window');
    return patch(all, {
      turn: 100,
      built: { ...all.built, [last]: 36 },
      passed: [...all.passed],
      stock: { ...all.stock, stores, larder: 100 },
    });
  };

  it('is complete when every section has passed its check and the stores hold at least 240', () => {
    const almost = resolveOk(finished(STORES_TARGET - 10), plan({}));
    expect(almost.state.passed).toContain('window');
    expect(almost.state.passed).toContain('door');
    expect(almost.state.complete).toBe(false);
    const done = resolveOk(finished(STORES_TARGET), plan({ shem: { task: 'store', hex: map.home }, ham: { task: 'store', hex: map.home } }));
    expect(done.state.complete).toBe(true);
    expect(done.events).toContainEqual({ id: 'complete', params: {} });
  });

  it('plays no further season once complete', () => {
    const done = resolveOk(finished(STORES_TARGET + 50), plan());
    expect(done.state.complete).toBe(true);
    expect(() => resolveSeason(done.state, plan())).toThrow('campaign_complete');
  });
});
