/**
 * The controller of the game in real time (docs/rtwp-plan.md section 6, step 28), beside the turn-based
 * controller of `src/app/controller/` until step 32. `src/app/main.ts` reaches it with `?rt=1` only.
 */
export { createRtController } from './controller.ts';
export type { FrameScheduler, OptionsPort, RtControllerDeps, VisibilitySource } from './controller.ts';
export { MAX_TICKS_PER_FRAME, SPEEDS, STOPPED, clockFrame, isSpeed, ticksPerSecond } from './clock.ts';
export type { ClockState, Speed } from './clock.ts';
export { PAUSE_RULES, eventPauses, pauseRuleOf } from './pauses.ts';
export type { PauseRule } from './pauses.ts';
export { KEPT_KEYS, formatOf, indexedDbKeptStore, isKeptBeforeWrite, keepingStores, memoryKeptStore } from './kept.ts';
export type { KeptStore } from './kept.ts';
export { HOOK_CAMPAIGN_KEY, indexedDbHookStores } from './hook-record.ts';
export * from './types.ts';
