import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import type { MemberId } from '../../../src/sim/ids.ts';
import { draw } from '../../../src/sim/random.ts';
import type { GameState, Order, SeasonPlan } from '../../../src/sim/types.ts';
import { exploreAll, map, patch, plan, resolveOk } from './helpers.ts';

/*
 * Decision 64 (rules sections 13 and 20): the plan shows a note when more than one member warns
 * and the household is not prepared for ridicule. The forecast says it as `severalWarnUnprepared`.
 */

const warnAt = (hex: number): Order => ({ task: 'warn', hex });
const [s0, s1] = [map.settlements[0]!, map.settlements[1]!];
const warnPlan = (members: readonly MemberId[], settings: Partial<SeasonPlan> = {}) =>
  plan(Object.fromEntries(members.map((m, i) => [m, warnAt(i % 2 === 0 ? s0 : s1)])), settings);
const prepareRidicule: Partial<SeasonPlan> = { worship: 'prepare', prepareTopic: 'ridicule' };

const base = (seed = 1): GameState => patch(exploreAll(sim.newGame(seed)), { turn: 1, unity: 60 });
const preparedUntil = (s: GameState, ridicule: number): GameState => patch(s, { preparedUntil: { ridicule, violence: -1 } });
const note = (s: GameState, p: SeasonPlan): boolean => sim.forecast(s, p).severalWarnUnprepared;

describe('decision 64: the forecast notes several warners without preparation for ridicule', () => {
  it('the warn orders used are possible', () => {
    const state = base();
    for (const hex of [s0, s1]) expect(sim.checkOrder(state, 'noah', warnAt(hex)).ok).toBe(true);
  });

  it('one warner: false, prepared or not', () => {
    const state = base();
    expect(note(state, warnPlan(['noah']))).toBe(false);
    expect(note(preparedUntil(state, state.turn), warnPlan(['noah']))).toBe(false);
  });

  it('no warner: false', () => {
    expect(note(base(), plan())).toBe(false);
  });

  it('two or more warners, not prepared: true', () => {
    const state = base();
    expect(note(state, warnPlan(['noah', 'shem']))).toBe(true);
    expect(note(state, warnPlan(['ham_wife', 'japheth']))).toBe(true);
    expect(note(state, warnPlan([...sim.MEMBERS]))).toBe(true);
  });

  it('two warners, prepared for ridicule: false; prepared only for violence: true', () => {
    const state = base();
    const p = warnPlan(['noah', 'shem']);
    expect(note(preparedUntil(state, state.turn + 3), p)).toBe(false);
    expect(note(patch(state, { preparedUntil: { ridicule: -1, violence: state.turn + 3 } }), p)).toBe(true);
  });

  it('follows the season boundary of resolution: prepared through the turn `preparedUntil` names, not after', () => {
    const state = patch(base(), { turn: 9 });
    const p = warnPlan(['noah', 'shem']);
    expect(note(preparedUntil(state, 9), p)).toBe(false);
    expect(note(preparedUntil(state, 8), p)).toBe(true);
  });

  it('two warners with a prepare evening on ridicule planned this season: true, because it prepares for the seasons after it', () => {
    const state = base();
    const p = warnPlan(['noah', 'shem'], prepareRidicule);
    expect(note(state, p)).toBe(true);
    // The next season, the evening has taken effect.
    const next = resolveOk(state, p).state;
    expect(sim.playerView(next).prepared.ridicule).toBe(true);
    expect(note(next, warnPlan(['noah', 'shem']))).toBe(false);
  });

  it('agrees with resolution: a prepare evening this season does not halve this season’s ridicule', () => {
    const ridiculed = (seed: number, m: MemberId) => draw(seed, 1, 'warn_kind', sim.MEMBERS.indexOf(m)) < 0.5;
    let seed = 1;
    while (draw(seed, 1, 'disagreement', 0) < 0.06 || !ridiculed(seed, 'noah') || !ridiculed(seed, 'shem')) seed++;
    const state = base(seed);
    const quiet = resolveOk(state, plan({}, prepareRidicule)).state.unity;
    const warned = resolveOk(state, warnPlan(['noah', 'shem'], prepareRidicule)).state.unity;
    expect(quiet - warned).toBe(3);
    expect(note(state, warnPlan(['noah', 'shem'], prepareRidicule))).toBe(true);
    // Prepared at the season's start, the same drop is halved, and the forecast says false.
    const prepared = preparedUntil(state, state.turn);
    expect(resolveOk(prepared, plan()).state.unity - resolveOk(prepared, warnPlan(['noah', 'shem'])).state.unity).toBe(1);
    expect(note(prepared, warnPlan(['noah', 'shem']))).toBe(false);
  });

  it('the view’s prepared word and the forecast agree through the four seasons after a prepare evening, and end together', () => {
    let state = resolveOk(base(), plan({}, prepareRidicule)).state;
    const seen: boolean[] = [];
    for (let k = 0; k < 5; k++) {
      const prepared = sim.playerView(state).prepared.ridicule;
      seen.push(prepared);
      expect(note(state, warnPlan(['noah', 'shem']))).toBe(!prepared);
      // Food is topped up: it is not what is tested.
      const fed = patch(state, { stock: { ...state.stock, larder: 60 } });
      state = resolveOk(fed, plan({}, { worship: k % 2 === 0 ? 'retell' : 'account' })).state;
    }
    expect(seen).toEqual([true, true, true, true, false]);
  });

  it('a refused warn order does not count', () => {
    const state = base();
    const forest = map.forests[0]!;
    expect(sim.checkOrder(state, 'shem', warnAt(forest)).ok).toBe(false);
    const p = plan({ noah: warnAt(s0), shem: warnAt(forest) });
    const f = sim.forecast(state, p);
    expect(f.refused.map((r) => r.member)).toEqual(['shem']);
    expect(f.severalWarnUnprepared).toBe(false);
    // An unexplored settlement is refused too.
    const fog = patch(state, { explored: state.explored.map((v, h) => (h === s1 ? 0 : v)) });
    expect(sim.checkOrder(fog, 'shem', warnAt(s1)).ok).toBe(false);
    expect(note(fog, plan({ noah: warnAt(s0), shem: warnAt(s1) }))).toBe(false);
    expect(note(fog, plan({ noah: warnAt(s0), shem: warnAt(s1), ham: warnAt(s0) }))).toBe(true);
  });

  it('does not depend on the order in which the plan lists the warners', () => {
    const state = base();
    const p = warnPlan(['japheth_wife', 'noah']);
    const reversed = { ...p, orders: Object.fromEntries(Object.entries(p.orders).reverse()) };
    expect(note(state, reversed)).toBe(note(state, p));
  });
});

