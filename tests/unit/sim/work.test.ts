import { describe, expect, it } from 'vitest';
import { MEMBERS, PRACTICE_GROUPS } from '../../../src/sim/ids.ts';
import type { MemberId, PracticeGroup } from '../../../src/sim/ids.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { forecast } from '../../../src/sim/queries.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { practiceLevel, practiceMultiplier, teamFactor, travelFactor } from '../../../src/sim/work.ts';
import { pathTo } from '../../../src/sim/world.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietGame, resolveOk } from './helpers.ts';

const base = () => exploreAll(quietGame());
const cost = (state: GameState, hex: number) => pathTo(state, hex)!.cost;
const nearForest = [...map.forests].sort((a, b) => cost(base(), a) - cost(base(), b) || b - a)[0]!;
const tarpit = map.tarpits[0]!;
const params = (result: { report: readonly { id: string; params: Record<string, unknown> }[] }, id: string, member: MemberId) =>
  result.report.find((r) => r.id === id && r.params.member === member)!.params;

/** Plan factor with worship and rest: 1 − 0.04 − 0.06. */
const PLAN = 0.9;

function withPractice(state: GameState, member: MemberId, group: PracticeGroup, points: number): GameState {
  return patch(state, {
    members: state.members.map((m) => (m.id === member ? { ...m, practice: { ...m.practice, [group]: points } } : m)),
  });
}

