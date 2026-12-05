import { describe, expect, it } from 'vitest';
import { DISAGREEMENT_CHANCE } from '../../../src/sim/data/unity.ts';
import { distance } from '../../../src/sim/hex.ts';
import { HUSBANDS } from '../../../src/sim/ids.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { unityWord } from '../../../src/sim/queries.ts';
import { unityFactorOf } from '../../../src/sim/work.ts';
import { draw, drawInt } from '../../../src/sim/random.ts';
import { resolveSeason } from '../../../src/sim/resolve.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietSeed, resolveOk } from './helpers.ts';

const game = (seed = quietSeed(), unity = 50) => patch(exploreAll(newGame(seed)), { unity });
const none = { worship: 'none', rest: false } as const;
const delta = (state: GameState, p: ReturnType<typeof plan>) => resolveOk(state, p).state.unity - state.unity;

describe('section 12: family unity', () => {
  it('starts at 75 and is shown as a word with a work factor', () => {
    expect(newGame(1).unity).toBe(75);
    const word = (u: number) => unityWord(patch(newGame(1), { unity: u }));
    const factor = (u: number) => unityFactorOf(u);
    expect([100, 80, 79, 70, 69, 55, 54, 40, 39, 20, 19, 1].map(word)).toEqual([
      'close', 'close', 'steady', 'steady', 'strained', 'strained', 'tense', 'tense', 'divided', 'divided', 'breaking', 'breaking',
    ]);
    expect([80, 70, 55, 40, 20, 1].map(factor)).toEqual([1, 1, 0.93, 0.85, 0.7, 0.55]);
  });

  it('has no decline of its own: a season with worship and rest only gains', () => {
    expect(delta(game(), plan({}, { worship: 'account' }))).toBeGreaterThan(0);
  });

  it('worship kept: +3, and +2 more if the format differs from last season’s', () => {
    const state = patch(game(), { lastWorship: 'account' });
    expect(delta(state, plan({}, { worship: 'account', rest: false }))).toBe(3 - 2);
    expect(delta(state, plan({}, { worship: 'prayer', rest: false }))).toBe(5 - 2);
  });

  it('worship neglected: −3 the first season, −5 the second in a row, −7 from the third', () => {
    const p = plan({}, { worship: 'none' });
    expect(delta(patch(game(), { worshipNeglect: 0 }), p)).toBe(-3 + 1);
    expect(delta(patch(game(), { worshipNeglect: 1 }), p)).toBe(-5 + 1);
    expect(delta(patch(game(), { worshipNeglect: 2 }), p)).toBe(-7 + 1);
    expect(delta(patch(game(), { worshipNeglect: 6 }), p)).toBe(-7 + 1);
    expect(resolveOk(patch(game(), { worshipNeglect: 2 }), p).state.worshipNeglect).toBe(3);
    expect(resolveOk(patch(game(), { worshipNeglect: 2 }), plan()).state.worshipNeglect).toBe(0);
  });

  it('rest kept: +1; neglected: −2, −3, then −4', () => {
    const state = patch(game(), { lastWorship: 'account' });
    const p = plan({}, { worship: 'account', rest: false });
    expect(delta(state, plan({}, { worship: 'account', rest: true }))).toBe(3 + 1);
    expect(delta(patch(state, { restNeglect: 0 }), p)).toBe(3 - 2);
    expect(delta(patch(state, { restNeglect: 1 }), p)).toBe(3 - 3);
    expect(delta(patch(state, { restNeglect: 2 }), p)).toBe(3 - 4);
    expect(delta(patch(state, { restNeglect: 5 }), p)).toBe(3 - 4);
  });

  it('stays within 0 to 100', () => {
    expect(resolveOk(game(quietSeed(), 99), plan()).state.unity).toBe(100);
  });

  it('fails with unity_lost when unity reaches 0', () => {
    const state = game(quietSeed(), 4);
    expect(resolveSeason(state, plan({}, none))).toEqual({ ok: false, failure: { id: 'unity_lost', params: {} } });
    expect(resolveSeason(state, plan()).ok).toBe(true);
  });

  it('a disagreement between two couples begins with a seeded chance of 6%: −2 per season while open', () => {
    let seed = 1;
    while (draw(seed, 0, 'disagreement', 0) >= DISAGREEMENT_CHANCE) seed++;
    const state = game(seed);
    const result = resolveOk(state, plan());
    const event = result.events.find((e) => e.id === 'disagreement')!;
    const pairs = HUSBANDS.flatMap((a, i) => HUSBANDS.slice(i + 1).map((b) => [a, b]));
    const pair = pairs[drawInt(seed, 0, 'disagreement_pair', 0, 0, 5)]!;
    expect(event.params).toEqual({ variant: drawInt(seed, 0, 'disagreement_variant', 0, 0, 2), couple_a: pair[0], couple_b: pair[1] });
    expect(result.state.disagreement).toMatchObject({ a: pair[0], b: pair[1] });
    expect(result.state.unity - state.unity).toBe(5 + 1 - 2);
    // While open no new one begins; without talk it costs 2 again.
    const open = patch(result.state, { lastWorship: 'none' });
    const kept = resolveOk(open, plan());
    expect(kept.state.unity - open.unity).toBe(5 + 1 - 2);
    expect(kept.events.filter((e) => e.id === 'disagreement')).toEqual([]);
  });

  it('talking a disagreement through ends it: +2', () => {
    const state = patch(game(quietSeed(0)), { disagreement: { a: 'shem', b: 'ham', variant: 1 } });
    const result = resolveOk(state, plan({}, { talk: true }));
    expect(result.state.disagreement).toBeNull();
    expect(result.events).toContainEqual({ id: 'disagreement_resolved', params: { couple_a: 'shem', couple_b: 'ham' } });
    expect(result.state.unity - state.unity).toBe(5 + 1 + 2);
  });

  it('talk is ignored while no disagreement is open', () => {
    const state = game();
    expect(delta(state, plan({}, { talk: true }))).toBe(delta(state, plan()));
  });

  it('comfort: +4 in each of the two seasons after a death', () => {
    const state = patch(game(quietSeed(10)), { turn: 10, lamechDeathTurn: 9 });
    expect(delta(state, plan({}, { comfort: true })) - delta(state, plan())).toBe(4);
    const late = patch(state, { lamechDeathTurn: 7 });
    expect(delta(late, plan({}, { comfort: true })) - delta(late, plan())).toBe(0);
  });

  it('prepare: prepared for that topic for the next 4 seasons; a drop from that topic is halved', () => {
    const state = game();
    const result = resolveOk(state, plan({}, { worship: 'prepare', prepareTopic: 'ridicule' }));
    expect(result.state.preparedUntil).toEqual({ ridicule: 4, violence: -1 });
    expect(result.events).toContainEqual({ id: 'worship', params: { format: 'prepare', topic: 'ridicule' } });
  });

  it('ridicule near a settlement: chance level ÷ 100 × 0.3 when someone works within 2 steps of one; −2', () => {
    const settlement = map.settlements[0]!;
    const at = (d: number) =>
      map.hexes.find((h) => !['water', 'hill'].includes(h.terrain) && distance(h.index, settlement) === d && map.settlements.every((s) => distance(s, h.index) >= d))!;
    const near = at(2);
    const outside = at(3);
    const chance = (60 / 100) * 0.3;
    let hit = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const state = patch(game(seed, 50), { violence: 60, namedEvents: 4, turn: 1 });
      const p = plan({ shem: { task: 'explore', hex: near.index } });
      // Three steps away does not count, and neither does Noah's warning visit.
      const far = resolveOk(state, plan({ shem: { task: 'explore', hex: outside.index } }));
      expect(far.events.some((e) => e.id === 'settlement_ridicule')).toBe(false);
      const warned = resolveOk(state, plan({ noah: { task: 'warn', hex: settlement } }));
      expect(warned.events.some((e) => e.id === 'settlement_ridicule')).toBe(false);
      const result = resolveSeason(state, p);
      if (!result.ok) continue;
      const expected = draw(seed, 1, 'settlement_ridicule', 0) < chance;
      expect(result.events.some((e) => e.id === 'settlement_ridicule')).toBe(expected);
      if (expected) {
        hit++;
        const away = resolveOk(state, plan());
        expect(away.events.some((e) => e.id === 'settlement_ridicule')).toBe(false);
        const prepared = resolveOk(patch(state, { preparedUntil: { ridicule: 5, violence: -1 } }), p);
        expect(prepared.state.unity - result.state.unity).toBe(1);
      }
    }
    expect(hit).toBeGreaterThan(0);
  });

  it('worship evenings tell a topic: account and retell take the topics in turn; prayer has none', () => {
    const state = game();
    const first = resolveOk(state, plan({}, { worship: 'account' }));
    expect(first.events).toContainEqual({ id: 'worship', params: { format: 'account', topic: 'creation' } });
    const second = resolveOk(first.state, plan({}, { worship: 'retell' }));
    expect(second.events).toContainEqual({ id: 'worship', params: { format: 'retell', topic: 'garden' } });
    const third = resolveOk(second.state, plan({}, { worship: 'prayer' }));
    expect(third.events).toContainEqual({ id: 'worship', params: { format: 'prayer' } });
    expect(resolveOk(patch(state, { nextTopic: 5 }), plan()).state.nextTopic).toBe(0);
  });
});

