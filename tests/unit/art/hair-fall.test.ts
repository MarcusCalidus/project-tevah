import { describe, expect, it } from 'vitest';
import { everyMove, LONG_HAIR, measureHair, skinJoints } from './hair-fall.ts';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Long hair down the back lies on the back in every movement (step 26j, decision 218). Before its joint
 * the hair of Ham's wife and of a woman of the settlements stood off the back in the stoop by 41 and
 * 45 mm at its end (24 mm further than at rest), and Japheth's wife's by 34 mm in the felling. The
 * limits are set from the files with the joint, which come to 30 mm at most (the felling), and in the
 * stoop and the hew no more than 11 mm further than at rest.
 */
const FRAMES = 16;
/** The free end's distance from the trunk, in every movement, metres. */
const END_OFF = 0.032;
/** How much further from the trunk than at rest the free end may come while the trunk bends (the stoop, the hew), metres. */
const BENT = ['stoop', 'hew'];
const BENT_LIFT = 0.013;
/** How deep the hair down the back may go into an arm, metres. */
const IN_ARM = 0.002;
/** How many vertices of the hair down the back cloth may come through in a movement (a fold at its edge, for a moment). */
const COVERED = 3;

describe('long hair down the back (decision 218)', () => {
  for (const figure of LONG_HAIR) {
    it(`${figure}: lies on the back in every movement, and nothing comes through it`, () => {
      for (const move of everyMove()) {
        const m = measureHair(figure, move, FRAMES);
        expect.soft(m.endOff, `${move}: the end's distance from the back`).toBeLessThanOrEqual(END_OFF);
        if (BENT.includes(move)) expect.soft(m.endLift, `${move}: the end's lift from the back`).toBeLessThanOrEqual(BENT_LIFT);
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
