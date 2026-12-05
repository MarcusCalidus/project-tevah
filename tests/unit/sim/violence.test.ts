import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../src/sim/data/map.ts';
import { REGIONS } from '../../../src/sim/ids.ts';
import type { RegionId, RegionStatus } from '../../../src/sim/ids.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { draw, drawInt } from '../../../src/sim/random.ts';
import { resolveSeason } from '../../../src/sim/resolve.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { exploreAll, map, patch, plan, quietSeed, resolveOk } from './helpers.ts';

const setRegion = (state: GameState, id: RegionId, status: RegionStatus, safeAfter = -1, named = false): GameState =>
  patch(state, { regions: state.regions.map((r) => (r.id === id ? { id, status, safeAfter, named } : r)) });
const statusOf = (state: GameState, id: RegionId) => state.regions.find((r) => r.id === id)!;
const game = (seed = quietSeed()) => exploreAll(newGame(seed));

describe('section 11: violence', () => {
  it('starts at 10, rises by 0.35 per season, up to 80, and never falls', () => {
    expect(newGame(1).violence).toBe(10);
    expect(resolveOk(game(), plan()).state.violence).toBeCloseTo(10.35, 9);
    const late = patch(game(), { turn: 199, violence: 79.65, namedEvents: 4 });
    expect(resolveOk(late, plan()).state.violence).toBe(80);
    const later = patch(game(), { turn: 260, violence: 80, namedEvents: 4 });
    expect(resolveOk(later, plan()).state.violence).toBe(80);
  });

  it('makes a safe region threatened with a chance of level ÷ 100 × weight × 0.12, drawn from the seed', () => {
    let threatened = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const state = patch(game(seed), { violence: 60, namedEvents: 4 });
      const result = resolveSeason(state, plan());
      if (!result.ok) continue;
      REGIONS.forEach((id, k) => {
        const def = REGION_DEFS[id];
        const expected = !def.protected && draw(seed, 0, 'region_threat', k) < (60 / 100) * def.weight * 0.12;
        expect(statusOf(result.state, id).status).toBe(expected ? 'threatened' : 'safe');
        if (expected) threatened++;
      });
    }
    expect(threatened).toBeGreaterThan(0);
  });

  it('never makes a protected region unsafe', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const state = patch(game(seed), { violence: 80, namedEvents: 4 });
      const result = resolveOk(state, plan());
      for (const id of REGIONS.filter((r) => REGION_DEFS[r].protected)) expect(statusOf(result.state, id).status).toBe('safe');
    }
  });

  it('a threatened region always becomes unsafe at that season’s end, for 2 to 5 seasons', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const state = setRegion(game(seed), 'northern_hills', 'threatened');
      const result = resolveOk(state, plan());
      const region = statusOf(result.state, 'northern_hills');
      expect(region.status).toBe('unsafe');
      const k = REGIONS.indexOf('northern_hills');
      expect(region.safeAfter).toBe(drawInt(seed, 0, 'unsafe_duration', k, 2, 5));
      seen.add(region.safeAfter);
    }
    expect([...seen].sort()).toEqual([2, 3, 4, 5]);
  });

  it('an unsafe region becomes safe again when its time is up', () => {
    const state = patch(game(), { turn: 5 });
    expect(statusOf(resolveOk(setRegion(state, 'northern_hills', 'unsafe', 5), plan()).state, 'northern_hills').status).toBe('safe');
    expect(statusOf(resolveOk(setRegion(state, 'northern_hills', 'unsafe', 6), plan()).state, 'northern_hills').status).toBe('unsafe');
  });

  it('a threatened region can still be entered during its season', () => {
    const forest = map.forests.find((f) => map.hexes[f]!.region === 'southern_hills')!;
    const state = setRegion(game(), 'southern_hills', 'threatened');
    const result = resolveSeason(state, plan({ shem: { task: 'fell', hex: forest } }));
    // Entering is possible, but the member ends the season there as it turns unsafe: the safety check fails.
    expect(result).toEqual({ ok: false, failure: { id: 'member_in_danger', params: { member: 'shem', region: 'southern_hills', count: 1 } } });
  });

  it('the safety check passes when nobody ends the season in an unsafe region', () => {
    const forest = map.forests.find((f) => map.hexes[f]!.region === 'home_valley')!;
    const state = setRegion(game(), 'northern_hills', 'threatened');
    expect(resolveSeason(state, plan({ shem: { task: 'fell', hex: forest } })).ok).toBe(true);
  });

  it('named events at levels 18, 30, 42 and 54: one region each, threatened for a season, then unsafe for 8 to 12; unity −5', () => {
    const levels = [18, 30, 42, 54];
    levels.forEach((level, k) => {
      const seed = quietSeed(40);
      const state = patch(game(seed), { turn: 40, violence: level, namedEvents: k, unity: 80 });
      const result = resolveOk(state, plan({}, { worship: 'none', rest: false }));
      const event = result.events.find((e) => e.id.startsWith('nephilim_event_'))!;
      expect(event.id).toBe(`nephilim_event_${k + 1}`);
      const region = event.params.region as RegionId;
      expect(statusOf(result.state, region)).toMatchObject({ status: 'threatened', named: true });
      expect(result.state.namedEvents).toBe(k + 1);
      // −5 for the event, −3 for neglected worship, −4 for neglected rest.
      expect(result.state.unity).toBe(68);
      const next = resolveOk(result.state, plan());
      const unsafe = statusOf(next.state, region);
      expect(unsafe.status).toBe('unsafe');
      expect(unsafe.safeAfter - result.state.turn).toBeGreaterThanOrEqual(8);
      expect(unsafe.safeAfter - result.state.turn).toBeLessThanOrEqual(12);
    });
    // Below the next level nothing happens.
    const quiet = resolveOk(patch(game(), { violence: 17.9 }), plan());
    expect(quiet.events.some((e) => e.id.startsWith('nephilim_event_'))).toBe(false);
  });

  it('a region next to the home region becoming unsafe lowers unity by 2; a far one does not', () => {
    expect(map.regionNeighbours.home_valley).toContain('northern_hills');
    expect(map.regionNeighbours.home_valley).not.toContain('eastern_plain');
    const near = resolveOk(patch(setRegion(game(), 'northern_hills', 'threatened'), { unity: 50 }), plan());
    const far = resolveOk(patch(setRegion(game(), 'eastern_plain', 'threatened'), { unity: 50 }), plan());
    expect(far.state.unity - near.state.unity).toBe(2);
  });

  it('while prepared for violence, the drops from violence are halved; the preparation lasts 4 seasons', () => {
    const state = patch(setRegion(game(), 'northern_hills', 'threatened'), { unity: 50 });
    const prepared = resolveOk(patch(state, { preparedUntil: { ridicule: -1, violence: 3 } }), plan());
    const plainResult = resolveOk(state, plan());
    expect(prepared.state.unity - plainResult.state.unity).toBe(1);
    const later = patch(state, { turn: 4, preparedUntil: { ridicule: -1, violence: 3 } });
    expect(resolveOk(later, plan()).state.unity).toBe(resolveOk(patch(later, { preparedUntil: { ridicule: -1, violence: -1 } }), plan()).state.unity);
  });

  it('a named event on a region that is already unsafe keeps it unsafe for 8 to 12 seasons from now (assumption)', () => {
    const seed = quietSeed(40);
    const state = setRegion(patch(game(seed), { turn: 40, violence: 18, namedEvents: 0 }), 'eastern_plain', 'unsafe', 41);
    const result = resolveOk(state, plan());
    const region = statusOf(result.state, 'eastern_plain');
    expect(region.status).toBe('unsafe');
    expect(region.safeAfter).toBe(40 + drawInt(seed, 40, 'named_unsafe', REGIONS.indexOf('eastern_plain'), 8, 12));
  });
});
