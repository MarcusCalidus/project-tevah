import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { REFERENCE_WARN_TAKE_FROM } from '../../../src/sim/data/strategy.ts';
import type { MemberId, ToolSet } from '../../../src/sim/ids.ts';
import { storeAllowed } from '../../../src/sim/orders.ts';
import { draw, drawInt } from '../../../src/sim/random.ts';
import type { GameState, Order, SeasonPlan } from '../../../src/sim/types.ts';
import { STATE_KEYS } from '../../../src/sim/validate.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietSeed, resolveOk } from './helpers.ts';

/*
 * Round 3 of the simulation core: decisions 48 (any member warns) and 51 (food goes into the ark
 * once the compartments are built), the smith as section 22 now reads, and the review's leftovers.
 */

const game = (seed = quietSeed()) => exploreAll(sim.newGame(seed));
const warnAt = (hex: number): Order => ({ task: 'warn', hex });
const [s0, s1] = [map.settlements[0]!, map.settlements[1]!];
const index = (m: MemberId) => sim.MEMBERS.indexOf(m);
const allSafe = (state: GameState) => patch(state, { regions: state.regions.map((r) => ({ ...r, status: 'safe' as const, safeAfter: -1 })) });
// A save as plain JSON, to be edited by hand.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

describe('section 13 (decision 48): any member can warn', () => {
  it('each visit has its own response, drawn with the member’s fixed position in MEMBERS as index', () => {
    let checked = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const state = patch(game(seed), { turn: 1 });
      const r = sim.resolveSeason(state, plan({ japheth_wife: warnAt(s1), shem: warnAt(s0) }));
      if (!r.ok) continue;
      const responses = r.events.filter((e) => e.id === 'warn_response');
      // One event per visit, in the order of MEMBERS (shem before japheth_wife).
      expect(responses.map((e) => e.params.member)).toEqual(['shem', 'japheth_wife']);
      for (const e of responses) {
        const m = e.params.member as MemberId;
        const kind = draw(seed, 1, 'warn_kind', index(m)) < 0.5 ? 'ridicule' : 'indifference';
        expect(e.params).toEqual({ kind, variant: drawInt(seed, 1, 'warn_variant', index(m), 0, 2), hex: m === 'shem' ? s0 : s1, member: m });
      }
      expect(r.report.filter((e) => e.id === 'warned')).toEqual([
        { id: 'warned', params: { member: 'shem', hex: s0 } },
        { id: 'warned', params: { member: 'japheth_wife', hex: s1 } },
      ]);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('a response depends neither on how many members warn nor on the order the plan lists them', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const state = patch(game(seed), { turn: 5 });
      const responseOf = (p: SeasonPlan, m: MemberId) => {
        const r = sim.resolveSeason(state, p);
        return r.ok ? r.events.find((e) => e.id === 'warn_response' && e.params.member === m) : null;
      };
      const alone = responseOf(plan({ ham: warnAt(s0) }), 'ham');
      if (!alone) continue;
      expect(responseOf(plan({ noah: warnAt(s0), ham: warnAt(s0), shem_wife: warnAt(s1) }), 'ham')).toEqual(alone);
      const forward = sim.resolveSeason(state, plan({ noah: warnAt(s0), ham: warnAt(s1) }));
      const backward = sim.resolveSeason(state, plan({ ham: warnAt(s1), noah: warnAt(s0) }));
      expect(backward).toEqual(forward);
    }
  });

  it('more than one member may warn at the same settlement; ridicule lowers unity once, by 3, by 1 when prepared (decision 60)', () => {
    let seed = 1;
    const ridicule = (s: number, m: MemberId) => draw(s, 1, 'warn_kind', index(m)) < 0.5;
    while (!(ridicule(seed, 'noah') && ridicule(seed, 'shem') && !ridicule(seed, 'ham')) || draw(seed, 1, 'disagreement', 0) < 0.06) seed++;
    const state = patch(game(seed), { turn: 1, unity: 60 });
    const prepared = patch(state, { preparedUntil: { ridicule: 1, violence: -1 } });
    const unity = (s: GameState, p: SeasonPlan = plan()) => resolveOk(s, p).state.unity;
    const three = plan({ noah: warnAt(s0), shem: warnAt(s0), ham: warnAt(s0) });
    const kinds = resolveOk(state, three).events.filter((e) => e.id === 'warn_response').map((e) => e.params.kind);
    expect(kinds).toEqual(['ridicule', 'ridicule', 'indifference']);
    expect(unity(state) - unity(state, three)).toBe(3);
    expect(unity(prepared) - unity(prepared, three)).toBe(1);
  });

  it('the game keeps no count: it remembers only the season of the last visit by anyone', () => {
    const state = patch(game(quietSeed(3)), { turn: 3 });
    const r = resolveOk(state, plan({ shem_wife: warnAt(s0) }));
    expect(r.state.lastWarnTurn).toBe(3);
    expect(Object.keys(r.state).sort()).toEqual([...STATE_KEYS].sort());
    const two = resolveOk(state, plan({ shem_wife: warnAt(s0), ham_wife: warnAt(s1) }));
    expect(two.state.lastWarnTurn).toBe(3);
    // The reminder at a year's start looks at that season, whoever warned.
    let s = r.state;
    for (let turn = 4; turn <= 7; turn++) {
      const next = resolveOk(patch(s, { disagreement: null }), plan());
      expect(next.events.some((e) => e.id === 'warn_reminder'), `turn ${turn}`).toBe(turn === 7);
      if (turn === 7) expect(next.events).toContainEqual({ id: 'warn_reminder', params: { ever_warned: true } });
      s = next.state;
    }
  });

  it('a member who warns does not also count as working near a settlement (section 12)', () => {
    let warnedOnly = 0;
    let withExplorer = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const state = patch(game(seed), { violence: 60, namedEvents: 4, turn: 1 });
      const chance = (60 / 100) * 0.3;
      const expected = draw(seed, 1, 'settlement_ridicule', 0) < chance;
      const a = sim.resolveSeason(state, plan({ ham: warnAt(s0), japheth_wife: warnAt(s1) }));
      if (a.ok) {
        expect(a.events.some((e) => e.id === 'settlement_ridicule'), `seed ${seed}`).toBe(false);
        if (expected) warnedOnly++;
      }
      const b = sim.resolveSeason(state, plan({ ham: warnAt(s0), shem: { task: 'explore', hex: s0 } }));
      if (b.ok) {
        expect(b.events.some((e) => e.id === 'settlement_ridicule'), `seed ${seed}`).toBe(expected);
        if (expected) withExplorer++;
      }
    }
    expect(warnedOnly).toBeGreaterThan(0);
    expect(withExplorer).toBeGreaterThan(0);
  });

  it('the same seed and the same plans with several warners give the same states; a state survives a JSON round trip', () => {
    const playWith = () => {
      let c = sim.newCampaign(11);
      const states: GameState[] = [];
      for (let k = 0; k < 12; k++) {
        const r = sim.referenceSeason(c, { warner: 'least_useful', warn: 'every_season' });
        if (!r.ok) throw new Error('failed');
        c = r.campaign;
        states.push(c.current);
      }
      return states;
    };
    const a = playWith();
    expect(playWith()).toEqual(a);
    for (const s of a) expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    expect(a.some((s) => s.lastEvents.some((e) => e.id === 'warn_response' && e.params.member !== 'noah'))).toBe(true);
  });
});

