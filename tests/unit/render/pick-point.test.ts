import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../../../src/render/camera.ts';
import { hexAtPoint, hexCentre, mapRect, mmOfScene, nearestHex, sceneOfMm, unitsOfMm } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { pickGround, pickHex } from '../../../src/render/pick.ts';
import { getMap, rt } from '../../../src/sim/index.ts';

const map = getMap();
const rect = mapRect(map);

describe('the simulation’s millimetres and the scene’s units', () => {
  it('put every hex centre of the engine (rt.centreOf) on the renderer’s hex centre, and back to the millimetre', () => {
    for (const hex of map.hexes) {
      const mm = rt.centreOf(hex.index);
      const s = sceneOfMm(mm);
      const c = hexCentre(map, hex.index);
      expect(Math.abs(s.x - c.x)).toBeLessThan(1e-9);
      expect(Math.abs(s.z - c.z)).toBeLessThan(1e-9);
      expect(mmOfScene(c.x, c.z)).toEqual(mm);
      expect(hexAtPoint(map, s.x, s.z)).toBe(hex.index);
    }
  });

  it('measure a hex as 20 m and a wood’s reach of 50 m as two and a half hexes', () => {
    expect(unitsOfMm(20000)).toBe(1);
    expect(unitsOfMm(50000)).toBe(2.5);
    const a = rt.centreOf(map.home);
    const b = rt.centreOf(map.home + 1);
    expect(b.x - a.x).toBe(20000);
  });

  it('go there and back within a millimetre, and agree with the engine on the hex of every point away from a hex’s border', () => {
    let agreed = 0;
    for (let i = 0; i < 4000; i++) {
      const x = rect.x0 + ((i * 0.6180339887) % 1) * (rect.x1 - rect.x0);
      const z = rect.z0 + ((i * 0.7548776662) % 1) * (rect.z1 - rect.z0);
      const mm = mmOfScene(x, z);
      expect(Number.isInteger(mm.x) && Number.isInteger(mm.y)).toBe(true);
      const back = sceneOfMm(mm);
      expect(Math.hypot(back.x - x, back.z - z) * 20000).toBeLessThan(1);
      const hex = hexAtPoint(map, x, z);
      if (hex < 0) continue;
      // Far enough from every border (a hex's inner circle has a radius of half a unit).
      const c = hexCentre(map, hex);
      if (Math.hypot(x - c.x, z - c.z) > 0.45) continue;
      // (The renderer's index of hex 0 can come out as -0: compared as numbers.)
      expect(rt.hexAt(mm) === hex, `${x}, ${z}`).toBe(true);
      agreed++;
    }
    expect(agreed).toBeGreaterThan(1500);
  });
});

describe('picking a point on the ground', () => {
  const heights = HeightGrid.forMap(map, { x0: rect.x0 - 2, z0: rect.z0 - 2, x1: rect.x1 + 2, z1: rect.z1 + 2 }, 0.1);
  const level = heights.smoothed();
  const at = (x: number, z: number): number => heights.at(x, z);
  /** Tolerance of the way there and back, millimetres. */
  const TOLERANCE_MM = 10;

  it(`finds a ground point again from its place on screen within ${TOLERANCE_MM} mm, at 0, 45, 90, 180 and 270 degrees and at three zooms, with its hex`, () => {
    const home = hexCentre(map, map.home);
    let checked = 0;
    for (const [w, h] of [
      [1440, 900],
      [844, 390],
    ] as const) {
      const rig = new CameraRig(rect, (x, z) => level.at(x, z), { land: at, turns: true });
      rig.resize(w, h);
      for (const deg of [0, 45, 90, 180, 270]) {
        const yaw = (deg * Math.PI) / 180;
        for (const zoom of [0.02, 0.35, 0.7]) {
          const state = rig.clamp({ x: home.x + 0.3, z: home.z + 0.4, dist: rig.distOf(zoom), yaw });
          // Ground points round the view's middle, on and off hex centres.
          for (let k = 0; k < 24; k++) {
            const a = (k / 24) * Math.PI * 2;
            const reach = (state.dist * 0.25 * (1 + (k % 3))) / 3;
            const x = state.x + Math.cos(a) * reach;
            const z = state.z + Math.sin(a) * reach;
            const want = mmOfScene(x, z);
            const p = rig.project(new Vector3(x, at(x, z), z), state);
            if (!p.inFront || p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
            const got = pickGround(map, rig.ray(state, p.x, p.y), at);
            expect(got, `${deg} degrees, zoom ${zoom}`).not.toBeNull();
            if (!got) continue;
            expect(Math.hypot(got.point.x - want.x, got.point.y - want.y), `${deg} degrees, zoom ${zoom}`).toBeLessThan(TOLERANCE_MM);
            expect(got.hex).toBe(hexAtPoint(map, x, z));
            // The old pick gives the same hex.
            expect(pickHex(map, rig.ray(state, p.x, p.y), at)).toBe(got.hex);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(400);
  });

  it('in the flat planning view picks the level picture, at every yaw', () => {
    const rig = new CameraRig(rect, (x, z) => level.at(x, z), { land: at, turns: true });
    rig.resize(1440, 900);
    for (const deg of [0, 45, 90, 180, 270]) {
      const state = rig.clamp({ x: 11, z: 7, dist: rig.distOf(1), yaw: (deg * Math.PI) / 180 });
      for (const hex of [map.home, map.ark, 0, map.hexes.length - 1]) {
        const c = hexCentre(map, hex);
        const p = rig.project(new Vector3(c.x, 0, c.z), state);
        const got = pickGround(map, rig.ray(state, p.x, p.y), at, 0);
        expect(got?.hex).toBe(hex);
        expect(Math.hypot((got?.point.x ?? 0) - rt.centreOf(hex).x, (got?.point.y ?? 0) - rt.centreOf(hex).y)).toBeLessThan(TOLERANCE_MM);
      }
    }
  });

  it('gives no point off the map’s land (where the old pick still gives the nearest hex), and none for a ray that never comes down', () => {
    const origin = new Vector3(-0.7, 3, 0);
    const down = new Vector3(0, -1, 0);
    expect(pickGround(map, { origin, direction: down } as never, () => 0)).toBeNull();
    expect(pickHex(map, { origin, direction: down } as never, () => 0)).toBe(nearestHex(map, -0.7, 0));
    expect(pickGround(map, { origin: new Vector3(5, 2, 5), direction: new Vector3(0, 1, 0) } as never, () => 0)).toBeNull();
    // Hidden land lies level and is picked as drawn: a point, not null.
    const c = hexCentre(map, 0);
    const got = pickGround(map, { origin: new Vector3(c.x, 3, c.z), direction: down } as never, () => 0.05);
    expect(got?.hex).toBe(0);
    expect(got?.point).toEqual(rt.centreOf(0));
  });
});
