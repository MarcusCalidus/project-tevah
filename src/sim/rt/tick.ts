import { deepFreeze, owned } from '../world.ts';
import { closeTick } from './ark.ts';
import { alertsNow } from './danger.ts';
import { membersStep } from './members.ts';
import { routineStep } from './routine.ts';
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
 * 1. The routine: a coming home is called, held or ended; talking and comforting reach their time
 *    together, and end (routine.ts).
 * 2. The members: each decides by what comes first (priority.ts), walks and works, explores as they
 *    walk, and an errand that has arrived is carried out (members.ts, errands.ts).
 * 3. Stages closed, design sections checked (`design_mismatch`), completion (ark.ts).
 * 4. Skills learned, tools worn (ark.ts).
 * 5. If this tick ends a season, the season's end (`endSeason`): there, since step 21, the regions'
 *    course with the alerts, the end of recalls, and the safety check (`member_in_danger`). A tick that
 *    completes the ark ends the campaign there: no season's end follows it.
 * The restore points are kept by the campaign around the tick (campaign.ts, step 21).
 */
export function tick(input: RtState): TickResult {
  if (input.complete) throw new Error('campaign_complete');
  const state = owned(input);
  const routed = routineStep(state);
  const worked = membersStep(routed.state);
  const closed = closeTick(state, worked.state);
  if (!closed.ok) return closed;
  let next = closed.state;
  const told = [...routed.events, ...worked.events, ...closed.events];
  let events: readonly RtEvent[] = told.length > 0 ? told : NO_EVENTS;
  if (!next.complete && endsSeason(state.tick)) {
    const result = endSeason(next);
    if (!result.ok) return result;
    next = result.state;
    events = [...events, ...result.events];
  }
  // Step 21: the alerts' lists are who is in danger now (danger.ts), at the end of every tick.
  // Only what changes is new; every other part is shared with the state handed in, which the core froze.
  return deepFreeze({ ok: true, state: alertsNow({ ...next, tick: state.tick + 1, lastEvents: events }), events });
}
