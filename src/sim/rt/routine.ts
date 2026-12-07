import {
  COMFORT_STAY_SEASONS,
  COMING_HOME_FIRST_SEASON,
  COMING_HOME_GAP_SEASONS,
  COMING_HOME_SEASONS,
  EVENING_TICKS,
  LOADED_PACE,
  REST_TICKS,
  SEASON_TICKS,
  TALK_TICKS,
} from '../data/rt.ts';
import { SEASONS_PER_YEAR } from '../data/time.ts';
import { COMFORT_SEASONS } from '../data/unity.ts';
import { PREPARE_TOPICS, SEASONS, WORSHIP_FORMATS, WORSHIP_TOPICS } from '../ids.ts';
import type { MemberId, RoutineRefusal } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import type { Disagreement } from '../types.ts';
import { working } from './draft.ts';
import type { Mutable, Working, WorkingMember } from './draft.ts';
import { farthestTicks } from './network.ts';
import { seasonIndexOf } from './time.ts';
import type { RtEvent, RtGathering, RtMember, RtRoutine, RtState, RtWorship } from './types.ts';
import { networkFor, ticksTo } from './walk.ts';

/*
 * Rules section 7, with the lead's reading of 2026-12-08: the household's standing routine. At the
 * start an evening arranged at tick 0 is held at once, with no rest stay after it. Every later coming
 * home is due on a fixed calendar, at the start of the `fallow` season of every third year (season
 * indices 11, 23, 35 …); the family is called before it (each member sets off in time to be home at
 * that moment, the farthest first); the evening begins when the last of the eight is home and not
 * before it is due, and the family rests after it, the stay ending before `sowing` when it began on
 * time. An evening arranged later, when a coming home had been due with none arranged, calls the
 * family at once. After a stay held late or arranged later, the next date is skipped when it falls
 * less than four seasons after the stay's end. Talking a disagreement through and comforting one
 * another call the couples, or everybody, home as well. This file holds the household's part (rules
 * section 14, step 1 of a tick, and the player's actions); what each member does about it is
 * `nextStep`'s (priority.ts).
 */

/**
 * The calendar of comings home: the first date (a season index 11, 23, 35 …) whose start is at or after
 * tick `end`, the end of a stay. When the stay was off the calendar (held late, or an evening arranged
 * later) and that date's start falls less than COMING_HOME_GAP_SEASONS after `end`, the date after it.
 */
export function nextDue(end: number, offCalendar: boolean): number {
  const season = Math.ceil(end / SEASON_TICKS);
  const k = season <= COMING_HOME_FIRST_SEASON ? 0 : Math.ceil((season - COMING_HOME_FIRST_SEASON) / COMING_HOME_SEASONS);
  const date = COMING_HOME_FIRST_SEASON + k * COMING_HOME_SEASONS;
  return offCalendar && date * SEASON_TICKS - end < COMING_HOME_GAP_SEASONS * SEASON_TICKS ? date + COMING_HOME_SEASONS : date;
}

/** The four members of the two couples of a disagreement, husbands first. */
export function couplesOf(d: Pick<Disagreement, 'a' | 'b'>): MemberId[] {
  return [d.a, `${d.a}_wife`, d.b, `${d.b}_wife`] as MemberId[];
}

/**
 * Whether comforting (everybody) or talking (the two couples) calls a member home, and whether they
 * sit together already. Comforting comes first (rules section 5).
 */
export function gatheringFor(state: Pick<RtState, 'comfort' | 'talk' | 'disagreement'>, id: MemberId): { readonly kind: 'comfort' | 'talk'; readonly together: boolean } | null {
  if (state.comfort && state.comfort.stage !== 'done') return { kind: 'comfort', together: state.comfort.stage === 'together' };
  if (state.talk && state.disagreement && couplesOf(state.disagreement).includes(id)) return { kind: 'talk', together: state.talk.stage === 'together' };
  return null;
}

