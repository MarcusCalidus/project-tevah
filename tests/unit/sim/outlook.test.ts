import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { SKILL_DEFS } from '../../../src/sim/data/skills.ts';
import { TOOL_SETS } from '../../../src/sim/ids.ts';
import type { MemberId, OutlookResource, SkillId } from '../../../src/sim/ids.ts';
import type { GameState, Order, SeasonPlan } from '../../../src/sim/types.ts';
import { canFocus } from '../../../src/sim/work.ts';
import { deepFreeze, exploreAll, learn, map, patch, plan, quietGame } from './helpers.ts';

/*
 * Section 20 (decision 104): the outlook of an order is what the season's resolution does with it.
 * Each possible order of each member, taken alone, is resolved, and what the season changed is
 * compared with what the outlook said.
 */

/** The states the test runs on: fixtures, and reference games of other seeds at turns of every season. */
function states(): GameState[] {
  const out: GameState[] = ['early', 'midgame', 'design', 'late'].map((f) => sim.fixtureState(f as sim.FixtureName));
  for (const seed of [3, 12]) {
    let c = sim.newCampaign(seed);
    while (c.current.turn < 14) {
      const r = sim.referenceSeason(c);
      if (!r.ok) throw new Error('failed');
      c = r.campaign;
      if ([5, 6, 13].includes(c.current.turn)) out.push(c.current);
    }
  }
  // A household with everything learned and stocks of every kind, at the coating and at the compartments.
  const rich = (s: GameState, stage: 'coating' | 'compartments') => {
    const base = learn(exploreAll(s), ...sim.SKILLS);
    const design = Object.fromEntries(sim.DESIGN_PARAMETERS.map((p) => [p.id, p.commanded])) as sim.DesignValues;
    const list = sim.stageList(design);
    const built = Object.fromEntries(sim.STAGES.map((st) => [st, list.indexOf(st) >= 0 && list.indexOf(st) < list.indexOf(stage) ? sim.stageAmount(design, st)! : 0])) as GameState['built'];
    const passed = stage === 'coating' ? (['hull', 'door', 'decks', 'compartments'] as const) : (['hull', 'door', 'decks'] as const);
    return patch(base, { design, built, passed: [...passed], stock: { logs: 30, beams: 25, rawTar: 20, pitch: 15, larder: 90, stores: 40 }, tools: { felling: 40, shaping: 70 } });
  };
  out.push(rich(sim.fixtureState('early'), 'coating'), rich(patch(quietGame(), { turn: 2 }), 'compartments'));
  return out;
}

/** Every possible order of a member in a state, each once. */
function possibleOrders(state: GameState, member: MemberId): Order[] {
  const seen = new Map<string, Order>();
  for (let hex = 0; hex < map.hexes.length; hex++) {
    for (const { order, check } of sim.ordersAt(state, member, hex)) if (check.ok) seen.set(JSON.stringify(order), order);
  }
  return [...seen.values()];
}

/** A focus skill the order practises, if one can be chosen. */
function focusFor(state: GameState, task: string): SkillId | null {
  return sim.SKILLS.find((k) => canFocus(state, k) && (SKILL_DEFS[k].practiceTasks as readonly string[]).includes(task)) ?? null;
}

const STOCK: Partial<Record<OutlookResource, keyof GameState['stock']>> = { logs: 'logs', beams: 'beams', raw_tar: 'rawTar', pitch: 'pitch' };
const pileOf = (s: GameState, hex: number) => s.piles.find((p) => p.hex === hex) ?? { hex, logs: 0, rawTar: 0 };
const fieldOf = (s: GameState, hex: number) => s.fields.find((f) => f.hex === hex)!;
const net = (o: sim.OrderOutlook, resource: OutlookResource) =>
  o.gives.filter((g) => g.resource === resource).reduce((a, g) => a + g.amount, 0) - o.takes.filter((t) => t.resource === resource).reduce((a, t) => a + t.amount, 0);
/** A report gives amounts to one decimal: equal within half of the last digit. */
const expectReported = (fromReport: number, exact: number, at: string) => expect(Math.abs(fromReport - exact), at).toBeLessThanOrEqual(0.05 + 1e-9);
const reported = (r: { report: readonly sim.ReportEntry[] }, id: string, key: string) =>
  r.report.filter((e) => e.id === id).reduce((a, e) => a + (e.params[key] as number), 0);

