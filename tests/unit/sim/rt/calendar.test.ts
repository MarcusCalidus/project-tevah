import { describe, expect, it } from 'vitest';
import { COMING_HOME_FIRST_SEASON, COMING_HOME_SEASONS, EVENING_TICKS, REST_TICKS, SEASON_TICKS, WARN_TICKS } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT } from '../../../../src/sim/hex.ts';
import { MEMBERS, ROLES } from '../../../../src/sim/ids.ts';
import type { MemberId, RoleId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { ticksHome } from '../../../../src/sim/rt/routine.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtEvent, RtOrder, RtState, RtWorship } from '../../../../src/sim/rt/types.ts';
import { ticksTo } from '../../../../src/sim/rt/walk.ts';
import { ACCOUNT, acting, allExplored, member, patchRt, PRAYER, PREPARE_RIDICULE, RETELL } from './helpers.ts';

/*
 * The lead's decision of 2026-12-08 after the third review of step 20: the calendar of comings home is
 * fixed and always there (seasons 11, 23, 35 …). No errand begins that could not be back before the
 * next date, whatever the switches; an errand that overran a date, or a talk or comfort under way at
 * it, does not move the date; only a member with no way home puts a coming home off; what is switched
 * off after the call is not held and counts as not held; rest counts as kept from the end of a whole
 * rest; from the first date on, rest counts only by rests taken, except that while a date's stay is
 * called and waits for the last member, rest counts as it did before the date (the review of step 21).
 */

const map = getMap();
const SEED = 2968;
const FORTY_YEARS = 40 * 4 * SEASON_TICKS;
/** The settlement of river_bend: 467 ticks' walk from home for a member at home on seed 2968, everything explored. */
const SETTLEMENT = 187;

/** A small random generator for the tests' own choices (never the simulation's). */
function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

/** Whether a season index is a date of the calendar of comings home. */
const isDate = (season: number): boolean => season >= COMING_HOME_FIRST_SEASON && (season - COMING_HOME_FIRST_SEASON) % COMING_HOME_SEASONS === 0;

/** The first date of the calendar whose start is at or after a tick. */
function nextDateOf(t: number): number {
  const season = Math.ceil(t / SEASON_TICKS);
  return season <= COMING_HOME_FIRST_SEASON ? COMING_HOME_FIRST_SEASON : COMING_HOME_FIRST_SEASON + Math.ceil((season - COMING_HOME_FIRST_SEASON) / COMING_HOME_SEASONS) * COMING_HOME_SEASONS;
}

/**
 * The test's own holding, for runs about the calendar and not about danger, food or unity: every
 * region held safe, and at each season's start unity held up and the larder filled (it spoils).
 */
function held(x: RtState): RtState {
  const s = x.regions.every((r) => r.status === 'safe') ? x : patchRt(x, { regions: x.regions.map((r) => ({ ...r, status: 'safe', changeAt: -1, named: false })) });
  return s.tick % SEASON_TICKS === 0 ? patchRt(s, { unity: 100, stock: { ...s.stock, larder: 1000 } }) : s;
}

interface DateRecord {
  readonly season: number;
  /** An evening arranged at the date (or one put off waiting). */
  readonly arranged: boolean;
  /** Rest days on at the date. */
  readonly rest: boolean;
  /** A member had no way home at the date, or the coming home was put off in the four seasons after it (rule C). */
  excused: boolean;
}

interface RestRecord {
  /** The tick in which the whole rest ended. */
  readonly end: number;
  /** Whether the stay began with an evening. */
  readonly evening: boolean;
}

/**
 * Watches a run for the invariant the coordinator asked for: for every date of the calendar, unless a
 * member had no way home at that date, by the end of the fourth season after it either (a) the stay
 * was held with all eight home (an evening if one was arranged at the date; a whole rest if rest days
 * were on at the date), or (b) what was not held counts as neglected (its run of neglected seasons
 * above zero at a season's end, or rest counted as neglected at some tick). A stay that ended less
 * than four seasons before the date covers it (the calendar skips such a date: `nextDue`). Also the
 * guard of rules section 7: all eight at home and taking part at every tick of an evening and of a rest.
 */
function dateWatch(label: string) {
  const dates: DateRecord[] = [];
  /** The ticks at which an evening began. */
  const evenings: number[] = [];
  /** Every whole rest (a rest that the switch did not cut short). */
  const rests: RestRecord[] = [];
  const worshipRun: number[] = [];
  const restRun: number[] = [];
  const restFlag: boolean[] = [];
  let evening = false;
  let last = 0;
  return {
    each(before: RtState, after: RtState, events: readonly RtEvent[]): void {
      const t = before.tick;
      const season = Math.floor(t / SEASON_TICKS);
      last = after.tick;
      if (t % SEASON_TICKS === 0 && isDate(season)) {
        const w = working(before);
        dates.push({ season, arranged: before.routine.rotation.length > 0 || before.routine.evening !== null, rest: before.routine.rest, excused: w.members.some((m) => ticksHome(w, m) === null) });
      }
      if (after.routine.stay === 'put_off') for (const d of dates) if (season >= d.season && season <= d.season + 4) d.excused = true;
      const was = before.routine.stay;
      const now = after.routine.stay;
      if (was !== 'evening' && was !== 'rest') evening = false;
      if (events.some((e) => e.id === 'worship')) {
        evenings.push(t);
        evening = true;
      }
      // Only the tick ends a rest whole (at its end); the switch cuts one short between ticks.
      if (was === 'rest' && now !== 'rest' && now !== 'evening') rests.push({ end: t, evening });
      if (now === 'evening' || now === 'rest') {
        for (const m of after.members) {
          expect(m.where, `${label}: ${m.id} at tick ${t}`).toEqual({ kind: 'place', hex: map.home });
          expect(m.doing, `${label}: ${m.id} at tick ${t}`).toBe(now === 'evening' ? 'worship' : 'rest');
        }
      }
      if (t % SEASON_TICKS === SEASON_TICKS - 1) {
        worshipRun[season] = after.worshipNeglect;
        restRun[season] = after.restNeglect;
      }
      restFlag[season] = (restFlag[season] ?? false) || after.routine.restKept === false;
    },
    /** The dates checked, and the first that broke the invariant with what it lacked, or null. */
    check(): { checked: number; broken: string | null } {
      let checked = 0;
      for (const d of dates) {
        if (d.excused || (d.season + 5) * SEASON_TICKS > last) continue;
        checked++;
        const from = (d.season - 4) * SEASON_TICKS;
        const to = (d.season + 5) * SEASON_TICKS;
        const within = (k: number): boolean => k >= d.season && k <= d.season + 4;
        const eveningHeld = evenings.some((x) => x > from - EVENING_TICKS - REST_TICKS && x < to);
        const restHeld = rests.some((x) => x.end > from && x.end < to);
        const neglected = (runs: readonly number[]) => runs.some((n, k) => within(k) && n > 0);
        if (d.arranged && !eveningHeld && !neglected(worshipRun)) return { checked, broken: `${label}: date ${d.season}: no evening held and worship never counted as neglected` };
        if (d.rest && !restHeld && !neglected(restRun) && !restFlag.some((x, k) => within(k) && x)) return { checked, broken: `${label}: date ${d.season}: no whole rest held and rest never counted as neglected` };
      }
      return { checked, broken: null };
    },
    evenings,
    rests,
    restRun,
    worshipRun,
  };
}

/** A household at work, everything explored, food enough. */
function household(seed: number, rotation: readonly RtWorship[] = [ACCOUNT, PRAYER]): RtState {
  const base = allExplored(newRtGame(seed));
  const wood = (region: string) => map.forests.find((h) => map.hexes[h]?.region === region) as number;
  return acting(
    patchRt(base, { stock: { ...base.stock, larder: 1000 } }),
    { type: 'set_worship', rotation: [...rotation] },
    { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood('home_valley')) },
    { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(wood('western_woods')) },
    { type: 'set_role', member: 'ham', role: 'hauler' },
    { type: 'set_role', member: 'shem_wife', role: 'hewer' },
    { type: 'set_role', member: 'ham_wife', role: 'farmer' },
  );
}

