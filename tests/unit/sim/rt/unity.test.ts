import { describe, expect, it } from 'vitest';
import { SEASON_TICKS, SETTLEMENT_NEAR_MM } from '../../../../src/sim/data/rt.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { draw, drawInt } from '../../../../src/sim/random.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { centreOf, distanceMm } from '../../../../src/sim/rt/geometry.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { endSeason } from '../../../../src/sim/rt/season.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import { endsSeason } from '../../../../src/sim/rt/time.ts';
import type { RtAction, RtEvent, RtState, RtWorship } from '../../../../src/sim/rt/types.ts';
import { atStage } from '../helpers.ts';
import { ACCOUNT, acting, allExplored, at, lastTickOf, member, patchRt, play, PRAYER, PREPARE_RIDICULE, PREPARE_VIOLENCE, RETELL, stillRegions, withMembers, withoutRoutine } from './helpers.ts';

/*
 * Rules sections 7 and 12 (tier 1 section 12 with its numbers): unity counted at each season's end,
 * over twelve years and more, in real time. The regions are held still (every unprotected region
 * already unsafe), so that the only event of the world is the first named event, at the end of season
 * 23 (the level reaches 18: 10 + 0.35 × 23 = 18.05), on the eastern plain, which is not next to home.
 * Seed 37 draws no disagreement in seasons 0 to 63. The members have no roles and stay at home, so
 * every evening is held on time: at the start (season 0, arranged at tick 0) and at the start of
 * `fallow` every third year, seasons 11, 23, 35 and 47. The numbers: an evening kept +1, +1
 * more in a different format; neglected −3, −5, −7 from the third season in a row; rest kept 0,
 * neglected −4, −5, −6; a named event −5 (−2 prepared); a region next to home becoming unsafe −2 (−1
 * prepared); ridicule after a warning −3 (−1 prepared); a disagreement −2 a season; talked through +2;
 * Lamech's death −20; a season of comfort +8.
 */

const QUIET = 37;

/** A quiet household: the regions still, food for every season, no roles; `rotation` arranged and rest days set before the first tick. */
function household(unity: number, rotation: readonly RtWorship[], rest = true, seed = QUIET, open: Parameters<typeof stillRegions>[1] = []): RtState {
  const base = stillRegions(allExplored(newRtGame(seed)), open);
  const s = patchRt(base, { unity, stock: { ...base.stock, larder: 100000 } });
  return acting(s, { type: 'set_worship', rotation: [...rotation] }, { type: 'set_rest', on: rest });
}

/**
 * Plays `seasons` seasons, carrying out the actions given for a tick (and the patches given for a
 * tick) before it; unity after each season's end, the events, and the season whose end failed.
 */
function seasons(
  start: RtState,
  count: number,
  actions: Readonly<Record<number, readonly RtAction[]>> = {},
  patches: Readonly<Record<number, (s: RtState) => RtState>> = {},
): { unity: number[]; events: { tick: number; event: RtEvent }[]; failed: { season: number; id: string } | null; state: RtState } {
  let s = start;
  const unity: number[] = [];
  const events: { tick: number; event: RtEvent }[] = [];
  while (s.tick < count * SEASON_TICKS) {
    const patch = patches[s.tick];
    if (patch) s = patch(s);
    for (const action of actions[s.tick] ?? []) {
      const done = act(s, action);
      if (!done.ok) throw new Error(`${action.type} at ${s.tick}: ${done.reason}`);
      s = done.state;
    }
    const r = tick(s);
    if (!r.ok) return { unity, events, failed: { season: Math.floor(s.tick / SEASON_TICKS), id: r.failure.id }, state: s };
    for (const event of r.events) events.push({ tick: s.tick, event });
    if (endsSeason(s.tick)) unity.push(r.state.unity);
    s = r.state;
  }
  return { unity, events, failed: null, state: s };
}

/** The unity after each season's end from `start`, adding `gain(k)` at the end of season k, capped at 100 (a list worked out by the rules' numbers). */
function expected(start: number, count: number, gain: (k: number) => number): number[] {
  const out: number[] = [];
  let u = start;
  for (let k = 0; k < count; k++) {
    u = Math.min(100, u + gain(k));
    out.push(u);
  }
  return out;
}