/** Whether a member's direct order is under way (begun and not yet done): it comes before coming home (rules section 5). */
export function onErrand(m: Pick<RtMember, 'order'>): boolean {
  return m.order !== null && m.order.stage !== 'waiting';
}

/** The ticks a member takes to walk home from where they are, at their pace (loaded if they carry); null where no way leads home. */
export function ticksHome(w: Working, m: WorkingMember): number | null {
  return ticksTo(w, m, getMap().home, m.load !== null);
}

/**
 * A margin on `farthestTicks` that covers a load's slower pace, the stretch a walker finishes first
 * and the one hex by which a way home differs from the network's cost: the bound beyond which nobody
 * needs to set off yet, so that the exact walk is counted only near a due moment.
 */
const STRETCH_MARGIN_TICKS = 200;

/** The most ticks a walk home can take a member in their network, loaded, with a margin: a cheap bound for `ticksHome`. */
export function homeReach(w: Working, m: WorkingMember): number {
  return Math.ceil(farthestTicks(networkFor(w, m)) / LOADED_PACE) + STRETCH_MARGIN_TICKS;
}

/** Whether some member who is neither on an errand nor called by a gathering must set off now to be home in `left` ticks. */
function someoneMustSetOff(state: RtState, left: number): boolean {
  const w = working(state);
  for (const m of w.members) {
    if (onErrand(m) || gatheringFor(state, m.id)) continue;
    if (left > homeReach(w, m)) continue;
    const ticks = ticksHome(w, m);
    if (ticks !== null && ticks >= left) return true;
  }
  return false;
}

/**
 * The lead's reading of 2026-12-08: an evening put off is held at the start of the next `fallow`
 * season: the index of the first `fallow` season that begins at or after tick `t`.
 */
export function nextFallow(t: number): number {
  const fallow = SEASONS.indexOf('fallow');
  const season = Math.ceil(t / SEASON_TICKS);
  return season + ((fallow - (season % SEASONS_PER_YEAR) + SEASONS_PER_YEAR) % SEASONS_PER_YEAR);
}

/** Whether some member has no way home now (rules sections 7 and 11: cut off from home). */
function someoneCutOff(state: RtState): boolean {
  const w = working(state);
  return w.members.some((m) => ticksHome(w, m) === null);
}

/** The entry of the rotation the next evening takes, and the rotation's place moved on; null when none is arranged. */
function takeEvening(r: Mutable<RtRoutine>): RtWorship | null {
  const n = r.rotation.length;
  if (n === 0) return null;
  const entry = r.rotation[r.next % n] as RtWorship;
  r.next = (r.next + 1) % n;
  return { format: entry.format, topic: entry.topic };
}

/**
 * Calls the family home for the moment `due` (a tick: the calendar's, the `fallow` an evening was put
 * off to, or now, for an evening arranged later): with the evening that was put off, or else the
 * rotation's next evening if one is arranged, and with rest as rest days are set, but with no rest
 * stay at the start (tick 0: the family has not worked yet). The worship evening counts as kept from
 * this season when one is called, rest by its setting from this season. `offCalendar`: an evening
 * arranged later (a coming home put off is off the calendar already).
 */
function callHome(r: Mutable<RtRoutine>, due: number, offCalendar: boolean): void {
  r.stay = 'called';
  r.callDue = due;
  r.offCalendar = r.offCalendar || offCalendar;
  r.ends = -1;
  r.evening = r.evening ?? takeEvening(r);
  r.withRest = r.rest && due !== 0;
  if (r.evening) r.worshipKept = true;
  r.restKept = r.rest;
}

/** The event of an evening held (tier 1's `worship`, as `resolve.ts` tells it): for `account` and `retell` the cycle's next topic. */
function eveningEvent(r: Mutable<RtRoutine>, e: RtWorship): RtEvent {
  if (e.format === 'account' || e.format === 'retell') {
    const topic = WORSHIP_TOPICS[r.topic % WORSHIP_TOPICS.length] as string;
    r.topic = (r.topic + 1) % WORSHIP_TOPICS.length;
    return { id: 'worship', params: { format: e.format, topic } };
  }
  if (e.format === 'prepare' && e.topic) return { id: 'worship', params: { format: 'prepare', topic: e.topic } };
  return { id: 'worship', params: { format: e.format } };
}