describe('orderOutlook: the same arithmetic as the season’s resolution', () => {
  it('for every member and every possible order taken alone, the outlook is what the season changes', () => {
    let compared = 0;
    let skipped = 0;
    const tasks = new Set<string>();
    for (const state of states()) {
      for (const member of sim.MEMBERS) {
        for (const order of possibleOrders(state, member)) {
          const p: SeasonPlan = { ...plan({ [member]: order }), focusSkill: order.task === 'stay' ? null : focusFor(state, order.task) };
          const result = sim.orderOutlook(state, p, member, order);
          if (!result.ok) throw new Error(`refused although possible: ${JSON.stringify(order)}`);
          const o = result.outlook;
          for (const a of [...o.gives, ...o.takes]) expect(a.exact).toBe(true);
          expect(o.way).toBe((sim.checkOrder(state, member, order) as { cost: number }).cost);
          const r = sim.resolveSeason(state, p);
          if (!r.ok) {
            skipped++;
            continue;
          }
          compared++;
          tasks.add(o.task);
          const after = r.state;
          const at = `${JSON.stringify(order)} for ${member} at turn ${state.turn}`;
          // Stocks at the site: what the outlook gives less what it takes, exactly.
          for (const [resource, key] of Object.entries(STOCK) as [OutlookResource, keyof GameState['stock']][]) {
            expect(after.stock[key] - state.stock[key], `${resource}: ${at}`).toBeCloseTo(net(o, resource), 9);
          }
          // Food goes through eating and spoilage at the season's end: compared with the report (one decimal).
          expectReported(reported(r, 'harvested', 'food') - reported(r, 'stored', 'food') - reported(r, 'tools_repaired', 'food'), net(o, 'larder'), `larder: ${at}`);
          expectReported(reported(r, 'stored', 'food'), net(o, 'stores'), `stores: ${at}`);
          expectReported(net(o, 'crop'), -reported(r, 'harvested', 'food'), at);
          // On the order's hex: piles, fields, standing timber (it may grow back at the season's end), explored hexes.
          if (o.hex !== null) {
            expect(pileOf(after, o.hex).logs - pileOf(state, o.hex).logs, `pile logs: ${at}`).toBeCloseTo(net(o, 'pile_logs'), 9);
            expect(pileOf(after, o.hex).rawTar - pileOf(state, o.hex).rawTar, `pile tar: ${at}`).toBeCloseTo(net(o, 'pile_raw_tar'), 9);
            expectReported(net(o, 'timber'), -reported(r, 'felled', 'logs'), at);
            if (o.task === 'farm') {
              expect(fieldOf(after, o.hex).sown - fieldOf(state, o.hex).sown, at).toBeCloseTo(net(o, 'sown'), 9);
              expect(fieldOf(after, o.hex).tended - fieldOf(state, o.hex).tended, at).toBeCloseTo(net(o, 'tended'), 9);
            }
          }
          expect(net(o, 'explored'), at).toBe(reported(r, 'explored', 'hexes'));
          // The current stage and the focus skill.
          for (const stage of sim.STAGES) {
            const g = o.gives.filter((x) => x.resource === 'stage' && x.stage === stage).reduce((a, x) => a + x.amount, 0);
            expect(after.built[stage] - state.built[stage], `${stage}: ${at}`).toBeCloseTo(g, 9);
          }
          for (const skill of sim.SKILLS) {
            const g = o.gives.filter((x) => x.resource === 'skill_points' && x.skill === skill).reduce((a, x) => a + x.amount, 0);
            expect(after.skillPoints[skill] - state.skillPoints[skill], `${skill}: ${at}`).toBe(g);
          }
          // Tools: repaired at the smith's, or worn by the work.
          const repaired = o.gives.filter((x) => x.resource === 'tools_repaired').map((x) => x.set);
          expect(r.report.filter((e) => e.id === 'tools_repaired').map((e) => e.params.set), at).toEqual(repaired);
          for (const set of TOOL_SETS) {
            const change = after.tools[set] - state.tools[set];
            if (repaired.includes(set)) expect(after.tools[set]).toBe(100);
            else if (o.wears === set) expect(change, at).toBeLessThan(0);
            else expect(change, at).toBe(0);
          }
          // Practice: one point in the group the outlook names, none elsewhere.
          const before = state.members.find((m) => m.id === member)!.practice;
          const now = after.members.find((m) => m.id === member)!.practice;
          for (const group of sim.PRACTICE_GROUPS) expect(now[group] - before[group], `${group}: ${at}`).toBe(o.practice === group ? 1 : 0);
        }
      }
    }
    expect(compared).toBeGreaterThan(2000);
    expect(skipped).toBeLessThan(compared / 10);
    expect([...tasks].sort()).toEqual([...sim.TASKS].sort());
  }, 120_000);

  it('under the plan as it stands: each member’s outlook is that member’s part of the season, team and shared stocks counted', () => {
    for (const name of ['early', 'midgame', 'late'] as const) {
      const state = sim.fixtureState(name);
      const p = sim.referenceTurn(state).plan;
      const forecast = sim.forecast(state, p);
      for (const member of sim.MEMBERS) {
        const order = p.orders[member] ?? { task: 'stay' as const };
        const result = sim.orderOutlook(state, p, member, order);
        if (!result.ok) throw new Error('refused');
        const out = forecast.outputs.find((x) => x.member === member)!;
        const main = result.outlook.gives.find((g) => g.resource !== 'skill_points');
        expect(main?.amount ?? 0, `${name} ${member}`).toBeCloseTo(out.unit === 'none' ? 0 : out.amount, 9);
      }
    }
  });

  it('says which limit cuts an order: the shared stock, the pile, the stage, the field, the timber, the price', () => {
    const base = learn(exploreAll(quietGame()), ...sim.SKILLS);
    const site = { task: 'hew', hex: map.ark } as const;
    const few = patch(base, { stock: { ...base.stock, logs: 12 } });
    // Alone, one hewer is not cut; with a second before him in member order, the stock runs out.
    const alone = sim.orderOutlook(few, plan(), 'ham', site);
    const shared = sim.orderOutlook(few, plan({ shem: site }), 'ham', site);
    if (!alone.ok || !shared.ok) throw new Error('refused');
    expect(alone.outlook.limit).toBeNull();
    expect(shared.outlook.limit).toBe('stock');
    expect(shared.outlook.gives[0]!.amount).toBeLessThan(alone.outlook.gives[0]!.amount);
    // A pile smaller than what one member hauls.
    const forest = map.forests.find((h) => sim.checkOrder(base, 'shem', { task: 'haul', hex: h, cargo: 'logs' }).ok)!;
    const pile = patch(base, { piles: [{ hex: forest, logs: 2, rawTar: 0 }] });
    const haul = sim.orderOutlook(pile, plan(), 'shem', { task: 'haul', hex: forest, cargo: 'logs' });
    expect(haul.ok && haul.outlook).toMatchObject({ limit: 'pile', gives: [expect.objectContaining({ resource: 'logs', amount: 2 })] });
    // Standing timber.
    const thin = patch(base, { timber: base.timber.map((t, i) => (i === forest ? 1 : t)) });
    const fell = sim.orderOutlook(thin, plan(), 'shem', { task: 'fell', hex: forest });
    expect(fell.ok && fell.outlook).toMatchObject({ limit: 'timber', gives: [expect.objectContaining({ resource: 'pile_logs', amount: 1, hex: forest })], wears: 'felling' });
    // The stage: the frame needs one more beam.
    const design = Object.fromEntries(sim.DESIGN_PARAMETERS.map((p) => [p.id, p.commanded])) as sim.DesignValues;
    const frame = patch(base, { design, built: { ...base.built, frame: 719 }, stock: { ...base.stock, beams: 30 } });
    const join = sim.orderOutlook(frame, plan(), 'shem', { task: 'join', hex: map.ark });
    expect(join.ok && join.outlook).toMatchObject({ limit: 'stage', gives: [expect.objectContaining({ resource: 'stage', stage: 'frame', amount: 1 })], takes: [expect.objectContaining({ resource: 'beams', amount: 1 })] });
    // The field: sown to its limit.
    const field = map.householdFields[0]!;
    const full = patch(base, { fields: base.fields.map((f) => (f.hex === field ? { ...f, sown: 19.5 } : f)) });
    const sow = sim.orderOutlook(full, plan(), 'shem', { task: 'farm', hex: field });
    expect(sow.ok && sow.outlook).toMatchObject({ limit: 'field', gives: [expect.objectContaining({ resource: 'sown', amount: 0.5 })] });
    // The price: the larder holds the meal and one price, and both sets are worn.
    const smith = map.smiths[0]!;
    const poor = patch(base, { tools: { felling: 30, shaping: 50 }, stock: { ...base.stock, larder: 8 + 6 } });
    const visit = sim.orderOutlook(poor, plan(), 'shem', { task: 'visit_smith', hex: smith, sets: ['felling', 'shaping'] });
    expect(visit.ok && visit.outlook).toMatchObject({
      limit: 'price',
      gives: [expect.objectContaining({ resource: 'tools_repaired', amount: 1, set: 'felling' })],
      takes: [expect.objectContaining({ resource: 'larder', amount: 6, set: 'felling' })],
    });
  });

  it('a refused order has no outlook: the reason is checkOrder’s', () => {
    const state = quietGame();
    const order = { task: 'join', hex: map.ark } as const;
    expect(sim.orderOutlook(state, plan(), 'shem', order)).toEqual(sim.checkOrder(state, 'shem', order));
    expect(sim.orderOutlook(state, plan(), 'shem', { task: 'fell', hex: map.home })).toEqual({ ok: false, reason: 'wrong_place' });
  });

  it('staying gives and takes nothing; the outlook is plain data that survives JSON', () => {
    const stay = sim.orderOutlook(quietGame(), plan(), 'noah', { task: 'stay' });
    expect(stay).toEqual({ ok: true, outlook: { member: 'noah', task: 'stay', hex: null, way: 0, gives: [], takes: [], limit: null, practice: null, wears: null } });
    const state = sim.fixtureState('midgame');
    const p = sim.referenceTurn(state).plan;
    for (const member of sim.MEMBERS) {
      const o = sim.orderOutlook(state, p, member, p.orders[member] ?? { task: 'stay' });
      expect(JSON.parse(JSON.stringify(o))).toEqual(o);
    }
  });
});

