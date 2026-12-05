import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { NAMED_EVENT_REGIONS, REGION_DEFS, SETTLEMENT_PLACEMENTS } from '../../../src/sim/data/map.ts';
import { TASK_ORDER } from '../../../src/sim/data/work.ts';
import type { RegionId, ToolSet } from '../../../src/sim/ids.ts';
import { draw } from '../../../src/sim/random.ts';
import type { GameState, Order } from '../../../src/sim/types.ts';
import { toolFactor, toolWordOf } from '../../../src/sim/work.ts';
import { pathTo } from '../../../src/sim/world.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietSeed, resolveOk } from './helpers.ts';

/*
 * Section 22: tools and the smith. One test (or more) for every sentence of the section.
 */

const game = (seed = quietSeed()) => exploreAll(sim.newGame(seed));
const tools = (state: GameState, felling: number, shaping: number): GameState => patch(state, { tools: { felling, shaping } });
const larder = (state: GameState, food: number, stores = 0): GameState => patch(state, { stock: { ...state.stock, larder: food, stores } });
const setRegion = (state: GameState, id: RegionId, status: 'safe' | 'threatened' | 'unsafe', safeAfter = -1): GameState =>
  patch(state, { regions: state.regions.map((r) => (r.id === id ? { ...r, status, safeAfter } : r)) });
const cost = (state: GameState, hex: number) => pathTo(state, hex)!.cost;
const nearForest = [...map.forests].sort((a, b) => cost(game(), a) - cost(game(), b) || a - b)[0]!;
const field = map.householdFields.find((f) => map.hexes[f]!.region === 'home_valley')!;
const smithIn = (region: RegionId) => map.smiths.find((h) => map.hexes[h]!.region === region)!;
const smith = smithIn('river_bend');
const noSmith = map.settlements.find((h) => !map.smiths.includes(h))!;
const visit = (sets: readonly ToolSet[], hex = smith): Order => ({ task: 'visit_smith', hex, sets });
const fell: Order = { task: 'fell', hex: nearForest };
const hew: Order = { task: 'hew', hex: map.ark };
const join: Order = { task: 'join', hex: map.ark };
const out = (state: GameState, order: Order, member: sim.MemberId = 'shem') =>
  sim.forecast(state, plan({ [member]: order })).outputs.find((o) => o.member === member)!.amount;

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

  it('a blunt set slows fell but not farm (section 5: work × tools)', () => {
    const sharp = game();
    const blunt = tools(game(), 10, 10);
    expect(out(blunt, fell)).toBeCloseTo(out(sharp, fell) * 0.75, 9);
    expect(out(blunt, { task: 'farm', hex: field })).toBeCloseTo(out(sharp, { task: 'farm', hex: field }), 9);
    const logs = patch(sharp, { stock: { ...sharp.stock, logs: 100 } });
    expect(out(tools(logs, 100, 50), hew)).toBeCloseTo(out(logs, hew) * 0.9, 9);
    const frame = patch(learn(atStage(game(), 'frame'), 'carpentry'), { stock: { ...game().stock, beams: 100 } });
    expect(out(tools(frame, 100, 0), join)).toBeCloseTo(out(frame, join) * 0.75, 9);
  });
});

