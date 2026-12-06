import { describe, expect, it } from 'vitest';
import { hexAtWorld } from '../../../src/art/hex.ts';
import { hexAtPoint, hexCentre } from '../../../src/render/coords.ts';
import { MIST_SPILL, shownHex } from '../../../src/render/explored.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { standInLibrary } from '../../../src/render/models.ts';
import { ObjectLayer } from '../../../src/render/objects.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

const map = getMap();

describe('nothing of an unexplored hex is drawn', () => {
  it('shows home and the building ground always, other hexes only once explored', () => {
    const view = playerView(fixtureState('start'));
    expect(shownHex(map, view, map.home)).toBe(true);
    expect(shownHex(map, view, map.ark)).toBe(true);
    const hidden = map.hexes.find((h) => (view.explored[h.index] ?? 0) === 0);
    expect(hidden).toBeDefined();
    if (hidden) expect(shownHex(map, view, hidden.index)).toBe(false);
    expect(shownHex(map, null, map.home)).toBe(true);
  });

  it('places no object (trees, rocks, pebbles, shrubs, stumps, ford stones, settlement pieces) on an unexplored hex or in the mist at its edge, at every quality level', () => {
    const r = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
    for (const fixture of ['start', 'midgame', 'late'] as const) {
      const view = playerView(fixtureState(fixture));
      for (const quality of [QUALITIES.low, QUALITIES.medium, QUALITIES.high]) {
        const layer = new ObjectLayer(map, standInLibrary(), heights, quality);
        layer.buildStatic();
        layer.update(view);
        const positions = layer.positions();
        expect(positions.length).toBeGreaterThan(50);
        expectClear(positions, view);
        layer.dispose();
      }
    }
  });

  it('places again what stood by a neighbour that is hidden again (an earlier year) or newly explored, so the layer matches a fresh one', () => {
    const r = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
    const sorted = (ps: { x: number; z: number }[]): string[] => ps.map((p) => `${p.x.toFixed(5)},${p.z.toFixed(5)}`).sort();
    for (const [from, to] of [
      ['late', 'midgame'],
      ['midgame', 'start'],
      ['start', 'midgame'],
    ] as const) {
      const view = playerView(fixtureState(to));
      const layer = new ObjectLayer(map, standInLibrary(), heights, QUALITIES.high);
      layer.buildStatic();
      layer.update(playerView(fixtureState(from)));
      layer.update(view);
      const fresh = new ObjectLayer(map, standInLibrary(), heights, QUALITIES.high);
      fresh.buildStatic();
      fresh.update(view);
      expectClear(layer.positions(), view);
      expect(sorted(layer.positions())).toEqual(sorted(fresh.positions()));
      layer.dispose();
      fresh.dispose();
    }
  });
});

/** Every position lies on a shown hex, clear of the mist that spills over the border of every hidden neighbour. */
function expectClear(positions: readonly { x: number; z: number }[], view: ReturnType<typeof playerView>): void {
  for (const p of positions) {
    const hex = hexAtPoint(map, p.x, p.z);
    expect(shownHex(map, view, hex)).toBe(true);
    const c = hexCentre(map, hex);
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      // Beyond the rim the rim hex nearest in rows and columns counts, as in the shader.
      const { col, row } = hexAtWorld(c.x + Math.cos(a), c.z + Math.sin(a));
      const n = Math.min(map.rows - 1, Math.max(0, row)) * map.cols + Math.min(map.cols - 1, Math.max(0, col));
      if (!shownHex(map, view, n)) expect(0.5 - ((p.x - c.x) * Math.cos(a) + (p.z - c.z) * Math.sin(a))).toBeGreaterThanOrEqual(MIST_SPILL);
    }
  }
}