/** Plays tick by tick with the test's own `before` hook (actions, holding), throwing on a failure. */
function drive(start: RtState, until: number, hook: (s: RtState) => RtState, each: (before: RtState, after: RtState, events: readonly RtEvent[]) => void): RtState {
  let s = start;
  while (s.tick < until) {
    s = hook(s);
    const r = tick(s);
    if (!r.ok) throw new Error(`failed at ${s.tick}: ${JSON.stringify(r.failure)}`);
    each(s, r.state, r.events);
    s = r.state;
  }
  return s;
}

/** The ticks an errand to warn at a settlement takes a member from where they are: there, the warning, back home. */
function errandTicks(s: RtState, id: MemberId, settlement: number): number {
  const w = working(s);
  const m = w.members.find((x) => x.id === id);
  if (!m) throw new Error('no member');
  const there = ticksTo(w, m, settlement, false) as number;
  const back = ticksTo(w, { ...m, where: { kind: 'place', hex: settlement } }, map.home, false) as number;
  return there + WARN_TICKS + back;
}

describe('the reviewer’s first reproduction: an errand timed to overrun a date, given in a pause with the arrangement and rest switched off', () => {
  it('lets the errand wait: every date over forty years has its evening and its whole rest, on time, and nothing counts as kept without them', () => {
    // Seed 2968. Before each date, in one pause: the rotation emptied, rest off, japheth sent to warn
    // at 187 so that he would be home 20 ticks after the due moment, the rotation and rest set again.
    // Step 20 skipped the back-in-time check while both were off, so the errand began, overran the
    // date and moved the coming home a year on, with rest and worship still counted as kept: over forty
    // years no evening or rest for twenty years. Now the errand waits until after the stay.
    const watch = dateWatch(`seed ${SEED}, errand in a pause`);
    let waited = 0;
    let errands = 0;
    const end = drive(
      household(SEED),
      FORTY_YEARS,
      (x) => {
        let s = held(x);
        if (s.routine.stay === 'none' && member(s, 'japheth').order === null) {
          const due = nextDateOf(s.tick) * SEASON_TICKS;
          if (s.tick === due - errandTicks(s, 'japheth', SETTLEMENT) + 20) {
            s = acting(
              s,
              { type: 'set_worship', rotation: [] },
              { type: 'set_rest', on: false },
              { type: 'order', member: 'japheth', order: { kind: 'warn', settlement: SETTLEMENT } },
              { type: 'set_worship', rotation: [ACCOUNT, PRAYER] },
              { type: 'set_rest', on: true },
            );
            errands++;
            if (member(s, 'japheth').order?.stage === 'waiting' && member(s, 'japheth').order?.waits === 'back_too_late') waited++;
          }
        }
        return s;
      },
      watch.each,
    );
    expect(end.tick).toBe(FORTY_YEARS);
    expect(errands).toBeGreaterThanOrEqual(12);
    expect(waited).toBe(errands);
    // Every stay with an evening and its whole rest, each beginning at its date.
    const dates = Array.from({ length: 13 }, (_, k) => (COMING_HOME_FIRST_SEASON + k * COMING_HOME_SEASONS) * SEASON_TICKS);
    expect(watch.rests.map((x) => [x.end - EVENING_TICKS - REST_TICKS, x.evening])).toEqual(dates.map((d) => [d, true]));
    expect(watch.evenings).toEqual([0, ...dates]);
    expect(watch.check()).toEqual({ checked: 13, broken: null });
    // Nothing neglected at any season's end: every stay was held on its date.
    expect(watch.restRun.every((n) => n === 0)).toBe(true);
    expect(watch.worshipRun.slice(1).every((n) => n === 0)).toBe(true);
  });
});