/**
 * The family is home and the moment has come: the evening begins (with rest after it), or the rest
 * alone. One that begins after the moment it was called for was put off: it is off the calendar.
 */
function begin(r: Mutable<RtRoutine>, t: number, events: RtEvent[]): void {
  const season = seasonIndexOf(t);
  const e = r.evening;
  if (e) {
    events.push(eveningEvent(r, e));
    // Formats are compared as tier 1 compares them: `prepare` is one format whatever its topic; the first evening counts as different.
    r.different = e.format !== (r.last?.format ?? 'none');
    r.last = e;
    r.lastSeason = season;
    r.stay = 'evening';
    r.ends = t + EVENING_TICKS;
  } else {
    r.stay = 'rest';
    r.ends = t + REST_TICKS;
  }
  if (t > r.callDue) r.offCalendar = true;
}

/** The stay ends at tick `t`: the next coming home is the next on the calendar (`nextDue`). */
function endStay(r: Mutable<RtRoutine>, t: number): void {
  r.dueSeason = nextDue(t, r.offCalendar);
  r.stay = 'none';
  r.callDue = -1;
  r.offCalendar = false;
  r.ends = -1;
  r.evening = null;
}

const isHome = (m: Pick<RtMember, 'where'>): boolean => m.where.kind === 'place' && m.where.hex === getMap().home;

/**
 * Rules section 14, step 1 of a tick: the routine. Comforting and talking reach their time together
 * when those they call are home (never during the evening), and end; a coming home is called, held
 * or ended. Pure: returns the state with the routine's part done and the events it tells (an evening
 * held, a disagreement talked through).
 */