describe('orderOutlook: deterministic, and it tells nothing hidden', () => {
  it('asking twice gives the same; asking changes nothing in the state or in the season that follows', () => {
    const state = deepFreeze(sim.fixtureState('late'));
    const p = sim.referenceTurn(state).plan;
    const before = sim.resolveSeason(state, p);
    const text = JSON.stringify(state);
    const asked = sim.MEMBERS.flatMap((m) => possibleOrders(state, m).slice(0, 15).map((o) => sim.orderOutlook(state, p, m, o)));
    const again = sim.MEMBERS.flatMap((m) => possibleOrders(state, m).slice(0, 15).map((o) => sim.orderOutlook(state, p, m, o)));
    expect(again).toEqual(asked);
    expect(JSON.stringify(state)).toBe(text);
    expect(JSON.stringify(sim.resolveSeason(state, p))).toBe(JSON.stringify(before));
  });

  it('does not depend on the seed, the violence level, how long a region stays unsafe, the preparation or the last warning', () => {
    for (const name of ['early', 'midgame', 'late'] as const) {
      const state = sim.fixtureState(name);
      const other = patch(state, {
        seed: state.seed + 7,
        violence: 79,
        namedEvents: 0,
        preparedUntil: { ridicule: -1, violence: 999 },
        lastWarnTurn: -1,
        regions: state.regions.map((r) => (r.status === 'unsafe' ? { ...r, safeAfter: r.safeAfter + 9 } : r)),
      });
      const p = sim.referenceTurn(state).plan;
      for (const member of sim.MEMBERS) {
        for (const order of possibleOrders(state, member).slice(0, 20)) {
          expect(sim.orderOutlook(other, p, member, order)).toEqual(sim.orderOutlook(state, p, member, order));
        }
      }
    }
  });

  it('saves keep their format', () => {
    expect(sim.FORMAT_VERSION).toBe(5);
    expect(Object.keys(sim.MIGRATIONS).sort()).toEqual(['1', '2', '3', '4']);
  });
});
