/**
 * What `src/ui` may import of the controller of the game in real time (lint rule `tevah/layers`), as
 * `controller-interface.ts` is for the turn-based one: its id lists and types, never the controller itself.
 */
export {
  CONTROLLER_ACTION_TYPES,
  PAUSE_CAUSES,
  RT_CONTROLLER_REFUSALS,
  RT_NOTICES,
  RT_OPTIONS,
  RT_SAVING_STATUSES,
  SIM_ACTION_TYPES,
  SPEEDS,
} from './rt/types.ts';
export type {
  ClockView,
  ControllerAction,
  HeldFailure,
  KeptGame,
  Pause,
  PauseCause,
  RtActionResult,
  RtController,
  RtControllerAction,
  RtControllerActionType,
  RtControllerRefusal,
  RtNotice,
  RtOption,
  RtRefusal,
  RtSavingStatus,
  RtStatus,
  RtStored,
  SeasonEvents,
  Speed,
  StepResult,
  TickedEvent,
} from './rt/types.ts';
/**
 * Step 22c: the shapes of what a role brings in a season (the view's `brings`, the controller's
 * `outlook`) and of the food forecast in the view, for the interface (re-exported from the simulation).
 */
export type { RtFoodForecast, RtOutlookAmount, RtOutlookResult, RtRoleOutlook } from '../sim/index.ts';
/** Which events pause the game (rules section 15), for the interface to say why it stopped. */
export { PAUSE_RULES } from './rt/pauses.ts';
export type { PauseRule } from './rt/pauses.ts';
