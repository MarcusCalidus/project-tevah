import { describe, expect, it } from 'vitest';
import { hexesWithin, neighbours } from '../../../src/sim/hex.ts';
import { MEMBERS, REFUSAL_REASONS, REGIONS } from '../../../src/sim/ids.ts';
import type { RegionId } from '../../../src/sim/ids.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { checkOrder, ordersAt } from '../../../src/sim/orders.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { pathTo } from '../../../src/sim/world.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietGame, resolveOk } from './helpers.ts';

const withRegions = (state: GameState, status: 'safe' | 'threatened' | 'unsafe', ids: readonly RegionId[]): GameState =>
  patch(state, {
    regions: state.regions.map((r) => (ids.includes(r.id) ? { ...r, status, safeAfter: status === 'unsafe' ? state.turn + 3 : -1 } : r)),
  });

const farForest = map.forests.find((f) => map.hexes[f]!.region === 'far_uplands' || map.hexes[f]!.region === 'eastern_plain')!;
const nearForest = [...map.forests].sort((a, b) => (pathTo(exploreAll(newGame(1)), a)?.cost ?? 99) - (pathTo(exploreAll(newGame(1)), b)?.cost ?? 99))[0]!;
const tarpit = map.tarpits[0]!;
const settlement = map.settlements[0]!;
const field = map.fields.find((f) => map.hexes[f]!.region === 'home_valley')!;

