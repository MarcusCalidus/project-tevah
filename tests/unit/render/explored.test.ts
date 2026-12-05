import { describe, expect, it } from 'vitest';
import { hexAtPoint } from '../../../src/render/coords.ts';
import { shownHex } from '../../../src/render/explored.ts';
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

  it('places no object (trees, rocks, stones, shrubs, ford stones, settlement pieces) on an unexplored hex', () => {
    const r = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
    for (const fixture of ['start', 'midgame'] as const) {
      const view = playerView(fixtureState(fixture));
      const layer = new ObjectLayer(map, standInLibrary(), heights, QUALITIES.low);
      layer.buildStatic();
      layer.update(view);
      const positions = layer.positions();
      expect(positions.length).toBeGreaterThan(50);
      for (const p of positions) expect(shownHex(map, view, hexAtPoint(map, p.x, p.z))).toBe(true);
      layer.dispose();
    }
  });
});
