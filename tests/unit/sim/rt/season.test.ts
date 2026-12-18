import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { WORSHIP_GAIN } from '../../../../src/sim/data/unity.ts';
import { NAMED_UNSAFE_MAX_SEASONS, NAMED_UNSAFE_MIN_SEASONS, UNSAFE_MAX_SEASONS, UNSAFE_MIN_SEASONS } from '../../../../src/sim/data/violence.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { endSeason } from '../../../../src/sim/rt/season.ts';
import type { RtEvent, RtRegion, RtState } from '../../../../src/sim/rt/types.ts';
import type { GameState, SeasonPlan } from '../../../../src/sim/types.ts';
import { map } from '../helpers.ts';
import { allExplored, at, lastTickOf, patchRt, withMembers, withoutRoutine } from './helpers.ts';
import { frozenSeason } from './oracle.ts';

/** Every member stays; worship and rest are kept, so that they can be set aside in the comparison. */
const STAY: SeasonPlan = { worship: 'account', prepareTopic: null, rest: true, talk: false, comfort: false, focusSkill: null, orders: {} };

/** The same starting stocks for both engines, at season `season`. */
interface Start {
  readonly seed: number;
  readonly season: number;
  readonly larder: number;
  readonly stores: number;
  readonly keeping: boolean;
  readonly violence: number;
}

function pair(start: Start): { game: GameState; rt: RtState } {
  const g = newGame(start.seed);
  const r = newRtGame(start.seed);
  const stock = { ...g.stock, larder: start.larder, stores: start.stores };
  const learned = start.keeping ? (['field_care', 'food_drying', 'store_keeping'] as const) : [];
  const fields = g.fields.map((f, k) => ({ hex: f.hex, sown: (k * 3) % 20, tended: (k * 2) % 15 }));
  // Felled woods, so that some grow back: below half, at half, above half of the full amount.
  const timber = g.timber.map((t, k) => (map.forests.includes(k) ? t * ([0.1, 0.5, 0.49, 0.9][k % 4] ?? 1) : t));
  const shared = { stock, learned: [...learned], fields, timber, violence: start.violence };
  return {
    game: { ...g, ...shared, turn: start.season },
    // Real time adds what was reaped of the crop and lies bundled at the field (rules section 8), and
    // counts the worship evening and rest from the evenings held (rules section 7): here an evening
    // was held in a different format, as tier 1's first `account` evening is, and rest kept.
    rt: patchRt(r, {
      ...shared,
      fields: fields.map((f, k) => ({ ...f, reaped: k % 3, bundled: (k * 5) % 7 })),
      tick: lastTickOf(start.season),
      routine: { ...r.routine, stay: 'none', callDue: -1, dueSeason: start.season + 6, worshipKept: true, different: true, rest: true, last: { format: 'account', topic: null }, lastSeason: start.season - 1 },
    }),
  };
}

const STARTS: readonly Start[] = [
  { seed: 1, season: 0, larder: 60, stores: 0, keeping: false, violence: 10 },
  { seed: 2, season: 3, larder: 37.5, stores: 12.25, keeping: false, violence: 14.2 },
  { seed: 3, season: 7, larder: 5, stores: 100, keeping: true, violence: 17.99 },
  { seed: 4, season: 11, larder: 120, stores: 240, keeping: true, violence: 18 },
  { seed: 5, season: 42, larder: 8, stores: 0, keeping: false, violence: 30.5 },
  { seed: 6, season: 150, larder: 80, stores: 50, keeping: false, violence: 79.9 },
];

