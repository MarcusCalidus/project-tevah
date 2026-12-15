import { describe, expect, it } from 'vitest';
import { readGlb } from '../glb.ts';

/**
 * The Nephilim's sandal soles lie under their feet (step 26g, docs/progress.md R14). Their feet are thickened by their bulk and
 * stand wider than the base body's, and the soles were measured on the base body: they lay 3 to 4 cm to the inner side and
 * 4 cm behind the foot, and showed beside the feet at the nearest zoom once the camera turned. Now they are measured on the feet
 * as built (tools/blender/models_figures.py `built_feet`). Read in the rest pose of each file, full and low detail: the middle of
 * each sole (the hide below 2 cm) lies within SOLE_OFF of the middle of its foot (the skin below 6 cm), across and along.
 */

const FILES = ['nephilim_a', 'nephilim_b', 'nephilim_c'].flatMap((f) => [f, `${f}_lod1`]);
const SOLE_OFF = 0.015;

type P3 = [number, number, number];

function points(file: string, material: string, below: number, side: number): P3[] {
  return readGlb(file)
    .filter((p) => p.material === material)
    .flatMap((p) => Array.from({ length: p.position.length / 3 }, (_, i): P3 => [p.position[i * 3] as number, p.position[i * 3 + 1] as number, p.position[i * 3 + 2] as number]))
    .filter((q) => q[1] < below && q[0] * side > 0);
}

const middle = (pts: readonly P3[], k: 0 | 2): number => (Math.min(...pts.map((q) => q[k])) + Math.max(...pts.map((q) => q[k]))) / 2;

describe('the Nephilim’s soles lie under their feet (step 26g)', () => {
  for (const file of FILES) {
    it(`sets each sole of ${file} under its foot`, () => {
      for (const side of [1, -1]) {
        const foot = points(file, 'skin', 0.06, side);
        const sole = points(file, 'hide', 0.02, side);
        expect(foot.length, `${file}: a foot`).toBeGreaterThan(0);
        expect(sole.length, `${file}: a sole`).toBeGreaterThan(0);
        expect(Math.abs(middle(sole, 0) - middle(foot, 0)), `${file}, side ${side}: across`).toBeLessThan(SOLE_OFF);
        expect(Math.abs(middle(sole, 2) - middle(foot, 2)), `${file}, side ${side}: along`).toBeLessThan(SOLE_OFF);
      }
    });
  }
});
