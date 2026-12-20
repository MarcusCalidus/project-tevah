import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { CameraRig, OpeningView, TURN } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { getMap } from '../../../src/sim/index.ts';

/**
 * The farthest zoom at every yaw (step 26k, round 2): zoom 1 is the farthest distance at that yaw, so the planning view shows the whole
 * map whichever way the view faces, framed by the rule it has facing north (the map's bounds within FAR_ROOM of the view, round the
 * map's middle). Before, zoom 1 was the least farthest distance over a turn, and the map turned across a wide window was cut at both ends.
 */

const map = getMap();
const rect = mapRect(map);
/** The windows of the browser projects (playwright.config.ts) and the compact wide ones. */
const WINDOWS = [
  [1440, 900],
  [1180, 820],
  [844, 390],
  [820, 1180],
  [500, 800],
  [320, 1180],
  [390, 844],
  [1280, 650],
  [1366, 650],
  [1100, 600],
] as const;
const corners = [
  new Vector3(rect.x0, 0, rect.z0),
  new Vector3(rect.x1, 0, rect.z0),
  new Vector3(rect.x0, 0, rect.z1),
  new Vector3(rect.x1, 0, rect.z1),
];

describe('zoom 1 at every yaw shows the whole map', () => {
  for (const [w, h] of WINDOWS) {
    it(`at ${w} x ${h}, every 15 degrees: the map's bounds lie inside the view, none of it cut, as facing north`, () => {
      const r = new CameraRig(rect);
      r.resize(w, h);
      for (let deg = 0; deg < 360; deg += 15) {
        const yaw = (deg / 360) * TURN;
        const state = new OpeningView(r, { x: map.home % map.cols, z: 5, zoom: 1, yaw }).opening();
        expect(state.dist, `${deg}°`).toBeCloseTo(r.maxAt(yaw), 9);
        for (const c of corners) {
          const p = r.project(c, state);
          expect(p.inFront).toBe(true);
          expect(p.x, `${deg}°, corner (${c.x}, ${c.z}) across`).toBeGreaterThanOrEqual(-1e-6);
          expect(p.x).toBeLessThanOrEqual(w + 1e-6);
          expect(p.y, `${deg}°, corner (${c.x}, ${c.z}) up and down`).toBeGreaterThanOrEqual(-1e-6);
          expect(p.y).toBeLessThanOrEqual(h + 1e-6);
        }
      }
      // Facing north zoom 1 is where it was: the farthest distance of the zoom's scale.
      expect(new OpeningView(r, { x: 10, z: 5, zoom: 1 }).opening().dist).toBeCloseTo(r.distOf(1), 9);
    });
  }
});
