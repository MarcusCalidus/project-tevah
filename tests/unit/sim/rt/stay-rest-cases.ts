import { SEASON_TICKS, STAY_HORIZON_SEASONS } from '../../../../src/sim/data/rt.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { cropLeft } from '../../../../src/sim/rt/loops.ts';
import { knownState, lossCounts, lossOn, quietTick } from '../../../../src/sim/rt/staycost.ts';
import type { RtStayCost, RtStayLoss } from '../../../../src/sim/rt/staycost.ts';
import { seasonIndexOf, seasonOfTick, yearOfTick } from '../../../../src/sim/rt/time.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { ACCOUNT, patchRt } from './helpers.ts';
import { prepared, ticks } from './stay-cases.ts';
import type { StayCase } from './stay-cases.ts';

/*
 * Step 22i (decision 234): the states on which the answer to "what would switching the rest days on
 * cost" (staycost.ts `restCost`) is pinned, and the plain reference that recorded it
 * (stay-rest-pinned.json).
 *
 * The states: the prepared starts of step 22h with farmers (seeds 1 and 12), on which rest has come to
 * count as neglected by play: rest days switched off, then, 60 ticks into the first sowing, the worship
 * evening arranged while a coming home was due, so that it is called at once and held without its rest
 * (routine.ts: rest counts as neglected from then on). From there, at ticks of a sowing, a growing season, a harvest and a fallow
 * season (both years 1 and 2): with the evening arranged; without it (the arrangement taken back); and,
 * at some of them, with a coming home under way (the evening called again, rest still off: switching
 * rest on then only adds the rest to that stay and calls nobody home) and with a member's errand under
 * way (the rest alone then waits for the errand: a call at once). Step 22i, the review (kind b): at
 * every one of those ticks, a coming home called (the calendar's date made due), the same at its
 * evening, a call at once waiting for an errand (the evening arranged while a coming home was due), and
 * an evening put off to the next fallow; switching rest on adds the rest to each.
 */

/**
 * Rest neglected by play on a prepared start with farmers: rest off, 60 ticks of work, a coming home due
 * with none arranged (as stay-cases.ts `prepared` makes it due), the evening arranged and so called at
 * once, held without rest. Null where that did not come about.
 */
function neglected(seed: number): RtState | null {
  const worked = ticks(prepared(seed, true, false), 60);
  if (!worked) return null;
  let s = patchRt(worked, { routine: { ...worked.routine, worshipKept: false, dueSeason: seasonIndexOf(worked.tick) } });
  for (const action of [{ type: 'set_rest', on: false }, { type: 'set_worship', rotation: [ACCOUNT] }] as const) {
    const r = act(s, action);
    if (!r.ok) return null;
    s = r.state;
  }
  for (let i = 0; i < 2000 && s.routine.stay !== 'none'; i++) {
    const next = ticks(s, 1);
    if (!next) return null;
    s = next;
  }
  return s.routine.stay === 'none' && s.routine.restKept === false && !s.routine.rest ? s : null;
}

/** The ticks the cases are taken at: late sowing; the first ticks, early and late growing; the first ticks, early and late harvest; early and late fallow; the next sowing. */
const AT = [450, SEASON_TICKS + 5, SEASON_TICKS + 120, SEASON_TICKS + 500, 2 * SEASON_TICKS + 5, 2 * SEASON_TICKS + 30, 2 * SEASON_TICKS + 450, 3 * SEASON_TICKS + 20, 3 * SEASON_TICKS + 590, 4 * SEASON_TICKS + 300] as const;

