import { describe, expect, it } from 'vitest';
import { lineHexes } from '../../../../src/sim/rt/line.ts';
import { BORDER_LINES, CHANGEABLE, LEFTS, LINE_PARTS, LINE_SEEDS, linePart, map, reachTime, unsafeBeside, WAY_PARTS, wayPart } from './late-recall.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { allExplored, fedGame, patchRt } from './helpers.ts';

/*
 * The review of step 22b, points 1 and 2: the sweeps of late recalls (late-recall.ts) are cut into parts,
 * one test file each; this file checks that the parts add up to the whole and what the sweep stands on.
 */

describe('the review of step 22b: the sweeps of late recalls', () => {
  it('take every line the engine lets a member walk across a zone that crosses a region’s border, in both directions, each in one part', () => {
    // Measured 2026-12-08: 96 lines between two pieces of one wood (no line of tar pits or fields the
    // engine walks crosses a border), 192 in both directions.
    expect(BORDER_LINES).toHaveLength(192);
    expect(new Set(BORDER_LINES.map((l) => l.role))).toEqual(new Set(['feller']));
    for (const l of BORDER_LINES) {
      expect(new Set(lineHexes(l.from, l.to).map((h) => map.hexes[h]?.region)).size).toBeGreaterThan(1);
      expect(BORDER_LINES.some((x) => x.from === l.to && x.to === l.from)).toBe(true);
    }
    expect(Array.from({ length: LINE_PARTS }, (_, p) => linePart(p)).flat().sort((a, b) => a.from - b.from || a.to - b.to)).toEqual([...BORDER_LINES].sort((a, b) => a.from - b.from || a.to - b.to));
    expect(new Set(LINE_SEEDS).size).toBe(LINE_PARTS);
  });

  it('recall with every number of ticks left that the review asked for, and every region under threat in point 2, once alone and once with a region beside it unsafe', () => {
    expect(LEFTS).toEqual([1, 3, 6, 10, 20, 30, 60, 100, 300, 1200]);
    expect(WAY_PARTS.filter((p) => !p.unsafe).flatMap((p) => p.regions)).toEqual(CHANGEABLE);
    expect(WAY_PARTS.filter((p) => p.unsafe).flatMap((p) => p.regions)).toEqual(CHANGEABLE);
    // Beside each region one can be unsafe while it comes under threat (decision 194).
    expect(CHANGEABLE.map((r) => unsafeBeside(r))).toEqual(['upper_river', 'lower_river', 'northern_hills', 'southern_hills', 'upper_river', 'upper_river', 'lower_river']);
    // Places and stretches, with and without a load, on land partly unexplored.
    for (let p = 0; p < WAY_PARTS.length; p++) {
      const cases = wayPart(p);
      expect(cases.some((c) => c.where.kind === 'place')).toBe(true);
      expect(cases.some((c) => c.where.kind === 'way' && c.load === null)).toBe(true);
      for (const cargo of ['logs', 'raw_tar', 'food']) expect(cases.some((c) => c.load?.cargo === cargo)).toBe(true);
    }
  });

  it('counts the time to land outside the threat in whole ticks: none at a place outside it, and the ticks to past the middle of a stretch at least from a place inside it', () => {
    const s = allExplored(fedGame(7));
    const threatenedOnly = (x: RtState, region: RegionId): RtState['regions'] => x.regions.map((r) => (r.id === region ? { ...r, status: 'threatened' as const, changeAt: 8 } : { ...r, status: 'safe' as const, changeAt: -1 }));
    const inside = map.hexes.find((h) => h.region === 'eastern_plain' && h.terrain === 'plain') as (typeof map.hexes)[number];
    expect(reachTime(patchRt(s, { regions: threatenedOnly(s, 'upper_river') }), { kind: 'place', hex: inside.index })).toBe(0);
    // Hurrying on open ground, 600 mm a tick: past the middle of a stretch of 20 m, 10,001 mm, in 17 ticks at best.
    expect(reachTime(patchRt(s, { regions: threatenedOnly(s, 'eastern_plain') }), { kind: 'place', hex: inside.index })).toBeGreaterThanOrEqual(17);
  });
});
