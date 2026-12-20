/**
 * The words of decision 204's line (what a stay at home would keep the family from), with no DOM: which line an answer of the simulation
 * gives, and when the view offers each choice. The screen's part (when the controller is asked, the line in its places) is `stay.ts`.
 */
import type { RtStayAnswer, RtStayCost } from '../../app/rt-interface.ts';
import { WORSHIP_FORMATS } from '../../sim/index.ts';
import type { RtView, RtWorship } from '../../sim/index.ts';
import type { TextKey } from '../../i18n/index.ts';
import { said } from './keys.ts';
import type { Said } from './keys.ts';

/** The three choices whose stay is told: arranging the evening, comforting one another, and switching the rest days on (decision 234). */
export type StayChoice = 'evening' | 'comfort' | 'rest';

/** The choices in the order they are asked when more than one comes into view at once. */
export const STAY_CHOICES: readonly StayChoice[] = Object.freeze(['evening', 'comfort', 'rest'] as const);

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

/**
 * Whether the view offers the choice now. The rest days (decision 234): whenever the switch is off. Switching it on may call the family
 * home for a rest alone (rest neglected) or lengthen a coming home under way or waiting, which the view does not always show; where it
 * changes nothing, the engine answers null at once.
 */
export function offered(choice: StayChoice, view: RtView): boolean {
  if (choice === 'evening') return !view.routine.arranged;
  if (choice === 'comfort') return view.comfortPossible;
  return !view.routine.rest;
}

/**
 * What the lines ask of the controller. Step 22k: each answer comes as a promise (worked out off the main thread where a worker runs), for
 * the state as it stood when asked; `dropped` where a newer ask of the same question overtook it.
 */
export interface StayHost {
  eveningCost(rotation: readonly RtWorship[]): Promise<RtStayAnswer>;
  comfortCost(): Promise<RtStayAnswer>;
  restCost(): Promise<RtStayAnswer>;
  /** Whether time runs, and at what speed (the controller's clock): an answer held while time runs is asked again (stay.ts). */
  clock(): { readonly running: boolean; readonly speed: number };
}