/** The pinned states of step 22i, in a fixed order with names that say where each comes from. */
export function restCases(): StayCase[] {
  const cases: StayCase[] = [];
  const add = (name: string, s: RtState | null): void => {
    if (s && !s.complete) cases.push({ name: `${name} @${s.tick}`, state: s });
  };
  for (const seed of [1, 12]) {
    const base = neglected(seed);
    if (!base) throw new Error(`seed ${seed}: rest did not come to be neglected`);
    AT.forEach((at, k) => {
      const s = at > base.tick ? ticks(base, at - base.tick) : null;
      if (!s || s.routine.stay !== 'none') return;
      add(`rest ${seed} evening`, s);
      const taken = act(s, { type: 'set_worship', rotation: [] });
      add(`rest ${seed} no evening`, taken.ok ? taken.state : null);
      if (k % 2 === 0) {
        // A coming home under way: the calendar's date made due now, the evening arranged, rest off; one tick calls it.
        const due = ticks(patchRt(s, { routine: { ...s.routine, dueSeason: seasonIndexOf(s.tick) } }), 1);
        add(`rest ${seed} coming home`, due && due.routine.stay !== 'none' ? due : null);
      }
      if (k % 2 === 1) {
        // A member's errand under way (Shem, a hewer at the ark, sent to warn), one tick after he set off: the rest alone waits for it.
        const sent = act(s, { type: 'order', member: 'shem', order: { kind: 'warn', settlement: getMap().settlements[0] as number } });
        let going = sent.ok ? sent.state : null;
        for (let i = 0; i < 300 && going && !going.members.some((m) => m.order !== null && m.order.stage !== 'waiting'); i++) going = ticks(going, 1);
        add(`rest ${seed} errand`, going && going.routine.stay === 'none' && going.members.some((m) => m.order !== null && m.order.stage !== 'waiting') ? going : null);
      }
    });
  }
  // Step 22i, the review: a coming home under way or waiting, to which switching the rest days on adds
  // its rest (kind b), at every tick of AT on both seeds.
  for (const seed of [1, 12]) {
    const base = neglected(seed) as RtState;
    AT.forEach((at, k) => {
      const s = at > base.tick ? ticks(base, at - base.tick) : null;
      if (!s || s.routine.stay !== 'none') return;
      const dueNow = patchRt(s, { routine: { ...s.routine, dueSeason: seasonIndexOf(s.tick) } });
      const called = ticks(dueNow, 1);
      if (k % 2 === 1) add(`rest ${seed} coming home`, called && called.routine.stay !== 'none' ? called : null);
      // At the evening: the same coming home, once all eight are home and the evening has begun.
      let held = called;
      for (let i = 0; i < 600 && held && held.routine.stay !== 'evening'; i++) held = ticks(held, 1);
      add(`rest ${seed} at the evening`, held && held.routine.stay === 'evening' ? held : null);
      // A call at once waiting: the evening arranged while a coming home was due with none arranged and Shem's errand is under way.
      const sent = act(patchRt(s, { routine: { ...s.routine, rotation: [], worshipKept: false } }), { type: 'order', member: 'shem', order: { kind: 'warn', settlement: getMap().settlements[0] as number } });
      let going = sent.ok ? sent.state : null;
      for (let i = 0; i < 300 && going && !going.members.some((m) => m.order !== null && m.order.stage !== 'waiting'); i++) going = ticks(going, 1);
      const arranged = going ? act(going, { type: 'set_worship', rotation: [ACCOUNT] }) : null;
      add(`rest ${seed} call waiting`, arranged?.ok && arranged.state.routine.atOnce ? arranged.state : null);
      // An evening put off to the next fallow (as a member cut off from home leaves it; the routine set so).
      const fallow = Math.ceil((seasonIndexOf(s.tick) + 1 - 3) / 4) * 4 + 3;
      add(`rest ${seed} evening put off`, patchRt(s, { routine: { ...s.routine, evening: ACCOUNT, dueSeason: fallow, offCalendar: true } }));
    });
  }
  return cases;
}

type Snapshot = ReadonlyMap<number, { readonly sown: number; readonly tended: number; readonly left: number; readonly per: number }>;

/** The household's explored fields at a season's end (as staycost.ts reads them, written again here). */
function snapshot(s: RtState): Snapshot {
  const map = getMap();
  return new Map(
    s.fields
      .filter((f) => s.explored[f.hex] === 1 && map.householdFields.includes(f.hex))
      .map((f) => [f.hex, { sown: f.sown, tended: f.tended, left: cropLeft({ base: s }, f), per: cropLeft({ base: s }, { ...f, sown: 1, tended: 0, reaped: 0 }) }]),
  );
}

/** Whether a stay is under way in a play (staycost.ts `stayOf`, written again here). */
function stayUnderWay(s: RtState): boolean {
  const r = s.routine.stay;
  const c = s.comfort?.stage;
  return r === 'called' || r === 'gathered' || r === 'evening' || r === 'rest' || r === 'put_off' || s.routine.atOnce || c === 'called' || c === 'together' || c === 'put_off';
}

const everyoneHome = (s: RtState): boolean => s.members.every((m) => m.where.kind === 'place' && m.where.hex === getMap().home);

type Kind = 'harvest' | 'sowing' | 'growing';
type Found = Record<Kind, Map<number, RtStayLoss>>;

/** Plays `from` tick by tick to the tick `until`, keeping the fields at every season's end. */
function plainPlay(from: RtState, until: number): Map<number, Snapshot> {
  const ends = new Map<number, Snapshot>();
  let b = from;
  while (b.tick < until && !b.complete) {
    b = quietTick(b);
    if (b.tick % SEASON_TICKS === 0) ends.set(b.tick / SEASON_TICKS - 1, snapshot(b));
  }
  return ends;
}

