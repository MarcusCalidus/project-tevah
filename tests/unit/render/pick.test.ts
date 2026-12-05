import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { worldCentre } from '../../../src/art/hex.ts';
import { CameraRig } from '../../../src/render/camera.ts';
import { cellOf, hexAtPoint, hexCentre, hexCorners, indexOf, mapRect, nearestHex, neighbourOf } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { groundHit, pickHex } from '../../../src/render/pick.ts';
import { getMap, neighbours } from '../../../src/sim/index.ts';

const map = getMap();
const rect = mapRect(map);

describe('hexes, world and screen', () => {
  it('puts every hex centre inside its own hex and finds it again', () => {
    for (const hex of map.hexes) {
      const c = hexCentre(map, hex.index);
      expect(hexAtPoint(map, c.x, c.z)).toBe(hex.index);
      const w = worldCentre(hex.col, hex.row);
      expect(c).toEqual({ x: w.x, z: w.y });
      expect(cellOf(map, hex.index)).toEqual({ col: hex.col, row: hex.row });
      expect(indexOf(map, hex.col, hex.row)).toBe(hex.index);
    }
  });

  it('finds the hex under points near its corners, and the six neighbours as the simulation does', () => {
    const h = map.home;
    for (const corner of hexCorners(map, h, 0.95)) expect(hexAtPoint(map, corner.x, corner.z)).toBe(h);
    const ours = [0, 1, 2, 3, 4, 5].map((d) => neighbourOf(map, h, d)).filter((n) => n >= 0);
    expect([...ours].sort((a, b) => a - b)).toEqual([...neighbours(h)].sort((a, b) => a - b));
  });

  it('gives the nearest map hex for a point just off the rim, and none far away', () => {
    expect(hexAtPoint(map, -0.7, 0)).toBe(-1);
    expect(nearestHex(map, -0.7, 0)).toBe(indexOf(map, 0, 0));
    expect(nearestHex(map, rect.x1 + 0.1, hexCentre(map, indexOf(map, map.cols - 1, map.rows - 1)).z)).toBe(indexOf(map, map.cols - 1, map.rows - 1));
    expect(nearestHex(map, -5, -5)).toBe(-1);
  });

  it('projects a hex centre to the screen and picks it back from there, at every viewport', () => {
    const heights = HeightGrid.forMap(map, { x0: rect.x0 - 1, z0: rect.z0 - 1, x1: rect.x1 + 1, z1: rect.z1 + 1 }, 0.1);
    for (const [w, h] of [
      [1440, 900],
      [1180, 820],
      [844, 390],
    ] as const) {
      const r = new CameraRig(rect, (x, z) => heights.smoothed().at(x, z));
      r.resize(w, h);
      for (const zoom of [0.05, 0.4, 0.7]) {
        const home = hexCentre(map, map.home);
        const s = r.clamp({ x: home.x, z: home.z, dist: r.distOf(zoom) });
        for (const hex of [map.home, map.ark, ...neighbours(map.home)]) {
          const c = hexCentre(map, hex);
          const p = r.project(new Vector3(c.x, heights.at(c.x, c.z), c.z), s);
          if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
          expect(pickHex(map, r.ray(s, p.x, p.y), (x, z) => heights.at(x, z))).toBe(hex);
        }
      }
    }
  });
});

describe('picking', () => {
  const hill = (x: number, z: number): number => Math.max(0, 0.5 - Math.hypot(x - 5, z - 5) * 0.4);

  it('finds where a ray meets the land, also over a hill', () => {
    const origin = new Vector3(5, 6, 12);
    const dir = new Vector3(0, -6, -7).normalize();
    const hit = groundHit({ origin, direction: dir } as never, hill);
    expect(hit).not.toBeNull();
    const p = hit as Vector3;
    expect(Math.abs(p.y - hill(p.x, p.z))).toBeLessThan(1e-4);
    // The ray hits the near side of the hill, before it would reach the flat ground behind it.
    const flat = groundHit({ origin, direction: dir } as never, () => 0) as Vector3;
    expect(p.z).toBeGreaterThan(flat.z);
  });

  it('picks the hex under the ground point, ignoring what stands on it, and the level picture in the planning view', () => {
    const c = hexCentre(map, map.ark);
    const origin = new Vector3(c.x, 5, c.z + 3);
    const dir = new Vector3(0, -5, -3).normalize();
    expect(pickHex(map, { origin, direction: dir } as never, () => 0)).toBe(map.ark);
    expect(pickHex(map, { origin, direction: dir } as never, () => 0, 0)).toBe(map.ark);
  });

  it('picks nothing for a ray that never comes down', () => {
    const ray = { origin: new Vector3(5, 2, 5), direction: new Vector3(0, 1, 0) } as never;
    expect(pickHex(map, ray, () => 0)).toBe(-1);
    expect(pickHex(map, ray, () => 0, 0)).toBe(-1);
  });
});
