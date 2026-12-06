import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { REFERENCE_WORSHIP_CYCLE } from '../../../src/sim/data/strategy.ts';
import type { MemberId, PrepareTopic } from '../../../src/sim/ids.ts';
import { draw } from '../../../src/sim/random.ts';
import type { GameState, Order, ReportEntry, SeasonPlan, SeasonResult } from '../../../src/sim/types.ts';
import { hexStatus } from '../../../src/sim/world.ts';
import { exploreAll, map, patch, plan, resolveOk } from './helpers.ts';

/*
 * Decision 60 (rules sections 12 and 13): ridicule after warning weighs once in a season, however
 * many of that season's warning visits met ridicule. Each visit keeps its own response.
 */

const game = (seed: number) => exploreAll(sim.newGame(seed));
const warnAt = (hex: number): Order => ({ task: 'warn', hex });
const [s0, s1, s2] = [map.settlements[0]!, map.settlements[1]!, map.settlements[2]!];
const index = (m: MemberId) => sim.MEMBERS.indexOf(m);
const ridiculed = (seed: number, turn: number, m: MemberId) => draw(seed, turn, 'warn_kind', index(m)) < 0.5;
const responses = (r: Extract<SeasonResult, { ok: true }>) => r.events.filter((e) => e.id === 'warn_response');
const warnPlan = (members: readonly MemberId[], hexes = [s0, s1, s2]) =>
  plan(Object.fromEntries(members.map((m, i) => [m, warnAt(hexes[i % hexes.length]!)])));

/** A seed whose turn-1 draws give the wanted kinds for the members, and no disagreement begins. */
function seedWith(kinds: Partial<Record<MemberId, boolean>>): number {
  for (let seed = 1; seed < 10_000; seed++) {
    if (draw(seed, 1, 'disagreement', 0) < 0.06) continue;
    if ((Object.entries(kinds) as [MemberId, boolean][]).every(([m, k]) => ridiculed(seed, 1, m) === k)) return seed;
  }
  throw new Error('no seed');
}

/** The unity lost to the warning: unity after a season without it, less unity after the plan. */
function loss(state: GameState, p: SeasonPlan): number {
  return resolveOk(state, plan()).state.unity - resolveOk(state, p).state.unity;
}

const prepared = (s: GameState) => patch(s, { preparedUntil: { ridicule: s.turn, violence: -1 } });

