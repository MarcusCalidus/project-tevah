import { describe, expect, it } from 'vitest';
import { FREE_BOTTOM, FREE_RIGHT, HARD_PARTS, PICTURE_PARTS, PICTURE_PEOPLE, PICTURE_SIZE, SWITCH_ROW, backdropLayout } from '../../../src/ui/title/layout.ts';
import type { BackdropLayout, Part } from '../../../src/ui/title/layout.ts';

/*
 * How the title's picture and its plaque share a window (src/ui/title/layout.ts): the plaque stands only on the free part of the
 * picture, the ark's near end and its entrance stay in view, and the sheep and the home stay in view where the window allows. The browser
 * test (tests/e2e/rt-title.spec.ts) measures the same on the drawn page, with the plaque's real size.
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

describe('the plaque never covers a person, the entrance or the home (F7)', () => {
  // Every window of the browser tests' projects, and a phone smaller than the gate's (667 by 375, the smallest held sideways).
  const WINDOWS = [
    [1440, 900],
    [1180, 820],
    [844, 390],
    [820, 1180],
    [500, 800],
    [320, 1180],
    [1366, 650],
    [1100, 600],
    [667, 375],
  ] as const;
  for (const [width, height] of WINDOWS) {
    it(`at ${width} by ${height}`, () => {
      const layout = backdropLayout(width, height);
      const room = roomInPicture(layout);
      for (const part of HARD_PARTS) expect(overlaps(room, part), JSON.stringify(part)).toBe(false);
    });
  }

  it('has every one of the eight in the picture on record, and the hard parts are the people, the entrance and the home', () => {
    expect(PICTURE_PEOPLE).toHaveLength(8);
    expect(HARD_PARTS).toEqual([...PICTURE_PEOPLE, PICTURE_PARTS.entrance, PICTURE_PARTS.home]);
    for (const person of PICTURE_PEOPLE) expect(person.right > person.left && person.bottom > person.top).toBe(true);
  });

  it('at 667 by 375 the whole picture is in view, and the plaque may reach grass, timber and part of the sheep only', () => {
    const layout = backdropLayout(667, 375);
    expect(layout.view.left).toBe(0);
    expect(layout.view.right).toBeCloseTo(1, 3);
    const room = roomInPicture(layout);
    expect(overlaps(room, PICTURE_PARTS.sheep)).toBe(true);
    expect(room.right).toBeLessThan(Math.min(...PICTURE_PEOPLE.map((p) => p.left)));
  });
});

describe('the layout at each of its limits, from both sides (F7)', () => {
  it('stands beside the picture from a window 1.2 times as wide as high, and under it below that', () => {
    expect(backdropLayout(1200, 1000).mode).toBe('side');
    expect(backdropLayout(1200, 1001).mode).toBe('band');
  });

  it('gives the plaque at least 216 px where the free part is narrower, and the free part where it is wider', () => {
    // The free part would give 177 px at 667 by 375; at 844 by 390 it gives 226 px.
    expect(backdropLayout(667, 375).room.width).toBe(216);
    expect(backdropLayout(568, 320).room.width).toBe(216);
    expect(backdropLayout(844, 390).room.width).toBe(226);
  });

  it('cuts the picture at the left for a plaque of 288 px from a height of 600, and of 224 px below it', () => {
    expect(backdropLayout(1200, 1000).room.width).toBe(288);
    expect(backdropLayout(1180, 820).room.width).toBe(288);
    expect(backdropLayout(800, 600).room.width).toBe(282);
    expect(backdropLayout(800, 600).view.left).toBe(0);
    expect(backdropLayout(800, 599).room.width).toBe(224);
    expect(backdropLayout(800, 599).view.left).toBeGreaterThan(0.05);
  });

  it('keeps the ark\'s near end at 0.73 in view where the plaque would otherwise push it out', () => {
    expect(backdropLayout(840, 700).view.right).toBeCloseTo(0.73, 6);
    expect(backdropLayout(860, 700).view.right).toBeCloseTo(0.73, 6);
    // Where the plaque's width cuts less, more than the near end is in view.
    expect(backdropLayout(1180, 820).view.right).toBeCloseTo(0.8762, 3);
  });

  it('keeps the sheep in view down to 0.91 where the window is low and wide, and all of the picture where it is not', () => {
    expect(backdropLayout(1440, 700).view.bottom).toBeCloseTo(0.91, 6);
    expect(backdropLayout(1440, 700).view.top).toBeGreaterThan(0);
    expect(backdropLayout(1440, 900).view.bottom).toBeCloseTo(1, 6);
  });

  it('makes the band a third of the window or a little more, between 160 px and half the window, and no taller than 0.9 of its width', () => {
    expect(backdropLayout(500, 800).box.height).toBe(280); // 0.35 of the height
    expect(backdropLayout(820, 1180).box.height).toBe(540); // the height less 640
    expect(backdropLayout(900, 1000).box.height).toBe(360); // the height less 640
    expect(backdropLayout(400, 400).box.height).toBe(160); // the floor
    expect(backdropLayout(320, 1180).box.height).toBe(288); // 0.9 of the width
    expect(backdropLayout(1150, 1900).box.height).toBe(950); // half the height
  });
});
