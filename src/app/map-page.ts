/**
 * The hooks of the map alone (`?rtmap=1`, src/app/rt-map-page.ts), for screenshots: `still=1` (no animation, everything painted
 * before the first picture), `quality=low|medium|high`, `hex=<index>` and `zoom=<0 to 1>` (where the camera starts), `toward=<index>`
 * (the camera starts part of the way from `hex` towards that hex) and `yaw=<degrees>` (the camera starts facing that way, from the
 * first frame; the view turns on every map the player moves: decision 162, opened in step 26k). The fixture map page of the turn-based
 * game, which also took `marks=demo|water|mist`, was removed in step 32d.
 */

export { parseMapHooks } from './map-hooks.ts';
export type { MapHooks } from './map-hooks.ts';

/** A start yaw from the page's degrees to the radians the map takes. */
export const yawRadians = (degrees: number): number => (degrees * Math.PI) / 180;