describe('rules section 14: a season’s end keeps the arithmetic of tier 1', () => {
  it.each(STARTS)('gives the numbers of resolveSeason for the same stocks with everybody at home: %o', (start) => {
    const { game, rt } = pair(start);
    // Tier 1's numbers, from the record of oracle.ts (held there to resolveSeason until step 32d).
    const tier1 = frozenSeason(game, STAY);
    const result = endSeason(rt);
    expect(tier1.ok && result.ok).toBe(true);
    if (!tier1.ok || !result.ok) return;
    const a = tier1;
    const b = result.state;
    // Eating and spoilage, with and without store_keeping.
    expect(b.stock).toEqual(a.stock);
    // The fields: cleared at the end of `fallow`, kept otherwise. What was reaped is cleared with them;
    // what lies bundled is safe and stays (rules section 8).
    expect(b.fields.map((f) => ({ hex: f.hex, sown: f.sown, tended: f.tended }))).toEqual(a.fields);
    expect(b.fields.map((f) => f.bundled)).toEqual(rt.fields.map((f) => f.bundled));
    if (start.season % 4 === 3) expect(b.fields.every((f) => f.sown === 0 && f.tended === 0 && f.reaped === 0)).toBe(true);
    else {
      expect(b.fields.some((f) => f.sown > 0)).toBe(true);
      expect(b.fields.map((f) => f.reaped)).toEqual(rt.fields.map((f) => f.reaped));
    }
    // The violence level and forest growth.
    expect(b.violence).toBe(a.violence);
    expect(b.timber).toEqual(a.timber);
    // The draws of the events: a disagreement and a named event, and the regions that become threatened.
    expect(b.disagreement).toEqual(a.disagreement);
    expect(b.namedEvents).toBe(a.namedEvents);
    expect(b.regions.map((r) => r.status)).toEqual(a.regions);
    // Unity: the same, the worship evening counted as kept in a different format and rest as kept.
    expect(b.unity).toBe(a.unity);
    expect([b.worshipNeglect, b.restNeglect]).toEqual([a.worshipNeglect, a.restNeglect]);
    // The tick is not advanced by the season's end alone.
    expect(b.tick).toBe(rt.tick);
  });

  it('clears the fields at the end of fallow and keeps them at the end of every other season', () => {
    for (let season = 0; season < 8; season++) {
      const { rt } = pair({ seed: 9, season, larder: 100, stores: 0, keeping: false, violence: 10 });
      const result = endSeason(rt);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const cleared = result.state.fields.every((f) => f.sown === 0 && f.tended === 0);
      expect(cleared, `season ${season}`).toBe(season % 4 === 3);
    }
  });

  it('tells a named event when the level reaches the next one, with its region threatened and unity −5', () => {
    // The routine set aside counts the evening as kept, in the same format: +1 (WORSHIP_GAIN).
    const rt = patchRt(withoutRoutine(newRtGame(1)), { violence: 18, tick: lastTickOf(0) });
    const result = endSeason(rt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.events).toContainEqual({ id: 'nephilim_event_1', params: { region: 'eastern_plain' } });
    // Step 21: the event says whether the alert concerns anybody; all eight are at home in no role.
    expect(result.events).toContainEqual({ id: 'region_threatened', params: { region: 'eastern_plain', concerns: false } });
    expect(result.state.alerts).toEqual([{ region: 'eastern_plain', members: [] }]);
    expect(result.state.namedEvents).toBe(1);
    const region = result.state.regions.find((r) => r.id === 'eastern_plain');
    expect(region).toEqual({ id: 'eastern_plain', status: 'threatened', changeAt: THREAT_WINDOW_SEASONS, named: true });
    const disagreement = result.events.some((e) => e.id === 'disagreement') ? 2 : 0;
    expect(result.state.unity).toBe(95 + WORSHIP_GAIN - 5 - disagreement);
  });
});

/** Ends `count` seasons one after another, keeping unity and the open disagreement out of the way of the regions' course (unity.test.ts tests them). */
function seasons(start: RtState, count: number): { states: RtState[]; events: { season: number; event: RtEvent }[] } {
  let s = start;
  const states: RtState[] = [];
  const events: { season: number; event: RtEvent }[] = [];
  for (let k = 0; k < count; k++) {
    const season = Math.floor(s.tick / SEASON_TICKS);
    const result = endSeason(s);
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    for (const event of result.events) events.push({ season, event });
    states.push(result.state);
    s = patchRt(result.state, { tick: s.tick + SEASON_TICKS, unity: 95, disagreement: null, stock: { ...result.state.stock, larder: 500 } });
  }
  return { states, events };
}