describe('the reference strategy: who warns', () => {
  const state = allSafe(sim.fixtureState('midgame'));
  const due = patch(state, { lastWarnTurn: state.turn - 1, turn: state.turn - (state.turn % 4) + 1 });
  const ordersOf = (o: Partial<sim.ReferenceOptions>) => sim.referenceTurn(due, o).plan.orders;

  it('Noah by default, as before', () => {
    expect(sim.REFERENCE_DEFAULTS.warner).toBe('noah');
    const orders = ordersOf({ warn: 'every_season' });
    expect(Object.entries(orders).filter(([, o]) => o.task === 'warn').map(([m]) => m)).toEqual(['noah']);
  });

  it('or the member with the least useful work: one who would stay, else one from the largest team on timber or tar', () => {
    const without = ordersOf({ warn: 'never', warner: 'least_useful' });
    const with_ = ordersOf({ warn: 'every_season', warner: 'least_useful' });
    const warners = (Object.entries(with_) as [MemberId, Order][]).filter(([, o]) => o.task === 'warn').map(([m]) => m);
    expect(warners).toHaveLength(1);
    const warner = warners[0]!;
    const before = without[warner]?.task ?? 'stay';
    expect(['stay', ...REFERENCE_WARN_TAKE_FROM]).toContain(before);
    // Everybody else keeps the order of the plan without a warning.
    for (const m of sim.MEMBERS) if (m !== warner) expect(with_[m], m).toEqual(without[m]);
    // A member who would stay is chosen first.
    const idle = (sim.MEMBERS as readonly MemberId[]).filter((m) => (without[m]?.task ?? 'stay') === 'stay');
    if (idle.length > 0) expect(idle).toContain(warner);
  });

  it('a campaign with the warner option completes and warns about once a year, not only with Noah', () => {
    let c = sim.newCampaign(2);
    let warnings = 0;
    let byOthers = 0;
    while (!c.current.complete && c.current.turn < 400) {
      const r = sim.referenceSeason(c, { warner: 'least_useful' });
      if (!r.ok) throw new Error(`failed at turn ${c.current.turn}`);
      for (const e of r.events) {
        if (e.id !== 'warn_response') continue;
        warnings++;
        if (e.params.member !== 'noah') byOthers++;
      }
      c = r.campaign;
    }
    expect(c.current.complete).toBe(true);
    const years = c.current.turn / 4;
    expect(warnings).toBeGreaterThanOrEqual(years * 0.8);
    expect(warnings).toBeLessThanOrEqual(years * 1.2);
    expect(byOthers).toBeGreaterThan(0);
  });
});

