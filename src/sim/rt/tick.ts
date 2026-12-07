import { deepFreeze, owned } from '../world.ts';
import { membersTick } from './members.ts';
import { endSeason } from './season.ts';
import { endsSeason } from './time.ts';
import type { RtEvent, RtState, TickResult } from './types.ts';

/** The events of a tick that tells nothing: one frozen empty list, shared. */
const NO_EVENTS: readonly RtEvent[] = deepFreeze([]);

/**
 * Advances the campaign by one tick (rules section 14, "One tick"). Pure: never changes `state`.
 * Returns the state at `tick + 1` with the events this tick tells, or a failure and no state; a
 * failure at any step ends the tick and nothing of it is kept. When the tick is the last of its
 * season, the season's end is run (`endSeason`). Throws if the campaign is complete.
 *
 * Step 19 adds the members' part (step 2: each member decides, walks, works, explores). Its round 2
 * adds steps 3 and 4 (stages closed and checked, completion, skills learned, tools worn), step 20
 * the routine (step 1) and the errands, step 21 the alert and the safety check.
 */
export function tick(input: RtState): TickResult {
  if (input.complete) throw new Error('campaign_complete');
  const state = owned(input);
  // Step 1, the routine: step 20.
  // Step 2: the members.
  let next = membersTick(state);
  // Steps 3 and 4: round 2 of step 19.
  let events = NO_EVENTS;
  // Step 5: the season's end.
  if (endsSeason(state.tick)) {
    const result = endSeason(next);
    if (!result.ok) return result;
    next = result.state;
    events = result.events;
  }
  // Only what changes is new; every other part is shared with the state handed in, which the core froze.
  return deepFreeze({ ok: true, state: { ...next, tick: state.tick + 1, lastEvents: events }, events });
}
