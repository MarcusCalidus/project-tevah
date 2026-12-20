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
  RtStayAnswer,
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
/** Decision 204: the shape of what a stay at home would cost (the controller's `eveningCost`, `comfortCost` and `restCost`, as `RtStayAnswer`), for the interface's line. */
export type { RtStayCost, RtStayLoss } from '../sim/index.ts';
/** Which events pause the game (rules section 15), for the interface to say why it stopped. */
export { PAUSE_RULES } from './rt/pauses.ts';
export type { PauseRule } from './rt/pauses.ts';

/**
 * What the interface of the game in real time may use of the sound (step 30): the player's switch, the situation it reports on every
 * change (ids only, never words), and the short sounds; and the narration's own switch (decisions 164, 177 and 178).
 */
import type { Sound } from './sound/index.ts';
export type { Happening, HappeningId, RtSoundSituation } from './sound/index.ts';
export type { ShortSound } from './sound/situation.ts';
/** The switch is always there; the situation and the short sounds only where the page has a sound (a test may hand in the switch alone). */
export type RtSoundPort = Pick<Sound, 'enabled' | 'setEnabled'> & Partial<Pick<Sound, 'realTime' | 'sound'>>;
export type { NarrationSwitch } from './sound/narration.ts';
