import { describe, expect, it } from 'vitest';
import { freeAmong, showPointIn } from '../../../src/ui/frame-point.ts';
import type { PointMap } from '../../../src/ui/frame-point.ts';

/** A flat map of square hexes, `apart` px apart on the screen (100 unless said), whose camera stands on a hex and shows it at `middle`. */
function fake(columns: number, apart = 100, middle = { x: 400, y: 300 }): PointMap & { camera: number; eased: number[] } {
  const centre = (hex: number) => ({ x: (hex % columns) * apart, y: Math.floor(hex / columns) * apart });
  const view = {
    camera: 0,
    eased: [] as number[],
    moveTo(hex: number, options?: { instant?: boolean }) {
      view.camera = hex;
      if (!options?.instant) view.eased.push(hex);
    },
    screenOf(hex: number) {
      const c = centre(hex);
      const k = centre(view.camera);
      return { x: middle.x + c.x - k.x, y: middle.y + c.y - k.y, visible: true };
    },
    screenOfPoint(p: { x: number; y: number }) {
      const k = centre(view.camera);
      return { x: middle.x + p.x - k.x, y: middle.y + p.y - k.y, visible: true };
    },
  };
  return view;
}

describe('the part of the map that nothing covers', () => {
  const size = { width: 1000, height: 600 };
  it('is cut by what lies at the top, the bottom, the left and the right edge, each by its middle', () => {
    const covers = [
      { left: 0, top: 0, right: 1000, bottom: 60 },
      { left: 0, top: 60, right: 300, bottom: 600 },
      { left: 760, top: 60, right: 1000, bottom: 300 },
      { left: 0, top: 540, right: 1000, bottom: 600 },
    ];
    expect(freeAmong(size, covers, 0)).toEqual({ x0: 300, y0: 60, x1: 760, y1: 540 });
  });
  it('sweeps in the card that stands beside the family\'s column, as on a phone held sideways', () => {
    const phone = { width: 844, height: 390 };
    const covers = [
      { left: 0, top: 54, right: 230, bottom: 320 },
      { left: 238, top: 60, right: 706, bottom: 300 },
      { left: 150, top: 320, right: 700, bottom: 390 },
    ];
    expect(freeAmong(phone, covers, 54)).toEqual({ x0: 706, y0: 54, x1: 844, y1: 320 });
  });
  it('cuts the bottom by a time bar that stands under the card and is not as wide as the map', () => {
    const tablet = { width: 1180, height: 820 };
    const covers = [
      { left: 0, top: 0, right: 1180, bottom: 76 },
      { left: 12, top: 76, right: 312, bottom: 780 },
      { left: 324, top: 76, right: 704, bottom: 808 },
      { left: 868, top: 76, right: 1168, bottom: 366 },
      { left: 707, top: 702, right: 1168, bottom: 808 },
    ];
    expect(freeAmong(tablet, covers, 0)).toEqual({ x0: 704, y0: 76, x1: 868, y1: 702 });
  });
  // The boxes of the narrow desktop window (500 x 800, German, Ham's card open), as the browser test measured them (step 38). The strip, the
  // family's row, the card, the time bar: the card is as wide as the window, so every cover is a band.
  const narrow = { width: 500, height: 800 };
  const strip = { left: 0, top: 0, right: 500, bottom: 136.09 };
  const family = { left: 12, top: 508.05, right: 488, bottom: 673.81 };
  const timeBar = { left: 12, top: 681.81, right: 488, bottom: 788 };
  it('is the band between the card and the family\'s row in the narrow window, where the card ended right above the compass', () => {
    // Before step 38 the card filled the column down to the compass: the band was 64 px high, lower than a row of hexes at the opening zoom.
    const card = { left: 12, top: 144.09, right: 488, bottom: 444.05 };
    expect(freeAmong(narrow, [strip, family, card, timeBar], 0)).toEqual({ x0: 0, y0: 444.05, x1: 500, y1: 508.05 });
  });
  it('is the band between the card and the family\'s row in the narrow window, now that the card ends above the middle', () => {
    const card = { left: 12, top: 144.09, right: 488, bottom: 379.09 };
    expect(freeAmong(narrow, [strip, family, card, timeBar], 0)).toEqual({ x0: 0, y0: 379.09, x1: 500, y1: 508.05 });
  });
  it('is the band between the card and the family\'s row in a narrow slide-over window on a tablet', () => {
    const covers = [
      { left: 0, top: 0, right: 320, bottom: 136.09 },
      { left: 12, top: 770.05, right: 308, bottom: 935.81 },
      { left: 12, top: 144.09, right: 308, bottom: 569.09 },
      { left: 12, top: 943.81, right: 308, bottom: 1168 },
    ];
    expect(freeAmong({ width: 320, height: 1180 }, covers, 0)).toEqual({ x0: 0, y0: 569.09, x1: 320, y1: 770.05 });
  });
  it('is the whole map below the top where the covers leave no room', () => {
    expect(freeAmong(size, [{ left: 0, top: 0, right: 990, bottom: 600 }], 40)).toEqual({ x0: 0, y0: 40, x1: 1000, y1: 600 });
  });
});

