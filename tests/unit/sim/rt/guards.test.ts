import { describe, expect, it } from 'vitest';
import { EVENING_TICKS, SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT } from '../../../../src/sim/hex.ts';
import { MEMBERS, TOOL_SETS } from '../../../../src/sim/ids.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { checkOrder } from '../../../../src/sim/rt/errands.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtOrder, RtState, RtWorship } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { toolWordOf } from '../../../../src/sim/work.ts';
import { ACCOUNT, acting, allExplored, careful, patchRt, play, PRAYER, PREPARE_RIDICULE, RETELL, stillRegions, withMembers } from './helpers.ts';

const map = getMap();

/** Every number in a value by its path, and the length of every list as `path.length`. */
function numbers(value: unknown, path = '', out = new Map<string, number>()): Map<string, number> {
  if (typeof value === 'number') out.set(path, value);
  else if (Array.isArray(value)) {
    out.set(`${path}.length`, value.length);
    value.forEach((v, i) => numbers(v, `${path}.${i}`, out));
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) numbers(v, path ? `${path}.${k}` : k, out);
  }
  return out;
}

/** The paths whose number grew by exactly one from each snapshot to the next (at least three steps): a count. */
function counters(snapshots: readonly Map<string, number>[]): string[] {
  const first = snapshots[0];
  if (!first || snapshots.length < 4) throw new Error('too few snapshots');
  return [...first.keys()].filter((path) => snapshots.every((s, i) => i === 0 || s.get(path) === (snapshots[i - 1]?.get(path) ?? NaN) + 1));
}

/** A small random generator for the tests' own choices (never the simulation's). */
function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

describe('rules sections 7 and 20: no count of worship evenings or warning visits is kept or shown', () => {
  it('has no field in the state or the view that grows by one with each evening held or each warning visit', () => {
    // Seed 2968; the test holds river_bend, where the settlement is, safe, and the rest of the land still. Evenings in three formats,
    // two of which take the cycle of topics, so that it comes round (it is a place in a cycle, as tier
    // 1's `nextTopic`); a warning to the settlement after each stay, two in some seasons.
    const base = stillRegions(allExplored(newRtGame(2968)), ['river_bend']);
    let s = acting(patchRt(base, { stock: { ...base.stock, larder: 1e6 } }), { type: 'set_worship', rotation: [ACCOUNT, RETELL, PRAYER] });
    const afterEvening: Map<string, number>[] = [];
    const afterVisit: Map<string, number>[] = [];
    const warners: MemberId[] = ['shem', 'ham', 'japheth', 'noah_wife'];
    let k = 0;
    const until = 9 * 12 * SEASON_TICKS + 400;
    while (s.tick < until) {
      // After each stay a member is sent to warn; after every third, a second one 50 ticks later, so
      // that two visits fall in one season and never in one tick.
      const at = s.tick % (12 * SEASON_TICKS);
      if (s.routine.stay === 'none' && at === 400) {
        s = acting(s, { type: 'order', member: warners[k % 4] as MemberId, order: { kind: 'warn', settlement: 187 } });
      }
      if (s.routine.stay === 'none' && at === 450) {
        if (k % 3 === 0) s = acting(s, { type: 'order', member: warners[(k + 1) % 4] as MemberId, order: { kind: 'warn', settlement: 187 } });
        k++;
      }
      const r = tick(s);
      if (!r.ok) throw new Error(`failed at ${s.tick}: ${r.failure.id}`);
      s = r.state;
      const snapshot = () => numbers({ state: s, view: view(s) });
      if (r.events.some((e) => e.id === 'worship')) afterEvening.push(snapshot());
      const visits = r.events.filter((e) => e.id === 'warn_response').length;
      expect(visits).toBeLessThanOrEqual(1);
      if (visits === 1) afterVisit.push(snapshot());
      // Unity, the larder and river_bend are held up by the test (the second named event falls on river_bend).
      // Only when one of them has moved: a state the core sealed is taken as it is, one patched is copied
      // whole on the next tick and its network built anew, which made this test slow; the values are the same.
      const bend = s.regions.find((x) => x.id === 'river_bend');
      if (s.unity !== 100 || s.stock.larder !== 1000 || bend?.status !== 'safe' || bend.changeAt !== -1 || bend.named) {
        s = patchRt(s, { unity: 100, stock: { ...s.stock, larder: 1000 }, regions: s.regions.map((x) => (x.id === 'river_bend' ? { ...x, status: 'safe', changeAt: -1, named: false } : x)) });
      }
    }
    expect(afterEvening.length).toBeGreaterThanOrEqual(9);
    expect(afterVisit.length).toBe(12);
    expect(counters(afterEvening)).toEqual([]);
    expect(counters(afterVisit)).toEqual([]);
    // The check finds a count where there is one.
    expect(counters(afterEvening.map((m, i) => new Map([...m, ['probe', i]])))).toEqual(['probe']);
  });
});

