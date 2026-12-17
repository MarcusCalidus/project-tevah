/**
 * The interface of the game in real time: the shell (step 29c) that `src/app/rt/page.ts` mounts, with the play screen (step 29a) and
 * the other screens in it, and the port through which the map (step 29b) joins it.
 */
// The style sheet of the game in real time is imported by shell.ts, after the turn-based screens' sheets that it builds on (play.css's
// `.frame` among them): its rules of the same weight must come later in the cascade to win. Imported here, ahead of shell.ts, it came
// first once the turn page no longer loaded those sheets before it (step 32c), and the time bar lost its place.

export { mountRtScreen } from './screen.ts';
export { mountRtShell } from './shell.ts';
export type { RtShell, RtShellDeps } from './shell.ts';
export type { RtScreen, RtScreenDeps } from './screen.ts';
export { noMap } from './ctx.ts';
export type { RtMapPort } from './ctx.ts';
