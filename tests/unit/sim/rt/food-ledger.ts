import { FOOD_PER_SEASON, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../../../../src/sim/data/food.ts';
import { membersStep } from '../../../../src/sim/rt/members.ts';
import { routineStep } from '../../../../src/sim/rt/routine.ts';
import { endsSeason, seasonOfTick } from '../../../../src/sim/rt/time.ts';
import { SOWN_MAX } from '../../../../src/sim/data/food.ts';
import { PRODUCED_MIN } from '../../../../src/sim/data/household.ts';
import { CROP_LOAD } from '../../../../src/sim/data/rt.ts';
import { cropLeft, fieldsNeed, storesLoad } from '../../../../src/sim/rt/loops.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { Working, WorkingMember } from '../../../../src/sim/rt/draft.ts';
import type { WhyId } from '../../../../src/sim/ids.ts';
import { openFor } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember, zoneLand } from '../../../../src/sim/rt/zones.ts';
import type { RtEvent, RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';

/*
 * Decision 203: where the food is, at every tick, adds up. The household's food is in the larder, in
 * a member's hands (the crop on its way home, or food from the larder on its way into the ark's
 * stores), in the stores, or lies bundled at a field. Between two ticks that sum changes only by the
 * crop reaped, the smith's price paid, and at a season's end the meal eaten and what spoiled; an
 * action of the player changes it not at all.
 */

/** The household's food wherever it is, and the parts of it. */
export function ledger(s: RtState): { readonly total: number; readonly larder: number; readonly stores: number; readonly toStores: number; readonly crop: number; readonly bundled: number } {
  let toStores = 0;
  let crop = 0;
  for (const m of s.members) {
    if (m.load?.cargo !== 'food') continue;
    if (storesLoad(m)) toStores += m.load.amount;
    else crop += m.load.amount;
  }
  const bundled = s.fields.reduce((sum, f) => sum + f.bundled, 0);
  return { total: s.stock.larder + s.stock.stores + toStores + crop + bundled, larder: s.stock.larder, stores: s.stock.stores, toStores, crop, bundled };
}

const reapedOf = (s: RtState): number => s.fields.reduce((sum, f) => sum + f.reaped, 0);
const paidOf = (events: readonly RtEvent[]): number => events.reduce((sum, e) => sum + (e.id === 'tools_repaired' ? Number(e.params.food) : 0), 0);

/** What a check found wrong at one tick, or null. Tolerance: the sums of a whole campaign's food, in floating point. */
export interface LedgerFault {
  readonly tick: number;
  readonly what: string;
  readonly expected: number;
  readonly got: number;
}

const TOLERANCE = 1e-6;

/**
 * Checks one tick from `before` to `after` (a tick that did not fail): the members' part (worked out
 * again with the tick's own code) changes the sum by the crop reaped less the smith's price; a season's
 * end eats the meal and spoils the larder and the stores as season.ts does, and moves no other food.
 */
export function checkTick(before: RtState, after: RtState): LedgerFault | null {
  const mid = membersStep(routineStep(before).state);
  const reaped = reapedOf(mid.state) - reapedOf(before);
  const was = ledger(before).total;
  const midTotal = ledger(mid.state).total;
  const expected = was + reaped - paidOf(mid.events);
  if (Math.abs(midTotal - expected) > TOLERANCE) return { tick: before.tick, what: 'members', expected, got: midTotal };
  const m = ledger(mid.state);
  const a = ledger(after);
  if (!endsSeason(before.tick)) {
    if (Math.abs(a.total - midTotal) > TOLERANCE) return { tick: before.tick, what: 'close', expected: midTotal, got: a.total };
    return null;
  }
  // The season's end (season.ts step 3): the meal from the larder first, then the stores; then spoilage.
  const fromLarder = Math.min(FOOD_PER_SEASON, m.larder);
  const kept = mid.state.learned.includes('store_keeping');
  const larder = (m.larder - fromLarder) * (1 - (kept ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE));
  const stores = Math.max(0, m.stores - (FOOD_PER_SEASON - fromLarder)) * (1 - (kept ? STORES_SPOILAGE_KEPT : STORES_SPOILAGE));
  if (Math.abs(a.larder - larder) > TOLERANCE) return { tick: before.tick, what: 'larder at the season end', expected: larder, got: a.larder };
  if (Math.abs(a.stores - stores) > TOLERANCE) return { tick: before.tick, what: 'stores at the season end', expected: stores, got: a.stores };
  if (Math.abs(a.toStores + a.crop + a.bundled - (m.toStores + m.crop + m.bundled)) > TOLERANCE) return { tick: before.tick, what: 'loads and bundles at the season end', expected: m.toStores + m.crop + m.bundled, got: a.toStores + a.crop + a.bundled };
  // The fields are cleared after fallow: what nobody reaped is lost, what lies bundled stays.
  if (seasonOfTick(before.tick) === 'fallow' && reapedOf(after) !== 0) return { tick: before.tick, what: 'fields cleared', expected: 0, got: reapedOf(after) };
  return null;
}

/**
 * The review of step 22g (rules section 5, the farmer's row): the reason a state tells is true. No
 * farmer shows `fields_need_nothing` after a tick while the farmer's own loop would have them at the
 * fields (sow, tend, reap, or fetch a full crop load in harvest), from where they are and with the
 * fields as they are, in the tick in which the reason was given (`decided`, the tick before `s`). At a
 * season's first tick a farmer who waited for it still tells the last season's reason until their
 * step in that tick, so the rule is read at the tick of the step. The members who break it.
 */
export function whyFaults(s: RtState, decided = s.tick - 1): string[] {
  const w = working({ ...s, tick: decided });
  return w.members.filter((m) => m.role === 'farmer' && m.why === 'fields_need_nothing' && fieldsNeed(w, m, hexOfMember(m))).map((m) => `${m.id} at ${decided}: ${m.doing}`);
}

/**
 * Step 22h (the review of step 22g): the reason the view tells is true at the state's own tick. No
 * farmer is shown with `fields_need_nothing` while the farmer's own loop would have them at the fields
 * now, from where they are; at a season's first tick too, where the state still holds the reason the
 * last season's step gave. The members it is told of wrongly. (The view is asked only where the state's
 * own reason would be wrong.)
 */
export function viewWhyFaults(s: RtState): string[] {
  const w = working(s);
  const wrong = w.members.filter((m) => m.role === 'farmer' && m.why === 'fields_need_nothing' && fieldsNeed(w, m, hexOfMember(m)));
  if (wrong.length === 0) return [];
  const told = view(s).members;
  return wrong.filter((m) => told.find((x) => x.id === m.id)?.why === 'fields_need_nothing').map((m) => `${m.id} at ${s.tick}: ${m.doing}`);
}

/**
 * Step 22i (decision 235): whether the season's work is left on a field of a farmer's zone, wherever the
 * farmer is (rules sections 5 and 8, written out here, not taken from loops.ts): in `sowing` a field not
 * sown in full, in `growing` one not tended as far as it is sown, in `harvest` crop left to reap or a
 * full crop load lying bundled; none in `fallow`. The zone's fields are its explored land (zones.ts).
 */
export function workLeftFor(s: RtState, id: RtState['members'][number]['id']): boolean {
  const w = working(s);
  const m = w.members.find((x) => x.id === id);
  if (!m || m.role !== 'farmer' || !m.zone) return false;
  const zone = zoneLand({ timber: w.timber, piles: w.piles, explored: w.explored, regions: s.regions }, 'fields', m.zone, openFor(w, m));
  const fields = s.fields.filter((f) => zone.land.includes(f.hex));
  const season = seasonOfTick(s.tick);
  if (season === 'sowing') return fields.some((f) => f.sown < SOWN_MAX - PRODUCED_MIN);
  if (season === 'growing') return fields.some((f) => f.tended < f.sown - PRODUCED_MIN);
  if (season === 'harvest') return fields.some((f) => f.bundled >= CROP_LOAD - PRODUCED_MIN || cropLeft({ base: s }, f) > PRODUCED_MIN);
  return false;
}

/** The field work a farmer may have been at when it came to nothing. */
const WORKED = new Set(['sow', 'tend', 'reap']);

/**
 * Step 22i (decision 235): the farmers' reasons over one tick, `before` → `after`. A farmer who waits in
 * `after` with one of the two field reasons tells `fields_out_of_reach` exactly where, in the state the
 * step was decided on (`before`), the season's work was left on a field of the zone (`workLeftFor`) and
 * the farmer's own loop would not have him at the fields (`fieldsNeed`), and `fields_need_nothing`
 * exactly where no work was left. A farmer who works or walks never tells `fields_out_of_reach`, nor
 * `fields_need_nothing` while work is left. Where the farmer's work at a field came to nothing in the
 * tick (`was` working), the fields are read after it (members.ts `workAll`); there the one untrue case
 * left in the engine (work that can be reached is left, and the farmer tells `fields_need_nothing` for
 * that tick) is not excused but counted as a fault. The faults, and how many waiting ticks told each
 * reason.
 */
export function fieldReasonFaults(before: RtState, after: RtState): { readonly faults: string[]; readonly outOfReach: number; readonly needNothing: number } {
  const faults: string[] = [];
  let outOfReach = 0;
  let needNothing = 0;
  const w = working(before);
  for (const m of after.members) {
    if (m.role !== 'farmer') continue;
    const told = m.why;
    if (told !== 'fields_out_of_reach' && told !== 'fields_need_nothing') continue;
    if (m.doing !== 'idle') {
      // Working or walking: never `fields_out_of_reach`, and `fields_need_nothing` only where no work is left (step 22h).
      if (told === 'fields_out_of_reach' || workLeftFor(before, m.id)) faults.push(`${m.id} at ${before.tick}: ${m.doing} tells ${told}`);
      continue;
    }
    const was = w.members.find((x) => x.id === m.id);
    if (!was) continue;
    const truth = (s: RtState, x: WorkingMember, wx: Working): WhyId | null => (!workLeftFor(s, m.id) ? 'fields_need_nothing' : fieldsNeed(wx, x, hexOfMember(x)) ? null : 'fields_out_of_reach');
    const want = truth(before, was, w);
    // Work at a field that came to nothing in the tick (the team did the last of it): read after the tick's work.
    const worked = { ...after, tick: before.tick };
    const wa = working(worked);
    const now = wa.members.find((x) => x.id === m.id) as WorkingMember;
    const cameToNothing = WORKED.has(was.doing) && hexOfMember(was) === hexOfMember(now) && truth(worked, now, wa) === told;
    if (told !== want && !cameToNothing) faults.push(`${m.id} at ${before.tick}: ${m.doing} tells ${told}, ${want ?? 'no field reason'} is true`);
    if (told === 'fields_out_of_reach') outOfReach++;
    else needNothing++;
  }
  return { faults, outOfReach, needNothing };
}
