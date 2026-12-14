import { FOOD_PER_SEASON, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../data/food.ts';
import { PRODUCED_MIN } from '../data/household.ts';
import { SEASON_TICKS, STAY_HORIZON_SEASONS } from '../data/rt.ts';
import type { SeasonId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { deepFreeze, isSealed, owned } from '../world.ts';
import { act } from './act.ts';
import { closeTick } from './ark.ts';
import { cropLeft } from './loops.ts';
import { membersStep } from './members.ts';
import { routineStep } from './routine.ts';
import { seenState } from './seen.ts';
import { endsSeason, seasonIndexOf, seasonOfTick, yearOfTick } from './time.ts';
import type { ActResult, RtAction, RtEvent, RtState, RtWorship } from './types.ts';

/*
 * Decision 204 (rules section 7): what a stay at home will cost, before the player chooses. Two choices
 * bring the whole family home outside the calendar's dates (and a third, decision 234, step 22i:
 * switching the rest days on while rest is neglected, `restCost`, answered the same way): arranging the worship evening after a
 * coming home was due (it calls the family home at once, the evening is held when all eight are there,
 * with its rest), and comforting one another after Lamech's death (everybody home for two seasons,
 * counted from when the last one is home). Neither rule changes; this is the answer to "what would this
 * stay cost", in ids and numbers, for the interface to put into one plain line.
 *
 * How it is worked out. The stay is played by the code that would play it: the player's action (`act`),
 * then the ticks of the routine and the members (`routineStep`, `membersStep`, `closeTick`), and beside
 * it the same ticks without the action. Both are played from what the player's view holds and from
 * nothing hidden (rules section 17): unity, the tools and each member's practice as the lowest value of
 * their word or level (seen.ts), the regions as they stand, and a season's end that only eats, spoils
 * and clears the fields after `fallow` (season.ts step 3): no draw is made (no disagreement, no named
 * event, no region's course), unity does not change, and food running out does not stop the play. Where
 * members walk and what they carry and are on their way to, the routine and the gatherings are taken as
 * the state has them: the map and the panels show them.
 *
 * What counts (the lead's reading, put to the maintainer): the seasons judged are the season under way
 * when the choice is made and every season that begins before everybody is back at work; each of them
 * that is `harvest`, `sowing` or `growing` is judged at its end. A household field counts as kept from
 * the harvest when more of its crop is left standing at the end of that harvest with the stay than
 * without it (the crop that stood and that nobody was there to reap), and as kept from the sowing when
 * less has been sown on it at the end of that sowing with the stay than without it. The review of step
 * 22g (the lead, on decision 220's word, for the maintainer's eye): a field counts as kept from tending
 * when less crop stands on it at the end of that growing season with the stay than without it (beyond
 * rounding, PRODUCED_MIN, as for the other two). The crop counted is the tending's share only (the
 * field as sown with the stay, tended as far as without it, against as it was tended with the stay), so
 * that a sowing the stay cut short before is told once, as the sowing. Fields worked by the household as it is set up now: the
 * members' roles and zones as they stand, unchanged in both plays.
 *
 * What the answer cannot know: a region's course (a member cut off puts a stay off; a region under
 * threat closes a zone), a disagreement or a named event to come, unity's changes at a season's end
 * (they move the work factor by a word), the tools worn across a word's edge and practice reaching the
 * next level at another moment than the lowest value of the word or level gives. Each moves the pace of
 * the work by a little (the evening itself lifts unity, which the play leaves where it is), and so what
 * is reaped or sown; none moves the stay's own length, which is fixed in ticks (the evening and its
 * rest) or in seasons (comfort) once the last member is home. The draws the play's own ticks make (the
 * answer to a warning on an errand under way) come from seed 0, never from the campaign's seed, and
 * touch no field.
 */

/** What a stay costs of one kind of work: the first season of that kind the stay keeps the family from (the harvest, the sowing, tending in `growing`). */
export interface RtStayLoss {
  /** `this`: the season under way when the choice is made; `next`: a season that begins later, before everybody is back at work. */
  readonly when: 'this' | 'next';
  /** That season (`harvest`, `sowing` or `growing`) and its year. */
  readonly season: SeasonId;
  readonly year: number;
  /** How many of the household's fields are kept from it. */
  readonly fields: number;
  /**
   * What is lost on those fields: for a harvest the crop left unreaped (food), for a sowing the sowing not
   * done (tier 1's `sown`), for tending the crop that will stand less at that growing season's end
   * (food, approximate: the harvest that follows may not reap all of it).
   */
  readonly amount: number;
}

/**
 * What a stay at home will cost (decision 204): for each of the harvest, the sowing and tending (the
 * review of step 22g), the first season of it that the stay keeps the family from, or null; and the stay
 * as played: the tick the last member is home (−1 when nobody is called within the seasons played) and
 * the tick everybody is back at work.
 */
export interface RtStayCost {
  readonly harvest: RtStayLoss | null;
  readonly sowing: RtStayLoss | null;
  /** Tending in a `growing` season: the fields on which less crop will stand at its end. */
  readonly tending: RtStayLoss | null;
  readonly home: number;
  readonly back: number;
}

/**
 * The state as the player knows it (rules section 17), to play on: `seenState`'s values for everything
 * hidden (unity, the tools, practice, the seed, the times of `unsafe` regions, the violence level, the
 * counts of neglect), with what the map and the panels show taken as it is: where each member walks and
 * what they carry and walk for, the errand under way, the recall, the routine, the gatherings, the
 * season of Lamech's death, and the window of each `threatened` region (its alert tells the season at
 * whose end it becomes `unsafe`, view.ts `unsafeAfter`), which decides whether a recalled member's way
 * home may cross it (escape.ts). Exported for the tests' plain reference of the play (step 22i).
 */
export function knownState(state: RtState): RtState {
  const seen = seenState(state);
  return deepFreeze({
    ...seen,
    routine: state.routine,
    lamechDeathSeason: state.lamechDeathSeason,
    regions: seen.regions.map((r, k) => {
      const real = state.regions[k];
      return real && real.status === 'threatened' ? { ...r, changeAt: real.changeAt } : r;
    }),
    members: seen.members.map((m, k) => {
      const real = state.members[k] ?? m;
      return { ...m, route: real.route, job: real.job, order: real.order, recall: real.recall };
    }),
  });
}

/**
 * A season's end with nothing drawn (season.ts step 3, course.ts, and the end of a recall from regions
 * all safe): eating, spoiling, the fields cleared after `fallow`, and a `threatened` region whose window
 * ends turned `unsafe`; how long it then stays so is hidden, and in the play it stays `unsafe` (at least
 * UNSAFE_MIN_SEASONS, two of the at most seven seasons played). No region comes under threat.
 */
function quietEnd(s: RtState): RtState {
  const fromLarder = Math.min(FOOD_PER_SEASON, s.stock.larder);
  let larder = s.stock.larder - fromLarder;
  let stores = Math.max(0, s.stock.stores - (FOOD_PER_SEASON - fromLarder));
  const kept = s.learned.includes('store_keeping');
  larder -= larder * (kept ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE);
  stores -= stores * (kept ? STORES_SPOILAGE_KEPT : STORES_SPOILAGE);
  const fallow = seasonOfTick(s.tick) === 'fallow';
  const season = seasonIndexOf(s.tick);
  const ends = (r: RtState['regions'][number]): boolean => r.status === 'threatened' && season >= r.changeAt;
  // The same sealed list where nothing changes, so that the ways made from it are kept (draft.ts `networkOf`).
  const regions = s.regions.some(ends) ? s.regions.map((r) => (ends(r) ? { ...r, status: 'unsafe' as const, changeAt: -1 } : r)) : s.regions;
  const safe = new Set(regions.filter((r) => r.status === 'safe').map((r) => r.id));
  return {
    ...s,
    regions,
    stock: { ...s.stock, larder, stores },
    fields: fallow ? s.fields.map((f) => ({ ...f, sown: 0, tended: 0, reaped: 0 })) : s.fields,
    members: s.members.map((m) => (m.recall && m.recall.from.length > 0 && m.recall.from.every((r) => safe.has(r)) ? { ...m, recall: null } : m)),
    ridiculed: false,
    nearSettlement: false,
    talked: false,
  };
}

/** The events of a quiet tick: none, one frozen empty list. */
const NO_EVENTS: readonly RtEvent[] = deepFreeze([]);

/**
 * One tick as `tick` plays it (tick.ts), with a quiet season's end; a design that fails its check is left
 * unchecked (both plays alike).
 *
 * Step 22h: the state it returns is not frozen all the way down, as the engine's states are: this play
 * is seen by nobody, and the ticks' own code never writes into a state it is handed (the engine hands
 * the members' part and the ark's part states it has not frozen either). Only the parts the ticks look
 * up by identity are sealed (the explored land and the regions, for the ways: draft.ts `networkOf`; the
 * design, for its facts: stages.ts `factsOf`), so that what is worked out once is found again. Freezing
 * the rest (the timber and the piles are new arrays on most ticks) took about half of the time; what a
 * tick gives does not depend on it. Exported for the tests' plain reference of the play (step 22i).
 */
export function quietTick(state: RtState): RtState {
  const routed = routineStep(state);
  const worked = membersStep(routed.state);
  const closed = closeTick(state, worked.state);
  let next = closed.ok ? closed.state : worked.state;
  if (endsSeason(state.tick)) next = quietEnd(next);
  deepFreeze(next.explored);
  deepFreeze(next.regions);
  deepFreeze(next.design);
  return { ...next, tick: state.tick + 1, lastEvents: NO_EVENTS };
}

/**
 * The household's fields at a season's end, by hex: what is sown and tended on each, the crop left
 * standing on it (`cropLeft`), and the crop one unit of `sown` or `tended` makes on it (its fertility,
 * with field_care's factor: tier 1 section 9).
 */
type Snapshot = ReadonlyMap<number, { readonly sown: number; readonly tended: number; readonly left: number; readonly per: number }>;

function fieldsOf(s: RtState): Snapshot {
  const map = getMap();
  const household = s.fields.filter((f) => s.explored[f.hex] === 1 && map.householdFields.includes(f.hex));
  return new Map(household.map((f) => [f.hex, { sown: f.sown, tended: f.tended, left: cropLeft({ base: s }, f), per: cropLeft({ base: s }, { ...f, sown: 1, tended: 0, reaped: 0 }) }]));
}

/**
 * What a stay costs on one field at the end of a season of `season` (`with` the stay against `without`):
 * the crop left standing beyond what is left without it (harvest), the sowing not done (sowing), the
 * crop less for the tending not done (growing: the field as sown with the stay, tended as far as without
 * it and no further than it is sown, against as it was tended with the stay).
 */
export function lossOn(season: SeasonId, withStay: { readonly sown: number; readonly tended: number; readonly left: number; readonly per: number }, without: { readonly sown: number; readonly tended: number; readonly left: number }): number {
  if (season === 'harvest') return withStay.left - without.left;
  if (season === 'sowing') return without.sown - withStay.sown;
  if (season === 'growing') return withStay.per * (Math.min(without.tended, withStay.sown) - withStay.tended);
  return 0;
}

/** Whether a loss counts a field (decision 204 and the review of step 22g): beyond rounding (PRODUCED_MIN), for each of the three. */
export function lossCounts(lost: number): boolean {
  return lost > PRODUCED_MIN;
}

/** Whether the stay of a play is under way: the family called, gathered, at the evening or resting, or comforting. */
function stayOf(s: RtState): boolean {
  const r = s.routine.stay;
  return r === 'called' || r === 'gathered' || r === 'evening' || r === 'rest' || r === 'put_off' || s.routine.atOnce || s.comfort?.stage === 'called' || s.comfort?.stage === 'together' || s.comfort?.stage === 'put_off';
}

const allHome = (s: RtState): boolean => s.members.every((m) => m.where.kind === 'place' && m.where.hex === getMap().home);

/** A quiet play (`quietTick`): where it stands, and the household's fields at each season's end it has passed, by the index of the season that ended. */
interface Play {
  state: RtState;
  readonly ends: Map<number, Snapshot>;
  /** Step 22j: for the play without a stay only, how far the same stay with its rest is this very play (`RestShared`). */
  readonly shared?: RestShared;
}

/**
 * Step 22j: the start of the play without the stay (`Kept.without`) that is also the start of the play
 * with the rest days switched on, where a coming home is under way or waiting (`restCost`). Switching
 * them on then changes only `routine.rest` (to true) and `routine.withRest` (`setRest`), and the two
 * plays stay one play, but for those two values, for as long as no tick reads either: while
 * `restSharedFrom` holds of the state a tick is played from (see there). For each tick of that start:
 * whether all eight are home, whether the stay is under way and whether the ark is complete after it
 * (what `playChosen` reads of a play's states); the `callDue` of the last coming home called in it (`callHome` sets `withRest` from
 * it); and the first state from which a tick may read them (null while there is none yet).
 */
interface RestShared {
  readonly home: boolean[];
  readonly held: boolean[];
  readonly complete: boolean[];
  called: number | null;
  fork: RtState | null;
}

/**
 * Step 22j: whether the tick played from `s` (of the play without the stay, rest days off) reads neither
 * `routine.rest` nor `routine.withRest`, so that played from the same state with `rest` true and any
 * `withRest` it gives the same state but for those two. The ticks read them in three places, all in
 * routine.ts and priority.ts (season.ts reads `rest` at a season's end, which the quiet play does not
 * play): `routineStep` reads `rest` only while no stay is under way (`dated`, and `callHome`, which sets
 * `withRest` to `rest` and a due moment other than tick 0) and `withRest` only when the evening ends;
 * `nextStep` (priority.ts) reads `rest` only while no stay is under way, and there only where no evening
 * is arranged and none put off. `nextStep` runs after `routineStep` in the same tick and reads the
 * routine as `routineStep` left it, which can have moved a stay put off back to none (routine.ts, the
 * put-off branch) with its evening and the arrangement as they were.
 *
 * So the tick is shared from: a stay called, gathered or put off, or no stay under way, each only with
 * an evening arranged or one taken or put off (`rotation` not empty, or `evening` set: then `dated`
 * holds whatever the switch, `nextStep` does not read `rest` before or after `routineStep`, which
 * changes neither, and a coming home called in that tick sets `withRest` as `RestShared.called`
 * records); or the evening before its end. With the rest days off a stay called or put off always has
 * an evening or an arrangement (`callHome` calls with rest off only for one of them and takes the evening
 * when one is arranged; `setRest` drops a call that has neither once rest is off), so the condition
 * costs no sharing in play; it is checked here, not assumed.
 */
export function restSharedFrom(s: RtState): boolean {
  const r = s.routine;
  if (r.stay === 'evening') return s.tick < r.ends;
  const dated = r.rotation.length > 0 || r.evening !== null;
  return dated && (r.stay === 'called' || r.stay === 'gathered' || r.stay === 'put_off' || r.stay === 'none');
}

/** Plays on until the tick `until` or the ark's completion, keeping the fields at each season's end passed (and the shared start, `RestShared`). */
function playOn(play: Play, until: number): void {
  let s = play.state;
  const shared = play.shared;
  while (s.tick < until && !s.complete) {
    if (shared && shared.fork === null && !restSharedFrom(s)) shared.fork = s;
    const next = quietTick(s);
    if (shared && shared.fork === null) {
      shared.home.push(allHome(next));
      shared.held.push(stayOf(next));
      shared.complete.push(next.complete);
      // A coming home called in this tick (only `callHome` moves the stay from `none`).
      if (s.routine.stay === 'none' && next.routine.stay !== 'none') shared.called = next.routine.callDue;
    }
    s = next;
    if (s.tick % SEASON_TICKS === 0) play.ends.set(s.tick / SEASON_TICKS - 1, fieldsOf(s));
  }
  play.state = s;
}

/**
 * Step 22h: what is kept beside a state the core sealed (the engine's own states are): the state as the
 * player knows it, and the play without a stay from it, as far as an answer has needed it. That play is
 * the same for the evening with every rotation and for comfort, and asked again it is played on from
 * where it stopped. It is a pure function of the sealed state (which cannot change), so an answer is the
 * same whether it is found here or played anew; it is found only through that very state object, so it
 * cannot reach another state or another game, and it goes when the state goes (a WeakMap). Nothing is
 * kept for a state the caller made (not sealed: it may still be changed). Step 22i: beside it, the play
 * with no coming home at all (`bareState`), made only where the rest days' answer needs it. Step 22j:
 * the play without a stay also keeps how far it is the stay with the rest days switched on
 * (`RestShared`), a few values a tick while it is; nothing once it is not.
 */
interface Kept {
  readonly known: RtState;
  readonly without: Play;
  bare: Play | null;
}
const keptBeside = new WeakMap<RtState, Kept>();

function keptFor(input: RtState): Kept {
  const found = keptBeside.get(input);
  if (found) return found;
  const known = knownState(owned(input));
  const kept: Kept = { known, without: { state: known, ends: new Map(), shared: { home: [], held: [], complete: [], called: null, fork: null } }, bare: null };
  if (isSealed(input)) keptBeside.set(input, kept);
  return kept;
}

/**
 * Step 22i (decision 234, the lead's reading of the review): the state as the player knows it with no
 * coming home under way, waiting or to come: the routine with no evening arranged, the rest days off,
 * nothing called and no date before the play ends. The ground the stay of a coming home under way is
 * measured from, with its rest and without it (`restCost`); a talk or a comfort is left as it stands.
 * Exported for the tests' plain reference.
 */
export function bareState(known: RtState): RtState {
  const r = known.routine;
  const routine = { ...r, rotation: [], rest: false, dueSeason: Number.MAX_SAFE_INTEGER, stay: 'none' as const, callDue: -1, offCalendar: false, ends: -1, evening: null, withRest: false, restAlone: false, atOnce: false };
  return deepFreeze({ ...known, routine });
}

/** The ticks by which the judged seasons from `first` up to the tick `until` that are not `fallow` have ended (0 for none): `fallow` is not judged. */
function judgedEnd(first: number, until: number): number {
  let last = 0;
  for (let k = first; k * SEASON_TICKS < until; k++) if (seasonOfTick(k * SEASON_TICKS) !== 'fallow') last = (k + 1) * SEASON_TICKS;
  return last;
}

/** The play with a choice taken: where it stopped, the tick the last member is home (−1: none), the tick everybody is back at work, and the tick before which the seasons judged begin. */
interface Chosen {
  readonly play: Play;
  readonly home: number;
  readonly back: number;
  readonly until: number;
}

/**
 * Plays from the state `chosen` (a choice just taken at the tick of `input`) until everybody is back at
 * work after the stay, and on to the end of the season that holds that moment (see `stayCost`).
 *
 * Step 22j: `alongside`, where given, is the kept play without the stay, whose start is this play's but
 * for `routine.rest` and `routine.withRest` (`restCost`, a coming home under way or waiting). For as long
 * as it is the same play (`RestShared`), its ticks are taken as this play's (played on where it has not
 * been played yet, as it would be for the answer anyway): what is read of each state, and the fields at
 * each season's end. From the first state where it may part from it, this play goes on by itself, from
 * that state with the switch's two values.
 */
function playChosen(input: RtState, chosen: RtState, alongside: Play | null = null): Chosen {
  const first = seasonIndexOf(input.tick);
  const horizon = (first + 1 + STAY_HORIZON_SEASONS) * SEASON_TICKS;
  const a: Play = { state: chosen, ends: new Map() };
  const shared = alongside?.shared ?? null;
  // The ticks taken from `alongside` so far; −1 once this play goes on by itself.
  let along = alongside && shared ? 0 : -1;
  let tick = input.tick;
  let complete = chosen.complete;
  let home = -1;
  let back = -1;
  let held = stayOf(chosen);
  if (!held) back = input.tick;
  let end = (first + 1) * SEASON_TICKS;
  while (tick < end && !complete) {
    // Nothing left to tell: `home` and `back` are set for good (`end` no longer moves) and every judged season's fields are kept.
    if (back >= 0 && home >= 0 && tick >= judgedEnd(first, end)) break;
    let isHome: boolean;
    let isHeld: boolean;
    if (along >= 0 && alongside && shared) {
      if (along === shared.home.length && shared.fork === null && !alongside.state.complete) playOn(alongside, alongside.state.tick + 1);
      if (along >= shared.home.length) {
        // From here on the two plays may part: this one goes on by itself.
        const from = shared.fork ?? alongside.state;
        a.state = { ...from, routine: { ...from.routine, rest: true, withRest: shared.called === null ? chosen.routine.withRest : shared.called !== 0 } };
        along = -1;
        complete = a.state.complete;
        continue;
      }
      isHome = shared.home[along] === true;
      isHeld = shared.held[along] === true;
      complete = shared.complete[along] === true;
      along++;
      tick++;
      const ended = tick % SEASON_TICKS === 0 ? alongside.ends.get(tick / SEASON_TICKS - 1) : undefined;
      if (ended) a.ends.set(tick / SEASON_TICKS - 1, ended);
    } else {
      playOn(a, tick + 1);
      tick = a.state.tick;
      complete = a.state.complete;
      isHome = allHome(a.state);
      isHeld = stayOf(a.state);
    }
    if (home < 0 && held && isHome) home = tick;
    if (back < 0 && held && !isHeld) {
      back = tick;
      // The seasons that begin before everybody is back at work are judged: on to the end of the one that holds `back`.
      end = Math.max(end, (seasonIndexOf(back - 1) + 1) * SEASON_TICKS);
    }
    if (back < 0 && tick >= end) end = Math.min(horizon, end + SEASON_TICKS);
    held = held || isHeld;
  }
  if (back < 0) back = tick;
  // The seasons judged: those that begin before the play would have ended (at `end`, or where the ark was completed).
  return { play: a, home, back, until: complete ? tick : end };
}

/** Plain data deep-equal, value for value (Object.is: a −0 is not a 0). */
function sameData(x: unknown, y: unknown): boolean {
  if (Object.is(x, y)) return true;
  if (x === null || y === null || typeof x !== 'object' || typeof y !== 'object' || Array.isArray(x) !== Array.isArray(y)) return false;
  const kx = Object.keys(x);
  const ky = Object.keys(y);
  if (kx.length !== ky.length) return false;
  return kx.every((k, i) => k === ky[i] && sameData((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k]));
}

/**
 * Step 22j: whether `chosen` (the rest days switched on) is `known` with `routine.rest` true and nothing
 * else changed but `routine.withRest`, so that the two plays share their start (`RestShared`). Switching
 * them on settles the members (act.ts `settled`), which gives new member records; they are compared value
 * for value, the rest by identity.
 */
function onlyRestSwitched(known: RtState, chosen: RtState): boolean {
  if (chosen.routine.rest !== true || known.routine.rest !== false) return false;
  const keys = Object.keys(known) as (keyof RtState)[];
  if (keys.length !== Object.keys(chosen).length) return false;
  if (!keys.every((k) => k === 'routine' || k === 'members' || known[k] === chosen[k])) return false;
  const r = known.routine;
  const c = chosen.routine;
  const rk = Object.keys(r) as (keyof RtState['routine'])[];
  if (rk.length !== Object.keys(c).length || !rk.every((k) => k === 'rest' || k === 'withRest' || r[k] === c[k])) return false;
  return sameData(known.members, chosen.members);
}

/** What a stay costs of each kind of work, by the index of each judged season in which it costs it. */
type Losses = Readonly<Record<'harvest' | 'sowing' | 'growing', ReadonlyMap<number, RtStayLoss>>>;

/** The losses of a play `withEnds` against a play `withoutEnds`, season by season from `first` up to the tick `until`. */
function lossesOf(first: number, until: number, withEnds: ReadonlyMap<number, Snapshot>, withoutEnds: ReadonlyMap<number, Snapshot>): Losses {
  const found = { harvest: new Map<number, RtStayLoss>(), sowing: new Map<number, RtStayLoss>(), growing: new Map<number, RtStayLoss>() };
  for (let k = first; k * SEASON_TICKS < until; k++) {
    const season = seasonOfTick(k * SEASON_TICKS);
    if (season === 'fallow') continue;
    const withStay = withEnds.get(k);
    const withoutStay = withoutEnds.get(k);
    if (!withStay || !withoutStay) continue;
    let fields = 0;
    let amount = 0;
    for (const [hex, f] of withoutStay) {
      const g = withStay.get(hex);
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

/** The answer from the losses of each kind (the first season of each that is not left out), or null where none is left. */
function answerOf(losses: Losses, home: number, back: number, leftOut: (kind: 'harvest' | 'sowing' | 'growing', k: number) => boolean = () => false): RtStayCost | null {
  const first = (kind: 'harvest' | 'sowing' | 'growing'): RtStayLoss | null => {
    for (const [k, loss] of [...losses[kind]].sort((x, y) => x[0] - y[0])) if (!leftOut(kind, k)) return loss;
    return null;
  };
  const harvest = first('harvest');
  const sowing = first('sowing');
  const tending = first('growing');
  if (!harvest && !sowing && !tending) return null;
  return deepFreeze({ harvest, sowing, tending, home, back });
}

/**
 * Plays the stay that `action` brings about, and the same ticks without it, and compares what was
 * reaped, sown and tended (see the head of this file). Null where the action is refused, or where the
 * stay costs none of the harvest, the sowing and tending. `taken`: the action's result on the known
 * state where the caller has it already (`restCost`, step 22j), so that it is not taken twice.
 *
 * Step 22h: the same answer as before, with less played. The play with the stay stops as soon as
 * nothing it tells can change any more: everybody is back at work, the last one's coming home is known,
 * and every judged season that is not `fallow` has ended (until step 22h it went on to the end of the
 * season in which everybody was back at work, a `fallow` one too, which is not judged). The play
 * without it goes only as far as the fields it is compared on, and is kept (`keptFor`).
 */
function stayCost(input: RtState, action: RtAction, taken: ActResult | null = null): RtStayCost | null {
  const kept = keptFor(input);
  const chosen = taken ?? act(kept.known, action);
  if (!chosen.ok) return null;
  const first = seasonIndexOf(input.tick);
  const a = playChosen(input, chosen.state);
  // Without it, over the same ticks, as far as the fields compared.
  playOn(kept.without, Math.min(a.until, judgedEnd(first, a.until)));
  return answerOf(lossesOf(first, a.until, a.play.ends, kept.without.ends), a.home, a.back);
}

/**
 * Decision 204: what arranging the worship evening with `rotation` would cost now (the action
 * `set_worship`): where a coming home was due with none arranged, it calls the family home at once, and
 * the evening is held with its rest when all eight are there (routine.ts `setWorship`). Pure; null where
 * the stay costs none of a harvest, a sowing and tending, or the rotation is refused.
 */
export function eveningCost(state: RtState, rotation: readonly RtWorship[]): RtStayCost | null {
  return stayCost(state, { type: 'set_worship', rotation });
}

/**
 * Decision 204: what comforting one another after Lamech's death would cost now (the action `comfort`):
 * everybody comes home and stays for two seasons, counted from when the last one is home. Pure; null
 * where the stay costs none of a harvest, a sowing and tending, or comfort cannot be taken now.
 */
export function comfortCost(state: RtState): RtStayCost | null {
  return stayCost(state, { type: 'comfort' });
}

/** Whether a coming home is under way or waiting, to which the rest days switched on would add their rest (routine.ts `setRest`, `callHome`). */
function comingHomeHeld(r: RtState['routine']): boolean {
  if (r.stay === 'called' || r.stay === 'gathered' || r.stay === 'put_off' || r.stay === 'evening') return true;
  // Waiting: an evening put off to its `fallow` (kept with nothing called), or a call at once waiting for an errand.
  return r.stay === 'none' && (r.evening !== null || r.atOnce);
}

/**
 * Decision 234 (step 22i): what switching the rest days on would cost now (the action `set_rest` with
 * `on`), in the same answer as the evening's, wherever switching them on changes who is at home when.
 * - Rules section 7: turning the rest days on while rest counts as neglected calls the family home at
 *   once for a rest alone (routine.ts `setRest`: with no stay under way, no evening put off and no call
 *   at once waiting; while a member's errand is under way the call waits until it is over). The answer
 *   is that stay's cost, as for the evening and comfort, against the play without it that they share.
 * - The lead's reading of the review (on decision 220's word): where a coming home is under way or
 *   waiting (called, gathered, put off, at the evening, an evening put off, a call at once waiting),
 *   switching the rest days on adds the rest to it. The answer is what that stay with its rest costs
 *   beyond what the same stay without it costs: both are judged against the play with no coming home at
 *   all (`bareState`), and a harvest, a sowing or a tending is told only in a season in which the stay
 *   without its rest does not already cost the same kind of work (a set difference by kind and season:
 *   what the stay without the rest costs, the evening's line has told). The first such season of each
 *   kind is told, with its fields and amount against no coming home.
 * Pure; null where the rest days are on already, where switching them on changes nothing (no stay
 * under way or waiting and rest not neglected, or a stay that keeps no rest, as the first evening of a
 * campaign), or where the rest costs none of a harvest, a sowing and tending beyond the stay.
 *
 * Step 22j: the same answer, with less played. Where a coming home is under way or waiting, the stay
 * with its rest is the kept play without it until a tick reads the switch (`RestShared`), and is played
 * by itself only from there; before step 22j it played that start a second time.
 */
export function restCost(state: RtState): RtStayCost | null {
  if (state.routine.rest) return null;
  const kept = keptFor(state);
  const chosen = act(kept.known, { type: 'set_rest', on: true });
  if (!chosen.ok) return null;
  if (chosen.state.routine.restAlone) return stayCost(state, { type: 'set_rest', on: true }, chosen);
  const r = kept.known.routine;
  if (!comingHomeHeld(r)) return null;
  // A stay under way that keeps no rest whatever the switch (the first evening, at tick 0) is not changed.
  if (r.stay !== 'none' && chosen.state.routine.withRest === r.withRest) return null;
  const first = seasonIndexOf(state.tick);
  // Step 22j: the stay with its rest is the stay without it until a tick reads the switch (`RestShared`).
  const a = playChosen(state, chosen.state, onlyRestSwitched(kept.known, chosen.state) ? kept.without : null);
  const to = Math.min(a.until, judgedEnd(first, a.until));
  playOn(kept.without, to);
  kept.bare ??= { state: bareState(kept.known), ends: new Map() };
  playOn(kept.bare, to);
  const withRest = lossesOf(first, a.until, a.play.ends, kept.bare.ends);
  const without = lossesOf(first, a.until, kept.without.ends, kept.bare.ends);
  return answerOf(withRest, a.home, a.back, (kind, k) => without[kind].has(k));
}
