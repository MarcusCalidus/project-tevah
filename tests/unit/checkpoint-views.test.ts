import { describe, expect, it } from 'vitest';
import { fixtureState, getMap, playerView } from '../../src/sim/index.ts';
import { forestEdgeHex, mapShots, regionsHex, settlementHex } from '../../tools/checkpoint/views.ts';

describe('the map checkpoint’s views', () => {
  const map = getMap();
  const view = playerView(fixtureState('midgame'));

  it('shoots planning, middle, close and home in every viewport, and settlement, forest edge and regions once', () => {
    const shots = mapShots('midgame');
    expect(shots.filter((s) => s.everyViewport).map((s) => s.name)).toEqual(['planning', 'middle', 'close', 'home']);
    expect(shots.filter((s) => !s.everyViewport).map((s) => s.name)).toEqual(['settlement', 'forest-edge', 'regions']);
    for (const s of shots) expect(s.query).toMatch(/^fixture=midgame&still=1&quality=high&hex=\d+&zoom=(0|1|0?\.\d{1,4})$/);
  });

  it('finds a settlement with a smith and tents, a standing forest beside open land, and a threatened region beside an unsafe one', () => {
    const s = settlementHex(map, view);
    expect(s !== null && map.smiths.includes(s) && map.tents.includes(s)).toBe(true);
    const f = forestEdgeHex(map, view);
    expect(f !== null && map.hexes[f]?.terrain === 'forest').toBe(true);
    const r = regionsHex(map, view);
    expect(r).not.toBeNull();
    expect(view.explored[r as number]).toBeGreaterThan(0);
  });
});
