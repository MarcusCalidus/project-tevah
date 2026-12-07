import { deepFreeze, owned } from '../world.ts';
import { closeTick } from './ark.ts';
import { membersTick } from './members.ts';
import { endSeason } from './season.ts';
import { endsSeason } from './time.ts';
import type { RtEvent, RtState, TickResult } from './types.ts';

/** The events of a tick that tells nothing: one frozen empty list, shared. */
const NO_EVENTS: readonly RtEvent[] = deepFreeze([]);

/**
 * Advances the campaign by one tick (rules section 14, "One tick"). Pure: never changes `state`.
 * Returns the state at `tick + 1` with the events this tick tells, or a failure and no state; a
 * failure at any step ends the tick and nothing of it is kept. Throws if the campaign is complete.
 *
 * 1. The routine: step 20.
 * 2. The members: each decides, walks and works, and explores as they walk (members.ts).
 * 3. Stages closed, design sections checked (`design_mismatch`), completion (ark.ts).
 * 4. Skills learned, tools worn (ark.ts).
 * 5. If this tick ends a season, the season's end (`endSeason`). A tick that completes the ark ends
 *    the campaign there: no season's end follows it.
 * Step 21 adds the alert and the safety check.
 */
export function tick(input: RtState): TickResult {
  if (input.complete) throw new Error('campaign_complete');
  const state = owned(input);
  const worked = membersTick(state);
  const closed = closeTick(state, worked);
  if (!closed.ok) return closed;
  let next = closed.state;
  let events: readonly RtEvent[] = closed.events.length > 0 ? closed.events : NO_EVENTS;
  if (!next.complete && endsSeason(state.tick)) {
    const result = endSeason(next);
    if (!result.ok) return result;
    next = result.state;
    events = [...events, ...result.events];
  }
  // Only what changes is new; every other part is shared with the state handed in, which the core froze.
  return deepFreeze({ ok: true, state: { ...next, tick: state.tick + 1, lastEvents: events }, events });
}
