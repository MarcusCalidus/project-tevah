import { describe, expect, it } from 'vitest';
import { CAREFUL, POLICIES } from '../../../../tools/campaign/rt-policy.ts';
import { tickRunDriver } from '../../../../tools/campaign/tick-driver.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { rtEngine } from '../../../../src/sim/rt/index.ts';
import { comfortPossible } from '../../../../src/sim/rt/routine.ts';
import { comfortCost, eveningCost } from '../../../../src/sim/rt/staycost.ts';
import type { RtStayCost } from '../../../../src/sim/rt/staycost.ts';
import type { RtAction, RtState, RtWorship } from '../../../../src/sim/rt/types.ts';
import { ACCOUNT, LONG_PLAY_MS, PRAYER } from './helpers.ts';
import { playedCost } from './stay-real.ts';

/*
 * Decision 204: what a stay at home would cost of a harvest or a sowing, before the player chooses.
 * The states are taken from the campaigns of the harness's players, where the choice comes up.
 */

const NO_WORSHIP = POLICIES.find((p) => p.name === 'no_worship');
if (!NO_WORSHIP) throw new Error('no_worship');

/** The careless player who keeps no evening, on a seed: the state in which it arranges the evening (its own choice), with its rotation; and states sampled every `every` ticks before it in which arranging one would call the family home at once. */
function careless(seed: number, every = 0): { state: RtState; rotation: readonly RtWorship[]; samples: RtState[] } {
  let found: { state: RtState; rotation: readonly RtWorship[] } | null = null;
  const samples: RtState[] = [];
  const session = tickRunDriver(NO_WORSHIP as NonNullable<typeof NO_WORSHIP>, () => ({
    tick(before) {
      const r = before.routine;
      if (found === null && every > 0 && before.tick % every === 0 && !r.worshipKept && r.rotation.length === 0 && r.stay === 'none') samples.push(before);
    },
    acted(before, _after, action) {
      if (found === null && action.type === 'set_worship') found = { state: before, rotation: action.rotation };
    },
  })).open(seed, 40 * 4);
  while (found === null && session.advance().status === 'playing');
  if (found === null) throw new Error(`seed ${seed}: no evening arranged`);
  return { ...(found as { state: RtState; rotation: readonly RtWorship[] }), samples };
}

/** The careful player on a seed, up to Lamech's death: the states every `every` ticks in which comfort can be taken. */
function comfortStates(seed: number, every: number): RtState[] {
  const states: RtState[] = [];
  let done = false;
  const session = tickRunDriver(CAREFUL, () => ({
    tick(before) {
      if (comfortPossible(before)) {
        if (before.tick % every === 0) states.push(before);
      } else if (states.length > 0) done = true;
    },
  })).open(seed, 60 * 4);
  while (!done && session.advance().status === 'playing');
  return states;
}

/** The answer as season, year and fields (the amount is held separately, with a tolerance). */
const shape = (c: RtStayCost | null) => ({
  harvest: c?.harvest ? [c.harvest.season, c.harvest.year, c.harvest.fields] : null,
  sowing: c?.sowing ? [c.sowing.season, c.sowing.year, c.sowing.fields] : null,
});

/**
 * The cost and the play agree: the same seasons and fields, the amounts within a fifth of the larger and
 * one unit more. The amount is played at the pace the view allows (the lowest of each word and level),
 * the play at the real one: over 985 states of twenty campaigns the amounts differed by up to 6.2.
 */
function agrees(state: RtState, action: RtAction, cost: RtStayCost | null, share = 0.2, unit = 1): void {
  const played = playedCost(state, action);
  expect(played.comparable, `tick ${state.tick}`).toBe(true);
  expect(shape(cost), `tick ${state.tick}`).toEqual({
    harvest: played.harvest ? [played.harvest.season, played.harvest.year, played.harvest.fields] : null,
    sowing: played.sowing ? [played.sowing.season, played.sowing.year, played.sowing.fields] : null,
  });
  for (const kind of ['harvest', 'sowing'] as const) {
    const said = cost?.[kind]?.amount ?? 0;
    const got = played[kind]?.amount ?? 0;
    expect(Math.abs(said - got), `${kind} at tick ${state.tick}: said ${said}, played ${got}`).toBeLessThanOrEqual(share * Math.max(said, got) + unit);
  }
}