const named = (k: number, loss = 5) => (k === 23 ? -loss : 0);

describe('rules section 7: the worship evening and rest counted from the evenings held, over twelve years', () => {
  it('an evening arranged from the start, two formats in rotation, rest on: +2 every season', () => {
    // Evenings: account (season 0, the first: different), prayer (11), account (23), prayer (35): each
    // in another format than the one before, so +2 every season; −5 at the end of season 23.
    // From 5: 7, 9, …, 51 at the end of season 22; 48 at 23; then +2 to 96 at the end of season 47.
    const { unity, events, failed } = seasons(household(5, [ACCOUNT, PRAYER]), 48);
    expect(failed).toBeNull();
    expect(unity).toEqual(expected(5, 48, (k) => 2 + named(k)));
    expect([unity[22], unity[23], unity[47]]).toEqual([51, 48, 96]);
    expect(events.filter((e) => e.event.id === 'worship').map((e) => [e.tick / SEASON_TICKS, e.event.params.format])).toEqual([
      [0, 'account'],
      [11, 'prayer'],
      [23, 'account'],
      [35, 'prayer'],
      [47, 'account'],
    ]);
  });

  it('a single format: +2 until the second evening, +1 from it', () => {
    // The first evening counts as different (+2 for seasons 0 to 10); the second, at season 11, and
    // every later one have the same format (+1). From 5: 27 at the end of season 10; 39 at 22; 35 at
    // 23; 59 at 47.
    const { unity, failed } = seasons(household(5, [ACCOUNT]), 48);
    expect(failed).toBeNull();
    expect(unity).toEqual(expected(5, 48, (k) => (k < 11 ? 2 : 1) + named(k)));
    expect([unity[10], unity[22], unity[23], unity[47]]).toEqual([27, 39, 35, 59]);
  });

  it('none arranged: neglected from the first season with tier 1’s run, until unity is lost', () => {
    // Rest on (kept, 0). Worship neglected from season 0: −3, −5, then −7 each season. From 95:
    // 92, 87, 80, 73, 66, 59, 52, 45, 38, 31, 24, 17, 10, 3; at the end of season 14 it reaches 0.
    const { unity, failed } = seasons(household(95, []), 48);
    expect(unity).toEqual([92, 87, 80, 73, 66, 59, 52, 45, 38, 31, 24, 17, 10, 3]);
    expect(failed).toEqual({ season: 14, id: 'unity_lost' });
  });

  it('rest off: neglected from the first season with tier 1’s run, against the evening’s +2', () => {
    // Evening +2 every season; rest −4, −5, then −6: 93, 90, then −4 each season down to 6 at the end
    // of season 22; at 23 the named event as well: 6 + 2 − 6 − 5 < 0, unity is lost.
    const { unity, failed, events } = seasons(household(95, [ACCOUNT, PRAYER], false), 48);
    expect(unity).toEqual(expected(95, 23, (k) => 2 - (k === 0 ? 4 : k === 1 ? 5 : 6)));
    expect([unity[0], unity[1], unity[2], unity[22]]).toEqual([93, 90, 86, 6]);
    expect(failed).toEqual({ season: 23, id: 'unity_lost' });
    // With rest off the family still comes home for the evening, and does not rest.
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick)).toEqual([0, 11 * SEASON_TICKS, 23 * SEASON_TICKS]);
  });
});