describe('section 13: the warning', () => {
  const settlement = map.settlements[0]!;
  const warn = { noah: { task: 'warn', hex: settlement } } as const;

  it('draws ridicule or indifference from the seed; ridicule −3, indifference nothing; nobody converts', () => {
    const kinds = new Set<string>();
    const variants = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const state = patch(game(seed), { turn: 1 });
      const result = resolveSeason(state, plan(warn));
      if (!result.ok) continue;
      const event = result.events.find((e) => e.id === 'warn_response')!;
      const kind = draw(seed, 1, 'warn_kind', 0) < 0.5 ? 'ridicule' : 'indifference';
      expect(event.params).toEqual({ kind, variant: drawInt(seed, 1, 'warn_variant', 0, 0, 2), hex: settlement });
      kinds.add(kind);
      variants.add(event.params.variant as number);
      const without = resolveOk(state, plan());
      const settlementRidicule = result.events.some((e) => e.id === 'settlement_ridicule') ? 2 : 0;
      expect(without.state.unity - result.state.unity).toBe((kind === 'ridicule' ? 3 : 0) + settlementRidicule);
      expect(result.state.lastWarnTurn).toBe(1);
    }
    expect([...kinds].sort()).toEqual(['indifference', 'ridicule']);
    expect([...variants].sort()).toEqual([0, 1, 2]);
  });

  it('uses Noah’s whole season', () => {
    const result = resolveOk(game(), plan(warn));
    expect(result.report).toContainEqual({ id: 'warned', params: { member: 'noah', hex: settlement } });
    expect(result.state.members.find((m) => m.id === 'noah')!.position).toBe(settlement);
  });

  it('shows a reminder when a year begins after four seasons or more without a visit; it has no effect', () => {
    const at = (turn: number, lastWarnTurn: number) => resolveOk(patch(game(quietSeed(turn)), { turn, lastWarnTurn }), plan());
    expect(at(3, -1).events).toContainEqual({ id: 'warn_reminder', params: {} });
    expect(at(3, 0).events.some((e) => e.id === 'warn_reminder')).toBe(false);
    expect(at(7, 0).events).toContainEqual({ id: 'warn_reminder', params: {} });
    expect(at(7, 3).events).toContainEqual({ id: "warn_reminder", params: {} });
    expect(at(7, 4).events.some((e) => e.id === "warn_reminder")).toBe(false);
    expect(at(6, -1).events.some((e) => e.id === 'warn_reminder')).toBe(false);
    expect(at(7, 0).state.unity).toBe(at(7, 4).state.unity);
  });
});

describe('section 14: the death of Lamech', () => {
  it('is told at the end of the season in which the coating becomes the current stage, once; unity −10', () => {
    const all = learn(game(quietSeed(20), 60), 'carpentry', 'joinery', 'scaffolding');
    const state = patch(atStage(patch(all, { turn: 20 }), 'compartments'), { stock: { ...all.stock, beams: 50 } });
    const nearly = patch(state, { built: { ...state.built, compartments: 355 } });
    const result = resolveOk(nearly, plan({ shem: { task: 'join', hex: map.ark } }));
    expect(result.events).toContainEqual({ id: 'lamech_death', params: {} });
    expect(result.state.lamechDeathTurn).toBe(20);
    const without = resolveOk(state, plan({ shem: { task: 'join', hex: map.ark } }));
    expect(without.events.some((e) => e.id === 'lamech_death')).toBe(false);
    expect(without.state.unity - result.state.unity).toBe(10);
    const next = resolveOk(result.state, plan({}, { comfort: true }));
    expect(next.events.some((e) => e.id === 'lamech_death')).toBe(false);
  });
});
