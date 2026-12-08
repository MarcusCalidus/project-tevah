import { describe, expect, it } from 'vitest';
import { FREE_BOTTOM, FREE_RIGHT, PICTURE_PARTS, PICTURE_SIZE, SWITCH_ROW, backdropLayout } from '../../../src/ui/title/layout.ts';
import type { BackdropLayout, Part } from '../../../src/ui/title/layout.ts';

/*
 * How the title's picture and its plaque share a window (src/ui/title/layout.ts): the plaque stands only on the free part of the
 * picture, the ark's near end and its entrance stay in view, and the sheep and the home stay in view where the window allows. The browser
 * test (tests/e2e/title.spec.ts) measures the same on the drawn page, with the plaque's real size.
 */
const contains = (outer: Part, inner: Part): boolean =>
  inner.left >= outer.left - 1e-9 && inner.right <= outer.right + 1e-9 && inner.top >= outer.top - 1e-9 && inner.bottom <= outer.bottom + 1e-9;

/** The plaque's room as a part of the picture's frame. */
function roomInPicture(layout: BackdropLayout): Part {
  const { drawn, room, box } = layout;
  const x = (px: number): number => (px - box.left - drawn.left) / drawn.width;
  const y = (px: number): number => (px - box.top - drawn.top) / drawn.height;
  return { left: x(room.left), top: y(room.top), right: x(room.left + room.width), bottom: y(room.top + room.height) };
}

const overlaps = (a: Part, b: Part): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The sizes of the gate's browser tests that are wider than high, and the compact wide window (R53). */
const SIDE = [
  ['desktop', 1440, 900],
  ['tablet', 1180, 820],
  ['compact wide', 1366, 650],
  ['compact wide, smallest', 1100, 600],
  ['phone held sideways', 844, 390],
] as const;

describe('the title picture beside the plaque', () => {
  for (const [name, width, height] of SIDE) {
    it(`${name} (${width} by ${height}): the plaque on the free part, the near end and the entrance in view`, () => {
      const layout = backdropLayout(width, height);
      expect(layout.mode).toBe('side');
      // The picture covers the window, never stretched.
      expect(layout.drawn.width / layout.drawn.height).toBeCloseTo(PICTURE_SIZE.width / PICTURE_SIZE.height, 3);
      expect(layout.drawn.left).toBeLessThanOrEqual(0);
      expect(layout.drawn.top).toBeLessThanOrEqual(0);
      expect(layout.drawn.left + layout.drawn.width).toBeGreaterThanOrEqual(width - 0.5);
      expect(layout.drawn.top + layout.drawn.height).toBeGreaterThanOrEqual(height - 0.5);
      // The plaque's room lies on the free part and on the window.
      const room = roomInPicture(layout);
      expect(room.right).toBeLessThanOrEqual(FREE_RIGHT + 1e-6);
      expect(room.bottom).toBeLessThanOrEqual(FREE_BOTTOM + 1e-6);
      for (const part of Object.values(PICTURE_PARTS)) expect(overlaps(room, part)).toBe(false);
      expect(layout.room.left + layout.room.width).toBeLessThanOrEqual(width);
      expect(layout.room.top + layout.room.height).toBeLessThanOrEqual(height);
      expect(layout.room.width).toBeGreaterThanOrEqual(216);
      // The ark's near end (its corner at 0.72) and its entrance are always in view.
      expect(contains(layout.view, PICTURE_PARTS.entrance)).toBe(true);
      expect(layout.view.right).toBeGreaterThanOrEqual(0.73);
      expect(layout.view.top).toBeLessThanOrEqual(PICTURE_PARTS.ark.top);
    });
  }

  it('desktop and tablet keep the sheep in view; the desktop keeps the women at the home too', () => {
    for (const [width, height] of [
      [1440, 900],
      [1180, 820],
    ] as const) {
      const { view } = backdropLayout(width, height);
      expect(contains(view, PICTURE_PARTS.sheep)).toBe(true);
    }
    expect(backdropLayout(1440, 900).view.right).toBeGreaterThanOrEqual(0.912);
  });

  it('the phone held sideways keeps the sheep partly in view', () => {
    const { view } = backdropLayout(844, 390);
    expect(view.bottom).toBeGreaterThan(PICTURE_PARTS.sheep.top);
  });
});

describe('the title picture as a band over the plaque', () => {
  for (const [name, width, height] of [
    ['tablet held upright', 820, 1180],
    ['narrow window', 500, 800],
    ['iPad Slide Over', 320, 1180],
  ] as const) {
    it(`${name} (${width} by ${height}): a band at the top, the switches and the plaque under it, the entrance in view`, () => {
      const layout = backdropLayout(width, height);
      expect(layout.mode).toBe('band');
      expect(layout.box.width).toBe(width);
      expect(layout.box.height).toBeLessThanOrEqual(height / 2);
      // The switches have a row of their own under the band, and the plaque stands under it.
      expect(layout.room.top).toBe(layout.box.height + SWITCH_ROW);
      expect(layout.room.top + layout.room.height).toBeLessThanOrEqual(height);
      expect(layout.room.left).toBeGreaterThanOrEqual(0);
      expect(layout.room.left + layout.room.width).toBeLessThanOrEqual(width);
      expect(contains(layout.view, PICTURE_PARTS.entrance)).toBe(true);
    });
  }

  it('the band is wide enough for the near end where the window allows', () => {
    expect(backdropLayout(820, 1180).view.right).toBeGreaterThanOrEqual(0.73);
  });
});
