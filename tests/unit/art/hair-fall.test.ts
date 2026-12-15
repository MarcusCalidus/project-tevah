import { describe, expect, it } from 'vitest';
import { everyMove, LONG_HAIR, measureHair, skinJoints } from './hair-fall.ts';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Long hair down the back lies on the back in every movement (step 26j, decision 218), in full and in
 * low detail. Before its joints the hair of Ham's wife and of a woman of the settlements stood off the
 * back in the stoop by 41 and 45 mm at its end (24 mm further than at rest), and Japheth's wife's by
 * 34 mm in the felling; in low detail, which phones show, all three stood off by 89 to 93 mm in the
 * stoop. Each limit is set from the file with the joints, a little above what it measures (millimetres
 * there, in the comments).
 */
const FRAMES = 16;
/** The movements in which the trunk bends forward most. */
const BENT = ['stoop', 'hew'];
interface Limits {
  /** The free end's distance from the trunk, in every movement, metres. */
  readonly endOff: number;
  /** How much further from the trunk than at rest the free end may come in `BENT`, metres. */
  readonly bentEndLift: number;
  /** How much further from the trunk than at rest any of the hair down the back may come, in every movement (a ridge over the shoulders), metres. */
  readonly lift: number;
}
const LIMITS: Record<string, Limits> = {
  figure_japheth_wife: { endOff: 0.032, bentEndLift: 0.013, lift: 0.028 }, // 29.2 felling, 10.5, 26.0 stoop
  figure_japheth_wife_lod1: { endOff: 0.04, bentEndLift: 0.019, lift: 0.02 }, // 37.8 stoop, 16.4, 17.2 felling
  figure_ham_wife: { endOff: 0.032, bentEndLift: 0.004, lift: 0.022 }, // 30.1 felling, 2.1, 19.1 stoop
  figure_ham_wife_lod1: { endOff: 0.02, bentEndLift: 0.012, lift: 0.027 }, // 17.7 stoop, 9.4, 24.9 stoop
  villager_woman_b: { endOff: 0.027, bentEndLift: 0.002, lift: 0.012 }, // 24.4 felling, 0.0, 9.8 eating
  villager_woman_b_lod1: { endOff: 0.022, bentEndLift: 0.013, lift: 0.03 }, // 19.7 hew, 10.7, 27.7 stoop
};
/** How deep the hair down the back may go into an arm, metres. */
const IN_ARM = 0.002;
/** How many vertices of the hair down the back cloth may come through in a movement (a fold at its edge, for a moment). */
const COVERED = 3;

describe('long hair down the back (decision 218)', () => {
  for (const figure of LONG_HAIR.flatMap((f) => [f, `${f}_lod1`])) {
    it(`${figure}: lies on the back in every movement, and nothing comes through it`, () => {
      const limit = LIMITS[figure] as Limits;
      for (const move of everyMove()) {
        const m = measureHair(figure, move, FRAMES);
        expect.soft(m.endOff, `${move}: the end's distance from the back`).toBeLessThanOrEqual(limit.endOff);
        if (BENT.includes(move)) expect.soft(m.endLift, `${move}: the end's lift from the back`).toBeLessThanOrEqual(limit.bentEndLift);
        expect.soft(m.lift, `${move}: the hair's lift from the back`).toBeLessThanOrEqual(limit.lift);
        expect.soft(m.inArm, `${move}: depth in an arm`).toBeLessThanOrEqual(IN_ARM);
        expect.soft(m.covered, `${move}: vertices cloth comes through`).toBeLessThanOrEqual(COVERED);
      }
    });
  }

  it('only the figures with long hair down the back carry its joints', () => {
    const dir = join(process.cwd(), 'assets', 'models');
    const figures = readdirSync(dir)
      .filter((f) => /^(figure|villager)_.*\.glb$/.test(f) && !/_(moves|props)\.glb$/.test(f))
      .map((f) => f.replace(/\.glb$/, ''));
    for (const figure of figures) {
      const has = ['hair', 'hair_low'].filter((j) => skinJoints(figure).includes(j));
      const long = LONG_HAIR.some((l) => figure === l || figure === `${l}_lod1`);
      expect(has, figure).toEqual(long ? ['hair', 'hair_low'] : []);
    }
  });
});
