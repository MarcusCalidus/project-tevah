import { setDesign } from '../design.ts';
import { deepFreeze, owned } from '../world.ts';
import type { ActResult, RtAction, RtState } from './types.ts';

/**
 * Carries out one action of the player at once, also while the game is paused (rules section 4).
 * Pure: never changes `state`, and never advances time. Returns the state with the action carried
 * out, or the reason it was refused and no state.
 *
 * Step 18 has one action: `set_design`, a design change by the rules of tier 1 section 8 (`setDesign`).
 * Roles and zones come with step 19, direct orders and the routine with step 20.
 */
export function act(input: RtState, action: RtAction): ActResult {
  const state = owned(input);
  switch (action.type) {
    case 'set_design': {
      const result = setDesign(state, action.section, action.values);
      return deepFreeze(result.ok ? { ok: true, state: result.state } : { ok: false, reason: result.reason });
    }
  }
  // An action of a kind the core does not know is a programming error, never a refusal.
  throw new Error('unknown_action');
}
