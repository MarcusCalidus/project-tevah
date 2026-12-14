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
import { practiceLevel, toolWordOf, unityWordOf } from '../../../../src/sim/work.ts';
import { deepFreeze } from '../../../../src/sim/world.ts';
import { playedCost } from './stay-real.ts';

/*
 * Decision 204: what a stay at home would cost of a harvest, a sowing or (the review of step 22g)
 * tending, before the player chooses. The states are taken from the campaigns of the harness's players,
 * where the choice comes up.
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
  tending: c?.tending ? [c.tending.season, c.tending.year, c.tending.fields] : null,
});

/**
 * The cost and the play agree: the same seasons and fields, the amounts within a fifth of the larger and
 * one unit more. The amount is played at the pace the view allows (the lowest of each word and level),
 * the play at the real one: over 985 states of twenty campaigns the amounts differed by up to 6.2.
 */
function agrees(state: RtState, action: RtAction, cost: RtStayCost | null, share = 0.2, unit = 1, kinds: readonly ('harvest' | 'sowing' | 'tending')[] = ['harvest', 'sowing', 'tending']): void {
  const played = playedCost(state, action, kinds.map((k) => (k === 'tending' ? 'growing' : k)));
  expect(played.comparable, `tick ${state.tick}`).toBe(true);
  const told = shape(cost);
  const loss = { harvest: played.harvest, sowing: played.sowing, tending: played.growing };
  for (const kind of kinds) {
    const p = loss[kind];
    expect(told[kind], `${kind} at tick ${state.tick}`).toEqual(p ? [p.season, p.year, p.fields] : null);
  }
  for (const kind of kinds) {
    const said = cost?.[kind]?.amount ?? 0;
    const got = played[kind === 'tending' ? 'growing' : kind]?.amount ?? 0;
    expect(Math.abs(said - got), `${kind} at tick ${state.tick}: said ${said}, played ${got}`).toBeLessThanOrEqual(share * Math.max(said, got) + unit);
  }
}

describe('decision 204: where it says a harvest, a sowing or tending is lost, playing loses it', () => {
  it('U58 (4): seed 5, the careless player arranges the evening at the start of the harvest of year 4: two fields kept from it', { timeout: LONG_PLAY_MS }, () => {
    const { state, rotation } = careless(5);
    expect(state.tick).toBe(8400);
    const cost = eveningCost(state, rotation);
    expect(cost).toMatchObject({ harvest: { when: 'this', season: 'harvest', year: 4, fields: 2 }, sowing: null, tending: null, home: 8750, back: 9041 });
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
    // Without the evening this player's household fails at the end of that growing season (unity lost),
    // so play can hold the sowing and the harvest only.
    agrees(state, { type: 'set_worship', rotation }, cost, 0.2, 1, ['harvest', 'sowing']);
  });

  it('seed 8: the evening arranged at the start of the growing season keeps two fields from tending (the review of step 22g), and playing loses that crop', { timeout: LONG_PLAY_MS }, () => {
    const { state, rotation } = careless(8);
    expect(state.tick).toBe(7800);
    const cost = eveningCost(state, rotation);
    expect(cost).toMatchObject({ harvest: null, sowing: null, tending: { when: 'this', season: 'growing', year: 4, fields: 2 } });
    // About 17 of the 42 the two fields would carry without the stay: two fifths of the coming harvest's crop.
    expect(cost?.tending?.amount).toBeGreaterThan(15);
    expect(cost?.tending?.amount).toBeLessThan(20);
    agrees(state, { type: 'set_worship', rotation }, cost);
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
  /*
   * The review of step 22g: over these states (53 comparable when it was written), tending was told in
   * 17: in 3 as the only cost, in 14 with a harvest or a sowing; the play agreed on all of them.
   */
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
    let tendingOnly = 0;
    let tendingWith = 0;
    for (const c of cases) {
      if (!playedCost(c.state, c.action).comparable) continue;
      compared++;
      if (c.cost === null) neither++;
      else lost++;
      if (c.cost?.tending) {
        if (c.cost.harvest || c.cost.sowing) tendingWith++;
        else tendingOnly++;
      }
      agrees(c.state, c.action, c.cost);
    }
    expect(compared).toBeGreaterThan(30);
    expect(neither).toBeGreaterThan(3);
    expect(lost).toBeGreaterThan(3);
    expect(tendingOnly).toBeGreaterThan(0);
    expect(tendingWith).toBeGreaterThan(3);
  });
});