describe('decision 60: ridicule after warning weighs once a season', () => {
  it('one warner ridiculed: −3, or −1 when prepared for ridicule', () => {
    const state = patch(game(seedWith({ ham: true })), { turn: 1, unity: 60 });
    const p = warnPlan(['ham']);
    expect(responses(resolveOk(state, p)).map((e) => e.params.kind)).toEqual(['ridicule']);
    expect(loss(state, p)).toBe(3);
    expect(loss(prepared(state), p)).toBe(1);
  });

  it('two warners, both ridiculed: still −3, or −1 when prepared', () => {
    const state = patch(game(seedWith({ noah: true, shem_wife: true })), { turn: 1, unity: 60 });
    const p = warnPlan(['noah', 'shem_wife']);
    expect(responses(resolveOk(state, p)).map((e) => e.params.kind)).toEqual(['ridicule', 'ridicule']);
    expect(loss(state, p)).toBe(3);
    expect(loss(prepared(state), p)).toBe(1);
  });

  it('three warners, all ridiculed, at one settlement or at three: still −3, or −1 when prepared', () => {
    const state = patch(game(seedWith({ shem: true, ham: true, japheth: true })), { turn: 1, unity: 60 });
    for (const p of [warnPlan(['shem', 'ham', 'japheth']), warnPlan(['shem', 'ham', 'japheth'], [s1])]) {
      expect(responses(resolveOk(state, p)).map((e) => e.params.kind)).toEqual(['ridicule', 'ridicule', 'ridicule']);
      expect(loss(state, p)).toBe(3);
      expect(loss(prepared(state), p)).toBe(1);
    }
  });

  it('a mix of ridicule and indifference: −3', () => {
    const state = patch(game(seedWith({ noah: false, ham_wife: true, japheth_wife: false })), { turn: 1, unity: 60 });
    const p = warnPlan(['noah', 'ham_wife', 'japheth_wife']);
    expect(responses(resolveOk(state, p)).map((e) => e.params.kind)).toEqual(['indifference', 'ridicule', 'indifference']);
    expect(loss(state, p)).toBe(3);
    expect(loss(prepared(state), p)).toBe(1);
  });

  it('nobody ridiculed: no change', () => {
    const state = patch(game(seedWith({ noah: false, shem: false, ham: false })), { turn: 1, unity: 60 });
    const p = warnPlan(['noah', 'shem', 'ham']);
    expect(responses(resolveOk(state, p)).map((e) => e.params.kind)).toEqual(['indifference', 'indifference', 'indifference']);
    expect(loss(state, p)).toBe(0);
  });

  it('the drop depends neither on who warns nor on the order of the plan: −3 whenever any visit met ridicule', () => {
    const groups: MemberId[][] = [['noah'], ['shem', 'ham'], ['noah', 'ham_wife', 'japheth'], ['shem_wife', 'ham', 'japheth_wife', 'noah'], [...sim.MEMBERS]];
    let some = 0;
    let none = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const state = patch(game(seed), { turn: 1, unity: 60 });
      for (const group of groups) {
        const p = warnPlan(group);
        const reversed = { ...p, orders: Object.fromEntries(Object.entries(p.orders).reverse()) };
        const r = sim.resolveSeason(state, p);
        if (!r.ok) continue;
        expect(sim.resolveSeason(state, reversed)).toEqual(r);
        const any = group.some((m) => ridiculed(seed, 1, m));
        expect(loss(state, p), `seed ${seed}, ${group.join(' ')}`).toBe(any ? 3 : 0);
        if (any) some++;
        else none++;
      }
    }
    expect(some).toBeGreaterThan(20);
    expect(none).toBeGreaterThan(5);
  });

  it('ridicule near a settlement is another cause and keeps its own −2', () => {
    let both = 0;
    for (let seed = 1; seed <= 200 && both < 3; seed++) {
      const state = patch(game(seed), { turn: 1, unity: 60, violence: 80, namedEvents: 4 });
      const p = warnPlan(['noah', 'shem']);
      const near = { ...p, orders: { ...p.orders, ham: { task: 'explore', hex: s2 } as Order } };
      const r = sim.resolveSeason(state, near);
      if (!r.ok || !r.events.some((e) => e.id === 'settlement_ridicule')) continue;
      if (!ridiculed(seed, 1, 'noah') || !ridiculed(seed, 1, 'shem')) continue;
      const explore = sim.resolveSeason(state, plan({ ham: { task: 'explore', hex: s2 } }));
      if (!explore.ok) continue;
      expect(explore.state.unity - r.state.unity, `seed ${seed}`).toBe(3);
      both++;
    }
    expect(both).toBeGreaterThan(0);
  });

  it('every response and event, the report and the whole state but unity (and its word) are what they were before decision 60', () => {
    // A digest of seasons with two to eight warners, each resolved from a fresh state (so that a
    // different unity cannot carry into the next season), recorded with the code before decision 60.
    const hash = createHash('sha256');
    const unity: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      for (const turn of [1, 6, 13]) {
        for (const group of [['noah', 'shem'], ['shem', 'ham', 'japheth'], [...sim.MEMBERS]] as MemberId[][]) {
          const state = patch(game(seed), { turn, unity: 60 });
          const r = sim.resolveSeason(state, warnPlan(group));
          if (!r.ok) {
            hash.update(JSON.stringify(r.failure));
            continue;
          }
          // `unity_word` reports a change of the word, which follows the unity number.
          const words = (report: readonly ReportEntry[]) => report.filter((e) => e.id !== 'unity_word');
          // Round 2f (decision 79) rearranged the map: the state is compared without what depends on
          // it (standing timber, the list of fields, the index of `home`).
          const { unity: u, lastReport, ...all } = r.state;
          const rest: Partial<typeof all> = { ...all };
          delete rest.timber;
          delete rest.fields;
          const members = all.members.map((m) => ({ ...m, position: m.position === map.home ? 'home' : m.position }));
          // Step 9 (decision 91) moved the entrance second: the stages and the design parameters are
          // hashed in the order their keys had before. Their values are what they were.
          const inOrder = <T,>(record: Readonly<Record<string, T>>, keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, record[k]]));
          const built = inOrder(all.built, ['frame', 'deck_1', 'deck_2', 'deck_3', 'deck_4', 'compartments', 'coating', 'window', 'door']);
          const design = inOrder(all.design, [
            'hull_material', 'hull_length', 'hull_width', 'hull_height', 'deck_count', 'compartments_layout', 'coating_sides', 'window_gap', 'door_position',
          ]);
          const hashed = { ...rest, members, design, built };
          // The key order of the state itself stays as it was.
          const ordered = inOrder(hashed as Record<string, unknown>, Object.keys({ ...rest, members }));
          hash.update(JSON.stringify({ report: words(r.report), events: r.events, state: ordered, lastReport: words(lastReport) }));
          // Before decision 60 each ridicule cost 3; now the season's first one does.
          const n = r.events.filter((e) => e.id === 'warn_response' && e.params.kind === 'ridicule').length;
          unity.push(u - Math.max(0, n - 1) * 3);
        }
      }
    }
    expect(hash.digest('hex').slice(0, 16)).toBe(BEFORE_DECISION_60.digest);
    expect(createHash('sha256').update(JSON.stringify(unity)).digest('hex').slice(0, 16)).toBe(BEFORE_DECISION_60.unity);
  });

  it('a response is the one the member draws alone; the other events are those of a season with one warner', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const state = patch(game(seed), { turn: 5, unity: 60 });
      const group: MemberId[] = ['noah', 'shem_wife', 'ham', 'japheth_wife'];
      const all = sim.resolveSeason(state, warnPlan(group));
      if (!all.ok) continue;
      const alone = group.map((m, i) => sim.resolveSeason(state, plan({ [m]: warnAt([s0, s1, s2][i % 3]!) })));
      expect(responses(all)).toEqual(alone.flatMap((r) => (r.ok ? responses(r) : [])));
      const first = alone[0];
      if (first?.ok) expect(all.events.filter((e) => e.id !== 'warn_response')).toEqual(first.events.filter((e) => e.id !== 'warn_response'));
    }
  });

  it('nothing reported to the interface counts warning visits or ridiculed visits', () => {
    const state = patch(game(seedWith({ noah: true, shem: true, ham: true })), { turn: 1, unity: 60 });
    const r = resolveOk(state, warnPlan(['noah', 'shem', 'ham']));
    const view = sim.playerView(r.state);
    expect(JSON.stringify({ ...view, lastEvents: [], lastReport: [] })).not.toMatch(/\bcount|warn|visit|ridiculed/i);
    // One report entry per member's order, as for every task; no entry counts or carries a unity change.
    expect(r.report.filter((e) => e.id === 'warned')).toHaveLength(3);
    expect(r.report.filter((e) => /warn|ridicule/.test(e.id)).map((e) => e.id)).toEqual(['warned', 'warned', 'warned']);
    expect(JSON.stringify(r.report.map((e) => Object.keys(e.params)))).not.toMatch(/count|unity|delta|visits/);
    expect(view.lastEvents.filter((e) => e.id === 'warn_response')).toHaveLength(3);
  });
});

