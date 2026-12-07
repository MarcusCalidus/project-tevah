import type { MemberId, OutlookLimit, OutlookResource, PracticeGroup, RefusalReason, SkillId, StageId, TaskId, ToolSet } from './ids.ts';
import { checkOrder, normalizeOrder } from './orders.ts';
import { doWork, producedSomething, seasonCredit } from './resolve.ts';
import type { GameState, Order, SeasonPlan } from './types.ts';
import { normalizePlan } from './work.ts';

/*
 * Section 20 (decision 104): the outlook of one order, what it is expected to give and take this
 * season. It is the resolution's own arithmetic: the work step of the season (`doWork`, steps 1 and
 * 2 of section 16) is run on the plan as it stands with this order given to the member, and the
 * member's gives and takes are read from what that step recorded. Step 2 makes no random draw, so
 * no event of the coming season and no draw from the seed goes into an outlook.
 */

/** One amount an order gives or takes. Plain data: every field is present, `null` where it does not apply. */
export interface OutlookAmount {
  readonly resource: OutlookResource;
  readonly amount: number;
  /**
   * True: the season gives or takes exactly this, under the plan as it stands. False: an
   * expectation that depends on a seeded draw (the interface writes "about"). Today every amount is
   * exact: the work of a season involves no draw. The draws (the response to a warning, ridicule,
   * a disagreement, the regions) change no stock and are not part of an outlook.
   */
  readonly exact: boolean;
  /** The hex of a pile, standing timber, a field or an explore order. */
  readonly hex: number | null;
  /** The stage for `stage`. */
  readonly stage: StageId | null;
  /** The skill for `skill_points`. */
  readonly skill: SkillId | null;
  /** The set of tools for `tools_repaired` and its price in `larder`. */
  readonly set: ToolSet | null;
}

/** What one order of one member is expected to give and take this season, under the plan as it stands. */
export interface OrderOutlook {
  readonly member: MemberId;
  /** The task as it is carried out (an order on the ark's footprint is the order at its place). */
  readonly task: TaskId;
  /** The hex where the order is carried out; null for `stay`. */
  readonly hex: number | null;
  /** The way: the path cost `d` from the site to the order's hex (section 2). */
  readonly way: number;
  readonly gives: readonly OutlookAmount[];
  readonly takes: readonly OutlookAmount[];
  /**
   * What cut the yield below the member's work, or null. The yield is that of this order with the
   * plan's other orders as they stand: members who use the same stock, pile or field this season
   * are counted (in the order of section 16 and of the members), so a limit may come from them.
   */
  readonly limit: OutlookLimit | null;
  /** Section 3: the practice group this season counts in, or null when the work produces nothing. */
  readonly practice: PracticeGroup | null;
  /** Section 22: the set of tools this work wears, or null. The wear is shown only as the set's word. */
  readonly wears: ToolSet | null;
}

/** An outlook, or the reason the order is not possible (an order that is refused has no outlook). */
export type OutlookResult = { readonly ok: true; readonly outlook: OrderOutlook } | { readonly ok: false; readonly reason: RefusalReason };

/**
 * Section 20 (decision 104): what `order` would give and take for `member` this season, with the
 * rest of `plan` as it stands (the member's own order in the plan is replaced). Pure; reads no
 * hidden value beyond what the forecast's outputs already show (the work factor of unity, section 21).
 */
export function orderOutlook(state: GameState, plan: SeasonPlan, member: MemberId, given: Order): OutlookResult {
  const check = checkOrder(state, member, given);
  if (!check.ok) return { ok: false, reason: check.reason };
  const order = normalizeOrder(given);
  const settings = normalizePlan(state, { ...plan, orders: { ...plan.orders, [member]: order } });
  const work = doWork(state, settings);
  const ledger = work.ledgers[member];
  const output = work.outputs.find((o) => o.member === member);
  const credit = seasonCredit(order.task, output !== undefined && producedSomething(output), settings.focusSkill);
  const gives = [...ledger.gives];
  if (credit.learning > 0 && settings.focusSkill !== null) {
    gives.push({ resource: 'skill_points', amount: credit.learning, exact: true, hex: null, stage: null, skill: settings.focusSkill, set: null });
  }
  return {
    ok: true,
    outlook: {
      member,
      task: order.task,
      hex: order.task === 'stay' ? null : order.hex,
      way: check.cost,
      gives,
      takes: [...ledger.takes],
      limit: ledger.limit,
      practice: credit.practice,
      wears: ledger.wears,
    },
  };
}