describe('the reviewer’s second reproduction: rest switched off and on in one pause while a talk is under way at a due moment', () => {
  it('does not move the date: rest counts as neglected from the switch until the rest alone is held after the talk, at every date over forty years', () => {
    // Seed 2968, no evening arranged, rest on. Before each date a disagreement is set and the talk taken
    // so that the two couples sit together at the due moment; ten ticks after it, in one pause, rest is
    // switched off and on again. Step 20 let the stay fall back to `none` after its due moment and moved
    // the date a year each time, rest never counted as neglected. Now switching off after the call
    // cancels the rest and counts it as not held; on again calls the family at once for the rest alone,
    // held when the talk is over; the next date stays the calendar's.
    const watch = dateWatch(`seed ${SEED}, talk and toggle`);
    const toggled: number[] = [];
    const dues: number[] = [];
    const end = drive(
      household(SEED, []),
      FORTY_YEARS,
      (x) => {
        let s = held(x);
        // noah (felling near home), japheth and their wives (at home): together within a few ticks.
        if (s.tick === nextDateOf(s.tick) * SEASON_TICKS - 100 && s.talk === null) {
          s = acting(patchRt(s, { disagreement: { a: 'noah', b: 'japheth', variant: 0 } }), { type: 'talk' });
        }
        const now = Math.floor(s.tick / SEASON_TICKS);
        if (isDate(now) && s.tick === now * SEASON_TICKS + 10) {
          expect(s.talk?.stage, `talk at ${s.tick}`).toBe('together');
          expect(s.routine.stay).toBe('called');
          s = acting(s, { type: 'set_rest', on: false }, { type: 'set_rest', on: true });
          toggled.push(s.tick);
          expect(s.routine.restKept, `rest at ${s.tick}`).toBe(false);
          expect(s.routine.dueSeason).toBe(now);
        }
        return s;
      },
      (before, after, events) => {
        watch.each(before, after, events);
        if (before.routine.dueSeason !== after.routine.dueSeason) dues.push(after.routine.dueSeason);
      },
    );
    expect(end.tick).toBe(FORTY_YEARS);
    expect(toggled).toHaveLength(13);
    // The date never moved: the next one is always the calendar's.
    expect(dues).toEqual(Array.from({ length: 13 }, (_, k) => COMING_HOME_FIRST_SEASON + (k + 1) * COMING_HOME_SEASONS));
    // A whole rest after each talk, within the date's season or the next.
    const rests = watch.rests;
    expect(rests).toHaveLength(13);
    for (const [k, x] of rests.entries()) {
      const date = COMING_HOME_FIRST_SEASON + k * COMING_HOME_SEASONS;
      expect(Math.floor(x.end / SEASON_TICKS), `rest after date ${date}`).toBeLessThanOrEqual(date + 1);
      // Neglected at the date's own season's end when the rest ended after it.
      if (Math.floor(x.end / SEASON_TICKS) > date) expect(watch.restRun[date], `season ${date}`).toBeGreaterThan(0);
    }
    expect(watch.check()).toEqual({ checked: 13, broken: null });
  });
});