/**
 * A household at work over the whole map, the regions as the seed has them, with errands given at
 * random (the test's own generator), disagreements talked through at random. With `wild`, also the
 * routine changed at random (the rotation, rest days, an evening taken back and arranged again), and
 * now and then a disagreement and Lamech's death set by the test so that talks and comfort fall at
 * random moments too, during errands, calls and evenings.
 */
function busyHousehold(seed: number, seasons: number, each: (before: RtState, after: RtState) => void, wild = false): { state: RtState; errands: number; gatherings: number } {
  const rand = lcg(seed * 7919);
  const base = allExplored(newRtGame(seed));
  const wood = (region: string) => map.forests.find((h) => map.hexes[h]?.region === region) as number;
  let s = acting(
    patchRt(base, { stock: { ...base.stock, larder: 1e6 }, learned: ['tar_boiling'] }),
    { type: 'set_worship', rotation: [ACCOUNT, PREPARE_RIDICULE, PRAYER] },
    { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood('home_valley')) },
    { type: 'set_role', member: 'noah_wife', role: 'feller', zone: centreOf(wood('western_woods')) },
    { type: 'set_role', member: 'shem', role: 'hauler' },
    { type: 'set_role', member: 'shem_wife', role: 'hewer' },
    { type: 'set_role', member: 'ham', role: 'tar_gatherer', zone: centreOf(map.tarpits[0] as number) },
    { type: 'set_role', member: 'ham_wife', role: 'farmer' },
    { type: 'set_role', member: 'japheth', role: 'hauler' },
    { type: 'set_role', member: 'japheth_wife', role: 'pitch_worker' },
  );
  const edges = Array.from({ length: HEX_COUNT }, (_, h) => h).filter((h) => map.hexes[h]?.terrain !== 'water');
  let errands = 0;
  let gatherings = 0;
  const pairs = [['noah', 'shem'], ['shem', 'ham'], ['ham', 'japheth'], ['noah', 'japheth']] as const;
  const rotations = [[ACCOUNT, PRAYER], [PREPARE_RIDICULE], [RETELL, ACCOUNT, PRAYER], []];
  while (s.tick < seasons * SEASON_TICKS) {
    const actions: RtAction[] = [];
    if (wild) {
      // The routine changed at random can lose unity; these runs are about who is at home, so the test holds it up.
      if (s.tick % SEASON_TICKS === 0) s = patchRt(s, { unity: 100 });
      if (rand() < 0.002) actions.push({ type: 'set_worship', rotation: rotations[Math.floor(rand() * rotations.length)] as RtWorship[] });
      // Rest days switched at random, also during evenings and rests (rest that is taken counts).
      if (rand() < 0.004) actions.push({ type: 'set_rest', on: rand() < 0.6 });
      if (s.disagreement === null && rand() < 0.002) {
        const pair = pairs[Math.floor(rand() * pairs.length)] ?? pairs[0];
        s = patchRt(s, { disagreement: { a: pair[0], b: pair[1], variant: 0 } });
      }
      if ((s.comfort === null || s.comfort.stage === 'done') && rand() < 0.0005) {
        s = patchRt(s, { lamechDeathSeason: Math.floor(s.tick / SEASON_TICKS) - 1, comfort: null });
        actions.push({ type: 'comfort' });
      }
    }
    if (rand() < 0.01) {
      const id = MEMBERS[Math.floor(rand() * MEMBERS.length)] as MemberId;
      const pick = rand();
      const worn = TOOL_SETS.filter((set) => toolWordOf(s.tools[set]) !== 'sharp');
      const order: RtOrder =
        pick < 0.5
          ? { kind: 'warn', settlement: map.settlements[Math.floor(rand() * map.settlements.length)] as number }
          : pick < 0.75 && worn.length > 0
            ? { kind: 'visit_smith', settlement: map.smiths[Math.floor(rand() * map.smiths.length)] as number, sets: worn }
            : { kind: 'explore', ...centreOf(edges[Math.floor(rand() * edges.length)] as number) };
      if (checkOrder(s, id, order).ok) actions.push({ type: 'order', member: id, order });
    }
    if (s.disagreement && s.talk === null && rand() < 0.02) actions.push({ type: 'talk' });
    // Step 21: the alerts answered as a careful player does (the regions take their course).
    s = careful(s);
    for (const a of actions) {
      const done = act(s, a);
      if (done.ok) s = done.state;
      if (done.ok && a.type === 'order') errands++;
      if (done.ok && (a.type === 'talk' || a.type === 'comfort')) gatherings++;
    }
    const before = s;
    const r = tick(s);
    if (!r.ok) throw new Error(`failed at ${s.tick}: ${JSON.stringify(r.failure)}`);
    s = r.state;
    each(before, s);
  }
  return { state: s, errands, gatherings };
}