describe('section 9 (decision 51): food is stored in the ark only once the compartments are built', () => {
  const store: Order = { task: 'store', hex: map.home };

  it('store needs the compartments stage finished and its design check passed; a refusal reason of its own', () => {
    const base = learn(game(), 'food_drying');
    for (const stage of ['frame', 'door', 'deck_2', 'compartments'] as const) {
      expect(sim.checkOrder(atStage(base, stage), 'shem', store), stage).toEqual({ ok: false, reason: 'compartments_not_built' });
    }
    const at = atStage(base, 'compartments');
    const finishedNotPassed = patch(at, { built: { ...at.built, compartments: sim.stageAmount(at.design, 'compartments')! } });
    expect(storeAllowed(finishedNotPassed)).toBe(false);
    expect(sim.checkOrder(finishedNotPassed, 'shem', store)).toEqual({ ok: false, reason: 'compartments_not_built' });
    for (const stage of ['coating', 'window'] as const) expect(sim.checkOrder(atStage(base, stage), 'shem', store).ok, stage).toBe(true);
    // The skill is checked first.
    expect(sim.checkOrder(atStage(game(), 'frame'), 'shem', store)).toEqual({ ok: false, reason: 'skill_missing' });
    expect(sim.REFUSAL_REASONS).toContain('compartments_not_built');
  });

  it('a store order before then becomes stay and moves nothing', () => {
    const state = patch(learn(atStage(game(), 'deck_1'), 'food_drying'), { stock: { ...game().stock, larder: 40, stores: 0 } });
    const r = resolveOk(state, plan({ shem: store }));
    expect(r.report).toContainEqual({ id: 'order_refused', params: { member: 'shem', task: 'store', reason: 'compartments_not_built' } });
    expect(r.state.stock).toEqual(resolveOk(state, plan()).state.stock);
  });

  it('the household may still eat from the ark stores when the larder is empty, whatever the stage', () => {
    const state = patch(atStage(game(), 'frame'), { stock: { ...game().stock, larder: 0, stores: 20 } });
    const r = resolveOk(state, plan());
    expect(r.report).toContainEqual({ id: 'food_eaten', params: { larder: 0, stores: 8 } });
  });

  it('the reference strategy stores only when it may, with every option, and still fills the ark stores', () => {
    for (const storeFood of ['final_phase', 'from_start', 'after_build'] as const) {
      let c = sim.newCampaign(4);
      while (!c.current.complete && c.current.turn < 400) {
        const t = sim.referenceTurn(c.current, { storeFood });
        if (Object.values(t.plan.orders).some((o) => o.task === 'store')) expect(storeAllowed(c.current), `${storeFood}, turn ${c.current.turn}`).toBe(true);
        const r = sim.referenceSeason(c, { storeFood });
        if (!r.ok) throw new Error(`${storeFood} failed at turn ${c.current.turn}: ${JSON.stringify('failure' in r ? r.failure : r.refusal)}`);
        expect(r.report.some((e) => e.id === 'order_refused')).toBe(false);
        c = r.campaign;
      }
      expect(c.current.complete, storeFood).toBe(true);
      expect(c.current.stock.stores).toBeGreaterThanOrEqual(240);
    }
  });
});

