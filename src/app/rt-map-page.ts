import { mountMap } from '../render/index.ts';
import type { MapView } from '../render/index.ts';
import type { Hooks } from './hooks.ts';
import type { MapHooks } from './map-hooks.ts';
import { startRt } from './rt/page.ts';
import type { RtHooks } from './rt/page.ts';

/**
 * `?rtmap=1` (step 25b): A TEST HOOK, not the game. The map alone, fed by the game in real time: the
 * controller of `?rt=1` is started as that page starts it (`startRt`, on memory stores: this page never
 * reads or writes a save, and starts no fixture), its bare screen is set aside, and every change and
 * every tick it reports is handed to the map through `MapView.setRtView`. `window.__tevahRt` is the
 * same as on `?rt=1` (step, tick, places, clock, view, dispatch, flush, the controller), and
 * `window.__tevahMap` is the map, whose `rtFigures()` says where each figure is drawn and what it
 * plays. The map's hooks apply: `still=1`, `quality=`, `hex=`, `zoom=`, `turn=1`; `seed=` starts the
 * campaign from a seed.
 */
export async function startRtMap(app: HTMLElement, hooks: Hooks, mapHooks: MapHooks): Promise<MapView> {
  await startRt(app, { ...hooks, nosave: true, fixture: undefined }, () => undefined);
  const rt = (window as unknown as { __tevahRt?: RtHooks }).__tevahRt;
  if (!rt) throw new Error('the game in real time did not start');
  // The bare screen of `?rt=1` stays in the page for its data attributes, out of sight.
  const screen = app.querySelector<HTMLElement>('.rt-screen');
  if (screen) screen.hidden = true;
  document.documentElement.classList.add('map-page');
  const host = document.createElement('div');
  host.className = 'map-view rt-map';
  app.append(host);
  const map = mountMap(host, {
    quality: mapHooks.quality ?? 'auto',
    still: mapHooks.still,
    turn: mapHooks.turn,
    start: { ...(mapHooks.hex !== undefined ? { hex: mapHooks.hex } : {}), ...(mapHooks.zoom !== undefined ? { zoom: mapHooks.zoom } : {}) },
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
