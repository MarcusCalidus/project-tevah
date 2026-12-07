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
import type { RtAction, RtOrder, RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { toolWordOf } from '../../../../src/sim/work.ts';
import { ACCOUNT, acting, allExplored, patchRt, play, PRAYER, PREPARE_RIDICULE, RETELL, stillRegions } from './helpers.ts';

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
      s = patchRt(s, { unity: 100, stock: { ...s.stock, larder: 1000 }, regions: s.regions.map((x) => (x.id === 'river_bend' ? { ...x, status: 'safe', changeAt: -1, named: false } : x)) });
    }
    expect(afterEvening.length).toBeGreaterThanOrEqual(9);
    expect(afterVisit.length).toBe(12);
    expect(counters(afterEvening)).toEqual([]);
    expect(counters(afterVisit)).toEqual([]);
    // The check finds a count where there is one.
    expect(counters(afterEvening.map((m, i) => new Map([...m, ['probe', i]])))).toEqual(['probe']);
  });
});

/** A household at work over the whole map, the regions as the seed has them, with errands given at random (the test's own generator). */
function busyHousehold(seed: number, seasons: number, each: (before: RtState, after: RtState) => void): { state: RtState; errands: number } {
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
  while (s.tick < seasons * SEASON_TICKS) {
    const actions: RtAction[] = [];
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
    for (const a of actions) {
      const done = act(s, a);
      if (done.ok) s = done.state;
      if (done.ok && a.type === 'order') errands++;
    }
    const before = s;
    const r = tick(s);
    if (!r.ok) throw new Error(`failed at ${s.tick}: ${JSON.stringify(r.failure)}`);
    s = r.state;
    each(before, s);
  }
  return { state: s, errands };
}

describe('rules section 7: never without all eight', () => {
  it('has all eight at home at every tick of an evening and of the rest, over a long run with errands at random', () => {
    let evenings = 0;
    let ticks = 0;
    const { state: end, errands } = busyHousehold(2968, 60, (before, after) => {
      if (after.routine.stay === 'evening' || after.routine.stay === 'rest') {
        ticks++;
        for (const m of after.members) expect(m.where, `${m.id} at tick ${after.tick}`).toEqual({ kind: 'place', hex: map.home });
        expect(after.members.every((m) => m.doing === (after.routine.stay === 'evening' ? 'worship' : 'rest') || m.doing === 'talk' || m.doing === 'comfort')).toBe(true);
      }
      if (before.routine.stay !== 'evening' && after.routine.stay === 'evening') evenings++;
    });
    expect(evenings).toBeGreaterThanOrEqual(5);
    expect(ticks).toBeGreaterThanOrEqual(evenings * EVENING_TICKS);
    expect(errands).toBeGreaterThan(10);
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

describe('rules section 7: the family waits at home for an errand only briefly', () => {
  it('never waits longer than a season for a member on an errand, over twenty years with errands at random', () => {
    // An errand is begun only when it can be back before the next coming home is due, so in a
    // careful run (the evening arranged from the start) the family does not wait for one at all:
    // measured 0 ticks over these twenty years.
    const waits = errandWaits();
    busyHousehold(2968, 80, (_, after) => waits.each(after));
    expect(waits.longest()).toBeLessThanOrEqual(SEASON_TICKS);
    expect(waits.longest()).toBe(0);
  });

  it('sees a wait where there is one: an evening arranged later while a warning is under way', () => {
    // The rule bounds the errands begun before a coming home on the calendar, not an evening arranged
    // later, which calls the family at once: here the family waits for the warner.
    const base = stillRegions(allExplored(newRtGame(2968)), ['river_bend']);
    const start = acting(patchRt(base, { stock: { ...base.stock, larder: 5000 } }), { type: 'set_rest', on: false });
    const waits = errandWaits();
    play(start, 2500, { 10: [{ type: 'order', member: 'noah', order: { kind: 'warn', settlement: 187 } }], 400: [{ type: 'set_worship', rotation: [ACCOUNT] }] }, (_, after) => waits.each(after));
    expect(waits.longest()).toBeGreaterThan(SEASON_TICKS);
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