describe('rules section 7: never without all eight', () => {
  it.each([
    [2968, false],
    [2968, true],
    [5, true],
    [12, true],
  ])('has all eight at home and taking part at every tick of an evening and of the rest, over sixty seasons with errands, talks, comfort and routine changes at random (seed %i, routine changed: %s)', (seed, wild) => {
    let evenings = 0;
    let ticks = 0;
    const { state: end, errands, gatherings } = busyHousehold(
      seed,
      60,
      (before, after) => {
        const stay = after.routine.stay;
        if (stay === 'evening' || stay === 'rest') {
          ticks++;
          for (const m of after.members) {
            expect(m.where, `${m.id} at tick ${after.tick}`).toEqual({ kind: 'place', hex: map.home });
            expect(m.doing, `${m.id} at tick ${after.tick}`).toBe(stay === 'evening' ? 'worship' : 'rest');
            if (m.order) expect(m.order.stage, `${m.id}'s order at tick ${after.tick}`).toBe('waiting');
          }
        }
        if (before.routine.stay !== 'evening' && stay === 'evening') evenings++;
      },
      wild,
    );
    expect(evenings).toBeGreaterThanOrEqual(4);
    expect(ticks).toBeGreaterThanOrEqual(evenings * EVENING_TICKS);
    expect(errands).toBeGreaterThan(10);
    if (wild) expect(gatherings).toBeGreaterThan(3);
    expect(end.tick).toBe(60 * SEASON_TICKS);
  });
});

/**
 * The family waits at home for an errand while a coming home is called, its moment has come, everybody
 * who is not on an errand is home, and a member on an errand under way is not. Returns a function to
 * call with each state after a tick, and the longest wait so far in ticks.
 */
function errandWaits(): { readonly each: (after: RtState) => void; readonly longest: () => number } {
  let longest = 0;
  let run = 0;
  const home = (m: RtState['members'][number]) => m.where.kind === 'place' && m.where.hex === map.home;
  return {
    each: (after) => {
      const r = after.routine;
      const away = after.members.filter((m) => m.order !== null && m.order.stage !== 'waiting' && !home(m));
      const others = after.members.filter((m) => !away.includes(m));
      const waiting = (r.stay === 'called' || r.stay === 'gathered') && after.tick > r.callDue && away.length > 0 && others.every(home);
      run = waiting ? run + 1 : 0;
      longest = Math.max(longest, run);
    },
    longest: () => longest,
  };
}

/*
 * The lead's decisions of 2026-12-08: no errand begins that could not be back before the next date of
 * the calendar, whatever the switches, and none while the family is called or together; a call at
 * once waits until an errand is over. So the family waits at home for an errand only when one overran
 * a date because its way grew longer (routine.test.ts has that case); in these runs, never.
 */