/**
 * The probe of the review, as a test: `warners` members warn every season at the nearest settlement
 * in a safe region (or stay), everybody else stays at home, worship is kept in changing formats,
 * a `prepare` evening prepares for `topic`, rest is kept, a disagreement is talked through, for 40
 * years. Food is topped up: it is not what is probed. Returns the lowest unity reached, or the failure.
 */
function probe(seed: number, warners: number, topic: PrepareTopic, years = 40): { lowest: number; failure: string | null } {
  let state = exploreAll(sim.newGame(seed));
  let lowest = state.unity;
  for (let k = 0; k < years * 4; k++) {
    const safe = map.settlements.filter((h) => hexStatus(state, h) === 'safe' && sim.checkOrder(state, 'noah', warnAt(h)).ok);
    const orders: Partial<Record<MemberId, Order>> = {};
    if (safe.length > 0) sim.MEMBERS.slice(0, warners).forEach((m, i) => (orders[m] = warnAt(safe[i % safe.length]!)));
    const worship = REFERENCE_WORSHIP_CYCLE[state.turn % REFERENCE_WORSHIP_CYCLE.length]!;
    const p = plan(orders, { worship, prepareTopic: worship === 'prepare' ? topic : null, talk: state.disagreement !== null });
    const r = sim.resolveSeason(patch(state, { stock: { ...state.stock, larder: 60 } }), p);
    if (!r.ok) return { lowest, failure: r.failure.id };
    state = r.state;
    lowest = Math.min(lowest, state.unity);
  }
  return { lowest, failure: null };
}

describe('decision 60: the probe of the review', () => {
  // Prepared for ridicule, the drop is −1 at most and worship gains 2 each season. Prepared for
  // violence instead (as the reference prepares while any region is threatened or unsafe), three
  // warners every season still lose unity on some seeds within 40 years: a −3 that comes nearly
  // every season outweighs the worship evening's +2 once the violence has risen.
  it('one, three or eight warners every season, prepared for ridicule: unity stays steady for 40 years on 20 seeds', () => {
    for (const warners of [1, 3, 8]) {
      for (let seed = 1; seed <= 20; seed++) {
        const result = probe(seed, warners, 'ridicule');
        expect(result.failure, `${warners} warners, seed ${seed}`).toBeNull();
        expect(result.lowest, `${warners} warners, seed ${seed}`).toBeGreaterThanOrEqual(80);
      }
    }
  }, 60_000);
});

/**
 * Digests recorded with the code before decision 60 (commit e34d283), see the test above. The first
 * was recorded again in round 2f, with that commit's code and the map-free comparison above (it was
 * '66ef2415992d96fb' with the whole state).
 */
const BEFORE_DECISION_60 = { digest: 'ad960f24b9d2edb6', unity: 'ed9ef179bcfe9c0a' };