/** The stays of a run as `[tick, stage before → after, dueSeason after]`, each change of stage or date made by a tick. */
function course(start: RtState, until: number, hook: (s: RtState) => RtState) {
  const watch = dateWatch('course');
  const changes: [number, string, number][] = [];
  drive(start, until, (x) => hook(held(x)), (before, after, events) => {
    watch.each(before, after, events);
    if (before.routine.stay !== after.routine.stay || before.routine.dueSeason !== after.routine.dueSeason) changes.push([before.tick, `${before.routine.stay}>${after.routine.stay}`, after.routine.dueSeason]);
  });
  return { watch, changes };
}

describe('the lead’s decision of 2026-12-08 (third review of step 20): the calendar is fixed and always there', () => {
  const DUE = COMING_HOME_FIRST_SEASON * SEASON_TICKS;
  const NEXT = DUE + COMING_HOME_SEASONS * SEASON_TICKS;

  it('counts the first date’s season, like a later date’s, as rest kept meanwhile when its rest ends after it (rule G, a talk under way at each, rule D)', () => {
    // A talk taken 100 ticks before each of the first two dates: the stay follows when it is over, on
    // its date's call. The first rest ends in season 12, the second in season 24. While a date's stay
    // is called and waits for the last member, rest counts as it did before the date: season 11 by the
    // switch (on), season 23 from the whole rest of the first (the lead's decision of 2026-12-08, the
    // review of step 21: both alike; step 20 counted season 11 as neglected). Neither date moved.
    // The last member is home 100 ticks after the first talk and 42 after the second (100 after both
    // until decision 193, whose straight walks across the zones change where the members stand then).
    const talk = (s: RtState) => acting(patchRt(s, { disagreement: { a: 'noah', b: 'japheth', variant: 0 } }), { type: 'talk' });
    const { watch, changes } = course(household(SEED), NEXT + 2 * SEASON_TICKS, (s) => (s.tick === DUE - 100 || s.tick === NEXT - 100 ? talk(s) : s));
    expect(watch.evenings).toEqual([0, DUE + 200, NEXT + 142]);
    expect(watch.rests.map((x) => x.end)).toEqual([DUE + 200 + EVENING_TICKS + REST_TICKS, NEXT + 142 + EVENING_TICKS + REST_TICKS]);
    expect(watch.restRun.slice(10, 25)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(changes.filter(([, x]) => x === 'rest>none').map(([, , due]) => due)).toEqual([23, 35]);
  });

  it('lets a rest alone neither move nor skip a date: a date that came while it was under way is called as soon as it is over', () => {
    // Rest off from 300 ticks before the first date: its evening is held without its rest, and rest
    // counts as neglected (it counted by the switch before: season 10 already). Rest on again 100 ticks
    // before the date of season 23: the rest alone is called at once and begins when the last member is
    // home, 48 ticks later (50 between decision 193 and balance pass 4, 52 before, as the members stood
    // elsewhere); the date comes during it and is called when it is over: its evening 123 ticks after
    // the date, with its rest. Step 20 set the next date from the rest alone's end, off the
    // calendar: 23 was skipped, and the evening with it. (Until decision 192 rest was on again 900 ticks
    // before the date, at 6000, and the rest alone began at 6735, when the far feller was home; with a
    // season of 600 ticks he is home earlier, as the date nears, and the rest alone called then ends before it.)
    const { watch, changes } = course(household(SEED), NEXT + 2 * SEASON_TICKS, (s) => (s.tick === DUE - 300 ? acting(s, { type: 'set_rest', on: false }) : s.tick === NEXT - 100 ? acting(s, { type: 'set_rest', on: true }) : s));
    const begun = NEXT - 48;
    const evening = begun + REST_TICKS + 1;
    expect(changes.filter(([t]) => t > DUE + 200)).toEqual([
      [begun, 'called>rest', 23],
      [begun + REST_TICKS, 'rest>none', 23],
      [evening, 'none>evening', 23],
      [evening + EVENING_TICKS, 'evening>rest', 23],
      [evening + EVENING_TICKS + REST_TICKS, 'rest>none', 35],
    ]);
    expect(watch.evenings).toEqual([0, DUE, evening]);
    // Neglected from season 10 (by the switch) to season 22; kept from the end of the rest alone.
    expect(watch.restRun.slice(9, 25)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 0, 0]);
  });

  it('counts a rest alone cut short again and again as not taken, and the date takes the last call in with its evening', () => {
    // As above, but each rest alone is switched off and on again 50 ticks after it began: it never
    // counts as kept, and the date of season 23 does not move; when it comes, the rest alone called at
    // that moment becomes the date's coming home, with its evening and rest.
    const { watch, changes } = course(household(SEED), NEXT + 2 * SEASON_TICKS, (s) => {
      if (s.tick === DUE - 300) return acting(s, { type: 'set_rest', on: false });
      if (s.tick === NEXT - 700) return acting(s, { type: 'set_rest', on: true });
      if (s.routine.stay === 'rest' && s.routine.restAlone && s.tick === s.routine.ends - REST_TICKS + 50) return acting(s, { type: 'set_rest', on: false }, { type: 'set_rest', on: true });
      return s;
    });
    // Rest on again 700 ticks before the date (900 until decision 192): the rest alone begins 527 ticks
    // before it and is cut short eleven times. Its evening is 23 ticks after the date (35 before), and its
    // rest ends in season 23 (it ended in season 24 before): rest is neglected through season 22 and
    // kept from season 23 (before: neglected through season 23, kept from 24).
    const cuts = changes.filter(([t]) => t > DUE + 200 && t < NEXT);
    expect(cuts).toHaveLength(11);
    expect(cuts[0]?.[0]).toBe(NEXT - 527);
    expect(cuts.every(([, x, due]) => x === 'called>rest' && due === 23)).toBe(true);
    expect(watch.evenings).toEqual([0, DUE, NEXT + 23]);
    expect(watch.rests.map((x) => [x.end, x.evening])).toEqual([[NEXT + 23 + EVENING_TICKS + REST_TICKS, true]]);
    expect(watch.restRun[22]).toBe(13);
    expect(watch.restRun[23]).toBe(0);
  });

  it('takes a rest alone that is still called at a date into the date’s coming home, with its evening', () => {
    // A talk is taken 100 ticks before the date of season 23, and the two couples sit together until
    // 100 ticks after it; rest is on again 50 ticks before the date: the rest alone is called at once,
    // and at the date it is still called (it cannot begin while the talk sits), and the date takes it
    // in. (Until decision 192 rest was on again 800 ticks before the date, and the far feller was not
    // home yet when the talk was taken; with a season of 600 ticks he is home earlier, as the date nears.) When the talk is over, the date's evening is held, and its rest.
    const talk = (s: RtState) => acting(patchRt(s, { disagreement: { a: 'noah', b: 'japheth', variant: 0 } }), { type: 'talk' });
    const { watch, changes } = course(household(SEED), NEXT + 2 * SEASON_TICKS, (s) =>
      s.tick === DUE - 300 ? acting(s, { type: 'set_rest', on: false }) : s.tick === NEXT - 100 ? talk(s) : s.tick === NEXT - 50 ? acting(s, { type: 'set_rest', on: true }) : s,
    );
    const evening = watch.evenings[2] as number;
    expect(evening).toBeGreaterThan(NEXT);
    expect(changes.filter(([t]) => t > DUE + 200)).toEqual([
      [evening, 'called>evening', 23],
      [evening + EVENING_TICKS, 'evening>rest', 23],
      [evening + EVENING_TICKS + REST_TICKS, 'rest>none', 35],
    ]);
    expect(watch.rests.map((x) => x.evening)).toEqual([true]);
  });
});