describe('rules section 7: prepared for the 48 seasons after a `prepare` evening, and no longer', () => {
  it('halves the named event’s loss and a region next to home becoming unsafe while prepared for violence', () => {
    // Rotation: prepare for violence (season 0), account (11), retell (23), prayer (35), prepare for
    // ridicule (47); all different: +2 a season. Prepared for violence in seasons 1 to 48.
    // The named event at 23: −2. The test makes the northern hills threatened until the end of season
    // 48 and the southern hills until 49 (both next to home): −1 at 48 (prepared), −2 at 49 (no longer).
    // From 1: 47 at the end of 22; 47 at 23; 95 at 47; 96 at 48; 96 at 49.
    const threaten = (s: RtState) =>
      patchRt(s, {
        regions: s.regions.map((r) =>
          r.id === 'northern_hills' ? { ...r, status: 'threatened', changeAt: 48, named: false } : r.id === 'southern_hills' ? { ...r, status: 'threatened', changeAt: 49, named: false } : r,
        ),
      });
    const { unity, failed, events } = seasons(household(1, [PREPARE_VIOLENCE, ACCOUNT, RETELL, PRAYER, PREPARE_RIDICULE]), 50, {}, { [47 * SEASON_TICKS]: threaten });
    expect(failed).toBeNull();
    expect(unity).toEqual(expected(1, 50, (k) => 2 + named(k, 2) - (k === 48 ? 1 : 0) - (k === 49 ? 2 : 0)));
    expect([unity[22], unity[23], unity[47], unity[48], unity[49]]).toEqual([47, 47, 95, 96, 96]);
    // (The eastern plain, safe again some seasons after the named event, may become unsafe once more: it is not next to home.)
    const nextToHome = getMap().regionNeighbours.home_valley as readonly string[];
    expect(events.filter((e) => e.event.id === 'region_unsafe' && nextToHome.includes(e.event.params.region as string)).map((e) => [Math.floor(e.tick / SEASON_TICKS), e.event.params.region])).toEqual([
      [48, 'northern_hills'],
      [49, 'southern_hills'],
    ]);
  });

  it('halves ridicule after a warning while prepared for ridicule, and no longer', () => {
    // Seed 2968: no disagreement, and river_bend, where the settlement is, stays safe; shem's warnings
    // there meet ridicule in seasons 45 and 50 (the first sent so that he is back before the evening of
    // season 47 is due; each sent 450 ticks before its season begins, so that he is there early in it). Rotation: prepare for ridicule (0), account (11), retell (23), prayer (35),
    // prepare for violence (47): prepared for ridicule in seasons 1 to 48. All different: +2.
    // The named event at 23: −5 (not prepared for violence). Ridicule in 45: −1; in 50: −3.
    // From 1: 47 at the end of 22; 44 at 23; 86 at 44; 87 at 45; 95 at 49; 94 at 50.
    const warn: RtAction = { type: 'order', member: 'shem', order: { kind: 'warn', settlement: 187 } };
    const start = household(1, [PREPARE_RIDICULE, ACCOUNT, RETELL, PRAYER, PREPARE_VIOLENCE], true, 2968, ['river_bend']);
    const { unity, failed, events } = seasons(start, 51, { [45 * SEASON_TICKS - 450]: [warn], [50 * SEASON_TICKS - 450]: [warn] });
    expect(failed).toBeNull();
    const responses = events.filter((e) => e.event.id === 'warn_response').map((e) => [Math.floor(e.tick / SEASON_TICKS), e.event.params.kind, e.event.params.member]);
    expect(responses).toEqual([
      [45, 'ridicule', 'shem'],
      [50, 'ridicule', 'shem'],
    ]);
    expect(unity).toEqual(expected(1, 51, (k) => 2 - (k === 23 ? 5 : 0) - (k === 45 ? 1 : 0) - (k === 50 ? 3 : 0)));
    expect([unity[22], unity[23], unity[44], unity[45], unity[49], unity[50]]).toEqual([47, 44, 86, 87, 95, 94]);
  });

  it('weighs ridicule once in a season, and is prepared through the season preparedUntil names, not after (at the season’s end)', () => {
    const s = patchRt(withoutRoutine(newRtGame(QUIET)), { tick: lastTickOf(10), ridiculed: true, unity: 50 });
    const unityAfter = (state: RtState) => {
      const r = endSeason(state);
      if (!r.ok) throw new Error('failed');
      return r.state.unity;
    };
    // Kept, same format: +1. Ridicule: −3, or −1 while prepared.
    expect(unityAfter(s)).toBe(50 + 1 - 3);
    expect(unityAfter(patchRt(s, { preparedUntil: { ridicule: 10, violence: -1 } }))).toBe(50 + 1 - 1);
    expect(unityAfter(patchRt(s, { preparedUntil: { ridicule: 9, violence: 99 } }))).toBe(50 + 1 - 3);
    // The yes-or-no starts again with the next season.
    const r = endSeason(s);
    expect(r.ok && r.state.ridiculed).toBe(false);
  });
});

