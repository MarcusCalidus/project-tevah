import { mountMap } from '../render/index.ts';
import type { MapView } from '../render/index.ts';
import type { MapHooks } from './map-hooks.ts';
import { FIXTURES, fixtureState, playerView } from '../sim/index.ts';
import type { FixtureName } from '../sim/index.ts';

/**
 * The map on its own, full-screen, from a prepared state: the page with `?fixture=<name>` until the
 * DOM interface exists. Tapping a hex selects it. Extra hooks for screenshots: `still=1` (no
 * animation, everything painted before the first picture), `quality=low|medium|high`, `hex=<index>`
 * and `zoom=<0 to 1>` (where the camera starts), `toward=<index>` (the camera starts part of the way from
 * `hex` towards that hex), `yaw=<degrees>` (the camera starts facing that way, from the first frame and with no turn played;
 * only with `turn=1`, else it is ignored), and `turn=1` (the camera may turn round its ground point: decision 162, held
 * behind this hook until step 26 has made every model and art rule right from every side), and
 * `marks=demo|water|mist` (step 24: the marks of the game in real time at fixed places, with data
 * attributes that say what they hold; for pictures and browser tests only, on a fixture page:
 * src/render/marks-demo.ts).
 */

export { parseMapHooks } from './map-hooks.ts';
export type { MapHooks } from './map-hooks.ts';

/** A start yaw from the page's degrees to the radians the map takes. */
export const yawRadians = (degrees: number): number => (degrees * Math.PI) / 180;

export function isFixture(name: string | undefined): name is FixtureName {
  return name !== undefined && (FIXTURES as readonly string[]).includes(name);
}

/** Mounts the map of a fixture into `host`. */
export function showFixtureMap(host: HTMLElement, name: FixtureName, hooks: MapHooks): MapView {
  const view = mountMap(host, {
    quality: hooks.quality ?? 'auto',
    still: hooks.still,
    turn: hooks.turn,
    ...(hooks.marks !== undefined ? { marks: hooks.marks } : {}),
    start: { ...(hooks.hex !== undefined ? { hex: hooks.hex } : {}), ...(hooks.zoom !== undefined ? { zoom: hooks.zoom } : {}), ...(hooks.toward !== undefined ? { toward: hooks.toward } : {}), ...(hooks.yaw !== undefined ? { yaw: yawRadians(hooks.yaw) } : {}) },
  });
  view.setView(playerView(fixtureState(name)));
  view.onHexTapped((hex) => view.setSelection(hex));
  // For the screenshot script and browser tests: the map's numbers (triangles, draw calls, memory).
  (window as unknown as { __tevahMap?: MapView }).__tevahMap = view;
  return view;
}
