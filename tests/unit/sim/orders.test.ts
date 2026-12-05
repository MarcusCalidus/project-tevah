import { describe, expect, it } from 'vitest';
import { hexesWithin, neighbours } from '../../../src/sim/hex.ts';
import { MEMBERS, REFUSAL_REASONS, REGIONS, SKILLS, TASKS } from '../../../src/sim/ids.ts';
import type { RegionId } from '../../../src/sim/ids.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { checkOrder, normalizeOrder, ordersAt } from '../../../src/sim/orders.ts';
import type { GameState, Order } from '../../../src/sim/types.ts';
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
    expect(checkOrder(state, 'shem', { task: 'store', hex: nearForest })).toEqual({ ok: false, reason: 'wrong_place' });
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

  it('decision 79: the footprint is one place for orders; a site task on any of its hexes is the order at the ark hex', () => {
    const state = learn(atStage(exploreAll(newGame(1)), 'frame'), 'carpentry', 'tar_boiling');
    const ready = patch(state, { stock: { ...state.stock, logs: 50, beams: 50, rawTar: 20 } });
    const ground = map.arkFootprint.filter((h) => h !== map.ark);
    expect(ground).toHaveLength(23);
    for (const task of ['hew', 'join', 'boil_tar'] as const) {
      const atArk = checkOrder(ready, 'shem', { task, hex: map.ark });
      expect(atArk.ok, task).toBe(true);
      for (const hex of ground) expect(checkOrder(ready, 'shem', { task, hex }), `${task} at ${hex}`).toEqual(atArk);
      expect(normalizeOrder({ task, hex: ground[5]! })).toEqual({ task, hex: map.ark });
    }
    const coating = learn(atStage(exploreAll(newGame(1)), 'coating'), 'tar_boiling', 'hull_coating');
    expect(checkOrder(coating, 'shem', { task: 'coat', hex: ground[0]! })).toEqual(checkOrder(coating, 'shem', { task: 'coat', hex: map.ark }));
    // `store` on the footprint is the order at home, where it is given otherwise.
    expect(normalizeOrder({ task: 'store', hex: ground[3]! })).toEqual({ task: 'store', hex: map.home });
    expect(checkOrder(ready, 'shem', { task: 'store', hex: ground[3]! })).toEqual(checkOrder(ready, 'shem', { task: 'store', hex: map.home }));
    // Other orders and other places are left as they are.
    expect(normalizeOrder({ task: 'explore', hex: ground[0]! })).toEqual({ task: 'explore', hex: ground[0]! });
    expect(normalizeOrder({ task: 'fell', hex: nearForest })).toEqual({ task: 'fell', hex: nearForest });
    expect(checkOrder(ready, 'shem', { task: 'hew', hex: nearForest })).toEqual({ ok: false, reason: 'wrong_place' });
    // Every footprint hex offers the same orders, each named at its place; explore and stay are not offered there.
    const offered = ordersAt(ready, 'shem', map.ark);
    expect(offered.map((o) => o.order.task).sort()).toEqual(['boil_tar', 'coat', 'hew', 'join', 'store']);
    for (const o of offered) expect(o.order).toEqual({ task: o.order.task, hex: o.order.task === 'store' ? map.home : map.ark });
    for (const hex of ground) expect(ordersAt(ready, 'shem', hex)).toEqual(offered);
  });

  it('decision 79: no order on any footprint hex leaves a member on the footprint but on the ark hex', () => {
    const frame = patch(learn(atStage(exploreAll(newGame(2)), 'frame'), ...SKILLS), { stock: { ...newGame(2).stock, logs: 80, beams: 80, rawTar: 30, larder: 200 } });
    const coating = patch(learn(atStage(exploreAll(newGame(2)), 'coating'), ...SKILLS), { stock: { ...newGame(2).stock, rawTar: 30, pitch: 30, larder: 200 } });
    const worn = (s: GameState) => patch(s, { tools: { felling: 50, shaping: 50 } });
    const orders = (hex: number): Order[] =>
      TASKS.map((task): Order => {
        if (task === 'stay') return { task };
        if (task === 'haul') return { task, hex, cargo: 'logs' };
        if (task === 'visit_smith') return { task, hex, sets: ['felling', 'shaping'] };
        return { task, hex };
      });
    let atSite = 0;
    for (const state of [worn(frame), worn(coating)]) {
      for (const hex of map.arkFootprint) {
        for (const order of orders(hex)) {
          const r = resolveOk(state, plan({ shem: order }));
          const position = r.state.members.find((m) => m.id === 'shem')!.position;
          const label = `${order.task} at ${hex}`;
          expect(position === map.ark || !map.arkFootprint.includes(position), label).toBe(true);
          if (order.task === 'explore') expect(checkOrder(state, 'shem', order), label).toEqual({ ok: false, reason: 'wrong_place' });
          if (position === map.ark) atSite++;
        }
      }
    }
    // hew, join and boil_tar in the frame stage; hew, coat and boil_tar in the coating stage: on all 24 hexes.
    expect(atSite).toBe(24 * 6);
    expect(checkOrder(frame, 'shem', { task: 'explore', hex: map.ark })).toEqual({ ok: false, reason: 'wrong_place' });
  });

  it('decision 79: the same plan given on the ark hex or on other footprint hexes resolves to byte-identical states', () => {
    const state = learn(atStage(exploreAll(newGame(4)), 'frame'), 'carpentry', 'tar_boiling', 'food_drying');
    const ready = patch(state, { stock: { ...state.stock, logs: 80, beams: 80, rawTar: 30 } });
    const ground = map.arkFootprint.filter((h) => h !== map.ark);
    const atSite = plan({ shem: { task: 'hew', hex: map.ark }, ham: { task: 'hew', hex: map.ark }, japheth: { task: 'join', hex: map.ark }, noah: { task: 'boil_tar', hex: map.ark } });
    const spread = plan({ shem: { task: 'hew', hex: ground[0]! }, ham: { task: 'hew', hex: ground[22]! }, japheth: { task: 'join', hex: ground[9]! }, noah: { task: 'boil_tar', hex: ground[14]! } });
    const a = resolveOk(ready, atSite);
    const b = resolveOk(ready, spread);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    // Two hewers on different footprint hexes are one team at the site, and end the season on the ark hex.
    expect(b.state.members.filter((m) => ['shem', 'ham', 'japheth', 'noah'].includes(m.id)).map((m) => m.position)).toEqual([map.ark, map.ark, map.ark, map.ark]);
    // Storing, given on the footprint, is storing at home.
    const late = learn(atStage(exploreAll(newGame(4)), 'coating'), 'food_drying');
    const fed = patch(late, { stock: { ...late.stock, larder: 120 } });
    const home = resolveOk(fed, plan({ shem: { task: 'store', hex: map.home } }));
    const onGround = resolveOk(fed, plan({ shem: { task: 'store', hex: ground[7]! } }));
    expect(JSON.stringify(onGround)).toBe(JSON.stringify(home));
    expect(home.state.stock.stores).toBeGreaterThan(0);
  });
});
