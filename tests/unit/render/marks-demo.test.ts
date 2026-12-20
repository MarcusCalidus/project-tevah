import { describe, expect, it } from 'vitest';
import { hexAtPoint, sceneOfMm, unitsOfMm } from '../../../src/render/coords.ts';
import { familyOf } from '../../../src/render/figures.ts';
import { demoMarks, MARKS_DEMOS } from '../../../src/render/marks-demo.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();
const view = playerView(fixtureState('early'));

describe('the marks hook’s places (fixture early)', () => {
  it('sets each zone in an explored wood, 50 m round, with the aim at its point', () => {
    for (const which of MARKS_DEMOS) {
      const d = demoMarks(map, which, []);
      const c = sceneOfMm(d.zone.centre);
      const hex = hexAtPoint(map, c.x, c.z);
      expect(map.hexes[hex]?.terrain, which).toBe('forest');
      expect(view.explored[hex], which).toBeGreaterThan(0);
      expect(unitsOfMm(d.zone.reachMm)).toBe(2.5);
      expect(d.aim).toEqual(d.zone.centre);
    }
  });

  it('puts the member’s diamond at the feet of a figure of the family that does not walk and stands in the open, the nearest to the zone', () => {
    const family = familyOf(map, view, 'auto', null);
    const d = demoMarks(map, 'demo', family);
    const at = sceneOfMm(d.member);
    const figure = family.find((f) => Math.hypot(f.x - at.x, f.y - at.z) < 1e-4);
    expect(figure).toBeDefined();
    expect(figure?.route).toBeNull();
    expect(map.hexes[hexAtPoint(map, at.x, at.z)]?.terrain).not.toBe('forest');
    // Without a figure: home's middle.
    expect(demoMarks(map, 'demo', []).member).toEqual(demoMarks(map, 'water', []).member);
  });
});