describe('rules section 7 (the lead’s decisions of 2026-12-08): the family waits at home for an errand only when one overran a date', () => {
  it.each([false, true])('waits not a tick over twenty years with errands at random (routine changed at random: %s)', (wild) => {
    const waits = errandWaits();
    busyHousehold(2968, 80, (_, after) => waits.each(after), wild);
    expect(waits.longest()).toBe(0);
  });

  it('waits not a tick when an evening is arranged later while a warning is under way: the call comes when the warner is home', () => {
    const base = stillRegions(allExplored(newRtGame(2968)), ['river_bend']);
    const start = acting(patchRt(base, { stock: { ...base.stock, larder: 5000 } }), { type: 'set_rest', on: false });
    const waits = errandWaits();
    const { events } = play(start, 2500, { 10: [{ type: 'order', member: 'noah', order: { kind: 'warn', settlement: 187 } }], 400: [{ type: 'set_worship', rotation: [ACCOUNT] }] }, (_, after) => waits.each(after));
    expect(waits.longest()).toBe(0);
    expect(events.filter((e) => e.event.id === 'worship')).toHaveLength(1);
  });

  it('waits not a tick when a talk is taken while a member is on the way to warn shortly before a due moment', () => {
    // Noah sets off to warn 1050 ticks before the evening is due (at 2250 for 3300 with a season of 300
    // ticks); 800 ticks before it a talk calls him home: his errand goes back to waiting, and begins
    // again after the stay.
    const base = stillRegions(allExplored(newRtGame(2968)), ['river_bend']);
    let s = acting(patchRt(base, { stock: { ...base.stock, larder: 5000 } }), { type: 'set_worship', rotation: [ACCOUNT, PRAYER] });
    const due = 11 * SEASON_TICKS;
    s = acting(play(s, due - 1050).state, { type: 'order', member: 'noah', order: { kind: 'warn', settlement: 187 } });
    s = play(s, due - 800).state;
    expect(s.members.find((m) => m.id === 'noah')?.order?.stage).toBe('going');
    s = acting(patchRt(s, { disagreement: { a: 'noah', b: 'shem', variant: 0 } }), { type: 'talk' });
    const waits = errandWaits();
    const { events, state } = play(s, due + 1700, {}, (_, after) => waits.each(after));
    expect(waits.longest()).toBe(0);
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick)).toEqual([due]);
    expect(events.filter((e) => e.event.id === 'warn_response')).toHaveLength(1);
    expect(state.members.find((m) => m.id === 'noah')?.order).toBeNull();
  });

  it('sees a wait where there is one (the measure itself)', () => {
    const base = allExplored(newRtGame(2968));
    const waiting = patchRt(withMembers(base, { noah: { where: { kind: 'place', hex: 187 }, order: { order: { kind: 'warn', settlement: 187 }, stage: 'there', waits: null, target: 187, until: 500, consent: [] } } }), {
      tick: 400,
      routine: { ...base.routine, stay: 'called', callDue: 300 },
    });
    const waits = errandWaits();
    waits.each(waiting);
    waits.each(patchRt(waiting, { tick: 401 }));
    expect(waits.longest()).toBe(2);
  });
});

describe('rules section 16: the same seed and the same actions give the same game, with orders and the routine under way', () => {
  it('gives the same text twice, and a state read back from text goes on exactly as the one it was written from', () => {
    const a = busyHousehold(2968, 16, () => {}).state;
    const b = busyHousehold(2968, 16, () => {}).state;
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    // A state with an order under way survives the round trip and plays on alike.
    let s = a;
    for (let i = 0; i < 4000 && !s.members.some((m) => m.order !== null && m.order.stage === 'going'); i++) {
      const r = tick(s);
      if (!r.ok) throw new Error('failed');
      s = r.state;
    }
    expect(s.members.some((m) => m.order !== null && m.order.stage === 'going')).toBe(true);
    const parsed = JSON.parse(JSON.stringify(s)) as RtState;
    expect(parsed).toEqual(s);
    expect(JSON.stringify(play(parsed, s.tick + 900).state)).toBe(JSON.stringify(play(s, s.tick + 900).state));
  });
});