export function routineStep(state: RtState): { readonly state: RtState; readonly events: readonly RtEvent[] } {
  const t = state.tick;
  const events: RtEvent[] = [];
  const r: Mutable<RtRoutine> = { ...state.routine };
  let { talk, comfort, disagreement, talked } = state;
  const allHome = state.members.every(isHome);

  // Comforting one another (decision 173): two seasons together, counted from when the last one is home.
  if (comfort?.stage === 'called' && allHome && r.stay !== 'evening') comfort = { stage: 'together', ends: t + COMFORT_STAY_SEASONS * SEASON_TICKS };
  else if (comfort?.stage === 'together' && t >= comfort.ends) comfort = { stage: 'done', ends: comfort.ends };
  // Talking a disagreement through: the two couples sit together, and it ends.
  if (talk && disagreement) {
    const four = couplesOf(disagreement);
    if (talk.stage === 'called' && state.members.filter((m) => four.includes(m.id)).every(isHome) && r.stay !== 'evening') {
      talk = { stage: 'together', ends: t + TALK_TICKS };
    } else if (talk.stage === 'together' && t >= talk.ends) {
      events.push({ id: 'disagreement_resolved', params: { couple_a: disagreement.a, couple_b: disagreement.b } });
      disagreement = null;
      talk = null;
      talked = true;
    }
  }
  const busy = (comfort !== null && comfort.stage !== 'done') || talk !== null;

  // The coming home.
  const arranged = r.rotation.length > 0;
  if (r.stay === 'none') {
    const due = r.dueSeason * SEASON_TICKS;
    // An evening put off (r.evening kept) is called at its `fallow` even when the arrangement was taken back.
    if (arranged || r.rest || r.evening !== null) {
      if (t >= due || someoneMustSetOff(state, due - t)) callHome(r, due, false);
    } else if (t >= due) {
      // With both off nobody is called: worship and rest are neglected from the season it would have been due.
      r.worshipKept = false;
      r.restKept = false;
      while (r.dueSeason * SEASON_TICKS <= t) r.dueSeason += COMING_HOME_SEASONS;
    }
  }
  if (r.stay === 'called' || r.stay === 'gathered' || r.stay === 'put_off') {
    // A coming home due without an evening: worship is neglected from the season it was due.
    if (r.evening === null && t >= r.callDue) r.worshipKept = false;
    // Rules section 7: while a member is cut off from home the evening is put off: nobody is called or
    // held, and the call is taken back if it was made. Once every member has a way, the coming home
    // becomes due at the start of the next `fallow` season that begins at or after that moment (the
    // lead's reading of 2026-12-08), so that it never takes a sowing or a harvest; if that is the
    // calendar's own next date, it is simply that one. The family is called for it as for any other,
    // with the evening it was put off with. The seasons count as kept meanwhile.
    if (!allHome && someoneCutOff(state)) {
      r.stay = 'put_off';
    } else if (r.stay === 'put_off') {
      r.dueSeason = nextFallow(t);
      r.offCalendar = r.dueSeason !== nextDue(t, false);
      r.stay = 'none';
      r.callDue = -1;
    } else if (allHome && !busy) {
      // The family waits at home for a member on an errand: the errand is finished first (rules
      // section 7; an errand comes before coming home, priority.ts). An errand is begun only when it
      // can be back before the next coming home is due, so on the calendar that wait is short (none
      // in twenty years of a careful run with errands at random: guards.test.ts). It is longer only
      // after something the player chose at that moment, and that is not a fault: an evening arranged
      // later calls the family at once, also while a member is on an errand; and a talk or comfort
      // taken just before a due moment calls an errand's member home first, so that the errand goes on
      // after the family is called.
      if (t >= r.callDue) begin(r, t, events);
      else r.stay = 'gathered';
    } else {
      r.stay = 'called';
    }
  } else if (r.stay === 'evening' && t >= r.ends) {
    if (r.withRest) {
      r.stay = 'rest';
      r.ends = t + REST_TICKS;
    } else {
      endStay(r, t);
    }
  } else if (r.stay === 'rest' && t >= r.ends) {
    endStay(r, t);
  }

  const routine = sameRoutine(r, state.routine) ? state.routine : r;
  const changed = routine !== state.routine || talk !== state.talk || comfort !== state.comfort || disagreement !== state.disagreement || talked !== state.talked;
  return { state: changed ? { ...state, routine, talk, comfort, disagreement, talked } : state, events };
}

function sameRoutine(a: RtRoutine, b: RtRoutine): boolean {
  for (const key of Object.keys(a) as (keyof RtRoutine)[]) if (a[key] !== b[key]) return false;
  return true;
}

/** Whether a value is a rotation entry: a format, and a topic exactly for `prepare`. */
function isEntry(e: unknown): e is RtWorship {
  if (e === null || typeof e !== 'object') return false;
  const x = e as { format?: unknown; topic?: unknown };
  if (!WORSHIP_FORMATS.includes(x.format as never)) return false;
  if (x.format === 'prepare') return PREPARE_TOPICS.includes(x.topic as never);
  return x.topic === null || x.topic === undefined;
}

const sameEntry = (a: RtWorship, b: RtWorship): boolean => a.format === b.format && a.topic === b.topic;

/**
 * The action `set_worship` (rules section 7): the rotation, each entry once; an empty list takes the
 * arrangement back. A changed rotation starts at its first entry. An evening already called is held
 * as it was called. When a coming home was due and no evening was arranged (as at the start),
 * arranging one calls the family home at once: it is held as soon as all eight are there, with its
 * rest stay if rest days are on (none at tick 0), and the next coming home is the next on the
 * calendar (`nextDue`, off the calendar).
 */
