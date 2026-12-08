/**
 * The plots' area passes measure again only the pieces whose land changed (art/plots.ts buildModel,
 * AREA_DEPENDS): after any order of shown hexes, every piece equals that of a map whose plots were
 * worked out from nothing for the same hexes.
 */
import { describe, expect, it } from 'vitest';
import { pieceOutline, showPlots } from '../../../src/art/plots.ts';
import { getMap } from '../../../src/sim/index.ts';
import { generateMap } from '../../../src/sim/mapgen.ts';
import type { GameMap } from '../../../src/sim/index.ts';

/** A small seeded generator (the test's own: the order of hexes it shows and hides). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('the plots worked out again after a change', () => {
  for (const [name, make] of [
    ['the default map', (): GameMap => getMap()],
    ['seed 23', (): GameMap => generateMap(23)],
  ] as const) {
    it(`equal the plots worked out from nothing, on ${name}`, () => {
      const base = make();
      const map = JSON.parse(JSON.stringify(base)) as GameMap;
      const r = rng(7);
      const shown = new Uint8Array(map.hexes.length).fill(1);
      // Start from about half the map shown, then show or hide one hex at a time, and some at once.
      for (let i = 0; i < shown.length; i++) shown[i] = r() < 0.6 ? 1 : 0;
      for (let step = 0; step < 14; step++) {
        const flips = step % 4 === 3 ? 6 : 1;
        for (let k = 0; k < flips; k++) {
          const near = map.fields[Math.floor(r() * map.fields.length)] as number;
          const h = Math.max(0, Math.min(shown.length - 1, near + Math.floor(r() * 7) - 3 + (r() < 0.5 ? map.cols : -map.cols) * Math.floor(r() * 2)));
          shown[h] = shown[h] ? 0 : 1;
        }
        showPlots(map, (h) => shown[h] === 1);
        const fresh = JSON.parse(JSON.stringify(base)) as GameMap;
        showPlots(fresh, (h) => shown[h] === 1);
        for (const f of map.fields) expect(pieceOutline(map, f, 24), `step ${step} field ${f}`).toEqual(pieceOutline(fresh, f, 24));
      }
    }, 120000);
  }
});
