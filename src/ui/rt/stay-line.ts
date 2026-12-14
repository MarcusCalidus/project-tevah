/**
 * The words of decision 204's line (what a stay at home would keep the family from), with no DOM: which line an answer of the simulation
 * gives, and when the view offers each choice. The screen's part (when the controller is asked, the line in its places) is `stay.ts`.
 */
import type { RtStayCost } from '../../app/rt-interface.ts';
import { WORSHIP_FORMATS } from '../../sim/index.ts';
import type { RtView, RtWorship } from '../../sim/index.ts';
import type { TextKey } from '../../i18n/index.ts';
import { said } from './keys.ts';
import type { Said } from './keys.ts';

/** The two choices whose stay is told. */
export type StayChoice = 'evening' | 'comfort';

/**
 * The rotation the evening's cost is asked with: every way of holding the evening arranges an evening of the same length with the same rest
 * (rules section 7), so the first one answers for each switch (a unit test holds the answers equal for every switch).
 */
export const EVENING_ASKED: readonly RtWorship[] = Object.freeze([Object.freeze({ format: WORSHIP_FORMATS[0], topic: null })]);

/** The kinds of work an answer can name, in the order the line names them. */
const KINDS = ['harvest', 'sowing', 'tending'] as const;

const ITEM_KEYS: Readonly<Record<(typeof KINDS)[number], Readonly<Record<'this' | 'next', TextKey>>>> = {
  harvest: { this: 'ui.rt.stay_fields.harvest_this', next: 'ui.rt.stay_fields.harvest_next' },
  sowing: { this: 'ui.rt.stay_fields.sowing_this', next: 'ui.rt.stay_fields.sowing_next' },
  tending: { this: 'ui.rt.stay_fields.tending_this', next: 'ui.rt.stay_fields.tending_next' },
};

/**
 * The line for an answer, or null where nothing stands. One kind: what it is and whether it is under way (`this`) or about to begin (`next`);
 * two: both, in the order harvest, sowing, tending; all three: the three by name, without the time of each (the line would grow past twenty
 * words; one of them is under way or all are about to begin, which the line's "while the family is home" covers).
 */
export function stayLine(cost: RtStayCost | null): Said | null {
  if (!cost) return null;
  const items: Said[] = [];
  for (const kind of KINDS) {
    const loss = cost[kind];
    if (loss) items.push(said(ITEM_KEYS[kind][loss.when]));
  }
  const [first, second] = items;
  if (!first) return null;
  if (items.length >= 3) return said('ui.rt.stay_fields.three');
  if (second) return said('ui.rt.stay_fields.two', { first, second });
  return said('ui.rt.stay_fields.one', { first });
}

/** Whether the view offers the choice now. */
export const offered = (choice: StayChoice, view: RtView): boolean => (choice === 'evening' ? !view.routine.arranged : view.comfortPossible);

/** What the lines ask of the controller. */
export interface StayHost {
  eveningCost(rotation: readonly RtWorship[]): RtStayCost | null;
  comfortCost(): RtStayCost | null;
  /** Whether time runs, and at what speed (the controller's clock): an answer held while time runs is asked again (stay.ts). */
  clock(): { readonly running: boolean; readonly speed: number };
}