describe('section 22: the reference strategy decides from the words the player sees', () => {
  const worn = (felling: number, shaping: number, food = 60) =>
    patch(allSafe(sim.fixtureState('midgame')), { tools: { felling, shaping }, stock: { ...sim.fixtureState('midgame').stock, larder: food } });
  const visits = (state: GameState) =>
    Object.values(sim.referenceTurn(state).plan.orders).filter((o): o is Extract<Order, { task: 'visit_smith' }> => o.task === 'visit_smith');

  it('two states with the same words and different numbers get the same plan', () => {
    expect(sim.referenceTurn(worn(55, 100))).toEqual(sim.referenceTurn(worn(31, 100)));
    expect(sim.referenceTurn(worn(55, 35))).toEqual(sim.referenceTurn(worn(35, 55)));
    expect(sim.referenceTurn(worn(20, 59))).toEqual(sim.referenceTurn(worn(0, 30)));
  });

  it('when the larder spares one price only: blunt before worn, and on the same word the felling tools', () => {
    const single = (felling: number, shaping: number): ToolSet[][] => {
      const found: ToolSet[][] = [];
      for (let food = 14; food <= 60; food++) {
        const v = visits(worn(felling, shaping, food));
        if (v.length === 1 && v[0]!.sets.length === 1) found.push([...v[0]!.sets]);
      }
      return found;
    };
    for (const [felling, shaping, expected] of [
      [55, 35, 'felling'],
      [35, 55, 'felling'],
      [45, 20, 'shaping'],
      [20, 45, 'felling'],
      [10, 25, 'felling'],
    ] as const) {
      const found = single(felling, shaping);
      expect(found.length, `${felling}/${shaping}`).toBeGreaterThan(0);
      for (const sets of found) expect(sets).toEqual([expected]);
    }
  });
});

describe('section 12: the first worship evening of a campaign counts as a different format', () => {
  it('+1 for the evening and +1 for the format; the next evening of the same format +1 only', () => {
    const state = patch(game(quietSeed(0)), { unity: 60 });
    expect(state.lastWorship).toBe('none');
    const first = resolveOk(state, plan({}, { worship: 'prayer' }));
    expect(first.state.unity).toBe(62);
    const second = resolveOk(patch(first.state, { disagreement: null, turn: 0 }), plan({}, { worship: 'prayer' }));
    expect(second.state.unity).toBe(63);
  });
});

