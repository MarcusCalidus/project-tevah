import { describe, expect, it } from 'vitest';
import { SEASON_SECONDS, SEASON_TICKS, TICKS_PER_SECOND } from '../../../../src/sim/data/rt.ts';
import { endsSeason, seasonIndexOf, seasonOfTick, ticksIntoSeason, yearOfTick } from '../../../../src/sim/rt/time.ts';

describe('rules section 1: the calendar in ticks', () => {
  it('has ten ticks a second and 30 seconds a season: 300 ticks', () => {
    expect(TICKS_PER_SECOND).toBe(10);
    expect(SEASON_SECONDS).toBe(30);
    expect(SEASON_TICKS).toBe(300);
  });

  it.each([
    [0, 0, 'sowing', 1, 0, false],
    [299, 0, 'sowing', 1, 299, true],
    [300, 1, 'growing', 1, 0, false],
    [599, 1, 'growing', 1, 299, true],
    [600, 2, 'harvest', 1, 0, false],
    [900, 3, 'fallow', 1, 0, false],
    [1199, 3, 'fallow', 1, 299, true],
    [1200, 4, 'sowing', 2, 0, false],
  ] as const)('tick %i lies in season %i (%s) of year %i, %i ticks in; ends its season: %s', (tick, index, season, year, into, ends) => {
    expect(seasonIndexOf(tick)).toBe(index);
    expect(seasonOfTick(tick)).toBe(season);
    expect(yearOfTick(tick)).toBe(year);
    expect(ticksIntoSeason(tick)).toBe(into);
    expect(endsSeason(tick)).toBe(ends);
  });

  it('ends exactly one season in every 300 ticks', () => {
    let ends = 0;
    for (let t = 0; t < 12 * SEASON_TICKS; t++) if (endsSeason(t)) ends++;
    expect(ends).toBe(12);
  });
});