/** Every season from `first` before the tick `until` in which `withEnds` lost a harvest, a sowing or tending against `withoutEnds`. */
function plainLosses(first: number, until: number, withEnds: Map<number, Snapshot>, withoutEnds: Map<number, Snapshot>): Found {
  const found: Found = { harvest: new Map(), sowing: new Map(), growing: new Map() };
  for (let k = first; k * SEASON_TICKS < until; k++) {
    const season = seasonOfTick(k * SEASON_TICKS);
    if (season === 'fallow') continue;
    const w = withEnds.get(k);
    const wo = withoutEnds.get(k);
    if (!w || !wo) continue;
    let fields = 0;
    let amount = 0;
    for (const [hex, f] of wo) {
      const g = w.get(hex);
      if (!g) continue;
      const lost = lossOn(season, g, f);
      if (lossCounts(lost)) {
        fields++;
        amount += lost;
      }
    }
    if (fields > 0) found[season].set(k, { when: k === first ? 'this' : 'next', season, year: yearOfTick(k * SEASON_TICKS), fields, amount });
  }
  return found;
}

/** The known state with no coming home at all (staycost.ts `bareState`, written again here): nothing arranged or called, rest off, no date. */
function noComingHome(known: RtState): RtState {
  return { ...known, routine: { ...known.routine, rotation: [], rest: false, dueSeason: Number.MAX_SAFE_INTEGER, stay: 'none', callDue: -1, offCalendar: false, ends: -1, evening: null, withRest: false, restAlone: false, atOnce: false } };
}

/**
 * The plain reference (decision 234, the method of decision 204 without step 22h's shortcuts, and the
 * lead's reading of the review for a coming home under way): the switch taken on the state as the player
 * knows it. Null where the rest days are on already. Where it calls a rest alone: the play with the stay,
 * tick by tick, until everybody is back at work and on to the end of that season (no early stop), against
 * the play without it from the same known state over exactly the same ticks. Where a coming home is
 * under way or waiting (called, gathered, put off, at the evening; an evening put off; a call at once
 * waiting) and the switch adds its rest: the stay with the rest and the stay without it, each against
 * the play with no coming home, over the same ticks, and a kind of work told only in a season in which
 * the stay without the rest does not already cost it. Nothing is kept between calls; each kind's first
 * season told.
 */
export function referenceRestCost(state: RtState): RtStayCost | null {
  if (state.routine.rest) return null;
  const known = knownState(JSON.parse(JSON.stringify(state)) as RtState);
  const chosen = act(known, { type: 'set_rest', on: true });
  if (!chosen.ok) return null;
  const r = known.routine;
  const alone = chosen.state.routine.restAlone;
  const under = r.stay === 'called' || r.stay === 'gathered' || r.stay === 'put_off' || r.stay === 'evening';
  const waiting = r.stay === 'none' && (r.evening !== null || r.atOnce);
  if (!alone && !(under && chosen.state.routine.withRest !== r.withRest) && !waiting) return null;
  const first = seasonIndexOf(state.tick);
  const horizon = (first + 1 + STAY_HORIZON_SEASONS) * SEASON_TICKS;
  const withEnds = new Map<number, Snapshot>();
  let a = chosen.state;
  let home = -1;
  let back = -1;
  let held = stayUnderWay(a);
  if (!held) back = state.tick;
  let end = (first + 1) * SEASON_TICKS;
  while (a.tick < end && !a.complete) {
    a = quietTick(a);
    if (home < 0 && held && everyoneHome(a)) home = a.tick;
    if (back < 0 && held && !stayUnderWay(a)) {
      back = a.tick;
      end = Math.max(end, (seasonIndexOf(back - 1) + 1) * SEASON_TICKS);
    }
    if (back < 0 && a.tick >= end) end = Math.min(horizon, end + SEASON_TICKS);
    if (a.tick % SEASON_TICKS === 0) withEnds.set(a.tick / SEASON_TICKS - 1, snapshot(a));
    held = held || stayUnderWay(a);
  }
  if (back < 0) back = a.tick;
  const withoutEnds = plainPlay(known, a.tick);
  let found: Found;
  let leftOut: Found = { harvest: new Map(), sowing: new Map(), growing: new Map() };
  if (alone) found = plainLosses(first, a.tick, withEnds, withoutEnds);
  else {
    const bare = plainPlay(noComingHome(known), a.tick);
    found = plainLosses(first, a.tick, withEnds, bare);
    leftOut = plainLosses(first, a.tick, withoutEnds, bare);
  }
  const firstOf = (kind: Kind): RtStayLoss | null => [...found[kind]].sort((x, y) => x[0] - y[0]).find(([k]) => !leftOut[kind].has(k))?.[1] ?? null;
  const harvest = firstOf('harvest');
  const sowing = firstOf('sowing');
  const tending = firstOf('growing');
  if (!harvest && !sowing && !tending) return null;
  return { harvest, sowing, tending, home, back };
}

/** What is pinned of one state: the answer for switching the rest days on. */
export interface PinnedRest {
  readonly name: string;
  readonly rest: RtStayCost | null;
}
