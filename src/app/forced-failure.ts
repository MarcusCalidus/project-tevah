import type { Controller } from './controller-interface.ts';
import type { SectionId } from '../sim/index.ts';

/**
 * Test hook `?fixture=<name>&failure=design_mismatch`: the controller of a fixture, but reporting a season that failed
 * because a part of the design does not match (the failure is hard to reach by playing: a stage has to be finished first).
 * What `available()` says is what the real controller says after a failure. No action is passed on. Nothing here is used in a game.
 */
export function withDesignMismatch(controller: Controller): Controller {
  const section: SectionId = controller.designNeeded() ?? 'hull';
  const failure = { id: 'design_mismatch', params: { section } } as const;
  return {
    ...controller,
    status: () => ({ kind: 'failed', failure: 'design_mismatch' }),
    report: () => ({ entries: [], events: [], failure }),
    // Nothing is sent to the real controller: it is not in a failure, so no action may reach it.
    dispatch: async () => ({ ok: true }),
    available: () => ['restart_season', 'return_to_year', 'new_campaign', 'load_save', 'delete_save'],
  };
}

/**
 * Test hook `?fixture=<name>&refuse=save_conflict`: the controller of a fixture, but refusing every action with that refusal (the way
 * a game is refused when another tab has written another game into the save slot, which a browser test cannot arrange). The screen
 * then shows the notice of a refusal and announces it. Reading is passed on. Nothing here is used in a game.
 */
export function withRefusals(controller: Controller, refusal: 'save_conflict'): Controller {
  return {
    ...controller,
    dispatch: async () => ({ ok: false, refusal }),
  };
}