describe('rules section 7: a disagreement left open, and one talked through', () => {
  // Seed 187: a disagreement begins at the end of season 2, and none is drawn again from season 4 to 47.
  const start = () => household(1, [ACCOUNT, PRAYER], true, 187);

  it('costs 2 a season from the season it begins while it is left open', () => {
    // +2 a season; −2 from season 2 on (the season it begins included): flat from there. From 5: 7,
    // 9, 9 … 9; 4 at 23; 4 to 47.
    const { unity, failed, events } = seasons(patchRt(start(), { unity: 5 }), 48);
    expect(failed).toBeNull();
    expect(events.filter((e) => e.event.id === 'disagreement').map((e) => Math.floor(e.tick / SEASON_TICKS))).toEqual([2]);
    expect(unity).toEqual(expected(5, 48, (k) => 2 - (k >= 2 ? 2 : 0) + named(k)));
    expect([unity[1], unity[2], unity[22], unity[23], unity[47]]).toEqual([9, 9, 9, 4, 4]);
  });

  it('ends with +2 and no loss in the season it is talked through, the couples at home for TALK_TICKS', () => {
    // Talked through in season 3 (taken at its first tick): −2 at 2 (it begins), +2 +2 at 3, then +2.
    // From 5: 7, 9, 9, 13, 15, … 51 at 22, 48 at 23, 96 at 47.
    const { unity, failed, events } = seasons(patchRt(start(), { unity: 5 }), 48, { [3 * SEASON_TICKS]: [{ type: 'talk' }] });
    expect(failed).toBeNull();
    const resolved = events.filter((e) => e.event.id === 'disagreement_resolved');
    expect(resolved).toHaveLength(1);
    expect(Math.floor((resolved[0]?.tick ?? 0) / SEASON_TICKS)).toBe(3);
    expect(unity).toEqual(expected(5, 48, (k) => 2 - (k === 2 ? 2 : 0) + (k === 3 ? 2 : 0) + named(k)));
    expect([unity[2], unity[3], unity[22], unity[23], unity[47]]).toEqual([9, 13, 51, 48, 96]);
    // The four of the two couples sat together at home for TALK_TICKS, the others went on.
    const d = events.find((e) => e.event.id === 'disagreement')?.event.params;
    expect(resolved[0]?.event.params).toEqual({ couple_a: d?.couple_a, couple_b: d?.couple_b });
  });
});

describe('rules section 7: Lamech’s death, with comfort and without', () => {
  // The coating is the current stage from the start: Lamech's death is told at the end of season 0.
  const atCoating = () => {
    const g = atStage(newGame(QUIET), 'coating');
    return patchRt(household(30, [ACCOUNT]), { design: g.design, built: g.built, passed: g.passed });
  };

  it('costs 20, never halved; no comfort taken', () => {
    // Single format: +2 for seasons 0 to 10, +1 from 11. From 30: 12 at the end of season 0 (−20);
    // 32 at 10; 44 at 22; 43 at 23 (the named event halved: prepared); 67 at 47.
    const { unity, failed, events } = seasons(patchRt(atCoating(), { preparedUntil: { ridicule: 99, violence: 99 } }), 48);
    expect(failed).toBeNull();
    expect(events.filter((e) => e.event.id === 'lamech_death').map((e) => e.tick)).toEqual([lastTickOf(0)]);
    // Prepared for both topics all along here: the named event is halved (−2), the death is not.
    expect(unity).toEqual(expected(30, 48, (k) => (k < 11 ? 2 : 1) - (k === 0 ? 20 : 0) + named(k, 2)));
    expect([unity[0], unity[10], unity[22], unity[23], unity[47]]).toEqual([12, 32, 44, 43, 67]);
  });

  it('gives +8 at each of the two season ends the family spends together, counted from when the last one is home', () => {
    // Comfort taken at the first tick of season 1: everybody is home, so the two seasons together
    // run from tick 300 to 900 and hold the ends of seasons 1 and 2. From 30: 12, 22, 32, then 48 at
    // 10, 60 at 22, 56 at 23 (the named event, not prepared), 80 at 47.
    const { unity, failed, state } = seasons(atCoating(), 48, { [SEASON_TICKS]: [{ type: 'comfort' }] });
    expect(failed).toBeNull();
    expect(unity).toEqual(expected(30, 48, (k) => (k < 11 ? 2 : 1) - (k === 0 ? 20 : 0) + (k === 1 || k === 2 ? 8 : 0) + named(k)));
    expect([unity[0], unity[1], unity[2], unity[10], unity[22], unity[23], unity[47]]).toEqual([12, 22, 32, 48, 60, 56, 80]);
    expect(state.comfort).toEqual({ stage: 'done', ends: 3 * SEASON_TICKS });
  });

  it('can be taken only in the two seasons after the death, and once', () => {
    const s = atCoating();
    expect(act(s, { type: 'comfort' })).toEqual({ ok: false, reason: 'comfort_not_possible' });
    const died = seasons(s, 1).state;
    expect(died.lamechDeathSeason).toBe(0);
    expect(act(died, { type: 'comfort' }).ok).toBe(true);
    expect(act(patchRt(died, { tick: 2 * SEASON_TICKS + 299 }), { type: 'comfort' }).ok).toBe(true);
    expect(act(patchRt(died, { tick: 3 * SEASON_TICKS }), { type: 'comfort' })).toEqual({ ok: false, reason: 'comfort_not_possible' });
    const taken = acting(died, { type: 'comfort' });
    expect(act(taken, { type: 'comfort' })).toEqual({ ok: false, reason: 'comfort_not_possible' });
    expect(act(died, { type: 'talk' })).toEqual({ ok: false, reason: 'no_disagreement' });
  });
});

