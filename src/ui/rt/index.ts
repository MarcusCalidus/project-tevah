/**
 * The play screen of the game in real time (step 29a), mounted by `src/app/rt/page.ts`. What it offers the page: the screen itself, and
 * the port through which the map (step 29b) joins it.
 */
import './rt.css';

export { mountRtScreen } from './screen.ts';
export type { RtScreen, RtScreenDeps } from './screen.ts';
export { noMap } from './ctx.ts';
export type { RtMapPort } from './ctx.ts';
