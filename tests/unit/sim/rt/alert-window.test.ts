import { describe, expect, it } from 'vitest';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { SEASONS } from '../../../../src/sim/ids.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { seasonIndexOf } from '../../../../src/sim/rt/time.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { LONG_PLAY_MS, fedGame, patchRt, play } from './helpers.ts';

/*
 * Step 22c (rules sections 11 and 17): the view's alert tells by the calendar when its window ends, the
 * season and the year at whose end the region becomes `unsafe`, and the region does become `unsafe`
 * exactly then, also when a named event falls on a region that is already threatened.
 */

/** The index of the season a view's `unsafeAfter` names. */
const indexOf = (told: { season: string; year: number }): number => (told.year - 1) * SEASONS.length + SEASONS.indexOf(told.season as (typeof SEASONS)[number]);

/**
 * Plays `state` to tick `until` with no action, and checks every tick: there is one alert in the view for
 * each `threatened` region, the season it tells never moves while the region stays threatened, and a
 * region turns `unsafe` at the end of that season and at no other tick. Returns how many windows were
 * seen to their end, and how many of them had a named event fall on the region while it was threatened.
 */
function checkWindows(state: RtState, until: number): { closed: number; namedOnThreat: number } {
  const told = new Map<RegionId, number>();
  const namedWhileThreatened = new Set<RegionId>();
  let closed = 0;
  let namedOnThreat = 0;
  const check = (s: RtState): void => {
    const v = view(s);
    const threatened = s.regions.filter((r) => r.status === 'threatened').map((r) => r.id);
    expect(v.alerts.map((a) => a.region), `tick ${s.tick}`).toEqual(threatened);
    for (const a of v.alerts) {
      const at = indexOf(a.unsafeAfter);
      // Told by the calendar only: a season and a year, nothing else.
      expect(Object.keys(a.unsafeAfter).sort()).toEqual(['season', 'year']);
      expect(at, `tick ${s.tick}, ${a.region}`).toBeGreaterThanOrEqual(seasonIndexOf(s.tick));
      const was = told.get(a.region);
      if (was !== undefined) expect(at, `tick ${s.tick}, ${a.region}: the window never moves`).toBe(was);
      told.set(a.region, at);
    }
  };
  check(state);
  play(state, until, {}, (before, after, events) => {
    for (const e of events) {
      const region = e.params.region as RegionId | undefined;
      if (e.id.startsWith('nephilim_event_') && region !== undefined && before.regions.find((r) => r.id === region)?.status === 'threatened') namedWhileThreatened.add(region);
    }
    for (const r of before.regions) {
      if (r.status !== 'threatened') continue;
      const now = after.regions.find((x) => x.id === r.id)?.status;
      const end = told.get(r.id);
      expect(end, `${r.id} was told`).toBeDefined();
      if (now === 'unsafe') {
        // It turns unsafe at the last tick of the season told.
        expect(before.tick, `${r.id} turns unsafe`).toBe(((end as number) + 1) * SEASON_TICKS - 1);
        closed++;
        if (namedWhileThreatened.delete(r.id)) namedOnThreat++;
        told.delete(r.id);
      } else {
        expect(now, `tick ${before.tick}, ${r.id}`).toBe('threatened');
        expect(after.tick, `${r.id} is still threatened`).toBeLessThanOrEqual(((end as number) + 1) * SEASON_TICKS - 1);
      }
    }
    check(after);
  });
  return { closed, namedOnThreat };
}

describe('step 22c: an alert tells by the calendar when its window ends', () => {
  it.each([1, 2, 5, 9])(
    'seed %i, ten years with the violence high: every threatened region turns unsafe at the end of the season its alert tells',
    (seed) => {
      const start = patchRt(fedGame(seed, 1e6), { violence: 60 });
      const { closed } = checkWindows(start, 40 * SEASON_TICKS);
      expect(closed).toBeGreaterThan(0);
    },
    LONG_PLAY_MS,
  );

  it('a named event on a region that is already threatened leaves the window as it was told', () => {
    // The eastern plain threatened since the end of the season before, the first named event due at once.
    const s = fedGame(1, 1e6);
    const start = patchRt(s, {
      violence: 50,
      namedEvents: 0,
      regions: s.regions.map((r) => (r.id === 'eastern_plain' ? { ...r, status: 'threatened', changeAt: THREAT_WINDOW_SEASONS - 1, named: false } : r)),
      alerts: [{ region: 'eastern_plain', members: [] }],
    });
    const first = view(start).alerts.find((a) => a.region === 'eastern_plain');
    expect(first?.unsafeAfter).toEqual({ season: 'growing', year: 1 });
    const { closed, namedOnThreat } = checkWindows(start, 3 * SEASON_TICKS);
    expect(namedOnThreat).toBe(1);
    expect(closed).toBeGreaterThanOrEqual(1);
  });
});