export function setWorship(state: RtState, rotation: unknown): { readonly ok: true; readonly state: RtState } | { readonly ok: false; readonly reason: RoutineRefusal } {
  if (!Array.isArray(rotation) || !rotation.every(isEntry)) return { ok: false, reason: 'invalid_value' };
  const entries: RtWorship[] = rotation.map((e) => ({ format: e.format, topic: e.format === 'prepare' ? e.topic : null }));
  if (entries.some((e, k) => entries.findIndex((x) => sameEntry(x, e)) !== k)) return { ok: false, reason: 'invalid_value' };
  const old = state.routine;
  const same = entries.length === old.rotation.length && entries.every((e, k) => sameEntry(e, old.rotation[k] as RtWorship));
  const r: Mutable<RtRoutine> = same ? { ...old } : { ...old, rotation: entries, next: 0 };
  const t = state.tick;
  if (entries.length > 0 && !r.worshipKept) {
    if (r.stay === 'none') {
      callHome(r, t, true);
    } else if ((r.stay === 'called' || r.stay === 'gathered' || r.stay === 'put_off') && r.evening === null) {
      r.evening = takeEvening(r);
      r.worshipKept = true;
      r.callDue = Math.min(r.callDue, t);
      r.offCalendar = true;
    } else if (r.stay === 'rest' && r.evening === null) {
      // The family rests after a coming home without an evening: the evening is held now, and the rest after it.
      endStay(r, t);
      callHome(r, t, true);
    }
  }
  if (sameRoutine(r, old)) return { ok: true, state };
  return { ok: true, state: { ...state, routine: r } };
}

/**
 * The action `set_rest`. Until the rest of a coming home under way has begun, the coming home follows
 * the setting (the evening of the start has no rest stay), and rest counts by it; a coming home with
 * neither an evening nor rest left is not called any more. At the start (tick 0) rest counts by the
 * setting from the first season, with no stay.
 */
export function setRest(state: RtState, on: unknown): { readonly ok: true; readonly state: RtState } | { readonly ok: false; readonly reason: RoutineRefusal } {
  if (typeof on !== 'boolean') return { ok: false, reason: 'invalid_value' };
  const r: Mutable<RtRoutine> = { ...state.routine, rest: on };
  if (state.tick === 0) r.restKept = on;
  if (r.stay === 'called' || r.stay === 'gathered' || r.stay === 'put_off' || r.stay === 'evening') {
    r.withRest = on && r.callDue !== 0;
    r.restKept = on;
    if (!on && r.evening === null && r.stay !== 'evening') {
      r.stay = 'none';
      r.callDue = -1;
      r.offCalendar = false;
    }
  }
  if (sameRoutine(r, state.routine)) return { ok: true, state };
  return { ok: true, state: { ...state, routine: r } };
}

/** The action `talk` (decision 173): taken while a disagreement is open, once. */
export function takeTalk(state: RtState): { readonly ok: true; readonly state: RtState } | { readonly ok: false; readonly reason: RoutineRefusal } {
  if (state.disagreement === null) return { ok: false, reason: 'no_disagreement' };
  if (state.talk !== null) return { ok: false, reason: 'talk_under_way' };
  const talk: RtGathering = { stage: 'called', ends: -1 };
  return { ok: true, state: { ...state, talk } };
}

/** Whether comforting one another can be taken now: in the two seasons after the one at whose end Lamech's death was told, and only once. */
export function comfortPossible(state: Pick<RtState, 'lamechDeathSeason' | 'comfort' | 'tick'>): boolean {
  const season = seasonIndexOf(state.tick);
  const death = state.lamechDeathSeason;
  return death >= 0 && season > death && season <= death + COMFORT_SEASONS && state.comfort === null;
}

/** The action `comfort` (decision 173). */
export function takeComfort(state: RtState): { readonly ok: true; readonly state: RtState } | { readonly ok: false; readonly reason: RoutineRefusal } {
  if (!comfortPossible(state)) return { ok: false, reason: 'comfort_not_possible' };
  const comfort: RtGathering = { stage: 'called', ends: -1 };
  return { ok: true, state: { ...state, comfort } };
}