describe('decision 64: the forecast shows nothing hidden', () => {
  const hidden = ['seed', 'safeAfter', 'preparedUntil', 'lastWarnTurn', 'namedEvents', 'lamechDeathTurn', 'named', 'violence', 'unity'];

  function keys(value: unknown, out = new Set<string>()): Set<string> {
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        out.add(k);
        keys(v, out);
      }
    }
    return out;
  }

  it('holds no hidden value and is a boolean', () => {
    const state = sim.fixtureState('midgame');
    const f = sim.forecast(state, sim.referenceTurn(state).plan);
    for (const k of hidden) expect(keys(f).has(k), k).toBe(false);
    expect(typeof f.severalWarnUnprepared).toBe('boolean');
    expect(JSON.parse(JSON.stringify(f))).toEqual(f);
  });

  it('the view and the forecast do not change when only hidden values change', () => {
    const state = exploreAll(sim.fixtureState('midgame'));
    const open = map.settlements.filter((h) => sim.checkOrder(state, 'noah', warnAt(h)).ok);
    expect(open.length).toBeGreaterThan(0);
    const p = plan({ noah: warnAt(open[0]!), shem: warnAt(open[open.length - 1]!) });
    for (const until of [-1, state.turn, state.turn + 2]) {
      const before = preparedUntil(state, until);
      const other = patch(before, {
        seed: before.seed + 1,
        lastWarnTurn: before.lastWarnTurn - 3,
        regions: before.regions.map((r) => (r.status === 'unsafe' ? { ...r, safeAfter: r.safeAfter + 3 } : r)),
        // Prepared stays prepared (only how long changes); unprepared stays unprepared.
        preparedUntil: { ridicule: until >= state.turn ? until + 1 : -5, violence: -1 },
      });
      expect(sim.playerView(other)).toEqual(sim.playerView(before));
      expect(sim.forecast(other, p)).toEqual(sim.forecast(before, p));
      expect(sim.forecast(before, p).severalWarnUnprepared).toBe(!sim.playerView(before).prepared.ridicule);
    }
  });
});
