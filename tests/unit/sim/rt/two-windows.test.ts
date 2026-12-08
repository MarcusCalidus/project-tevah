import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { isHome, member } from './helpers.ts';
import { END, map } from './late-recall.ts';
import { describeTwo, playTwo, REVIEWED, twoCases, twoState } from './two-windows.ts';
import type { TwoCase } from './two-windows.ts';

// Step 22e (the second review of step 22b, point 2): the sweep of two regions under threat whose windows end apart (two-windows.ts).
// Every one of the lost had no land under no threat within reach before each region's window ended (the tests' own search).
describeTwo('every line across the border of two regions that can change', () => [...twoCases(), ...REVIEWED], { cases: 854, lost: 192 });

/** Plays a case from the recall until Shem is home: the tick he is home, and every region he stood in on the way at each tick. */
function homeAt(c: TwoCase): { readonly home: number; readonly regions: Set<string> } {
  const recalled = act(twoState(c), { type: 'recall', members: ['shem'] });
  if (!recalled.ok) throw new Error(recalled.reason);
  let s: RtState = recalled.state;
  const regions = new Set<string>();
  while (!isHome(s, 'shem')) {
    const r = tick(s);
    if (!r.ok) throw new Error(JSON.stringify(r.failure));
    s = r.state;
    regions.add(`${map.hexes[hexOfMember(member(s, 'shem'))]?.region}@${s.tick < END ? 'before' : 'after'}`);
    if (s.tick > END + 2 * SEASON_TICKS) throw new Error('not home');
  }
  return { home: s.tick, regions };
}

const reviewed = (from: number, to: number, mm: number, first: string, left: number): TwoCase => REVIEWED.find((c) => c.line.from === from && c.line.to === to && c.mm === mm && c.first === first && c.left === left) as TwoCase;

describe('step 22e: three of the cases of the second review of step 22b, point 2, one by one', () => {
  it('line 18 to 43 at 18,021 mm (hex 42, upper_river), eastern_plain’s window ending at 5400 and upper_river’s a season later, recalled 3 ticks before: leaves the line where he stands and comes home', () => {
    // The case as the second review tells it. Until step 22e: no plan, he waited, the line on both sides
    // of him turned unsafe, and he was lost at 5999.
    const c: TwoCase = { line: { from: 18, to: 43, zone: { x: 385000, y: 20208 } }, mm: 18021, first: 'eastern_plain', second: 'upper_river', gap: 1, left: 3 };
    expect(playTwo(c)).toBe('out');
    const { home, regions } = homeAt(c);
    expect(home).toBeLessThan(END + SEASON_TICKS);
    expect(regions.has('eastern_plain@after')).toBe(false);
  });

  it('the same point with the windows the other way round, upper_river’s ending first (the reviewer’s third listed case): walks along the line into eastern_plain, leaves it there and comes home', () => {
    const c = reviewed(18, 43, 18021, 'upper_river', 3);
    expect(playTwo(c)).toBe('out');
    const { home, regions } = homeAt(c);
    expect(home).toBeLessThan(END + SEASON_TICKS);
    expect(regions.has('upper_river@after')).toBe(false);
  });

  it('line 19 to 67 at 23,095 mm, eastern_plain’s window ending first, recalled 30 ticks before (the reviewer’s sixteenth): comes home', () => {
    const c = reviewed(19, 67, 23095, 'eastern_plain', 30);
    expect(playTwo(c)).toBe('out');
    const { home, regions } = homeAt(c);
    expect(home).toBeLessThan(END + SEASON_TICKS);
    expect(regions.has('eastern_plain@after')).toBe(false);
  });
});
