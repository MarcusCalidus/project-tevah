/**
 * What a role brings in a season, in words (step 29d, docs/rtwp-rules.md section 17). The simulation gives the amounts (the view's `brings`,
 * the controller's `outlook`); this file only puts them into lines, and works out nothing of its own from other fields of the view.
 *
 * - The amounts are shown to one decimal, to the nearest tenth, as the strip shows a stock, and every one is worded as "about". An amount
 *   above zero that would show as 0 says "under 0.1", so that a small amount is never shown as nothing. Where the simulation gives a range (a
 *   hauler, whose loads come in whole) the line gives the range, "about low to high", not the mean alone. An amount that is exactly nothing
 *   is left out.
 * - An amount is a line of its own, the name first and then the amount's phrase ("Logs: about 15"), so that no noun is counted ("1 logs").
 * - Every row of every list has the same shape: the season's work (only where it is more than the work the role is named for), what the
 *   season gives, what it takes. Nothing sorts, marks or names one kind of work or one place above another (decisions 106 and 107).
 * - Unity's effect is in the amounts alone: no factor, share or bar is shown for it, for the tools or for practice.
 * - Each amount, each task and each label is a line of its own (one line to each amount), so that no language has to order a list that
 *   code put together.
 */
import type { RtRoleOutlook, RtOutlookAmount } from '../../app/rt-interface.ts';
import { stageKey } from '../../i18n/keys.ts';
import { rtBringsGivenKey, rtBringsTakenKey, rtBringsTaskKey } from '../../i18n/rt-keys.ts';
import type { TaskId } from '../../sim/index.ts';
import { said } from './keys.ts';
import type { Said } from './keys.ts';

/** What a season of a role says: either one line in place of the amounts, or the work and the amounts (each a line of its own). */
export interface BringsModel {
  /** The single line that stands in place of the rest: no work as things stand, or a season of it giving and taking nothing. */
  readonly line: Said | null;
  /** The season's work, named only where it is more than the work the role is named for. */
  readonly tasks: readonly Said[];
  readonly gives: readonly Said[];
  readonly takes: readonly Said[];
}

/** One decimal, to the nearest tenth (the strip's rounding of a stock). */
const tenth = (value: number): number => Math.round(value * 10) / 10;

/** Below this an amount is nothing (the simulation's amounts are sums of small steps). */
const NOTHING = 1e-9;

/**
 * The phrase an amount shows. Every amount is worded as "about" (docs/rtwp-rules.md section 17): the outlook can say too much in known cases,
 * and a bare number would promise it. The number is rounded to the tenth; a range the simulation gives (a hauler, whose loads come in whole)
 * is shown as "low to high" inside the "about", never the mean alone. Where the two ends of a range round to the same number, one number is
 * shown: the range has become that number. What is small but not nothing says "under 0.1" (not "about": it is a bound, and 0 would be wrong).
 */
function figure(amount: RtOutlookAmount): Said {
  const low = tenth(amount.low);
  const high = tenth(amount.high);
  if (amount.high - amount.low > NOTHING && low !== high) return said('ui.rt.brings.about', { amount: said('ui.rt.brings.range', { low, high }) });
  if (high === 0) return said('ui.rt.brings.under', { amount: 0.1 });
  return said('ui.rt.brings.about', { amount: high });
}

/** One amount as a line, or null where it is nothing or names nothing a role does. */
function amountLine(amount: RtOutlookAmount, key: (resource: RtOutlookAmount['resource']) => ReturnType<typeof rtBringsGivenKey>): Said | null {
  const phrase = key(amount.resource);
  if (phrase === null || amount.high <= NOTHING) return null;
  return said(phrase, { amount: figure(amount), ...(amount.stage ? { stage: said(stageKey(amount.stage)) } : {}) });
}

const lines = (list: readonly RtOutlookAmount[], key: Parameters<typeof amountLine>[1]): Said[] => list.flatMap((amount) => amountLine(amount, key) ?? []);

/**
 * The lines of an outlook (null: the role is not given, or there is no answer). `own` is the tasks the role is named for: the season's work is
 * named only when it holds a task that is not among them.
 */
export function bringsModel(outlook: RtRoleOutlook | null, own: readonly TaskId[]): BringsModel | null {
  if (outlook === null) return null;
  if (outlook.tasks.length === 0) return { line: said('ui.rt.brings.no_work'), tasks: [], gives: [], takes: [] };
  const gives = lines(outlook.gives, rtBringsGivenKey);
  const takes = lines(outlook.takes, rtBringsTakenKey);
  if (gives.length === 0 && takes.length === 0) return { line: said('ui.rt.brings.nothing'), tasks: [], gives, takes };
  const more = outlook.tasks.some((task) => !own.includes(task));
  return { line: null, tasks: more ? outlook.tasks.map((task) => said(rtBringsTaskKey(task))) : [], gives, takes };
}
