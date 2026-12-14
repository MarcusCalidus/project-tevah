import { FOOD_PER_SEASON, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../data/food.ts';
import { PRODUCED_MIN } from '../data/household.ts';
import { SEASON_TICKS, STAY_HORIZON_SEASONS } from '../data/rt.ts';
import type { SeasonId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { deepFreeze, owned } from '../world.ts';
import { act } from './act.ts';
import { closeTick } from './ark.ts';
import { cropLeft } from './loops.ts';
import { membersStep } from './members.ts';
import { routineStep } from './routine.ts';
import { seenState } from './seen.ts';
import { endsSeason, seasonIndexOf, seasonOfTick, yearOfTick } from './time.ts';
import type { RtAction, RtState, RtWorship } from './types.ts';

/*
 * Decision 204 (rules section 7): what a stay at home will cost, before the player chooses. Two choices
 * bring the whole family home outside the calendar's dates: arranging the worship evening after a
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
 * home may cross it (escape.ts).
 */
function knownState(state: RtState): RtState {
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

/** One tick as `tick` plays it (tick.ts), with a quiet season's end; a design that fails its check is left unchecked (both plays alike). */
function quietTick(state: RtState): RtState {
  const routed = routineStep(state);
  const worked = membersStep(routed.state);
  const closed = closeTick(state, worked.state);
  let next = closed.ok ? closed.state : worked.state;
  if (endsSeason(state.tick)) next = quietEnd(next);
  return deepFreeze({ ...next, tick: state.tick + 1, lastEvents: [] });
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

/**
 * Plays the stay that `action` brings about, and the same ticks without it, and compares what was
 * reaped, sown and tended (see the head of this file). Null where the action is refused, or where the
 * stay costs none of the harvest, the sowing and tending.
 */
function stayCost(input: RtState, action: RtAction): RtStayCost | null {
  const state = owned(input);
  const known = knownState(state);
  const chosen = act(known, action);
  if (!chosen.ok) return null;
  const first = seasonIndexOf(state.tick);
  const horizon = (first + 1 + STAY_HORIZON_SEASONS) * SEASON_TICKS;
  // With the choice: until everybody is back at work after the stay, and on to the end of the season that holds that moment.
  const ends = new Map<number, Snapshot>();
  let a = chosen.state;
  let home = -1;
  let back = -1;
  let held = stayOf(a);
  if (!held) back = state.tick;
  let end = (first + 1) * SEASON_TICKS;
  while (a.tick < end && !a.complete) {
    a = quietTick(a);
    if (home < 0 && held && allHome(a)) home = a.tick;
    if (back < 0 && held && !stayOf(a)) {
      back = a.tick;
      // The seasons that begin before everybody is back at work are judged: on to the end of the one that holds `back`.
      end = Math.max(end, (seasonIndexOf(back - 1) + 1) * SEASON_TICKS);
    }
    if (back < 0 && a.tick >= end) end = Math.min(horizon, end + SEASON_TICKS);
    if (a.tick % SEASON_TICKS === 0) ends.set(a.tick / SEASON_TICKS - 1, fieldsOf(a));
    held = held || stayOf(a);
  }
  if (back < 0) back = a.tick;
  // Without it, over the same ticks.
  let b = known;
  const without = new Map<number, Snapshot>();
  while (b.tick < a.tick && !b.complete) {
    b = quietTick(b);
    if (b.tick % SEASON_TICKS === 0) without.set(b.tick / SEASON_TICKS - 1, fieldsOf(b));
  }
  const found: { harvest: RtStayLoss | null; sowing: RtStayLoss | null; growing: RtStayLoss | null } = { harvest: null, sowing: null, growing: null };
  for (let k = first; k * SEASON_TICKS < a.tick; k++) {
    const season = seasonOfTick(k * SEASON_TICKS);
    if (season === 'fallow' || found[season]) continue;
    const withStay = ends.get(k);
    const withoutStay = without.get(k);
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
    if (fields > 0) found[season] = { when: k === first ? 'this' : 'next', season, year: yearOfTick(k * SEASON_TICKS), fields, amount };
  }
  const { harvest, sowing, growing: tending } = found;
  if (!harvest && !sowing && !tending) return null;
  return deepFreeze({ harvest, sowing, tending, home, back });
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
