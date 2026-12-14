import { FOOD_PER_SEASON, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../../../../src/sim/data/food.ts';
import { membersStep } from '../../../../src/sim/rt/members.ts';
import { routineStep } from '../../../../src/sim/rt/routine.ts';
import { endsSeason, seasonOfTick } from '../../../../src/sim/rt/time.ts';
import { fieldsNeed, storesLoad } from '../../../../src/sim/rt/loops.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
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
