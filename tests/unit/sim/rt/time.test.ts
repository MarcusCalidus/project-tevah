import { describe, expect, it } from 'vitest';
import {
  COMFORT_STAY_SEASONS,
  COMING_HOME_FIRST_SEASON,
  COMING_HOME_GAP_SEASONS,
  COMING_HOME_SEASONS,
  EVENING_TICKS,
  PREPARED_SPAN_SEASONS,
  RESTORE_SEASONS,
  REST_TICKS,
  RT_TICK_LIMIT,
  SEASON_SECONDS,
  SEASON_TICKS,
  TALK_TICKS,
  THREAT_WINDOW_SEASONS,
  TICKS_PER_SECOND,
  WALK_MM_PER_TICK,
  WARN_TICKS,
} from '../../../../src/sim/data/rt.ts';
import { endsSeason, seasonIndexOf, seasonOfTick, ticksIntoSeason, yearOfTick } from '../../../../src/sim/rt/time.ts';

describe('rules section 1: the calendar in ticks', () => {
  it('has ten ticks a second and 60 seconds a season (decision 192): 600 ticks', () => {
    expect(TICKS_PER_SECOND).toBe(10);
    expect(SEASON_SECONDS).toBe(60);
    expect(SEASON_TICKS).toBe(600);
  });

  it('keeps what the rules give in seconds in seconds, and what they give in seasons in seasons (decision 192)', () => {
    // By the second: walking 4 m a second, a warning 10 s, the evening 12 s, the rest 17 s, a talk 20 s.
    expect(WALK_MM_PER_TICK * TICKS_PER_SECOND).toBe(4000);
    expect([WARN_TICKS, EVENING_TICKS, REST_TICKS, TALK_TICKS].map((t) => t / TICKS_PER_SECOND)).toEqual([10, 12, 17, 20]);
    // By the season: the alert's window, the calendar of comings home and its gap, the comfort's stay,
    // being prepared, the restore points, the tick limit of a thousand years.
    expect([THREAT_WINDOW_SEASONS, COMING_HOME_SEASONS, COMING_HOME_FIRST_SEASON, COMING_HOME_GAP_SEASONS, COMFORT_STAY_SEASONS, PREPARED_SPAN_SEASONS, RESTORE_SEASONS]).toEqual([2, 12, 11, 4, 2, 48, 4]);
    expect(RT_TICK_LIMIT).toBe(1000 * 4 * 600);
    // So the window of an alert is two minutes at 1×, and the evening with its rest ends 310 ticks before `sowing`.
    expect(THREAT_WINDOW_SEASONS * SEASON_TICKS).toBe(1200);
    expect(SEASON_TICKS - EVENING_TICKS - REST_TICKS).toBe(310);
  });

  it.each([
    [0, 0, 'sowing', 1, 0, false],
    [599, 0, 'sowing', 1, 599, true],
    [600, 1, 'growing', 1, 0, false],
    [1199, 1, 'growing', 1, 599, true],
    [1200, 2, 'harvest', 1, 0, false],
    [1800, 3, 'fallow', 1, 0, false],
    [2399, 3, 'fallow', 1, 599, true],
    [2400, 4, 'sowing', 2, 0, false],
  ] as const)('tick %i lies in season %i (%s) of year %i, %i ticks in; ends its season: %s', (tick, index, season, year, into, ends) => {
    expect(seasonIndexOf(tick)).toBe(index);
    expect(seasonOfTick(tick)).toBe(season);
    expect(yearOfTick(tick)).toBe(year);
    expect(ticksIntoSeason(tick)).toBe(into);
    expect(endsSeason(tick)).toBe(ends);
  });

  it('ends exactly one season in every 600 ticks', () => {
    let ends = 0;
    for (let t = 0; t < 12 * SEASON_TICKS; t++) if (endsSeason(t)) ends++;
    expect(ends).toBe(12);
  });
});
