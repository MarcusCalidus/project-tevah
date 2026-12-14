import { describe, expect, it } from 'vitest';
import { bodyDistance, figureNearest, MOUSE_SLOP_PX, segmentDistance, TOUCH_SLOP_PX } from '../../../src/render/rt-tap.ts';
import type { ScreenFigure } from '../../../src/render/rt-tap.ts';

/** A figure standing upright on the screen: feet at (x, y), `tall` pixels high, `half` its half breadth. */
const standing = (key: string, x: number, y: number, tall = 30, half = 5, depth = 10): ScreenFigure => ({ key, feet: { x, y }, head: { x, y: y - tall }, halfWidth: half, depth });

describe('which figure a tap lies on (step 29b, rt-tap.ts)', () => {
  it('measures to the line from the feet to the head, less the body’s breadth', () => {
    expect(segmentDistance(0, -10, { x: 0, y: 0 }, { x: 0, y: -30 })).toBe(0);
    expect(segmentDistance(4, -10, { x: 0, y: 0 }, { x: 0, y: -30 })).toBe(4);
    expect(segmentDistance(0, 5, { x: 0, y: 0 }, { x: 0, y: -30 })).toBe(5);
    expect(bodyDistance(4, -10, standing('a', 0, 0))).toBe(0);
    expect(bodyDistance(12, -10, standing('a', 0, 0))).toBe(7);
  });

  it('a tap on the body counts anywhere from the feet to the head, not only at the feet', () => {
    const f = standing('shem', 100, 100);
    for (const y of [100, 90, 80, 72]) expect(figureNearest([f], 100, y, MOUSE_SLOP_PX)).toBe('shem');
  });

  it('a mouse needs the body; a finger takes the nearest within 22 px of it, and none beyond', () => {
    const f = standing('ham', 100, 100);
    // 5 px breadth: 20 px from the line is 15 from the body.
    expect(figureNearest([f], 120, 90, MOUSE_SLOP_PX)).toBeNull();
    expect(figureNearest([f], 120, 90, TOUCH_SLOP_PX)).toBe('ham');
    expect(figureNearest([f], 100 + 5 + 22, 90, TOUCH_SLOP_PX)).toBe('ham');
    expect(figureNearest([f], 100 + 5 + 23, 90, TOUCH_SLOP_PX)).toBeNull();
  });

  it('of two that stand together the nearer to the tap wins; on a tie the nearer to the camera', () => {
    const a = standing('noah', 100, 100, 30, 5, 20);
    const b = standing('noah_wife', 112, 100, 30, 5, 10);
    expect(figureNearest([a, b], 103, 90, TOUCH_SLOP_PX)).toBe('noah');
    expect(figureNearest([a, b], 110, 90, TOUCH_SLOP_PX)).toBe('noah_wife');
    // Halfway between, both on the body: the nearer to the camera.
    expect(figureNearest([a, b], 106, 90, TOUCH_SLOP_PX)).toBe('noah_wife');
    expect(figureNearest([b, a], 106, 90, TOUCH_SLOP_PX)).toBe('noah_wife');
  });

  it('answers the Nephilim as they are, so that the adapter can choose nothing for them', () => {
    const member = standing('japheth', 100, 100);
    const giant = standing('neph:far_uplands:0', 140, 100, 36, 8);
    expect(figureNearest([member, giant], 140, 85, TOUCH_SLOP_PX)).toBe('neph:far_uplands:0');
  });
});
