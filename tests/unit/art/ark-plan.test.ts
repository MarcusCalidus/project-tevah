import { describe, expect, it } from 'vitest';
import { ARK_AXES, ARK_MIN_FROM_RIGHT_ANGLE, arkPlan } from '../../../src/art/ark-plan.ts';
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

const EPS = 1e-6;
/** How far from a right angle two lines may be before a meeting counts as upright, in degrees: the code's own margin. */
const RIGHT_MARGIN = ARK_MIN_FROM_RIGHT_ANGLE;

/** Pairs of segments that cross, or whose end touches the inside of the other, at (nearly) a right angle. */
function rightAngleMeetings(segments: readonly Segment[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const a = segments[i] as Segment;
    const ax = a.x2 - a.x1;
    const ay = a.y2 - a.y1;
    for (let j = i + 1; j < segments.length; j++) {
      const b = segments[j] as Segment;
      const bx = b.x2 - b.x1;
      const by = b.y2 - b.y1;
      const denom = ax * by - ay * bx;
      if (Math.abs(denom) < EPS) continue; // parallel: a line along another is no cross
      const t = ((b.x1 - a.x1) * by - (b.y1 - a.y1) * bx) / denom;
      const u = ((b.x1 - a.x1) * ay - (b.y1 - a.y1) * ax) / denom;
      if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) continue;
      const atEnd = (v: number): boolean => v < EPS || v > 1 - EPS;
      if (atEnd(t) && atEnd(u)) continue; // two lines that meet end to end: a corner, not a cross or a T
      const cos = Math.abs(ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by));
      const angle = (Math.acos(Math.min(1, cos)) * 180) / Math.PI;
      if (Math.abs(90 - angle) < RIGHT_MARGIN) found.push(`${i}/${j}: ${angle.toFixed(1)} degrees at t=${t.toFixed(2)} u=${u.toFixed(2)}`);
    }
  }
  return found;
}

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
  it('never lets two lines cross or meet end to side at a right angle, for every deck count, layout, coating, window and entrance', () => {
    let plans = 0;
    for (const deck_count of optionsOf('deck_count'))
      for (const compartments_layout of optionsOf('compartments_layout'))
        for (const coating_sides of optionsOf('coating_sides'))
          for (const window_gap of optionsOf('window_gap'))
            for (const door_position of optionsOf('door_position')) {
              const plan = arkPlan(design({ deck_count, compartments_layout, coating_sides, window_gap, door_position }));
              expect(rightAngleMeetings(plan.segments), `${deck_count} ${compartments_layout} ${coating_sides} ${window_gap} ${door_position}`).toEqual([]);
              plans++;
            }
    expect(plans).toBe(4 * 2 * 3 * 3 * 3);
  });

  it('holds for every size of hull, with the most partitions and decks, and with values not set', () => {
    for (const hull_length of optionsOf('hull_length'))
      for (const hull_width of optionsOf('hull_width'))
        for (const hull_height of optionsOf('hull_height')) {
          const plan = arkPlan(design({ hull_length, hull_width, hull_height, deck_count: 4, window_gap: 3, door_position: 'top' }));
          expect(rightAngleMeetings(plan.segments), `${hull_length}x${hull_width}x${hull_height}`).toEqual([]);
        }
    const ids = DESIGN_PARAMETERS.map((p) => p.id);
    for (const id of ids) expect(rightAngleMeetings(arkPlan(design({ [id]: null })).segments), `${id} not set`).toEqual([]);
    const nothing = Object.fromEntries(ids.map((id) => [id, null])) as DesignValues;
    expect(rightAngleMeetings(arkPlan(nothing).segments)).toEqual([]);
  });

  it('draws its three directions well away from a right angle, so that a meeting is always slanted', () => {
    const between = (a: number, b: number): number => {
      const d = Math.abs(a - b) % 180;
      return d > 90 ? 180 - d : d;
    };
    for (const [a, b] of [
      [LENGTH, WIDTH],
      [LENGTH, HEIGHT],
      [WIDTH, HEIGHT],
    ] as const) {
      expect(Math.abs(90 - between(a, b))).toBeGreaterThanOrEqual(RIGHT_MARGIN);
    }
  });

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

  it('outlines nothing that could be a tool, an arm or a plus: the person and the tree are filled shapes only', () => {
    const svg = arkPlan(design()).svg;
    // Round shapes (the crown of the tree) are at least a few cubits across: never a speck that is drawn as a plus.
    for (const match of svg.matchAll(/<ellipse[^>]*rx="([\d.]+)" ry="([\d.]+)"/g)) {
      expect(Number(match[1])).toBeGreaterThanOrEqual(5);
      expect(Number(match[2])).toBeGreaterThanOrEqual(5);
    }
    expect(svg).not.toMatch(/<circle/);
  });
});
