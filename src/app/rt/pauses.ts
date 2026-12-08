import type { EventId, RtEvent, RtEventId } from '../../sim/index.ts';

/*
 * When the game pauses by itself (docs/rtwp-rules.md section 15). The simulation tells events; this
 * table says which of them stop the clock. It is a record over every event id of both engines, so an
 * id added to `EVENT_IDS` or `RT_EVENT_IDS` without an entry here is a type error.
 */

/**
 * - `always`: the game pauses (rules section 15, first column).
 * - `alert`: the game pauses only while the player's switch is on, and only when the event says that
 *   its alert concerns a member (`concerns`; rules sections 11 and 15, decision 174).
 * - `never`: a notice at the edge only.
 */
export type PauseRule = 'always' | 'alert' | 'never';

export const PAUSE_RULES: Readonly<Record<EventId | RtEventId, PauseRule>> = Object.freeze({
  // Named in section 15, "Always".
  commission: 'always',
  design_needed: 'always', // a design section that must be set (also rules section 10)
  section_passed: 'always', // a stage finished and checked (rules section 10: the pause comes with the check)
  nephilim_event_1: 'always', // a named event
  nephilim_event_2: 'always',
  nephilim_event_3: 'always',
  nephilim_event_4: 'always',
  lamech_death: 'always',
  disagreement: 'always', // a disagreement beginning
  complete: 'always', // the ark complete
  // Named in section 15, "If the player's switch is on".
  region_threatened: 'alert',
  // Named in section 15, "Never".
  warn_response: 'never',
  settlement_ridicule: 'never',
  worship: 'never', // the worship evening's text
  smith_offer: 'never',
  skill_learned: 'never',
  tools_worn: 'never',
  warn_reminder: 'never', // the yearly reminder
  region_safe: 'never',
  // Not named in section 15: a notice, as the lead's contract for step 28 says (listed in the report of step 28).
  stage_finished: 'never', // a stage finished whose section is not checked by it; when it is, `section_passed` pauses
  disagreement_resolved: 'never',
  region_unsafe: 'never',
  tools_repaired: 'never',
  tools_unpaid: 'never',
  explored: 'never',
  unity_word: 'never',
});

/** The rule of an event; an id the table does not know (a text from a newer engine) is a notice. */
export function pauseRuleOf(event: RtEvent): PauseRule {
  return (PAUSE_RULES as Readonly<Record<string, PauseRule>>)[event.id] ?? 'never';
}

/** Whether an event pauses the game, with the player's switch for alerts as it stands now. */
export function eventPauses(event: RtEvent, pauseOnAlert: boolean): boolean {
  const rule = pauseRuleOf(event);
  if (rule === 'always') return true;
  if (rule === 'alert') return pauseOnAlert && event.params['concerns'] === true;
  return false;
}
