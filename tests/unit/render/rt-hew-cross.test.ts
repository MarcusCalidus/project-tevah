import { describe, expect, it } from 'vitest';
import { glbNodes } from '../art/ark-glb.ts';
import { siteWork } from '../../../src/art/ark.ts';
import { FIXTURES, getMap, playerView } from '../../../src/sim/index.ts';
import { hewSpot } from '../../../src/render/rt-spots.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/**
 * Step 25b, round 4, and step 26f: the hewing as the built files have it and where the hewers stand.
 * The log lies low on the ground, hewn on its top and sides along its length (0.38 m wide and 0.46 m
 * high, models_ark_gear.py `hewing`), so its hewn top is where the hewing clip's adze comes down; the
 * chips lie scattered flat on the ground, above the map's ground as it is drawn and no higher; and the
 * hewers of the turn-based layout stand on their real-time spots (rt-spots.ts `hewSpot`).
 */

const map = getMap();
/** The log as models_ark_gear.py `hewing` builds it since step 26f: its axis height and half the hewn square, metres. */
const LOG = { z: 0.27, half: 0.19 };
/**
 * The highest a chip may lie in the hewing's and the chips' files (metres): flat on the ground, no heap.
 * The map sets every piece of gear 0.04 m into the ground (render/ark.ts `buildGear`), so a chip lies
 * between 0.046 and 0.058 m in the file, a few centimetres above the ground as drawn (round 2 of step 26f:
 * at 0.006 to 0.018 m, as round 1 had them under a limit of 0.05, they lay under the ground and did not
 * show). The heap of step 26e reached 0.21 m (ark_hewing) and 0.30 m (ark_chips).
 */
const CHIPS_FLAT = 0.08;

describe('the chips at the hewing and on the building ground lie flat (models_ark_gear.py `hewing`, `chips`)', () => {
  for (const file of ['ark_hewing', 'ark_chips']) {
    it(`${file}: the chips lie on the ground, neither under the map's ground nor higher than ${CHIPS_FLAT} m`, () => {
      let chips = 0;
      let top = -Infinity;
      let shown = 0;
      for (const t of glbNodes(file).values()) {
        for (let i = 0; i < t.material.length; i++) {
          if (t.material[i] !== 'wood_adzed') continue;
          // A chip is a small face (at most 0.22 m across); the hewn half of the log is of the same wood.
          const xs = [0, 1, 2].map((k) => t.pos[i * 9 + k * 3] as number);
          const zs = [0, 1, 2].map((k) => t.pos[i * 9 + k * 3 + 2] as number);
          if (Math.max(...xs) - Math.min(...xs) > 0.3 || Math.max(...zs) - Math.min(...zs) > 0.3) continue;
          chips++;
          for (let k = 0; k < 3; k++) top = Math.max(top, t.pos[i * 9 + k * 3 + 1] as number);
          if (Math.min(...[0, 1, 2].map((k) => t.pos[i * 9 + k * 3 + 1] as number)) > 0.035) shown++;
        }
      }
      expect(chips).toBeGreaterThan(50);
      expect(top).toBeLessThanOrEqual(CHIPS_FLAT);
      // Above the ground as the map draws it (the gear set 0.04 m into it), so they show: all but the
      // eighth part trodden in (which keeps the file's ground at 0, so the build sets nothing down).
      expect(shown / chips).toBeGreaterThan(0.8);
    });
  }

  it('ark_hewing: the hewn top lies where the hewing clip’s adze comes down (0.46 m), nothing higher', () => {
    let hewnTop = -Infinity;
    let top = -Infinity;
    for (const t of glbNodes('ark_hewing').values()) {
      for (let i = 0; i < t.material.length; i++) {
        for (let k = 0; k < 3; k++) {
          const y = t.pos[i * 9 + k * 3 + 1] as number;
          top = Math.max(top, y);
          // The hewn log (of the ark's adzed timber), away from its middle.
          if (t.material[i] === 'wood_adzed' && (t.pos[i * 9 + k * 3] as number) > 0.5) hewnTop = Math.max(hewnTop, y);
        }
      }
    }
    expect(hewnTop).toBeCloseTo(LOG.z + LOG.half, 2);
    expect(hewnTop).toBeCloseTo(0.46, 2);
    expect(top).toBeLessThanOrEqual(LOG.z + LOG.half + 0.03);
  });
});

describe('the turn-based hewers stand where the real-time ones do (art/ark.ts HEW_STAND, HEW_SIDE; rt-spots.ts `hewSpot`)', () => {
  it('every hewer’s spot of the layout, over the fixtures, is its own real-time place: the adze comes down on the log', () => {
    let spots = 0;
    for (const f of FIXTURES) {
      const site = siteWork(map, playerView(fixtureState(f)));
      for (const p of site.spots.filter((q) => q.doing === 'hew')) {
        const rt = hewSpot(site, p.x, p.y);
        if (!rt) continue;
        spots++;
        expect(Math.hypot(rt.x - p.x, rt.y - p.y), `${f}: hewer at ${p.x.toFixed(4)},${p.y.toFixed(4)}`).toBeLessThan(1e-9);
        expect(Math.abs(Math.atan2(Math.sin(rt.rotation - p.rotation), Math.cos(rt.rotation - p.rotation)))).toBeLessThan(1e-9);
      }
    }
    expect(spots).toBeGreaterThan(0);
  });
});
