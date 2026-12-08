/**
 * The interface of the game in real time: the shell (step 29c) that `src/app/rt/page.ts` mounts, with the play screen (step 29a) and
 * the other screens in it, and the port through which the map (step 29b) joins it.
 */
import './rt.css';

export { mountRtScreen } from './screen.ts';
export { mountRtShell } from './shell.ts';
export type { RtShell, RtShellDeps } from './shell.ts';
export type { RtScreen, RtScreenDeps } from './screen.ts';
export { noMap } from './ctx.ts';
export type { RtMapPort } from './ctx.ts';