/**
 * An adversarial household: roles changed at random; orders timed near dates; the rotation and rest
 * switched on and off, also within one pause, also round an order (the reviewer's trick); talks near
 * dates, and comfort once (step 21: the game allows it once; taken again at once after it ended, as
 * this household did before, it held a date's stay for more than four seasons on seed 2968). The regions run as the seed draws them, except that the test holds every
 * region safe: these runs are about the calendar (a member cut off is the excuse of rule C, tested in
 * routine.test.ts). Unity is held up at each season's start and food is plentiful.
 */
function adversary(seed: number, until: number, each: (before: RtState, after: RtState, events: readonly RtEvent[]) => void): RtState {
  const rand = lcg(seed * 104729 + 7);
  const land = Array.from({ length: HEX_COUNT }, (_, h) => h).filter((h) => map.hexes[h]?.terrain !== 'water');
  const rotations: RtWorship[][] = [[ACCOUNT, PRAYER], [PREPARE_RIDICULE], [RETELL, ACCOUNT, PRAYER], [], []];
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)] as T;
  const order = (): RtOrder => (rand() < 0.7 ? { kind: 'warn', settlement: pick(map.settlements) } : { kind: 'explore', ...centreOf(pick(land)) });
  const tryAct = (s: RtState, a: RtAction): RtState => {
    const r = act(s, a);
    return r.ok ? r.state : s;
  };
  return drive(
    household(seed),
    until,
    (x) => {
      let s = held(x);
      const nextDate = nextDateOf(s.tick);
      const prevDate = nextDate - COMING_HOME_SEASONS;
      const near = nextDate * SEASON_TICKS - s.tick < 1200 || (prevDate >= COMING_HOME_FIRST_SEASON && s.tick - prevDate * SEASON_TICKS < 900);
      const rate = near ? 0.02 : 0.002;
      if (rand() < rate) s = tryAct(s, { type: 'set_worship', rotation: pick(rotations) });
      if (rand() < rate) s = tryAct(s, { type: 'set_rest', on: rand() < 0.6 });
      // Rest off and on again in one pause.
      if (rand() < rate / 2) s = tryAct(tryAct(s, { type: 'set_rest', on: false }), { type: 'set_rest', on: true });
      // The reviewer's trick: both off for the pause in which an order is given.
      if (rand() < rate) {
        const rotation = s.routine.rotation;
        const rest = s.routine.rest;
        s = tryAct(tryAct(s, { type: 'set_worship', rotation: [] }), { type: 'set_rest', on: false });
        s = tryAct(s, { type: 'order', member: pick(MEMBERS), order: order() });
        s = tryAct(tryAct(s, { type: 'set_worship', rotation: [...rotation] }), { type: 'set_rest', on: rest });
      }
      if (rand() < rate) s = tryAct(s, { type: 'order', member: pick(MEMBERS), order: order() });
      if (rand() < rate / 2 && s.disagreement === null && s.talk === null) {
        const a = pick(['noah', 'shem', 'ham', 'japheth'] as const);
        const b = pick((['noah', 'shem', 'ham', 'japheth'] as const).filter((x) => x !== a));
        s = tryAct(patchRt(s, { disagreement: { a, b, variant: 0 } }), { type: 'talk' });
      }
      // Comfort once in a campaign, as the game allows it (decision 173): a comfort taken again at once
      // after the last one ends holds the family for four seasons and more, which no game can do.
      if (rand() < rate / 4 && s.comfort === null) {
        s = tryAct(patchRt(s, { lamechDeathSeason: Math.floor(s.tick / SEASON_TICKS) - 1 }), { type: 'comfort' });
      }
      if (rand() < rate) {
        const role: RoleId | null = rand() < 0.15 ? null : pick(ROLES);
        const zone = role === 'feller' ? centreOf(pick(map.forests)) : undefined;
        s = tryAct(s, { type: 'set_role', member: pick(MEMBERS), role, ...(zone ? { zone } : {}) });
      }
      return s;
    },
    each,
  );
}

describe('the lead’s decision of 2026-12-08 (third review of step 20): every date is held or counts as neglected', () => {
  it.each([1, 2, 3, 5, 12, 37, 2968, 7])('holds for an adversarial household over forty years (seed %i)', (seed) => {
    const watch = dateWatch(`seed ${seed}`);
    const end = adversary(seed, FORTY_YEARS, watch.each);
    expect(end.tick).toBe(FORTY_YEARS);
    const { checked, broken } = watch.check();
    expect(broken).toBeNull();
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it('finds a date that was neither held nor counted as neglected (the measure itself)', () => {
    const watch = dateWatch('probe');
    // A run in which the routine is set aside by hand at every date: nothing held, nothing counted.
    const start = household(SEED);
    drive(
      start,
      20 * SEASON_TICKS,
      (s) => patchRt(s, { routine: { ...s.routine, dueSeason: 1_000_000, worshipKept: true, restKept: true }, worshipNeglect: 0, restNeglect: 0 }),
      watch.each,
    );
    expect(watch.check().broken).toBe('probe: date 11: no evening held and worship never counted as neglected');
  });
});