describe('decision 204: where it says a harvest or a sowing is lost, playing loses it', () => {
  it('U58 (4): seed 5, the careless player arranges the evening at the start of the harvest of year 4: two fields kept from it', { timeout: LONG_PLAY_MS }, () => {
    const { state, rotation } = careless(5);
    expect(state.tick).toBe(8400);
    const cost = eveningCost(state, rotation);
    expect(cost).toMatchObject({ harvest: { when: 'this', season: 'harvest', year: 4, fields: 2 }, sowing: null, home: 8750, back: 9041 });
    expect(cost?.harvest?.amount).toBeGreaterThan(30);
    agrees(state, { type: 'set_worship', rotation }, cost);
    // On the engine's surface, the same answer; pure: the state is not changed, and asked again it says the same.
    const text = JSON.stringify(state);
    expect(rtEngine.eveningCost(state, rotation)).toEqual(cost);
    expect(JSON.stringify(state)).toBe(text);
    expect(eveningCost(JSON.parse(text) as RtState, rotation)).toEqual(cost);
  });

  it('seed 1: the evening arranged at the start of the sowing of year 4 keeps two fields from it', { timeout: LONG_PLAY_MS }, () => {
    const { state, rotation } = careless(1);
    expect(state.tick).toBe(7200);
    const cost = eveningCost(state, rotation);
    expect(cost).toMatchObject({ harvest: null, sowing: { when: 'this', season: 'sowing', year: 4, fields: 2 } });
    agrees(state, { type: 'set_worship', rotation }, cost);
  });

  it('seed 8: the evening arranged at the start of the growing season costs neither, and playing loses neither', { timeout: LONG_PLAY_MS }, () => {
    const { state, rotation } = careless(8);
    expect(state.tick).toBe(7800);
    expect(eveningCost(state, rotation)).toBeNull();
    agrees(state, { type: 'set_worship', rotation }, null);
  });

  it('U58 (3): seed 1, comfort after Lamech’s death taken in the sowing keeps the family from it, and later in the season from the harvest after it too', { timeout: LONG_PLAY_MS }, () => {
    const states = comfortStates(1, 300);
    expect(states.length).toBeGreaterThan(3);
    const first = states[0] as RtState;
    const cost = comfortCost(first);
    expect(cost).toMatchObject({ sowing: { when: 'this', season: 'sowing', fields: 1 }, harvest: null });
    expect(rtEngine.comfortCost(first)).toEqual(cost);
    agrees(first, { type: 'comfort' }, cost);
    // Half a season later: the sowing this season and the harvest that follows.
    const later = states.find((s) => comfortCost(s)?.harvest?.when === 'next' && comfortCost(s)?.sowing?.when === 'this');
    expect(later).toBeDefined();
    agrees(later as RtState, { type: 'comfort' }, comfortCost(later as RtState));
    // Not possible: null.
    expect(comfortCost({ ...first, comfort: { stage: 'done', ends: first.tick } })).toBeNull();
  });
});

describe('decision 204: a sweep of states, the answer held against play', () => {
  it('the evening, every 300 ticks of two careless campaigns, and comfort every 100 ticks of its window: the same seasons and fields as play', { timeout: 4 * LONG_PLAY_MS }, () => {
    const cases: { state: RtState; action: RtAction; cost: RtStayCost | null }[] = [];
    for (const seed of [2, 3]) {
      for (const s of careless(seed, 300).samples) {
        const rotation = [ACCOUNT, PRAYER];
        cases.push({ state: s, action: { type: 'set_worship', rotation }, cost: eveningCost(s, rotation) });
      }
    }
    for (const s of comfortStates(2, 100)) cases.push({ state: s, action: { type: 'comfort' }, cost: comfortCost(s) });
    let neither = 0;
    let lost = 0;
    let compared = 0;
    for (const c of cases) {
      if (!playedCost(c.state, c.action).comparable) continue;
      compared++;
      if (c.cost === null) neither++;
      else lost++;
      agrees(c.state, c.action, c.cost);
    }
    expect(compared).toBeGreaterThan(30);
    expect(neither).toBeGreaterThan(3);
    expect(lost).toBeGreaterThan(3);
  });
});

describe('decision 204: the answer itself', () => {
  it('is plain data in ids and numbers, frozen, and the first season of each kind', { timeout: LONG_PLAY_MS }, () => {
    const { state, rotation } = careless(5);
    const cost = eveningCost(state, rotation);
    expect(Object.isFrozen(cost)).toBe(true);
    expect(JSON.parse(JSON.stringify(cost))).toEqual(cost);
    expect(Object.keys(cost ?? {}).sort()).toEqual(['back', 'harvest', 'home', 'sowing']);
    expect(Object.keys(cost?.harvest ?? {}).sort()).toEqual(['amount', 'fields', 'season', 'when', 'year']);
    // A season's start is the first tick that counts it as `this`.
    expect(Math.floor(state.tick / SEASON_TICKS) * SEASON_TICKS).toBe(state.tick);
    // A refused rotation (an entry twice): null.
    expect(eveningCost(state, [ACCOUNT, ACCOUNT])).toBeNull();
  });
});