describe('section 3: the household', () => {
  it('has eight adult members with these ids, all at home at the start', () => {
    const state = newGame(1);
    expect(state.members.map((m) => m.id)).toEqual([...MEMBERS]);
    for (const m of state.members) {
      expect(m.position).toBe(map.home);
      expect(Object.keys(m.practice)).toEqual([...PRACTICE_GROUPS]);
    }
  });

  it('gives practice levels at 4, 12 and 28 points with multipliers 1.15, 1.30, 1.45', () => {
    expect([0, 3, 4, 11, 12, 27, 28, 100].map(practiceLevel)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect([0, 4, 12, 28].map(practiceMultiplier)).toEqual([1, 1.15, 1.3, 1.45]);
  });

  it('adds one practice point per season worked in a group (tar covers gathering, boiling and coating)', () => {
    const state = patch(learn(base(), 'tar_boiling'), { stock: { ...base().stock, rawTar: 50 } });
    const result = resolveOk(
      state,
      plan({
        shem: { task: 'fell', hex: nearForest },
        ham: { task: 'gather_tar', hex: tarpit },
        japheth: { task: 'boil_tar', hex: map.ark },
        noah: { task: 'explore', hex: map.ark },
      }),
    );
    const practice = (id: MemberId) => result.state.members.find((m) => m.id === id)!.practice;
    expect(practice('shem').fell).toBe(1);
    expect(practice('ham').tar).toBe(1);
    expect(practice('japheth').tar).toBe(1);
    expect(Object.values(practice('noah')).every((p) => p === 0)).toBe(true);
    expect(Object.values(practice('ham_wife')).every((p) => p === 0)).toBe(true);
  });

  it('applies the practice multiplier to work', () => {
    const state = withPractice(base(), 'shem', 'fell', 12);
    const result = resolveOk(state, plan({ shem: { task: 'fell', hex: nearForest } }));
    const d = cost(state, nearForest);
    expect(params(result, 'felled', 'shem').logs).toBeCloseTo(Math.round(10 * 1.3 * PLAN * (1 - 0.02 * d) * 10) / 10, 5);
  });
});

describe('section 4: the cost of the season plan in work', () => {
  const work = (state: GameState, p: ReturnType<typeof plan>, member: MemberId = 'shem') =>
    forecast(state, p).outputs.find((o) => o.member === member)!.amount;
  const order = { task: 'hew', hex: map.ark } as const;
  const state = patch(base(), { stock: { ...base().stock, logs: 1000 } });

  it('costs 4% for worship and 6% for rest', () => {
    expect(work(state, plan({ shem: order }, { worship: 'none', rest: false }))).toBeCloseTo(10, 9);
    expect(work(state, plan({ shem: order }, { worship: 'prayer', rest: false }))).toBeCloseTo(9.6, 9);
    expect(work(state, plan({ shem: order }, { worship: 'none', rest: true }))).toBeCloseTo(9.4, 9);
    expect(work(state, plan({ shem: order }))).toBeCloseTo(9, 9);
  });

  it('costs 5% for comfort, only in the two seasons after a death', () => {
    const later = patch(state, { turn: 10 });
    expect(work(patch(later, { lamechDeathTurn: 9 }), plan({ shem: order }, { comfort: true }))).toBeCloseTo(8.5, 9);
    expect(work(patch(later, { lamechDeathTurn: 8 }), plan({ shem: order }, { comfort: true }))).toBeCloseTo(8.5, 9);
    expect(work(patch(later, { lamechDeathTurn: 7 }), plan({ shem: order }, { comfort: true }))).toBeCloseTo(9, 9);
    expect(work(state, plan({ shem: order }, { comfort: true }))).toBeCloseTo(9, 9);
  });

  it('costs 20% for talk, for the four members of the two couples, and only while a disagreement is open', () => {
    const open = patch(state, { disagreement: { a: 'shem', b: 'ham', variant: 0 } });
    const p = plan({ shem: order, ham: order, shem_wife: order, ham_wife: order, japheth: order, noah_wife: order }, { talk: true });
    const team = teamFactor(6);
    for (const m of ['shem', 'ham', 'shem_wife', 'ham_wife'] as const) expect(work(open, p, m)).toBeCloseTo(10 * team * 0.7, 9);
    expect(work(open, p, 'japheth')).toBeCloseTo(10 * team * 0.9, 9);
    expect(work(open, p, 'noah_wife')).toBeCloseTo(10 * team * 0.9, 9);
    expect(work(state, p, 'shem')).toBeCloseTo(10 * team * 0.9, 9);
  });
});

describe('section 5: work and the tasks', () => {
  it('fell: work logs, limited by the hex, added to the pile there', () => {
    const state = base();
    const d = cost(state, nearForest);
    const result = resolveOk(state, plan({ shem: { task: 'fell', hex: nearForest } }));
    const logs = 10 * PLAN * (1 - 0.02 * d);
    expect(result.state.piles).toEqual([{ hex: nearForest, logs: expect.closeTo(logs, 9), rawTar: 0 }]);
    const full = map.hexes[nearForest]!.fullTimber;
    // Section 10 (decision 54): the hex still holds more than half, so it does not grow back.
    expect(result.state.timber[nearForest]).toBeCloseTo(full - logs, 9);
    const thin = patch(state, { timber: state.timber.map((t, i) => (i === nearForest ? 3 : t)) });
    const limited = resolveOk(thin, plan({ shem: { task: 'fell', hex: nearForest } }));
    expect(limited.state.piles[0]!.logs).toBeCloseTo(3, 9);
  });

  it('team: 1 + 0.1 × (n − 1) for members with the same task on the same hex, at most 1.3', () => {
    expect([1, 2, 3, 4, 5, 8].map(teamFactor)).toEqual([1, 1.1, 1.2, 1.3, 1.3, 1.3]);
    const state = base();
    const d = cost(state, nearForest);
    const result = resolveOk(state, plan({ shem: { task: 'fell', hex: nearForest }, ham: { task: 'fell', hex: nearForest } }));
    expect(params(result, 'felled', 'shem').logs).toBeCloseTo(Math.round(10 * 1.1 * PLAN * (1 - 0.02 * d) * 10) / 10, 9);
  });

  it('travel: 1 − 0.02 × d, at least 0.5', () => {
    expect(travelFactor(0)).toBe(1);
    expect(travelFactor(10)).toBeCloseTo(0.8, 12);
    expect(travelFactor(25)).toBe(0.5);
    expect(travelFactor(40)).toBe(0.5);
  });

  it('unity: the work factor of section 12 applies', () => {
    for (const [unity, factor] of [[100, 1], [95, 1], [94, 0.96], [80, 0.96], [79, 0.9], [65, 0.9], [64, 0.82], [50, 0.82], [49, 0.7], [25, 0.7], [24, 0.55], [1, 0.55]] as const) {
      const state = patch(base(), { unity, stock: { ...base().stock, logs: 100 } });
      const out = forecast(state, plan({ shem: { task: 'hew', hex: map.ark } })).outputs.find((o) => o.member === 'shem')!;
      expect(out.amount, `unity ${unity}`).toBeCloseTo(10 * factor * PLAN, 9);
    }
  });

  it('haul: 30 × … ÷ (1 + 0.25 × d) from the pile to the site, without travel; with log_sledges × 1.4', () => {
    const state = patch(base(), { piles: [{ hex: nearForest, logs: 100, rawTar: 0 }] });
    const d = cost(state, nearForest);
    const result = resolveOk(state, plan({ shem: { task: 'haul', hex: nearForest, cargo: 'logs' } }));
    const amount = (30 * PLAN) / (1 + 0.25 * d);
    expect(result.state.stock.logs).toBeCloseTo(amount, 9);
    expect(result.state.piles[0]!.logs).toBeCloseTo(100 - amount, 9);
    const sledges = resolveOk(learn(state, 'felling_craft', 'log_sledges'), plan({ shem: { task: 'haul', hex: nearForest, cargo: 'logs' } }));
    expect(sledges.state.stock.logs).toBeCloseTo(amount * 1.4, 9);
    const tar = patch(base(), { piles: [{ hex: tarpit, logs: 0, rawTar: 2 }] });
    expect(resolveOk(tar, plan({ shem: { task: 'haul', hex: tarpit, cargo: 'raw_tar' } })).state.stock.rawTar).toBeCloseTo(2, 9);
  });

  it('hew: turns work logs at the site into the same number of beams', () => {
    const state = patch(base(), { stock: { ...base().stock, logs: 100 } });
    const result = resolveOk(state, plan({ shem: { task: 'hew', hex: map.ark } }));
    expect(result.state.stock.beams).toBeCloseTo(9, 9);
    expect(result.state.stock.logs).toBeCloseTo(91, 9);
    const few = patch(base(), { stock: { ...base().stock, logs: 4 } });
    expect(resolveOk(few, plan({ shem: { task: 'hew', hex: map.ark } })).state.stock.beams).toBeCloseTo(4, 9);
  });

  it('join: builds 0.8 × work beams into the current timber stage; joinery × 1.2 and scaffolding × 1.15 on top', () => {
    const stocked = (s: GameState) => patch(s, { stock: { ...s.stock, beams: 100 } });
    const frame = stocked(learn(atStage(base(), 'frame'), 'carpentry'));
    expect(resolveOk(frame, plan({ shem: { task: 'join', hex: map.ark } })).state.built.frame).toBeCloseTo(0.8 * 9, 9);
    const joinery = learn(frame, 'joinery');
    expect(resolveOk(joinery, plan({ shem: { task: 'join', hex: map.ark } })).state.built.frame).toBeCloseTo(0.8 * 9 * 1.2, 9);
    const scaffolding = learn(joinery, 'scaffolding');
    const result = resolveOk(scaffolding, plan({ shem: { task: 'join', hex: map.ark } }));
    expect(result.state.built.frame).toBeCloseTo(0.8 * 9 * 1.2 * 1.15, 9);
    expect(result.state.stock.beams).toBeCloseTo(100 - 0.8 * 9 * 1.2 * 1.15, 9);
    const nearlyDone = patch(frame, { built: { ...frame.built, frame: 598 } });
    const capped = resolveOk(nearlyDone, plan({ shem: { task: 'join', hex: map.ark } }));
    expect(capped.state.built.frame).toBe(600);
    expect(capped.state.stock.beams).toBeCloseTo(98, 9);
  });

  it('gather_tar: 0.6 × work raw tar on the pile; boil_tar: 0.8 × work raw tar into pitch; coat: 0.6 × work pitch, × 1.25', () => {
    const state = base();
    const d = cost(state, tarpit);
    const gathered = resolveOk(state, plan({ shem: { task: 'gather_tar', hex: tarpit } }));
    expect(gathered.state.piles).toEqual([{ hex: tarpit, logs: 0, rawTar: expect.closeTo(0.6 * 10 * PLAN * (1 - 0.02 * d), 9) }]);
    const boil = learn(patch(state, { stock: { ...state.stock, rawTar: 50 } }), 'tar_boiling');
    const boiled = resolveOk(boil, plan({ shem: { task: 'boil_tar', hex: map.ark } }));
    expect(boiled.state.stock.pitch).toBeCloseTo(0.8 * 9, 9);
    expect(boiled.state.stock.rawTar).toBeCloseTo(50 - 0.8 * 9, 9);
    const coat = learn(patch(atStage(state, 'coating'), { stock: { ...state.stock, pitch: 50 } }), 'tar_boiling', 'hull_coating');
    const coated = resolveOk(coat, plan({ shem: { task: 'coat', hex: map.ark } }));
    expect(coated.state.built.coating).toBeCloseTo(0.6 * 9 * 1.25, 9);
    expect(coated.state.stock.pitch).toBeCloseTo(50 - 0.6 * 9 * 1.25, 9);
  });

  it('store: turns 1.5 × work food from the larder into ark stores', () => {
    // Section 9 (decision 51): storing needs the compartments built.
    const state = learn(atStage(base(), 'coating'), 'field_care', 'food_drying');
    const result = resolveOk(state, plan({ shem: { task: 'store', hex: map.home } }));
    const stored = 1.5 * 10 * PLAN * (1 - 0.02 * 1);
    expect(params(result, 'stored', 'shem').food).toBeCloseTo(Math.round(stored * 10) / 10, 9);
  });

  it('explore: explores all hexes within 4 steps of the target', () => {
    const state = quietGame();
    const target = map.hexes.find((h) => state.explored[h.index] === 0 && h.terrain !== 'water' && h.terrain !== 'hill' && state.explored.some((_, i) => i !== h.index && state.explored[i] === 1 && Math.abs(map.hexes[i]!.col - h.col) + Math.abs(map.hexes[i]!.row - h.row) === 1))!;
    const result = resolveOk(state, plan({ shem: { task: 'explore', hex: target.index } }));
    for (const h of map.hexes) {
      const dq = h.q - target.q;
      const dr = h.r - target.r;
      if ((Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2 <= 4) expect(result.state.explored[h.index]).toBe(1);
    }
    expect(result.state.members.find((m) => m.id === 'shem')!.position).toBe(target.index);
  });

  it('chains work in one season: felled logs are hauled, hewn and joined the same season (section 16 step 2)', () => {
    const state = learn(atStage(base(), 'frame'), 'carpentry');
    const result = resolveOk(
      state,
      plan({
        shem: { task: 'fell', hex: nearForest },
        ham: { task: 'haul', hex: nearForest, cargo: 'logs' },
        japheth: { task: 'hew', hex: map.ark },
        noah: { task: 'join', hex: map.ark },
      }),
    );
    expect(result.state.built.frame).toBeGreaterThan(0);
    const order = result.report.map((r) => r.id).filter((id) => ['felled', 'hauled', 'hewn', 'joined'].includes(id));
    expect(order).toEqual(['felled', 'hauled', 'hewn', 'joined']);
  });
});