describe('section 5: which orders are possible', () => {
  it('needs an explored target', () => {
    const state = newGame(1);
    expect(state.explored[farForest]).toBe(0);
    expect(checkOrder(state, 'shem', { task: 'fell', hex: farForest })).toEqual({ ok: false, reason: 'unexplored' });
  });

  it('lets explore target an unexplored hex that touches an explored one, and no other', () => {
    const state = newGame(1);
    const frontier = map.hexes.find(
      (h) => state.explored[h.index] === 0 && h.terrain !== 'water' && neighbours(h.index).some((n) => state.explored[n] === 1),
    )!;
    const check = checkOrder(state, 'shem', { task: 'explore', hex: frontier.index });
    expect(check.ok).toBe(true);
    const inner = map.hexes.find((h) => state.explored[h.index] === 0 && neighbours(h.index).every((n) => state.explored[n] === 0))!;
    expect(checkOrder(state, 'shem', { task: 'explore', hex: inner.index })).toEqual({ ok: false, reason: 'unexplored' });
  });

  it('refuses a task on the wrong terrain', () => {
    const state = exploreAll(newGame(1));
    expect(checkOrder(state, 'shem', { task: 'fell', hex: map.home })).toEqual({ ok: false, reason: 'wrong_place' });
    expect(checkOrder(state, 'shem', { task: 'hew', hex: map.home })).toEqual({ ok: false, reason: 'wrong_place' });
    expect(checkOrder(state, 'shem', { task: 'haul', hex: tarpit, cargo: 'logs' })).toEqual({ ok: false, reason: 'wrong_place' });
    expect(checkOrder(state, 'shem', { task: 'haul', hex: nearForest, cargo: 'raw_tar' })).toEqual({ ok: false, reason: 'wrong_place' });
    expect(checkOrder(state, 'shem', { task: 'farm', hex: nearForest })).toEqual({ ok: false, reason: 'wrong_place' });
    expect(checkOrder(state, 'shem', { task: 'store', hex: map.ark })).toEqual({ ok: false, reason: 'wrong_place' });
    expect(checkOrder(state, 'shem', { task: 'fell', hex: -1 })).toEqual({ ok: false, reason: 'wrong_place' });
  });

  it('section 3 and 13 (decision 48): any member warns, on a settlement', () => {
    const state = exploreAll(newGame(1));
    for (const member of MEMBERS) {
      expect(checkOrder(state, member, { task: 'warn', hex: settlement }).ok, member).toBe(true);
      expect(checkOrder(state, member, { task: 'warn', hex: nearForest })).toEqual({ ok: false, reason: 'wrong_place' });
      expect(ordersAt(state, member, settlement).map((o) => o.order.task)).toContain('warn');
    }
    expect(REFUSAL_REASONS).not.toContain('noah_only');
  });

  it('section 13: no warning in an unsafe region', () => {
    const state = withRegions(exploreAll(newGame(1)), 'unsafe', [map.hexes[settlement]!.region]);
    expect(checkOrder(state, 'noah', { task: 'warn', hex: settlement })).toEqual({ ok: false, reason: 'region_unsafe' });
  });

  it('section 2 and 10: a target in an unsafe region cannot be reached; a threatened one can', () => {
    const base = exploreAll(newGame(1));
    const region = map.hexes[farForest]!.region;
    expect(checkOrder(withRegions(base, 'unsafe', [region]), 'shem', { task: 'fell', hex: farForest })).toEqual({
      ok: false,
      reason: 'region_unsafe',
    });
    expect(checkOrder(withRegions(base, 'threatened', [region]), 'shem', { task: 'fell', hex: farForest }).ok).toBe(true);
    const withPile = patch(withRegions(base, 'unsafe', [region]), { piles: [{ hex: farForest, logs: 50, rawTar: 0 }] });
    expect(checkOrder(withPile, 'shem', { task: 'haul', hex: farForest, cargo: 'logs' })).toEqual({ ok: false, reason: 'region_unsafe' });
  });

  it('section 2: hexes in unsafe regions block the path', () => {
    const base = exploreAll(newGame(1));
    const target = map.forests.find((f) => map.hexes[f]!.region === 'far_uplands')!;
    const others = REGIONS.filter((r) => !['home_valley', 'western_woods', 'far_uplands'].includes(r));
    const blocked = withRegions(base, 'unsafe', others);
    expect(checkOrder(blocked, 'shem', { task: 'fell', hex: target })).toEqual({ ok: false, reason: 'path_blocked' });
    expect(checkOrder(base, 'shem', { task: 'explore', hex: map.hexes.find((h) => h.terrain === 'water')!.index })).toEqual({
      ok: false,
      reason: 'path_blocked',
    });
  });

  it('section 2: path cost is the cheapest sum of entry costs over explored hexes', () => {
    const state = exploreAll(newGame(1));
    const path = pathTo(state, nearForest)!;
    expect(path.path[0]).toBe(map.ark);
    expect(path.path[path.path.length - 1]).toBe(nearForest);
    const sum = path.path.slice(1).reduce((s, h) => s + ({ plain: 1, field: 1, forest: 2, hill: 3, ford: 2, tarpit: 1, settlement: 1, home: 1, ark: 1, water: 99 })[map.hexes[h]!.terrain], 0);
    expect(path.cost).toBe(sum);
    expect(pathTo(state, map.ark)!.cost).toBe(0);
    expect(pathTo(state, map.home)!.cost).toBe(1);
    // Unexplored hexes are not crossed.
    const fresh = newGame(1);
    const far = pathTo(fresh, farForest);
    expect(far).toBeNull();
  });

  it('section 6: refuses tasks that need a skill not yet learned', () => {
    const state = exploreAll(atStage(newGame(1), 'frame'));
    expect(checkOrder(state, 'shem', { task: 'join', hex: map.ark })).toEqual({ ok: false, reason: 'skill_missing' });
    expect(checkOrder(learn(state, 'carpentry'), 'shem', { task: 'join', hex: map.ark }).ok).toBe(true);
    expect(checkOrder(state, 'shem', { task: 'boil_tar', hex: map.ark })).toEqual({ ok: false, reason: 'skill_missing' });
    expect(checkOrder(learn(state, 'tar_boiling'), 'shem', { task: 'boil_tar', hex: map.ark }).ok).toBe(true);
    expect(checkOrder(state, 'shem', { task: 'store', hex: map.home })).toEqual({ ok: false, reason: 'skill_missing' });
    expect(checkOrder(learn(atStage(state, 'coating'), 'food_drying'), 'shem', { task: 'store', hex: map.home }).ok).toBe(true);
    const coating = atStage(state, 'coating');
    expect(checkOrder(coating, 'shem', { task: 'coat', hex: map.ark })).toEqual({ ok: false, reason: 'skill_missing' });
    expect(checkOrder(learn(coating, 'hull_coating'), 'shem', { task: 'coat', hex: map.ark }).ok).toBe(true);
    const deck3 = learn(atStage(state, 'deck_3'), 'carpentry', 'joinery');
    expect(checkOrder(deck3, 'shem', { task: 'join', hex: map.ark })).toEqual({ ok: false, reason: 'skill_missing' });
    expect(checkOrder(learn(deck3, 'scaffolding'), 'shem', { task: 'join', hex: map.ark }).ok).toBe(true);
  });

  it('section 7: join builds only into a timber stage, coat only into the coating', () => {
    const state = learn(exploreAll(newGame(1)), 'carpentry', 'joinery', 'scaffolding', 'tar_boiling', 'hull_coating');
    expect(checkOrder(atStage(state, 'coating'), 'shem', { task: 'join', hex: map.ark })).toEqual({ ok: false, reason: 'wrong_stage' });
    expect(checkOrder(atStage(state, 'frame'), 'shem', { task: 'coat', hex: map.ark })).toEqual({ ok: false, reason: 'wrong_stage' });
  });

  it('section 8: a stage cannot be worked on before its design section is set', () => {
    const state = learn(exploreAll(newGame(1)), 'carpentry');
    expect(checkOrder(state, 'shem', { task: 'join', hex: map.ark })).toEqual({ ok: false, reason: 'design_not_set' });
  });

  it('section 9: no farming in fallow', () => {
    const state = patch(newGame(1), { turn: 3 });
    expect(checkOrder(state, 'shem', { task: 'farm', hex: field })).toEqual({ ok: false, reason: 'wrong_season' });
    expect(checkOrder(patch(state, { turn: 2 }), 'shem', { task: 'farm', hex: field }).ok).toBe(true);
  });

  it('section 5 and 16 step 1: an order that is not possible is treated as stay', () => {
    const state = quietGame();
    const result = resolveOk(state, plan({ shem: { task: 'fell', hex: farForest } }));
    expect(result.report).toContainEqual({ id: 'order_refused', params: { member: 'shem', task: 'fell', reason: 'unexplored' } });
    expect(result.report).toContainEqual({ id: 'stayed', params: { member: 'shem' } });
    expect(result.state.members.find((m) => m.id === 'shem')!.position).toBe(map.home);
    expect(result.state.piles).toEqual([]);
  });

  it('ordersAt lists the orders that fit a hex, each with its check', () => {
    const state = exploreAll(newGame(1));
    const tasks = ordersAt(state, 'shem', nearForest).map((o) => o.order.task);
    expect(tasks).toEqual(expect.arrayContaining(['fell', 'haul', 'explore']));
    expect(tasks).not.toContain('warn');
    const atArk = ordersAt(state, 'shem', map.ark);
    expect(atArk.find((o) => o.order.task === 'join')!.check).toEqual({ ok: false, reason: 'design_not_set' });
    expect(ordersAt(state, 'noah', settlement).map((o) => o.order.task)).toContain('warn');
    expect(hexesWithin(map.home, 0)).toEqual([map.home]);
  });
});
