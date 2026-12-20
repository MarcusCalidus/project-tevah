import { describe, expect, it } from 'vitest';
import { hexAtPoint, hexCentre } from '../../../src/render/coords.ts';
import { HEX_RADIUS } from '../../../src/art/hex.ts';
import { fieldsFor, gridPointClear, shownHex, shownKey } from '../../../src/render/explored.ts';
import { clearOfMist, FIELD_RES, MIST_DRIFT, mistCover, mistValue, signedBorderDistance } from '../../../src/render/fields.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { BufferAttribute, BufferGeometry, MeshStandardMaterial } from 'three';
import { boxOf, standInLibrary } from '../../../src/render/models.ts';
import type { ModelKind } from '../../../src/render/models.ts';
import { ObjectLayer } from '../../../src/render/objects.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { FIXTURES, getMap, playerView } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();

describe('nothing of an unexplored hex is drawn', () => {
  it('answers “this whole hex is clear” only where every point of it is clear of the mist at the worst phase of its drift', () => {
    let quick = 0;
    let near = 0;
    // The fixtures, and explored land round single hexes: its edge then lies at every distance from a hex's points.
    const start = playerView(fixtureState('start'));
    const cases = [
      ...FIXTURES.map((f) => ({ fixture: f as string, view: playerView(fixtureState(f)) })),
      ...map.hexes
        .filter((h) => h.index % 23 === 0)
        .flatMap((h) =>
          [1, 2].map((r) => {
            const c = hexCentre(map, h.index);
            const explored = map.hexes.map((n) => (Math.hypot(hexCentre(map, n.index).x - c.x, hexCentre(map, n.index).z - c.z) < r + 0.1 ? 1 : 0));
            return { fixture: `round ${h.index} (${r})`, view: { ...start, explored } };
          }),
        ),
    ];
    for (const { fixture, view } of cases) {
      const f = fieldsFor(map, view);
      for (const h of map.hexes) {
        if (shownKey(map, view, h.index) !== 'e') continue;
        quick++;
        const c = hexCentre(map, h.index);
        // Hexes beside hidden land are the ones that can be wrong.
        if (map.hexes.some((n) => !shownHex(map, view, n.index) && Math.hypot(hexCentre(map, n.index).x - c.x, hexCentre(map, n.index).z - c.z) < 1.8)) near++;
        // The answer vouches for every lookup over the hex's box and half a grid step round it (the
        // grid points it reads reach one further each way): each of them clear at the worst phase.
        const m = 0.5 / FIELD_RES;
        for (let x = c.x - 0.5 - m; x <= c.x + 0.5 + m; x += 0.02) {
          for (let z = c.z - HEX_RADIUS - m; z <= c.z + HEX_RADIUS + m; z += 0.02) {
            expect(clearOfMist(f, x, z), `${fixture}: hex ${h.index} said clear, ${x.toFixed(3)},${z.toFixed(3)} is not`).toBe(true);
          }
        }
      }
    }
    expect(quick).toBeGreaterThan(50);
    expect(near).toBeGreaterThan(10);
  });

  it('the quick answer reads each grid point as clearOfMist reads the land there, drift and margin included, for every value the bytes can hold', () => {
    // On real views a hex is either clear by far or under the mist (its edge follows the hexes'
    // borders at a coarse step), so the drift's share is checked here on fields of one value.
    const rect = { x0: 0, z0: 0, x1: 1, z1: 1 };
    let agree = 0;
    for (let b = 0; b < 256; b++) {
      for (const t of [0, 40, 128, 255]) {
        const data = new Uint8Array(4 * 4 * 4);
        for (let k = 0; k < 16; k++) {
          data[k * 4] = b;
          data[k * 4 + 3] = t;
        }
        const f = { rect, nx: 4, nz: 4, data, cols: 1, rows: 1, hidden: new Uint8Array(1), rivers: [] };
        expect(gridPointClear(f, 5), `byte ${b}, tongue ${t}`).toBe(clearOfMist(f, 0.2, 0.2));
        agree++;
      }
    }
    expect(agree).toBe(1024);
  });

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

  it("places the ground's dressing (grass, scrub, ferns, rocks, old stumps, reeds, pebbles) only clear of the mist, and thins it at the low level", () => {
    const r = mapRect(map);
    const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.2);
    // A library with a small model file for every kind of the dressing (a 1 m quad), so the layer places them.
    const dressed = () => {
      const lib = standInLibrary();
      const material = new MeshStandardMaterial({ name: 'grass_card' });
      const loaded = (['grass', 'scrub', 'fern', 'forestRock', 'oldStump', 'reeds', 'pebbles'] as ModelKind[]).map((kind) => {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0, 1, 0]), 3));
        geometry.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
        const parts = [{ geometry, material }];
        return { kind, model: { parts, metric: true, name: `${kind}_a`, ...boxOf(parts) } };
      });
      lib.useFiles(loaded, [material]);
      return lib;
    };
    const counts: number[] = [];
    for (const quality of [QUALITIES.low, QUALITIES.high]) {
      const view = playerView(fixtureState('late'));
      const plain = new ObjectLayer(map, standInLibrary(), heights, quality);
      plain.update(view);
      const layer = new ObjectLayer(map, dressed(), heights, quality);
      layer.update(view);
      const added = layer.stats().instances - plain.stats().instances;
      expect(added).toBeGreaterThan(500);
      counts.push(added);
      expectClear(layer.positions(), view);
      plain.dispose();
      layer.dispose();
    }
    expect(counts[0]).toBeLessThan((counts[1] as number) * 0.6);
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

/**
 * Every position lies on a shown hex, where the mist as the shader draws it covers nothing at the
 * worst phase of its drift, and never on hidden land's very edge. (Before step 24 the mist followed
 * the hexes and this asked for 0.15 from a hidden hex's border; the smooth edge now passes a little
 * inside the corners of hidden land, which lies there plain and level, so a thing may stand nearer one.)
 */
function expectClear(positions: readonly { x: number; z: number }[], view: ReturnType<typeof playerView>): void {
  const fields = fieldsFor(map, view);
  const shown = (h: number): boolean => shownHex(map, view, h);
  for (const p of positions) {
    const hex = hexAtPoint(map, p.x, p.z);
    expect(shownHex(map, view, hex)).toBe(true);
    expect(mistCover(mistValue(fields, p.x, p.z) - MIST_DRIFT)).toBe(0);
    expect(signedBorderDistance(map, shown, p.x, p.z)).toBeGreaterThanOrEqual(0.02);
  }
}