describe('section 22: wear', () => {
  it('each member-season of fell that produced something lowers the felling tools by 1', () => {
    const r = resolveOk(game(), plan({ shem: fell, ham: fell, japheth: fell }));
    expect(r.state.tools).toEqual({ felling: 97, shaping: 100 });
  });

  it('each member-season of hew or join that produced something lowers the shaping tools by 0.8', () => {
    const base = patch(learn(atStage(game(), 'frame'), 'carpentry'), { stock: { ...game().stock, logs: 100, beams: 100 } });
    const r = resolveOk(base, plan({ shem: hew, ham: join, japheth: join }));
    expect(r.state.tools.shaping).toBeCloseTo(100 - 3 * 0.8, 9);
    expect(r.state.tools.felling).toBe(100);
  });

  it('wear comes only from work that produced something', () => {
    // No logs at the site: hewing makes nothing. A felled-out hex: felling makes nothing.
    const bare = patch(game(), { timber: game().timber.map((t, i) => (i === nearForest ? 0 : t)) });
    const r = resolveOk(bare, plan({ shem: fell, ham: hew }));
    expect(r.state.tools).toEqual({ felling: 100, shaping: 100 });
    // No beams: joining makes nothing.
    const frame = learn(atStage(game(), 'frame'), 'carpentry');
    expect(resolveOk(frame, plan({ shem: join })).state.tools.shaping).toBe(100);
    // Other work never wears the tools.
    const other = resolveOk(game(), plan({ shem: { task: 'farm', hex: field }, ham: { task: 'explore', hex: map.home } }));
    expect(other.state.tools).toEqual({ felling: 100, shaping: 100 });
  });

  it('this season’s work uses the tools as they were at the season’s start', () => {
    const at60 = tools(game(), 60, 100);
    const r = resolveOk(at60, plan({ shem: fell, ham: fell }));
    expect(r.state.tools.felling).toBe(58);
    const sharpOutput = sim.forecast(at60, plan({ shem: fell, ham: fell })).outputs.filter((o) => o.task === 'fell');
    const felled = r.report.filter((e) => e.id === 'felled').map((e) => e.params.logs);
    expect(felled).toEqual(sharpOutput.map((o) => Math.round(o.amount * 10) / 10));
  });

  it('condition never falls below 0, and tools never break: a blunt set still works, slowly', () => {
    const r = resolveOk(tools(game(), 0.5, 100), plan({ shem: fell }));
    expect(r.state.tools.felling).toBe(0);
    const again = resolveOk(r.state, plan({ shem: fell }));
    expect(again.state.tools.felling).toBe(0);
    expect(again.report.find((e) => e.id === 'felled')!.params.logs).toBeGreaterThan(0);
  });

  it('repeated wear of 0.8 does not drift across a word’s limit', () => {
    let state = patch(learn(atStage(game(), 'frame'), 'carpentry'), { stock: { ...game().stock, logs: 5000, stores: 1e6 } });
    for (let k = 0; k < 50; k++) state = resolveOk(patch(state, { turn: 0 }), plan({ shem: hew })).state;
    expect(state.tools.shaping).toBe(60);
    expect(toolWordOf(state.tools.shaping)).toBe('sharp');
  });

  it('the report names a set that became worn or blunt this season, once', () => {
    const r = resolveOk(tools(game(), 60, 100), plan({ shem: fell }));
    expect(r.report).toContainEqual({ id: 'tools_worn', params: { set: 'felling', condition: 'worn' } });
    const next = resolveOk(r.state, plan({ shem: fell }));
    expect(next.report.some((e) => e.id === 'tools_worn')).toBe(false);
    const blunt = resolveOk(tools(game(), 30, 100), plan({ shem: fell }));
    expect(blunt.report).toContainEqual({ id: 'tools_worn', params: { set: 'felling', condition: 'blunt' } });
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

  it('visit_smith is an order for any member on a settlement’s hex that has a smith', () => {
    const state = tools(game(), 50, 50);
    for (const member of sim.MEMBERS) expect(sim.checkOrder(state, member, visit(['felling'])), member).toEqual({ ok: true, cost: cost(state, smith) });
    expect(sim.checkOrder(state, 'shem', visit(['felling'], noSmith))).toEqual({ ok: false, reason: 'no_smith' });
    expect(sim.checkOrder(state, 'shem', visit(['felling'], nearForest))).toEqual({ ok: false, reason: 'wrong_place' });
    expect(sim.REFUSAL_REASONS).toEqual(expect.arrayContaining(['no_smith', 'nothing_to_repair']));
  });

  it('a visit to a settlement without a smith is refused and becomes stay', () => {
    const state = larder(tools(game(), 50, 50), 40);
    const r = resolveOk(state, plan({ shem: visit(['felling'], noSmith) }));
    expect(r.report).toContainEqual({ id: 'order_refused', params: { member: 'shem', task: 'visit_smith', reason: 'no_smith' } });
    expect(r.state.tools).toEqual({ felling: 50, shaping: 50 });
    expect(r.state.members.find((m) => m.id === 'shem')!.position).toBe(map.home);
  });

  it('the hex must be explored, reachable and not in an unsafe region', () => {
    const state = tools(game(), 50, 50);
    expect(sim.checkOrder(tools(sim.newGame(quietSeed()), 50, 50), 'shem', visit(['felling']))).toEqual({ ok: false, reason: 'unexplored' });
    expect(sim.checkOrder(setRegion(state, 'river_bend', 'unsafe', 9), 'shem', visit(['felling']))).toEqual({ ok: false, reason: 'region_unsafe' });
    const far = smithIn('far_uplands');
    const cut = patch(state, { regions: state.regions.map((r) => (['home_valley', 'western_woods', 'far_uplands'].includes(r.id) ? r : { ...r, status: 'unsafe' as const, safeAfter: 9 })) });
    expect(sim.checkOrder(cut, 'shem', visit(['felling'], far))).toEqual({ ok: false, reason: 'path_blocked' });
  });

  it('a visit into an unsafe region is refused; the member stays home and nothing is paid', () => {
    const state = larder(setRegion(tools(game(), 50, 50), 'river_bend', 'unsafe', 9), 40);
    const r = resolveOk(state, plan({ shem: visit(['felling']) }));
    expect(r.report).toContainEqual({ id: 'order_refused', params: { member: 'shem', task: 'visit_smith', reason: 'region_unsafe' } });
    expect(r.state.tools.felling).toBe(50);
  });

  it('the order names one or both sets; nothing to repair is refused', () => {
    const state = larder(tools(game(), 50, 50), 40);
    const one = resolveOk(state, plan({ shem: visit(['shaping']) }));
    expect(one.state.tools).toEqual({ felling: 50, shaping: 100 });
    const both = resolveOk(state, plan({ shem: visit(['felling', 'shaping']) }));
    expect(both.state.tools).toEqual({ felling: 100, shaping: 100 });
    expect(sim.checkOrder(game(), 'shem', visit(['felling', 'shaping']))).toEqual({ ok: false, reason: 'nothing_to_repair' });
    expect(sim.checkOrder(state, 'shem', visit([]))).toEqual({ ok: false, reason: 'nothing_to_repair' });
    // A set in full condition is not repaired and not paid for when named with one that is not.
    const half = larder(tools(game(), 100, 50), 40);
    const r = resolveOk(half, plan({ shem: visit(['felling', 'shaping']) }));
    expect(r.report.filter((e) => e.id === 'tools_repaired')).toEqual([{ id: 'tools_repaired', params: { member: 'shem', set: 'shaping', food: 6 } }]);
  });

  it('uses the member’s whole season: the member ends it at the smith’s and does nothing else', () => {
    const r = resolveOk(larder(tools(game(), 50, 100), 40), plan({ noah_wife: visit(['felling']) }));
    expect(r.state.members.find((m) => m.id === 'noah_wife')!.position).toBe(smith);
    expect(r.report.filter((e) => e.params.member === 'noah_wife').map((e) => e.id)).toEqual(['tools_repaired']);
    expect(r.state.members.find((m) => m.id === 'noah_wife')!.practice).toEqual(game().members[1]!.practice);
  });
});

describe('section 22: the price and the repair', () => {
  /** Food in the larder after the season with and without the visit: the difference is what was paid. */
  const paid = (state: GameState, order: Order) =>
    resolveOk(state, plan()).state.stock.larder - resolveOk(state, plan({ shem: order })).state.stock.larder;

  it('6 food from the larder for each set, paid when the season is resolved; each paid set back to 100', () => {
    const state = larder(tools(game(), 12, 45.5), 40);
    const r = resolveOk(state, plan({ shem: visit(['felling', 'shaping']) }));
    expect(r.state.tools).toEqual({ felling: 100, shaping: 100 });
    expect(r.report).toContainEqual({ id: 'tools_repaired', params: { member: 'shem', set: 'felling', food: 6 } });
    expect(r.report).toContainEqual({ id: 'tools_repaired', params: { member: 'shem', set: 'shaping', food: 6 } });
    // The larder spoils after eating, so the 12 paid show as 12 × 0.9.
    expect(paid(state, visit(['felling', 'shaping']))).toBeCloseTo(12 * 0.9, 9);
    expect(r.state.stock.stores).toBe(0);
  });

  it('the order is possible only if the larder holds one price beyond this season’s meal when it is given (section 5)', () => {
    const at = (food: number, stores = 0) => sim.checkOrder(larder(tools(game(), 40, 40), food, stores), 'shem', visit(['felling', 'shaping']));
    expect(at(14)).toEqual({ ok: true, cost: cost(game(), smith) });
    expect(at(13.9)).toEqual({ ok: false, reason: 'price_not_spare' });
    // The ark stores do not pay: only the larder does.
    expect(at(5.9, 100)).toEqual({ ok: false, reason: 'price_not_spare' });
    expect(sim.REFUSAL_REASONS).toContain('price_not_spare');
    // Nothing to repair is checked first.
    expect(sim.checkOrder(larder(game(), 0), 'shem', visit(['felling']))).toEqual({ ok: false, reason: 'nothing_to_repair' });
  });

  it('a visit refused for its price becomes stay: nothing is repaired or paid, and the offer is not told', () => {
    const state = larder(tools(game(), 40, 40), 13, 100);
    const r = resolveOk(state, plan({ shem: visit(['felling', 'shaping']) }));
    expect(r.report).toContainEqual({ id: 'order_refused', params: { member: 'shem', task: 'visit_smith', reason: 'price_not_spare' } });
    expect(r.state.tools).toEqual({ felling: 40, shaping: 40 });
    expect(r.state.stock).toEqual(resolveOk(state, plan()).state.stock);
    expect(r.state.members.find((m) => m.id === 'shem')!.position).toBe(map.home);
    expect(r.state.smithOfferTold).toBe(false);
  });

  it('the meal comes first: with 14 food, empty ark stores and both sets ordered, one set is repaired and the household eats (the reviewer’s case)', () => {
    const state = larder(tools(game(), 40, 20), 14, 0);
    const r = sim.resolveSeason(state, plan({ shem: visit(['felling', 'shaping']) }));
    if (!r.ok) throw new Error(`failed: ${JSON.stringify(r.failure)}`);
    expect(r.state.tools).toEqual({ felling: 40, shaping: 100 });
    expect(r.report).toContainEqual({ id: 'tools_repaired', params: { member: 'shem', set: 'shaping', food: 6 } });
    expect(r.report).toContainEqual({ id: 'tools_unpaid', params: { member: 'shem', set: 'felling', price: 6 } });
    expect(r.report).toContainEqual({ id: 'food_eaten', params: { larder: 8, stores: 0 } });
    expect(r.state.stock.larder).toBe(0);
  });

  it('a visit to the smith never causes food_out by itself', () => {
    for (let food = 14; food <= 30; food += 0.5) {
      for (const stores of [0, 3]) {
        const state = larder(tools(game(), 10, 10), food, stores);
        expect(sim.resolveSeason(state, plan({ shem: visit(['felling', 'shaping']), ham: visit(['shaping', 'felling']) })).ok, `${food} + ${stores}`).toBe(true);
      }
    }
  });

  it('when the larder covers one set only, the set in the worse condition is repaired; on a tie, the felling tools', () => {
    const one = (felling: number, shaping: number, sets: readonly ToolSet[]) =>
      resolveOk(larder(tools(game(), felling, shaping), 14, 100), plan({ shem: visit(sets) })).state.tools;
    expect(one(40, 20, ['felling', 'shaping'])).toEqual({ felling: 40, shaping: 100 });
    expect(one(40, 20, ['shaping', 'felling'])).toEqual({ felling: 40, shaping: 100 });
    expect(one(20, 40, ['shaping', 'felling'])).toEqual({ felling: 100, shaping: 40 });
    // Both are worn: the number decides, not the word.
    expect(one(55, 45, ['felling', 'shaping'])).toEqual({ felling: 55, shaping: 100 });
    expect(one(40, 40, ['shaping', 'felling'])).toEqual({ felling: 100, shaping: 40 });
    // With both prices beyond the meal, both are repaired.
    expect(resolveOk(larder(tools(game(), 40, 20), 20), plan({ shem: visit(['felling', 'shaping']) })).state.tools).toEqual({ felling: 100, shaping: 100 });
  });

  it('the price is checked again when the season is resolved: this season’s harvest can pay it', () => {
    const harvest = patch(larder(tools(game(quietSeed(2)), 40, 30), 14, 50), {
      turn: 2,
      fields: game().fields.map((f) => (f.hex === field ? { ...f, sown: 20, tended: 20 } : f)),
    });
    const farm = { task: 'farm', hex: field } as const;
    expect(resolveOk(harvest, plan({ japheth: visit(['felling', 'shaping']) })).state.tools).toEqual({ felling: 40, shaping: 100 });
    const r = resolveOk(harvest, plan({ shem: farm, ham: farm, japheth: visit(['felling', 'shaping']) }));
    expect(r.state.tools).toEqual({ felling: 100, shaping: 100 });
  });

  it('the price is checked again when the season is resolved: food stored this season is no longer in the larder', () => {
    const state = larder(tools(learn(atStage(game(), 'coating'), 'food_drying'), 40, 40), 14, 0);
    const r = resolveOk(state, plan({ ham: { task: 'store', hex: map.home }, shem: visit(['felling']) }));
    expect(r.report).toContainEqual({ id: 'tools_unpaid', params: { member: 'shem', set: 'felling', price: 6 } });
    expect(r.state.tools.felling).toBe(40);
    // The member still went (the order was possible) and is at the smith's; the offer is told.
    expect(r.state.members.find((m) => m.id === 'shem')!.position).toBe(smith);
    expect(r.events).toContainEqual({ id: 'smith_offer', params: {} });
  });

  it('two members each check the price when given, and pay in turn at resolution', () => {
    const r = resolveOk(larder(tools(game(), 40, 40), 14), plan({ shem: visit(['felling']), ham: visit(['shaping']) }));
    expect(r.state.tools).toEqual({ felling: 100, shaping: 40 });
    expect(r.report).toContainEqual({ id: 'tools_unpaid', params: { member: 'ham', set: 'shaping', price: 6 } });
  });

  it('two members cannot pay twice for the same set', () => {
    const r = resolveOk(larder(tools(game(), 40, 100), 40), plan({ shem: visit(['felling']), ham: visit(['felling']) }));
    expect(r.report.filter((e) => e.id === 'tools_repaired')).toHaveLength(1);
    expect(r.state.tools.felling).toBe(100);
  });

  it('section 16: visit_smith resolves last in step 2, and the season’s tools factor is the one at its start', () => {
    expect(TASK_ORDER).toEqual(['explore', 'fell', 'gather_tar', 'haul', 'hew', 'boil_tar', 'join', 'coat', 'farm', 'store', 'warn', 'visit_smith']);
    // A repair this season does not speed up this season's felling: it is done at the worn tools' pace.
    const worn = larder(tools(game(), 45, 100), 40);
    const repaired = resolveOk(worn, plan({ shem: fell, ham: visit(['felling']) }));
    const alone = resolveOk(worn, plan({ shem: fell }));
    expect(repaired.state.tools.felling).toBe(100);
    expect(repaired.report.find((e) => e.id === 'felled')!.params.logs).toBe(alone.report.find((e) => e.id === 'felled')!.params.logs);
    expect(alone.report.find((e) => e.id === 'felled')!.params.logs).toBeCloseTo(out(game(), fell) * 0.9, 1);
    // The report lists the repair after every other piece of work.
    const ids = repaired.report.map((e) => e.id);
    expect(ids.indexOf('tools_repaired')).toBeGreaterThan(ids.indexOf('felled'));
  });

  it('a set worn and repaired in the same season ends at 100', () => {
    const r = resolveOk(larder(tools(game(), 50, 100), 40), plan({ shem: fell, ham: visit(['felling']) }));
    expect(r.state.tools.felling).toBe(100);
  });

  it('the household cannot repair its tools itself: a set rises only at the smith’s', () => {
    let c = sim.newCampaign(3);
    for (let k = 0; k < 120 && !c.current.complete; k++) {
      const before = c.current.tools;
      const r = sim.referenceSeason(c);
      if (!r.ok) throw new Error('failed');
      for (const set of sim.TOOL_SETS) {
        if (r.campaign.current.tools[set] > before[set]) {
          expect(r.report).toContainEqual(expect.objectContaining({ id: 'tools_repaired', params: expect.objectContaining({ set }) }));
          expect(r.campaign.current.tools[set]).toBe(100);
        }
      }
      c = r.campaign;
    }
  });
});

describe('section 22: a member at the smith’s', () => {
  it('counts as working near a settlement for ridicule (section 12)', () => {
    const chance = (60 / 100) * 0.3;
    let hits = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const state = larder(tools(patch(game(seed), { violence: 60, namedEvents: 4, turn: 1 }), 50, 100), 40);
      const r = sim.resolveSeason(state, plan({ shem: visit(['felling']) }));
      if (!r.ok) continue;
      const expected = draw(seed, 1, 'settlement_ridicule', 0) < chance;
      expect(r.events.some((e) => e.id === 'settlement_ridicule'), `seed ${seed}`).toBe(expected);
      if (expected) hits++;
    }
    expect(hits).toBeGreaterThan(0);
  });

  it('the safety check applies: a member at a smith’s in a region that becomes unsafe fails the season', () => {
    const state = larder(setRegion(tools(game(), 50, 100), 'river_bend', 'threatened'), 40);
    // The region is threatened: the visit is possible (the interface warns), and the season fails.
    expect(sim.checkOrder(state, 'shem', visit(['felling']))).toEqual({ ok: true, cost: cost(state, smith) });
    expect(sim.isThreatened(state, smith)).toBe(true);
    expect(sim.resolveSeason(state, plan({ shem: visit(['felling']) }))).toEqual({
      ok: false,
      failure: { id: 'member_in_danger', params: { member: 'shem', region: 'river_bend', count: 1 } },
    });
  });
});

describe('section 22: the smith’s offer (decision 46)', () => {
  const offers = (r: { events: readonly sim.GameEvent[] }) => r.events.filter((e) => e.id === 'smith_offer');

  it('is told on the household’s first visit to a smith, once, without parameters and without effect', () => {
    const state = larder(tools(game(), 50, 50), 40);
    expect(state.smithOfferTold).toBe(false);
    const first = resolveOk(state, plan({ shem: visit(['felling']), ham: visit(['shaping']) }));
    expect(offers(first)).toEqual([{ id: 'smith_offer', params: {} }]);
    expect(first.state.smithOfferTold).toBe(true);
    // No effect: the same season with the flag already set differs in nothing but the event.
    const told = resolveOk(patch(state, { smithOfferTold: true }), plan({ shem: visit(['felling']), ham: visit(['shaping']) }));
    expect(offers(told)).toEqual([]);
    expect({ ...told.state, lastEvents: [] }).toEqual({ ...first.state, lastEvents: [] });
    expect(told.report).toEqual(first.report);
    // Not on the second visit.
    const second = resolveOk(tools(first.state, 40, 100), plan({ japheth: visit(['felling']) }));
    expect(offers(second)).toEqual([]);
    expect(sim.EVENT_IDS).toContain('smith_offer');
  });

  it('is told also when the visit cannot be paid at resolution: the visit was carried out', () => {
    // Possible when given (14 food), but food stored this season leaves too little to pay.
    const state = larder(tools(learn(atStage(game(), 'coating'), 'food_drying'), 50, 50), 14, 0);
    const r = resolveOk(state, plan({ ham: { task: 'store', hex: map.home }, shem: visit(['felling']) }));
    expect(r.report.some((e) => e.id === 'tools_repaired')).toBe(false);
    expect(offers(r)).toHaveLength(1);
  });

  it('is not told on a refused visit (it becomes stay)', () => {
    const state = larder(tools(game(), 50, 50), 40);
    for (const order of [visit(['felling'], noSmith), visit([]), visit(['felling'], nearForest)]) {
      const r = resolveOk(state, plan({ shem: order }));
      expect(offers(r)).toEqual([]);
      expect(r.state.smithOfferTold).toBe(false);
    }
    const unsafe = resolveOk(setRegion(state, 'river_bend', 'unsafe', 9), plan({ shem: visit(['felling']) }));
    expect(offers(unsafe)).toEqual([]);
  });

  it('a failed season leaves no flag: after the restart the offer is told again', () => {
    const state = larder(setRegion(tools(game(), 50, 50), 'river_bend', 'threatened'), 40);
    const campaign = sim.campaignFromState(state);
    const failed = sim.endSeason(campaign, plan({ shem: visit(['felling']) }));
    expect(failed.ok).toBe(false);
    expect(failed.campaign.current.smithOfferTold).toBe(false);
    const restarted = sim.restartSeason(failed.campaign);
    expect(restarted.current.smithOfferTold).toBe(false);
    // The player changes the plan: the other smith, in a safe region.
    const safe = sim.endSeason(restarted, plan({ shem: visit(['felling'], smithIn('far_uplands')) }));
    if (!safe.ok) throw new Error('failed');
    expect(offers(safe)).toHaveLength(1);
    expect(safe.campaign.current.smithOfferTold).toBe(true);
  });
});

describe('section 22: no weapon', () => {
  it('no order, id or report entry is about a weapon or about harming anyone', () => {
    const ids = [...sim.TASKS, ...sim.REPORT_IDS, ...sim.EVENT_IDS, ...sim.REFUSAL_REASONS, ...sim.TOOL_SETS, ...sim.TOOL_CONDITIONS, ...sim.RESOURCES];
    for (const id of ids) expect(id).not.toMatch(/(^|_)(weapons?|swords?|spears?|blades?|bows?|arrows?|fight|attack|kill|combat|armou?r|arms)(_|$)/);
    // The only order at a smith's repairs the two sets of tools.
    // The only order at a smith's besides exploring and warning (decision 48: any member warns).
    expect(sim.ordersAt(tools(game(), 50, 50), 'shem', smith).map((o) => o.order.task).sort()).toEqual(['explore', 'visit_smith', 'warn']);
    expect(sim.ordersAt(tools(game(), 50, 50), 'shem', noSmith).map((o) => o.order.task).sort()).toEqual(['explore', 'warn']);
  });
});

describe('section 22: the forecast', () => {
  it('shows what an order is expected to produce with the tools as they are', () => {
    const worn = tools(game(), 45, 100);
    const f = sim.forecast(worn, plan({ shem: fell }));
    expect(f.outputs.find((o) => o.member === 'shem')!.amount).toBeCloseTo(out(game(), fell) * 0.9, 9);
    const r = resolveOk(worn, plan({ shem: fell }));
    expect(r.report.find((e) => e.id === 'felled')!.params.logs).toBeCloseTo(f.outputs.find((o) => o.member === 'shem')!.amount, 1);
  });

  it('names a set that is worn or blunt, and no sharp one', () => {
    expect(sim.forecast(game(), plan()).wornTools).toEqual([]);
    expect(sim.forecast(tools(game(), 45, 10), plan()).wornTools).toEqual([
      { set: 'felling', condition: 'worn' },
      { set: 'shaping', condition: 'blunt' },
    ]);
    expect(sim.forecast(tools(game(), 100, 59), plan()).wornTools).toEqual([{ set: 'shaping', condition: 'worn' }]);
  });

  it('shows the repair a visit is expected to make, in sets', () => {
    const f = sim.forecast(larder(tools(game(), 45, 10), 14), plan({ shem: visit(['felling', 'shaping']) }));
    expect(f.outputs.find((o) => o.member === 'shem')).toEqual({ member: 'shem', task: 'visit_smith', unit: 'sets', amount: 1 });
  });
});

describe('section 22: the reference strategy', () => {
  /** A season start in which the felling tools are worn, the larder is ample and every region is safe. */
  const worn = (state: GameState, felling = 50, food = 60) =>
    larder(tools(patch(state, { regions: state.regions.map((r) => ({ ...r, status: 'safe' as const, safeAfter: -1 })) }), felling, 100), food);
  const visits = (state: GameState, options: Partial<sim.ReferenceOptions> = {}) =>
    Object.values(sim.referenceTurn(state, options).plan.orders).filter((o): o is Extract<Order, { task: 'visit_smith' }> => o.task === 'visit_smith');

  it('sends one member to the nearest smith when a set is worn, the trip is safe and the larder can spare the price', () => {
    const state = worn(sim.fixtureState('midgame'));
    const v = visits(state);
    expect(v).toEqual([{ task: 'visit_smith', hex: smith, sets: ['felling'] }]);
    expect(sim.REFERENCE_DEFAULTS.smith).toBe('when_worn');
    // Not while every set is sharp, and never with the option `never`.
    expect(visits(worn(sim.fixtureState('midgame'), 100))).toEqual([]);
    expect(visits(state, { smith: 'never' })).toEqual([]);
  });

  it('does not send anyone into a threatened or unsafe region, and goes to the other smith instead', () => {
    const state = worn(sim.fixtureState('midgame'));
    const threatened = setRegion(state, 'river_bend', 'threatened');
    const v = visits(threatened);
    expect(v.every((o) => o.hex !== smith)).toBe(true);
    const both = setRegion(setRegion(state, 'river_bend', 'threatened'), 'far_uplands', 'unsafe', state.turn + 5);
    expect(visits(both)).toEqual([]);
  });

  it('does not go when the larder cannot spare the price', () => {
    const state = worn(sim.fixtureState('midgame'), 50, 5);
    expect(visits(state)).toEqual([]);
  });

  it('a campaign with the defaults has its tools repaired; with `never` the tools go blunt', () => {
    const play = (options: Partial<sim.ReferenceOptions>) => {
      let c = sim.newCampaign(2);
      let repaired = 0;
      while (!c.current.complete && c.current.turn < 400) {
        const r = sim.referenceSeason(c, options);
        if (!r.ok) throw new Error('failed');
        repaired += r.report.filter((e) => e.id === 'tools_repaired').length;
        c = r.campaign;
      }
      return { repaired, tools: sim.playerView(c).tools };
    };
    expect(play({}).repaired).toBeGreaterThan(0);
    const never = play({ smith: 'never' });
    expect(never.repaired).toBe(0);
    expect(Object.values(never.tools)).toContain('blunt');
  });
});
