import { mountMap } from '../render/index.ts';
import type { MapView, QualityName } from '../render/index.ts';
import { FIXTURES, fixtureState, playerView } from '../sim/index.ts';
import type { FixtureName } from '../sim/index.ts';

/**
 * The map on its own, full-screen, from a prepared state: the page with `?fixture=<name>` until the
 * DOM interface exists. Tapping a hex selects it. Extra hooks for screenshots: `still=1` (no
 * animation, everything painted before the first picture), `quality=low|medium|high`, `hex=<index>`
 * and `zoom=<0 to 1>` (where the camera starts), `toward=<index>` (the camera starts part of the way from
 * `hex` towards that hex), and `turn=1` (the camera may turn round its ground point: decision 162, held
 * behind this hook until step 26 has made every model and art rule right from every side).
 */

export interface MapHooks {
  readonly still: boolean;
  /** The view may turn (`turn=1`); off by default until step 26. */
  readonly turn: boolean;
  readonly quality: QualityName | undefined;
  readonly hex: number | undefined;
  readonly toward: number | undefined;
  readonly zoom: number | undefined;
}

export function parseMapHooks(search: string): MapHooks {
  const params = new URLSearchParams(search);
  const q = params.get('quality');
  const hex = params.get('hex');
  const toward = params.get('toward');
  const zoom = params.get('zoom');
  return {
    still: params.get('still') === '1',
    turn: params.get('turn') === '1',
    quality: q === 'low' || q === 'medium' || q === 'high' ? q : undefined,
    hex: hex !== null && /^\d{1,4}$/.test(hex) ? Number(hex) : undefined,
    toward: toward !== null && /^\d{1,4}$/.test(toward) ? Number(toward) : undefined,
    zoom: zoom !== null && /^(0|1|0?\.\d{1,4})$/.test(zoom) ? Number(zoom) : undefined,
  };
}

export function isFixture(name: string | undefined): name is FixtureName {
  return name !== undefined && (FIXTURES as readonly string[]).includes(name);
}

/** Mounts the map of a fixture into `host`. */
export function showFixtureMap(host: HTMLElement, name: FixtureName, hooks: MapHooks): MapView {
  const view = mountMap(host, {
    quality: hooks.quality ?? 'auto',
    still: hooks.still,
    turn: hooks.turn,
    start: { ...(hooks.hex !== undefined ? { hex: hooks.hex } : {}), ...(hooks.zoom !== undefined ? { zoom: hooks.zoom } : {}), ...(hooks.toward !== undefined ? { toward: hooks.toward } : {}) },
  });
  view.setView(playerView(fixtureState(name)));
  view.onHexTapped((hex) => view.setSelection(hex));
  // For the screenshot script and browser tests: the map's numbers (triangles, draw calls, memory).
  (window as unknown as { __tevahMap?: MapView }).__tevahMap = view;
  return view;
}
