import { mountMap } from '../render/index.ts';
import type { MapView } from '../render/index.ts';
import { yawRadians } from './map-page.ts';
import type { Hooks } from './hooks.ts';
import type { MapHooks } from './map-hooks.ts';
import { startRt } from './rt/page.ts';
import type { RtHooks } from './rt/page.ts';

/**
 * `?rtmap=1` (step 25b): A TEST HOOK, not the game. The map alone, fed by the game in real time: the
 * controller of the game is started as its page starts it (`startRt`, on memory stores: this page never
 * reads or writes a save of the player's), its bare screen is set aside, and every change and
 * every tick it reports is handed to the map through `MapView.setRtView`. `window.__tevahRt` is the
 * same as on the game's page (step, tick, places, clock, view, dispatch, flush, the controller), and
 * `window.__tevahMap` is the map, whose `rtFigures()` says where each figure is drawn and what it
 * plays. The map's hooks apply: `still=1`, `quality=`, `hex=`, `zoom=`, `yaw=` (step 25c; the view turns without a hook since step 26k); `seed=` starts the
 * campaign from a seed, `fixture=` a fixture of the season engine carried over, and a saved game set as
 * `window.__tevahRtSaved` before the page loads is played as a loaded one (pictures of a given moment).
 */
export async function startRtMap(app: HTMLElement, hooks: Hooks, mapHooks: MapHooks): Promise<MapView> {
  // For pictures of a given moment: a saved game handed in before the page loads (`window.__tevahRtSaved`,
  // a campaign played in node), or a fixture of the season engine carried over (`fixture=`), as the controller loads either.
  const stored = (window as unknown as { __tevahRtSaved?: string }).__tevahRtSaved ?? null;
  // Without the play screen's map: this page mounts its own, below.
  // With no saved game handed in and no fixture it starts a new one itself (the page of the game opens on its title instead).
  await startRt(app, { ...hooks, nosave: true }, () => undefined, stored, { map: false, newGame: true });
  const rt = (window as unknown as { __tevahRt?: RtHooks }).__tevahRt;
  if (!rt) throw new Error('the game in real time did not start');
  // The game's own screen stays in the page for its data attributes, out of sight.
  const screen = app.querySelector<HTMLElement>('.rt-screen');
  if (screen) screen.hidden = true;
  document.documentElement.classList.add('map-page');
  const host = document.createElement('div');
  host.className = 'map-view rt-map';
  app.append(host);
  const map = mountMap(host, {
    quality: mapHooks.quality ?? 'auto',
    still: mapHooks.still,
    start: { ...(mapHooks.hex !== undefined ? { hex: mapHooks.hex } : {}), ...(mapHooks.zoom !== undefined ? { zoom: mapHooks.zoom } : {}), ...(mapHooks.yaw !== undefined ? { yaw: yawRadians(mapHooks.yaw) } : {}) },
  });
  map.onHexTapped((hex) => map.setSelection(hex));
  const controller = rt.controller;
  const feed = (): void => {
    const view = controller.view();
    if (!view) return;
    const clock = controller.clock();
    map.setRtView(view, { running: clock.running, speed: clock.speed });
  };
  controller.subscribe(feed);
  controller.subscribeTime(feed);
  feed();
  (window as unknown as { __tevahMap?: MapView }).__tevahMap = map;
  host.dataset['rtMapReady'] = '1';
  return map;
}