describe('saving: the new fields of section 22 and unknown fields', () => {
  const text = sim.serializeCampaign(sim.fixtureCampaign('early'));
  /** The save with `change` applied to its parsed form. */
  const edited = (change: (c: Json) => void) => {
    const c = JSON.parse(text) as Json;
    change(c);
    return sim.deserializeCampaign(JSON.stringify(c));
  };
  const refused = (field: string, reason = 'invalid_state') => ({ ok: false, reason, field });

  it('tool conditions from 0 to 100 load; anything outside, of the wrong kind or missing is refused', () => {
    for (const v of [0, 0.5, 59.9, 100]) expect(edited((c) => (c.current.tools.felling = v)).ok, String(v)).toBe(true);
    for (const v of [100.001, 101, -0.001, -1, '50', null, true, Number.NaN]) {
      expect(edited((c) => (c.current.tools.felling = v)), String(v)).toEqual(refused('current.tools.felling'));
      expect(edited((c) => (c.restorePoints[0].tools.shaping = v)), String(v)).toEqual(refused('restorePoints[0].tools.shaping'));
    }
    expect(edited((c) => delete c.seasonStart.tools.shaping)).toEqual(refused('seasonStart.tools.shaping'));
    expect(edited((c) => (c.current.tools = [100, 100]))).toEqual(refused('current.tools'));
  });

  it('a set of tools the game does not have is refused', () => {
    expect(edited((c) => (c.current.tools.sword = 100))).toEqual(refused('current.tools.sword'));
    expect(edited((c) => (c.current.tools.saw = 100))).toEqual(refused('current.tools.saw'));
  });

  it('smithOfferTold must be true or false', () => {
    for (const v of [true, false]) expect(edited((c) => (c.current.smithOfferTold = v)).ok).toBe(true);
    for (const v of [1, 'yes', null]) expect(edited((c) => (c.current.smithOfferTold = v)), String(v)).toEqual(refused('current.smithOfferTold'));
    expect(edited((c) => delete c.current.smithOfferTold)).toEqual(refused('current.smithOfferTold'));
  });

  it('a field that a state or a campaign does not have is refused, wherever it is', () => {
    const cases: [string, (c: Json) => void][] = [
      ['current.note', (c) => (c.current.note = 1)],
      ['current.stock.gold', (c) => (c.current.stock.gold = 5)],
      ['current.members[0].practice.sing', (c) => (c.current.members[0].practice.sing = 1)],
      ['current.members[1].nickname', (c) => (c.current.members[1].nickname = 'x')],
      ['current.regions[2]', (c) => (c.current.regions[2].extra = true)],
      ['current.fields[0]', (c) => (c.current.fields[0].extra = 1)],
      ['current.preparedUntil.other', (c) => (c.current.preparedUntil.other = 1)],
      ['current.skillPoints.other', (c) => (c.current.skillPoints.other = 1)],
      ['current.design.colour', (c) => (c.current.design.colour = 'red')],
      ['current.built.mast', (c) => (c.current.built.mast = 1)],
      ['current.lastEvents[0].extra', (c) => (c.current.lastEvents[0].extra = 1)],
      ['seasonStart.note', (c) => (c.seasonStart.note = 1)],
      ['restorePoints[0].note', (c) => (c.restorePoints[0].note = 1)],
    ];
    for (const [field, change] of cases) expect(edited(change), field).toEqual(refused(field));
    expect(edited((c) => (c.current.piles = [{ hex: map.home, logs: 1, rawTar: 0, extra: 1 }]))).toEqual(refused('current.piles[0]'));
    expect(edited((c) => (c.current.disagreement = { a: 'shem', b: 'ham', variant: 0, extra: 1 }))).toEqual(refused('current.disagreement'));
    expect(edited((c) => (c.notes = 'x'))).toEqual(refused('notes', 'invalid'));
    // Parameters of report entries and events stay free: they are ids and numbers.
    expect(edited((c) => (c.current.lastEvents = [{ id: 'commission', params: { extra: 1 } }])).ok).toBe(true);
  });

  it('the field list matches a new game exactly', () => {
    expect(Object.keys(sim.newGame(1)).sort()).toEqual([...STATE_KEYS].sort());
  });

  it('format 3 (decision 48): a format-2 save loads; each warning response names Noah; the save itself is not changed', () => {
    let c = sim.campaignFromState(game());
    for (let k = 0; k < 3; k++) {
      const r = sim.endSeason(c, plan({ noah: warnAt(s0) }));
      if (!r.ok) throw new Error('failed');
      c = r.campaign;
    }
    expect(sim.FORMAT_VERSION).toBe(5);
    const old = JSON.parse(sim.serializeCampaign(c)) as Json;
    old.formatVersion = 2;
    let stripped = 0;
    for (const s of [old.current, old.seasonStart, ...old.restorePoints]) {
      for (const e of s.lastEvents) {
        if (e.id === 'warn_response') {
          delete e.params.member;
          stripped++;
        }
      }
    }
    expect(stripped).toBeGreaterThan(0);
    const v2 = JSON.stringify(old);
    const loaded = sim.deserializeCampaign(v2);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    expect(loaded.campaign.formatVersion).toBe(sim.FORMAT_VERSION);
    expect(loaded.campaign).toEqual(c);
    expect(JSON.stringify(old)).toBe(v2);
    expect(Object.keys(sim.MIGRATIONS).sort()).toEqual(['1', '2', '3', '4']);
    // A format-1 save still loads through both migrations.
    const v1 = JSON.parse(v2) as Json;
    v1.formatVersion = 1;
    for (const s of [v1.current, v1.seasonStart, ...v1.restorePoints]) {
      delete s.tools;
      delete s.smithOfferTold;
    }
    const fromV1 = sim.deserializeCampaign(JSON.stringify(v1));
    if (!fromV1.ok) throw new Error(JSON.stringify(fromV1));
    expect(fromV1.campaign.current.lastEvents).toEqual(c.current.lastEvents);
  });
});
