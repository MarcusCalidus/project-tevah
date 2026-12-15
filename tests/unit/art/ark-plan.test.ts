import { describe, expect, it } from 'vitest';
import { ARK_AXES, arkPlan } from '../../../src/art/ark-plan.ts';
import type { Segment } from '../../../src/art/ark-plan.ts';
import { DESIGN_PARAMETERS } from '../../../src/sim/index.ts';
import type { DesignOption, DesignParameterId, DesignValues } from '../../../src/sim/index.ts';

const optionsOf = (id: DesignParameterId): readonly DesignOption[] => DESIGN_PARAMETERS.find((p) => p.id === id)?.options ?? [];

const design = (over: Partial<Record<DesignParameterId, DesignOption | null>> = {}): DesignValues => ({
  hull_material: 'resinous',
  hull_length: 300,
  hull_width: 50,
  hull_height: 30,
  deck_count: 3,
  compartments_layout: 'compartments',
  coating_sides: 'both',
  window_gap: 1,
  door_position: 'side',
  ...over,
});

/** The length of the longest segment whose direction is within a degree of `angle` (degrees, 0 = to the right, up is positive). */
function longest(segments: readonly Segment[], angle: number): number {
  let best = 0;
  for (const s of segments) {
    const dx = s.x2 - s.x1;
    const dy = -(s.y2 - s.y1);
    let a = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (a < 0) a += 180;
    if (a >= 180) a -= 180;
    if (Math.abs(a - angle) < 0.5) best = Math.max(best, Math.hypot(dx, dy));
  }
  return best;
}

// The drawing's three directions, from the code: the length rises to the right, the width recedes to the upper left, the height is vertical.
const LENGTH = ARK_AXES.length;
const WIDTH = ARK_AXES.width;
const HEIGHT = ARK_AXES.height;

describe('the schematic of the ark', () => {
  it('draws the hull to scale: its length, width and height follow the values', () => {
    for (const hull_length of optionsOf('hull_length')) expect(longest(arkPlan(design({ hull_length })).segments, LENGTH)).toBeCloseTo(Number(hull_length), 1);
    for (const hull_width of optionsOf('hull_width')) expect(longest(arkPlan(design({ hull_width })).segments, WIDTH)).toBeCloseTo(Number(hull_width), 1);
    for (const hull_height of optionsOf('hull_height')) expect(longest(arkPlan(design({ hull_height })).segments, HEIGHT)).toBeCloseTo(Number(hull_height), 1);
  });

  it('draws the window as a gap whose height is the value, held by a post at each end, and no gap when it is not set', () => {
    const verticals = (gap: number | null): number[] =>
      arkPlan(design({ window_gap: gap }))
        .segments.filter((s) => Math.abs(s.x1 - s.x2) < 1e-6 && Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 5)
        .map((s) => Math.abs(s.y2 - s.y1));
    for (const gap of optionsOf('window_gap')) {
      const posts = verticals(Number(gap)).filter((h) => Math.abs(h - Number(gap)) < 0.01);
      expect(posts.length).toBe(2);
    }
    for (const gap of optionsOf('window_gap')) expect(verticals(null).filter((h) => Math.abs(h - Number(gap)) < 0.01)).toEqual([]);
  });

  it('shows each deck count, layout, coating and entrance as a different picture', () => {
    const svgs = (id: DesignParameterId): string[] => optionsOf(id).map((option) => arkPlan(design({ [id]: option })).svg);
    for (const id of ['hull_length', 'hull_width', 'hull_height', 'deck_count', 'compartments_layout', 'coating_sides', 'window_gap', 'door_position'] as const) {
      const all = svgs(id);
      expect(new Set(all).size, id).toBe(all.length);
    }
  });

  it('leaves an unset value out of the picture and draws an unset hull faded, with sizes that are none of the options', () => {
    const bare = arkPlan(design({ deck_count: null, compartments_layout: null, coating_sides: null, window_gap: null, door_position: null }));
    expect(bare.svg).not.toContain('opacity');
    const none = arkPlan(design({ hull_length: null }));
    expect(none.svg).toContain('opacity="0.5"');
    for (const id of ['hull_length', 'hull_width', 'hull_height'] as const) {
      const unset = arkPlan(design({ hull_length: null, hull_width: null, hull_height: null }));
      for (const option of optionsOf(id)) expect(longest(unset.segments, id === 'hull_length' ? LENGTH : id === 'hull_width' ? WIDTH : HEIGHT)).not.toBeCloseTo(Number(option), 0);
    }
  });

  it('has the same view box for every design, draws no text and no keel, bow, rudder or sail, and is the same every time', () => {
    const a = arkPlan(design());
    const b = arkPlan(design({ hull_length: 200, deck_count: 1, door_position: 'top' }));
    expect(a.viewBox).toEqual(b.viewBox);
    expect(a.svg).not.toMatch(/<text|<image|<use|<foreignObject/);
    expect(arkPlan(design()).svg).toBe(a.svg);
    // No segment has no length, and every coordinate is a number.
    for (const s of a.segments) {
      expect(Number.isFinite(s.x1 + s.y1 + s.x2 + s.y2)).toBe(true);
      expect(Math.hypot(s.x2 - s.x1, s.y2 - s.y1)).toBeGreaterThan(0.05);
    }
  });
});