describe('showing a point on the map', () => {
  it('puts the point at the middle of the free part, to within what a hex allows, and eases only the last move', () => {
    const map = fake(10);
    const free = { x0: 300, y0: 60, x1: 760, y1: 540 };
    const point = { x: 640, y: 420 };
    const end = showPointIn(map, 100, (p) => Math.round(p.y / 100) * 10 + Math.round(p.x / 100), point, free);
    const shown = map.screenOfPoint(point)!;
    expect(end).toEqual({ x: shown.x, y: shown.y });
    expect(shown.x).toBeGreaterThanOrEqual(free.x0);
    expect(shown.x).toBeLessThanOrEqual(free.x1);
    expect(shown.y).toBeGreaterThanOrEqual(free.y0);
    expect(shown.y).toBeLessThanOrEqual(free.y1);
    expect(Math.hypot(shown.x - 530, shown.y - 300)).toBeLessThanOrEqual(71);
    expect(map.eased).toHaveLength(1);
  });
  it('puts the point inside the narrow window\'s band when the band is higher than a row of hexes, wherever the point lies', () => {
    // The opening zoom of the narrow window puts the rows of hexes about 68 px apart; the band the card leaves is about 129 px high.
    const free = { x0: 0, y0: 379.09, x1: 500, y1: 508.05 };
    for (let i = 0; i < 40; i++) {
      const map = fake(20, 68, { x: 250, y: 400 });
      const point = { x: 300 + ((i * 37) % 68), y: 500 + ((i * 53) % 68) };
      showPointIn(map, 400, (p) => Math.round(p.y / 68) * 20 + Math.round(p.x / 68), point, free);
      const shown = map.screenOfPoint(point)!;
      expect(shown.y, `point ${i}`).toBeGreaterThanOrEqual(free.y0);
      expect(shown.y, `point ${i}`).toBeLessThanOrEqual(free.y1);
      expect(shown.x, `point ${i}`).toBeGreaterThanOrEqual(free.x0);
      expect(shown.x, `point ${i}`).toBeLessThanOrEqual(free.x1);
    }
  });
  it('puts the camera back where it stood before its one eased move, so that the move is seen from there', () => {
    const map = fake(10);
    const calls: string[] = [];
    const moveTo = map.moveTo.bind(map);
    const held: PointMap = {
      moveTo: (hex, options) => {
        calls.push(options?.instant ? 'instant' : 'eased');
        moveTo(hex, options);
      },
      screenOf: (hex) => map.screenOf(hex),
      screenOfPoint: (p) => map.screenOfPoint(p),
      holdCamera: () => {
        calls.push('held');
        return () => calls.push('back');
      },
    };
    showPointIn(held, 100, (p) => Math.round(p.y / 100) * 10 + Math.round(p.x / 100), { x: 640, y: 420 }, { x0: 300, y0: 60, x1: 760, y1: 540 });
    expect(calls[0]).toBe('held');
    expect(calls.slice(-2)).toEqual(['back', 'eased']);
    expect(calls.filter((c) => c === 'eased')).toHaveLength(1);
    expect(calls.filter((c) => c === 'back')).toHaveLength(1);
  });
  it('leaves the camera where it stood where the map cannot say where the point is', () => {
    let back = 0;
    const map: PointMap = { moveTo: () => undefined, screenOf: () => null, screenOfPoint: () => null, holdCamera: () => () => void back++ };
    expect(showPointIn(map, 10, () => 0, { x: 0, y: 0 }, { x0: 0, y0: 0, x1: 100, y1: 100 })).toBeNull();
    expect(back).toBe(1);
  });
  it('says nothing and moves nothing eased where the map cannot say where the point is', () => {
    const map = { moveTo: () => undefined, screenOf: () => null, screenOfPoint: () => null } as PointMap;
    expect(showPointIn(map, 10, () => 0, { x: 0, y: 0 }, { x0: 0, y0: 0, x1: 100, y1: 100 })).toBeNull();
  });
});