describe('decision 204: the answer itself', () => {
  it('is plain data in ids and numbers, frozen, and the first season of each kind', { timeout: LONG_PLAY_MS }, () => {
    const { state, rotation } = careless(5);
    const cost = eveningCost(state, rotation);
    expect(Object.isFrozen(cost)).toBe(true);
    expect(JSON.parse(JSON.stringify(cost))).toEqual(cost);
    expect(Object.keys(cost ?? {}).sort()).toEqual(['back', 'harvest', 'home', 'sowing', 'tending']);
    expect(Object.keys(cost?.harvest ?? {}).sort()).toEqual(['amount', 'fields', 'season', 'when', 'year']);
    // A season's start is the first tick that counts it as `this`.
    expect(Math.floor(state.tick / SEASON_TICKS) * SEASON_TICKS).toBe(state.tick);
    // A refused rotation (an entry twice): null.
    expect(eveningCost(state, [ACCOUNT, ACCOUNT])).toBeNull();
  });
});

/** The highest value from `value` up (in steps of `step`, to `max`) that `band` puts in the same band: a hidden value moved inside its word or level. */
function topOf(value: number, band: (v: number) => unknown, step: number, max: number): number {
  const b = band(value);
  let v = value;
  while (v + step <= max && band(v + step) === b) v += step;
  return v;
}

/** Every value the view hides moved, one at a time and all at once, each inside what the view tells of it (rules section 17). */
function hiddenMoved(s: RtState): [string, RtState][] {
  const season = Math.floor(s.tick / SEASON_TICKS);
  const prepared = (until: number) => (until >= season ? until + 30 : until - 7);
  const warned = (m: RtState['members'][number]) => ({ lastWarnSeason: m.lastWarnSeason - 5 });
  const practised = (m: RtState['members'][number]) => ({ practice: Object.fromEntries(Object.entries(m.practice).map(([g, p]) => [g, topOf(p, practiceLevel, 0.25, p + 50)])) as typeof m.practice });
  const moved: [string, Partial<RtState>][] = [
    ['unity', { unity: topOf(s.unity, unityWordOf, 0.25, 100) }],
    ['seed', { seed: s.seed + 977 }],
    ['violence', { violence: s.violence + 3 }],
    ['last warning', { lastWarnSeason: s.lastWarnSeason - 5, members: s.members.map((m) => ({ ...m, ...warned(m) })) }],
    ['unsafe regions’ times', { regions: s.regions.map((r) => (r.status === 'unsafe' ? { ...r, changeAt: r.changeAt + 5 } : r)) }],
    ['prepared', { preparedUntil: { ridicule: prepared(s.preparedUntil.ridicule), violence: prepared(s.preparedUntil.violence) } }],
    ['neglect', { worshipNeglect: s.worshipNeglect + 3, restNeglect: s.restNeglect + 2 }],
    ['named events', { namedEvents: s.namedEvents + 1 }],
    ['practice', { members: s.members.map((m) => ({ ...m, ...practised(m) })) }],
    ['tools', { tools: Object.fromEntries(Object.entries(s.tools).map(([set, c]) => [set, topOf(c, toolWordOf, 0.25, 100)])) as typeof s.tools }],
  ];
  const all: RtState = { ...s, ...Object.assign({}, ...moved.map(([, change]) => change)), members: s.members.map((m) => ({ ...m, ...warned(m), ...practised(m) })) };
  return [...moved.map(([name, change]): [string, RtState] => [name, { ...s, ...change }]), ['all at once', all]];
}

describe('decision 204: the answer tells nothing hidden', () => {
  /*
   * The review of step 22g, as for the outlook: a spread of states from a careless campaign (the evening)
   * and a careful one (comfort), every value the view hides moved inside what the view tells, and the
   * answer is the same; the input is not changed, and a frozen input gives the same answer.
   */
  it('the same answer whatever the hidden values, from an unchanged input that may be frozen', { timeout: 4 * LONG_PLAY_MS }, () => {
    const cases: { state: RtState; cost: (s: RtState) => RtStayCost | null }[] = [];
    const rotation = [ACCOUNT, PRAYER];
    for (const s of careless(5, 900).samples) cases.push({ state: s, cost: (x) => eveningCost(x, rotation) });
    for (const s of comfortStates(1, 300).slice(0, 4)) cases.push({ state: s, cost: (x) => comfortCost(x) });
    let compared = 0;
    let told = 0;
    for (const c of cases) {
      const text = JSON.stringify(c.state);
      const base = c.cost(c.state);
      if (base) told++;
      expect(JSON.stringify(c.state), `tick ${c.state.tick}`).toBe(text);
      expect(c.cost(deepFreeze(JSON.parse(text) as RtState)), `tick ${c.state.tick}`).toEqual(base);
      for (const [name, moved] of hiddenMoved(c.state)) {
        compared++;
        expect(c.cost(moved), `${name} at tick ${c.state.tick}`).toEqual(base);
      }
    }
    expect(cases.length).toBeGreaterThan(8);
    expect(told).toBeGreaterThan(4);
    expect(compared).toBe(cases.length * 11);
  });
});