describe('rules section 11: the course of a region', () => {
  it('runs safe → threatened → unsafe → safe, unsafe exactly at the end of the second season after the alert', () => {
    // Every named event has happened; a high level makes threats frequent.
    const start = patchRt(newRtGame(21), { violence: 80, namedEvents: 4, tick: lastTickOf(0) });
    const { states, events } = seasons(start, 120);
    let courses = 0;
    for (const region of REGIONS.filter((r) => !REGION_DEFS[r].protected)) {
      const own = events.filter((e) => 'region' in e.event.params && e.event.params.region === region && e.event.id.startsWith('region_'));
      for (let k = 0; k + 2 < own.length; k += 3) {
        const [threatened, unsafe, safe] = own.slice(k, k + 3) as [(typeof own)[number], (typeof own)[number], (typeof own)[number]];
        expect([threatened.event.id, unsafe.event.id, safe.event.id]).toEqual(['region_threatened', 'region_unsafe', 'region_safe']);
        expect(unsafe.season - threatened.season, region).toBe(THREAT_WINDOW_SEASONS);
        expect(safe.season - unsafe.season).toBeGreaterThanOrEqual(UNSAFE_MIN_SEASONS);
        expect(safe.season - unsafe.season).toBeLessThanOrEqual(UNSAFE_MAX_SEASONS);
        // Between the alert and the window's end the region stays threatened, season by season.
        for (let season = threatened.season; season < unsafe.season; season++) {
          expect(states[season]?.regions.find((r) => r.id === region)?.status).toBe('threatened');
        }
        courses++;
      }
    }
    expect(courses).toBeGreaterThan(20);
  });

  it('never shortens the window of a region already threatened when a named event falls on it; it only makes the unsafe time long', () => {
    // eastern_plain became threatened at the end of season 4; the first named event falls on it at the end of season 5.
    const base = newRtGame(3);
    const regions: RtRegion[] = base.regions.map((r) => (r.id === 'eastern_plain' ? { ...r, status: 'threatened', changeAt: 4 + THREAT_WINDOW_SEASONS, named: false } : r));
    const start = patchRt(base, { regions, violence: 18, tick: lastTickOf(5) });
    const first = endSeason(start);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.events.map((e) => e.id)).toContain('nephilim_event_1');
    expect(first.events.map((e) => e.id)).not.toContain('region_unsafe');
    expect(first.state.regions.find((r) => r.id === 'eastern_plain')).toEqual({ id: 'eastern_plain', status: 'threatened', changeAt: 6, named: true });
    const second = endSeason(patchRt(first.state, { tick: lastTickOf(6) }));
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.events).toContainEqual({ id: 'region_unsafe', params: { region: 'eastern_plain' } });
    const region = second.state.regions.find((r) => r.id === 'eastern_plain') as RtRegion;
    expect(region.status).toBe('unsafe');
    expect(region.changeAt - 6).toBeGreaterThanOrEqual(NAMED_UNSAFE_MIN_SEASONS);
    expect(region.changeAt - 6).toBeLessThanOrEqual(NAMED_UNSAFE_MAX_SEASONS);
  });

  it('sets the end of an unsafe region anew when a named event falls on it, as tier 1 does', () => {
    const base = newRtGame(3);
    const regions: RtRegion[] = base.regions.map((r) => (r.id === 'eastern_plain' ? { ...r, status: 'unsafe', changeAt: 6, named: false } : r));
    const result = endSeason(patchRt(base, { regions, violence: 18, tick: lastTickOf(5) }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const region = result.state.regions.find((r) => r.id === 'eastern_plain') as RtRegion;
    expect(region.status).toBe('unsafe');
    expect(region.changeAt - 5).toBeGreaterThanOrEqual(NAMED_UNSAFE_MIN_SEASONS);
  });

  it('costs unity when a region next to home becomes unsafe', () => {
    const neighbour = map.regionNeighbours.home_valley.find((r) => !REGION_DEFS[r].protected) as RegionId;
    const base = withoutRoutine(newRtGame(5));
    const regions: RtRegion[] = base.regions.map((r) => (r.id === neighbour ? { ...r, status: 'threatened', changeAt: 2, named: false } : r));
    const result = endSeason(patchRt(base, { regions, tick: lastTickOf(2) }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const disagreement = result.events.some((e) => e.id === 'disagreement') ? 2 : 0;
    expect(result.state.regions.find((r) => r.id === neighbour)?.status).toBe('unsafe');
    expect(result.state.unity).toBe(95 + WORSHIP_GAIN - 2 - disagreement);
  });

  it('never changes a protected region', () => {
    const start = patchRt(newRtGame(8), { violence: 80, tick: lastTickOf(0) });
    const { states } = seasons(start, 80);
    for (const state of states) {
      for (const r of state.regions.filter((x) => REGION_DEFS[x.id].protected)) expect(r).toEqual({ id: r.id, status: 'safe', changeAt: -1, named: false });
    }
  });
});

describe('failures at a season’s end', () => {
  it('fails with food_out when larder and stores hold less than the meal, and leaves the input unchanged', () => {
    const base = newRtGame(1);
    const input = patchRt(base, { stock: { ...base.stock, larder: 3, stores: 2.04 }, tick: lastTickOf(0) });
    const before = JSON.stringify(input);
    const result = endSeason(input);
    expect(result).toEqual({ ok: false, failure: { id: 'food_out', params: { needed: 8, available: 5 } } });
    expect('state' in result).toBe(false);
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(input)).toBe(false);
  });

  it('fails with unity_lost when unity reaches 0, and leaves the input unchanged', () => {
    const input = patchRt(newRtGame(1), { unity: 2, disagreement: { a: 'shem', b: 'ham', variant: 0 }, tick: lastTickOf(0) });
    const before = JSON.stringify(input);
    const result = endSeason(input);
    expect(result).toEqual({ ok: false, failure: { id: 'unity_lost', params: {} } });
    expect(JSON.stringify(input)).toBe(before);
  });

  // Step 32d's review: the season engine's "6 before 7" and "7 before 8" (resolution.test.ts at cf51d0b8) went with it. Here each pair
  // holds in one season's end, and each failure is shown to hold there by itself once the other is taken away.
  it('6 before 7: unity is lost before food runs out', () => {
    const base = newRtGame(1);
    const both = patchRt(base, { unity: 2, disagreement: { a: 'shem', b: 'ham', variant: 0 }, stock: { ...base.stock, larder: 0, stores: 0 }, tick: lastTickOf(0) });
    expect(endSeason(both)).toEqual({ ok: false, failure: { id: 'unity_lost', params: {} } });
    // The same season with unity to spare fails for the food.
    expect(endSeason(patchRt(both, { unity: 60 }))).toMatchObject({ ok: false, failure: { id: 'food_out' } });
  });

  it('7 before 8: food runs out before the safety check', () => {
    // Ham fells in a wood of river_bend, which becomes unsafe at this season's end (its window ends: changeAt is this season).
    const base = allExplored(newRtGame(3));
    const wood = map.forests.find((h) => map.hexes[h]?.region === 'river_bend') as number;
    const inside = withMembers(patchRt(base, { tick: lastTickOf(0), regions: base.regions.map((r) => (r.id === 'river_bend' ? { ...r, status: 'threatened' as const, changeAt: 0, named: false } : r)) }), {
      ham: { where: at(wood), route: [] },
    });
    const both = patchRt(inside, { stock: { ...inside.stock, larder: 0, stores: 0 } });
    expect(endSeason(both)).toMatchObject({ ok: false, failure: { id: 'food_out' } });
    // The same season with food enough fails for Ham inside the region.
    expect(endSeason(patchRt(both, { stock: { ...both.stock, larder: 100 } }))).toEqual({ ok: false, failure: { id: 'member_in_danger', params: { member: 'ham', region: 'river_bend', count: 1 } } });
  });

  it('refuses to end a season of a complete campaign', () => {
    expect(() => endSeason(patchRt(newRtGame(1), { complete: true }))).toThrow('campaign_complete');
  });
});
