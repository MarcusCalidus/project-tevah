import { describe, expect, it } from 'vitest';
import { MIST, PALETTE } from '../../../src/art/palette.ts';
import type { Rgb } from '../../../src/art/palette.ts';

const rgb = (c: Rgb): [number, number, number] => [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
const luma = (c: Rgb): number => {
  const [r, g, b] = rgb(c);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const chroma = (c: Rgb): number => Math.max(...rgb(c)) - Math.min(...rgb(c));

describe('the mist over unexplored land reads as cloud, not as land or water', () => {
  it('is lighter than every ground and greyer than the light ones, so it is no field of sand or clay', () => {
    for (const name of ['meadow', 'hill', 'earth', 'stone', 'clay', 'sand', 'forestFloor', 'soil', 'crop', 'grain'] as const) {
      expect(luma(MIST)).toBeGreaterThan(luma(PALETTE[name].base));
    }
    for (const name of ['clay', 'sand', 'grain'] as const) expect(chroma(MIST)).toBeLessThan(chroma(PALETTE[name].base) / 2);
  });

  it('is warm (more red than blue), never the cold grey-blue of water or sky', () => {
    const [r, , b] = rgb(MIST);
    expect(r).toBeGreaterThan(b);
    for (const name of ['water', 'shallows', 'sky'] as const) {
      const [wr, , wb] = rgb(PALETTE[name].base);
      expect(wb).toBeGreaterThan(wr);
    }
  });

  it('leaves the two region states apart in lightness: threatened light, unsafe dark', () => {
    expect(luma(PALETTE.threat.base) - luma(PALETTE.unsafe.base)).toBeGreaterThan(80);
    expect(luma(PALETTE.threat.shade) - luma(PALETTE.unsafe.deep)).toBeGreaterThan(80);
  });
});
