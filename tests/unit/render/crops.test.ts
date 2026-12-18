/**
 * The crop rows (render/crops.ts) keep out of the mist: no vertex lies where explored.ts `shownAt`
 * says nothing may stand, in any fixture and for any look of the fields.
 */
import { describe, expect, it } from 'vitest';
import { FIELD_LOOKS } from '../../../src/art/ground.ts';
import type { FieldLook } from '../../../src/art/ground.ts';
import { Crops, ROW_LEAST } from '../../../src/render/crops.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { shownAt } from '../../../src/render/explored.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { FIXTURES, getMap, playerView } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();
const heights = HeightGrid.forMap(map, mapRect(map), 0.1);

describe('the crop rows', () => {
  it('never reach into the mist that spills from a hidden hex, in every fixture', () => {
    const crops = new Crops(map, heights);
    let rows = 0;
    for (const fixture of FIXTURES) {
      const view = playerView(fixtureState(fixture));
      const explored = (hex: number): boolean => (view.explored[hex] ?? 0) > 0;
      for (const look of FIELD_LOOKS) {
        const looks = new Map<number, FieldLook>(map.fields.map((h) => [h, look]));
        crops.set(looks, explored, 128);
        const pos = crops.mesh.geometry.getAttribute('position');
        rows += pos.count;
        // Every vertex is asked; the ones in the mist are gathered and must be none (one expect for
        // the lot: the plots are joined since step 24 and the rows many).
        const misty: string[] = [];
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          if (!shownAt(map, view, x, z)) misty.push(`${fixture} ${look} at ${x.toFixed(3)}, ${z.toFixed(3)}`);
        }
        expect(misty).toEqual([]);
      }
    }
    expect(rows).toBeGreaterThan(0);
    crops.dispose();
  });

  it(`draws no stretch of row shorter than ${ROW_LEAST * 20} m: no stub where a row only just reaches into the soil`, () => {
    const crops = new Crops(map, heights);
    let short = 0;
    let drawn = 0;
    for (const fixture of FIXTURES) {
      const view = playerView(fixtureState(fixture));
      const explored = (hex: number): boolean => (view.explored[hex] ?? 0) > 0;
      for (const look of FIELD_LOOKS) {
        crops.set(new Map<number, FieldLook>(map.fields.map((h) => [h, look])), explored, 128);
        for (const l of crops.stretches.drawn) expect(l).toBeGreaterThanOrEqual(ROW_LEAST);
        drawn += crops.stretches.drawn.length;
        short += crops.stretches.short;
      }
    }
    // There were such stubs to leave out.
    expect(short).toBeGreaterThan(0);
    expect(drawn).toBeGreaterThan(100);
    crops.dispose();
  });
});