describe('rules section 12: the unity word', () => {
  it('is told when it changes at a season’s end', () => {
    const { events } = seasons(household(96, []), 3);
    // 96 (close) − 3 = 93 (steady): told; − 5 = 88: still steady.
    expect(events.filter((e) => e.event.id === 'unity_word').map((e) => [Math.floor(e.tick / SEASON_TICKS), e.event.params.word])).toEqual([[0, 'steady']]);
  });
});

/*
 * Step 32d's review: the season engine's tests of ridicule near a settlement (unity.test.ts and decision-60.test.ts at cf51d0b8) went
 * with it, and the rule's place in real time (season.ts, step 1) had no test of its own. The same numbers as there: the violence level
 * 60, so the chance is 60 ÷ 100 × 0.3; −2, −1 while prepared for ridicule; season 1's draws; seeds 1 to 40.
 */
describe('rules section 12: ridicule near a settlement', () => {
  const NEAR_CHANCE = (60 / 100) * 0.3;
  /** Season 1 about to end, the level at 60 with the named events past, unity 50; nobody ridiculed and nobody near unless set. */
  const seasonEnd = (seed: number, changes: Partial<RtState> = {}): RtState =>
    patchRt(withoutRoutine(newRtGame(seed)), { tick: lastTickOf(1), violence: 60, namedEvents: 4, unity: 50, ridiculed: false, nearSettlement: false, ...changes });
  const ended = (state: RtState): { unity: number; events: readonly RtEvent[] } => {
    const r = endSeason(state);
    if (!r.ok) throw new Error(`failed: ${r.failure.id}`);
    return { unity: r.state.unity, events: r.events };
  };
  const told = (events: readonly RtEvent[]) => events.filter((e) => e.id === 'settlement_ridicule');

  it('ridicule near a settlement: chance level ÷ 100 × 0.3 when someone worked within 40 m of one in the season; −2, −1 prepared', () => {
    let hit = 0;
    let missed = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const away = ended(seasonEnd(seed));
      const near = ended(seasonEnd(seed, { nearSettlement: true }));
      const prepared = ended(seasonEnd(seed, { nearSettlement: true, preparedUntil: { ridicule: 5, violence: -1 } }));
      // Nobody near: never.
      expect(told(away.events), `seed ${seed}`).toEqual([]);
      const expected = draw(seed, 1, 'settlement_ridicule', 0) < NEAR_CHANCE;
      if (expected) {
        hit++;
        expect(told(near.events), `seed ${seed}`).toEqual([{ id: 'settlement_ridicule', params: { variant: drawInt(seed, 1, 'settlement_ridicule_variant', 0, 0, 2) } }]);
        expect(away.unity - near.unity, `seed ${seed}`).toBe(2);
        expect(prepared.unity - near.unity, `seed ${seed}`).toBe(1);
        expect(told(prepared.events), `seed ${seed}`).toEqual(told(near.events));
      } else {
        missed++;
        expect(told(near.events), `seed ${seed}`).toEqual([]);
        expect(near.unity, `seed ${seed}`).toBe(away.unity);
        expect(prepared.unity, `seed ${seed}`).toBe(away.unity);
      }
    }
    expect(hit).toBeGreaterThan(0);
    expect(missed).toBeGreaterThan(0);
  });

  it('ridicule near a settlement is another cause than ridicule after a warning, and keeps its own −2 (decision 60)', () => {
    let both = 0;
    for (let seed = 1; seed <= 200 && both < 3; seed++) {
      if (!(draw(seed, 1, 'settlement_ridicule', 0) < (80 / 100) * 0.3)) continue;
      const at = (changes: Partial<RtState>) => ended(seasonEnd(seed, { violence: 80, unity: 60, ...changes }));
      const neither = at({});
      const warned = at({ ridiculed: true });
      const near = at({ nearSettlement: true });
      const all = at({ ridiculed: true, nearSettlement: true });
      expect(told(all.events), `seed ${seed}`).toHaveLength(1);
      expect(neither.unity - warned.unity, `seed ${seed}`).toBe(3);
      expect(neither.unity - near.unity, `seed ${seed}`).toBe(2);
      expect(warned.unity - all.unity, `seed ${seed}`).toBe(2);
      expect(near.unity - all.unity, `seed ${seed}`).toBe(3);
      both++;
    }
    expect(both).toBe(3);
  });

  it('who works near a settlement: within 40 m of one counts (tar pit 213), three steps away does not (pits 214 and 237), nor does a warner at it', () => {
    const map = getMap();
    const nearest = (h: number) => Math.min(...map.settlements.map((x) => distanceMm(centreOf(h), centreOf(x))));
    expect(nearest(213)).toBeLessThanOrEqual(SETTLEMENT_NEAR_MM);
    for (const far of [214, 237]) expect(nearest(far)).toBeGreaterThan(SETTLEMENT_NEAR_MM);
    // Seed 2968, the far uplands open: Shem gathers tar at a pit of the uplands for most of season 0 (no season's end in the run).
    for (const [pit, near] of [[213, true], [214, false], [237, false]] as const) {
      const open = withoutRoutine(stillRegions(allExplored(newRtGame(2968)), ['far_uplands']));
      const start = withMembers(acting(patchRt(open, { stock: { ...open.stock, larder: 500 } }), { type: 'set_role', member: 'shem', role: 'tar_gatherer', zone: centreOf(pit) }), { shem: { where: at(pit), route: [] } });
      let worked = 0;
      play(start, SEASON_TICKS - 10, {}, (_before, after) => {
        const shem = member(after, 'shem');
        if (shem.doing === 'gather_tar' && shem.where.kind === 'place' && shem.where.hex === pit) worked++;
        expect(after.nearSettlement, `pit ${pit}, tick ${after.tick}`).toBe(near && worked > 0);
      });
      expect(worked, `pit ${pit}`).toBeGreaterThan(500);
    }
    // Noah warns at river_bend's settlement and comes home; nobody else works: the season's yes or no stays no.
    const open = withoutRoutine(stillRegions(allExplored(newRtGame(2968)), ['river_bend']));
    const sent = acting(patchRt(open, { stock: { ...open.stock, larder: 500 } }), { type: 'order', member: 'noah', order: { kind: 'warn', settlement: 187 } });
    let warned = false;
    let back = false;
    play(sent, sent.tick + 3000, {}, (_before, after, events) => {
      if (events.some((e) => e.id === 'warn_response')) warned = true;
      if (warned && member(after, 'noah').order === null) back = true;
      expect(after.nearSettlement, `tick ${after.tick}`).toBe(false);
    });
    expect([warned, back]).toEqual([true, true]);
  });
});
