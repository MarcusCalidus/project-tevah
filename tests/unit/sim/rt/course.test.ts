import { describe, expect, it } from 'vitest';
import { NAMED_EVENT_REGIONS, REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { NAMED_EVENT_LOSS } from '../../../../src/sim/data/unity.ts';
import { NAMED_EVENT_LEVELS, VIOLENCE_MAX, VIOLENCE_RISE, VIOLENCE_START } from '../../../../src/sim/data/violence.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import type { RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { mayComeUnderThreat, regionCourse, wayHomeLand } from '../../../../src/sim/rt/course.ts';
import type { RegionCourse } from '../../../../src/sim/rt/course.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { endSeason } from '../../../../src/sim/rt/season.ts';
import type { RtRegion, RtState } from '../../../../src/sim/rt/types.ts';
import { lastTickOf, LONG_PLAY_MS, patchRt, withoutRoutine } from './helpers.ts';
import { playRandom } from './random-play.ts';
import { cutOffBy, hasWayHome, statusesOf } from './way-home.ts';
import type { Statuses } from './way-home.ts';

/*
 * Decision 194 (2026-12-08), "No land is ever cut off": a region does not come under threat while it is
 * the only way home for land that is not unsafe; the regions' course still follows from the seed alone.
 * The rule is built in src/sim/rt/course.ts; these tests tell "a way home" in their own way (way-home.ts).
 */

const CHANGEABLE = REGIONS.filter((r) => !REGION_DEFS[r].protected);
const LAND: readonly boolean[] = getMap().hexes.map((h) => h.terrain !== 'water');
const REGION_OF: readonly RegionId[] = getMap().hexes.map((h) => h.region);

/** The violence level at the start of season `turn`, as the season's end leaves it (season.ts). */
const violenceAt = (turn: number): number => (turn === 0 ? VIOLENCE_START : Math.round(Math.min(VIOLENCE_MAX, VIOLENCE_START + VIOLENCE_RISE * turn) * 100) / 100);

/** One season's end of a seed's course: the regions at its start, the named event that was due, and what came of it. */
interface Step {
  readonly turn: number;
  readonly start: readonly RtRegion[];
  readonly due: RegionId | null;
  readonly course: RegionCourse;
}

/** A seed's course over `seasons` seasons' ends, from the seed alone: nothing of a household goes into it. */
function courseOf(seed: number, seasons: number): Step[] {
  let regions: readonly RtRegion[] = newRtGame(seed).regions;
  let named = 0;
  const out: Step[] = [];
  for (let turn = 0; turn < seasons; turn++) {
    const level = NAMED_EVENT_LEVELS[named];
    const due = level !== undefined && violenceAt(turn) >= level ? (NAMED_EVENT_REGIONS[named] as RegionId) : null;
    const course = regionCourse(regions, seed, turn, violenceAt(turn), due);
    out.push({ turn, start: regions, due, course });
    if (course.named) named++;
    regions = course.regions;
  }
  return out;
}

const withStatus = (s: Statuses, set: Partial<Record<RegionId, RegionStatus>>): Statuses => ({ ...s, ...set });

describe('decision 194: which land has a way home', () => {
  it('is the same in the engine and in the tests’ own telling, in every one of the 2187 states of the seven regions that can change', () => {
    let states = 0;
    let without = 0;
    for (let code = 0; code < 3 ** CHANGEABLE.length; code++) {
      const set: Partial<Record<RegionId, RegionStatus>> = {};
      let c = code;
      for (const r of CHANGEABLE) {
        set[r] = (['safe', 'threatened', 'unsafe'] as const)[c % 3] as RegionStatus;
        c = Math.floor(c / 3);
      }
      const status = statusesOf(REGIONS.map((id) => ({ id, status: set[id] ?? 'safe' })));
      const engine = wayHomeLand(REGIONS.map((r) => status[r]));
      expect([...engine], String(code)).toEqual([...hasWayHome(status)]);
      states++;
      if (engine.some((x, h) => !x && LAND[h] === true && status[REGION_OF[h] as RegionId] !== 'unsafe')) without++;
    }
    expect(states).toBe(2187);
    // In some states land that is not unsafe has no way home: the states the rule keeps the course out of
    // (or land that turned safe while every way to it was closed).
    expect(without).toBeGreaterThan(100);
  });

  it('crosses the river at fords only and reaches all the land with every region safe', () => {
    const all = statusesOf(REGIONS.map((id) => ({ id, status: 'safe' as const })));
    const reached = hasWayHome(all);
    expect(reached.filter(Boolean).length).toBeGreaterThan(300);
    // The three river regions closed: the far east has no way home (rules section 11, "Cut off").
    const rivers = withStatus(all, { upper_river: 'unsafe', lower_river: 'unsafe', river_bend: 'unsafe' });
    expect(cutOffBy(all, rivers).length).toBeGreaterThan(30);
  });
});

describe('decision 194: the regions’ course never cuts land off', () => {
  const SEEDS = 300;
  const YEARS = 60;
  it(`holds on ${SEEDS} seeds over ${YEARS} years at every season’s end: land that had a way home before a region came under threat still has one after; each region held back would have cut land off`, () => {
    let holds = 0;
    let threats = 0;
    let postponed = 0;
    const heldRegions = new Set<RegionId>();
    let closedIn = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      let named = 0;
      // The land a member can stand on: land with a way home, and what of it stays not unsafe. From a new
      // game, all of it; land that turns safe while every way to it is closed is not, until a way opens.
      let standable = hasWayHome(statusesOf(newRtGame(seed).regions)).slice();
      for (const step of courseOf(seed, YEARS * 4)) {
        const after = statusesOf(step.course.regions);
        const fresh = step.course.regions.filter((r, k) => step.start[k]?.status === 'safe' && r.status === 'threatened').map((r) => r.id);
        const before = withStatus(after, Object.fromEntries(fresh.map((r) => [r, 'safe'])));
        const at = `seed ${seed}, season ${step.turn}`;
        // The rule: nothing that had a way home has none now.
        expect(cutOffBy(before, after), at).toEqual([]);
        // Only a region that was safe comes under threat, with its whole window.
        for (const r of fresh) expect(step.course.regions.find((x) => x.id === r)?.changeAt, at).toBe(step.turn + THREAT_WINDOW_SEASONS);
        // Each region held back was safe and stays safe, and would cut land off if it came under threat now.
        for (const r of step.course.heldBack) {
          expect(step.start.find((x) => x.id === r)?.status, at).toBe('safe');
          expect(after[r], at).toBe('safe');
          expect(cutOffBy(after, withStatus(after, { [r]: 'threatened' })).length, `${at}, ${r}`).toBeGreaterThan(0);
          heldRegions.add(r);
        }
        // Nobody is ever sealed in: land a member can stand on still has a way home after the season's end.
        const way = hasWayHome(after);
        standable = standable.map((x, h) => (x && after[REGION_OF[h] as RegionId] !== 'unsafe') || (way[h] as boolean));
        expect(standable.filter((x, h) => x && !way[h]), at).toEqual([]);
        if (way.some((x, h) => !x && LAND[h] === true && after[REGION_OF[h] as RegionId] !== 'unsafe')) closedIn++;
        holds += step.course.heldBack.length;
        threats += fresh.length;
        if (step.course.named) named++;
        else if (step.due !== null) postponed++;
      }
      // The four named events all come within the campaign, the later ones perhaps a little later.
      expect(named, `seed ${seed}`).toBe(4);
    }
    // What the runs cover: the rule had work to do on every river region and both far ones.
    expect(holds).toBeGreaterThan(SEEDS * 10);
    expect(threats).toBeGreaterThan(SEEDS * 90);
    expect([...heldRegions].sort()).toEqual(['eastern_plain', 'far_uplands', 'lower_river', 'river_bend', 'upper_river']);
    expect(postponed).toBeGreaterThan(0);
    // Land that is not unsafe and has no way home is still seen, where it turned safe while closed in.
    expect(closedIn).toBeGreaterThan(0);
  });

  it('gives the same course for the same seed, twice', () => {
    for (const seed of [1, 7, 12, 2968]) expect(JSON.stringify(courseOf(seed, 240))).toBe(JSON.stringify(courseOf(seed, 240)));
  });

  it('is what the season’s end does: endSeason, season after season, gives the course of the seed alone', () => {
    for (const seed of [3, 18]) {
      const course = courseOf(seed, 200);
      let s: RtState = patchRt(withoutRoutine(newRtGame(seed)), { tick: lastTickOf(0) });
      for (const step of course) {
        expect(s.regions, `seed ${seed}, season ${step.turn}`).toEqual(step.start);
        const r = endSeason(s);
        if (!r.ok) throw new Error(JSON.stringify(r.failure));
        expect(r.state.regions).toEqual(step.course.regions);
        expect(r.events.some((e) => e.id.startsWith('nephilim_event_')), `seed ${seed}, season ${step.turn}`).toBe(step.course.named);
        s = patchRt(r.state, { tick: s.tick + SEASON_TICKS, unity: 95, disagreement: null, stock: { ...r.state.stock, larder: 500 } });
      }
    }
  });

  it('is the same whatever the household does: two households on one seed, compared tick by tick with each other and with the seed’s course', () => {
    for (const seed of [1, 2]) {
      const YEARS_PLAYED = 12;
      const seen = [new Map<number, string>(), new Map<number, string>()];
      for (const [k, options] of [{}, { farEast: true, unanswered: true }].entries()) {
        const map = seen[k] as Map<number, string>;
        playRandom(seed, YEARS_PLAYED, {
          ...options,
          each: (c) => {
            const text = JSON.stringify(c.current.regions);
            // A tick played again after a failure gives the same regions.
            const known = map.get(c.current.tick);
            if (known !== undefined) expect(text, `tick ${c.current.tick}`).toBe(known);
            map.set(c.current.tick, text);
          },
        });
      }
      const [a, b] = seen as [Map<number, string>, Map<number, string>];
      expect(a.size).toBe(YEARS_PLAYED * 4 * SEASON_TICKS);
      expect(b.size).toBe(a.size);
      for (const [t, text] of a) expect(b.get(t), `seed ${seed}, tick ${t}`).toBe(text);
      // And at every season's start, the course of the seed alone.
      for (const step of courseOf(seed, YEARS_PLAYED * 4)) expect(a.get((step.turn + 1) * SEASON_TICKS)).toBe(JSON.stringify(step.course.regions));
    }
  }, LONG_PLAY_MS);
});

describe('decision 194 at one season’s end', () => {
  /** A new game at the last tick of season `season`, with the routine set aside, the regions as given (unsafe ones until season 40). */
  function at(season: number, set: Partial<Record<RegionId, RegionStatus>>, changes: Partial<RtState> = {}): RtState {
    const g = withoutRoutine(newRtGame(changes.seed ?? 1));
    const regions = g.regions.map((r) => (set[r.id] ? { ...r, status: set[r.id] as RegionStatus, changeAt: set[r.id] === 'unsafe' ? 40 : season + 1 } : r));
    return patchRt(g, { tick: lastTickOf(season), regions, ...changes });
  }

  it('holds the first named event back while its region is the only way home for the far uplands, and tells it, with its unity loss, at the first season’s end at which the region may come under threat', () => {
    // lower_river and river_bend unsafe: the far uplands' only way home leads through eastern_plain and
    // upper_river. Level 18 is reached: the first named event is due, on eastern_plain.
    const s = at(0, { lower_river: 'unsafe', river_bend: 'unsafe' }, { violence: 18 });
    expect(mayComeUnderThreat(REGIONS.map((id) => s.regions.find((r) => r.id === id)?.status ?? 'safe'), 'eastern_plain')).toBe(false);
    const held = endSeason(s);
    if (!held.ok) throw new Error(JSON.stringify(held.failure));
    expect(held.events.map((e) => e.id)).not.toContain('nephilim_event_1');
    expect(held.state.namedEvents).toBe(0);
    expect(held.state.regions.find((r) => r.id === 'eastern_plain')).toMatchObject({ status: 'safe', changeAt: -1, named: false });
    expect(held.events.filter((e) => e.id === 'region_threatened' && e.params.region === 'eastern_plain')).toEqual([]);
    // The same season's end with lower_river turning safe at it: the window opens, and the event is told.
    const s2 = patchRt(s, { regions: s.regions.map((r) => (r.id === 'lower_river' ? { ...r, changeAt: 0 } : r)) });
    const told = endSeason(s2);
    if (!told.ok) throw new Error(JSON.stringify(told.failure));
    expect(told.events).toContainEqual({ id: 'nephilim_event_1', params: { region: 'eastern_plain' } });
    expect(told.state.namedEvents).toBe(1);
    expect(told.state.regions.find((r) => r.id === 'eastern_plain')).toEqual({ id: 'eastern_plain', status: 'threatened', changeAt: THREAT_WINDOW_SEASONS, named: true });
    expect(told.state.regions.find((r) => r.id === 'lower_river')?.status).toBe('safe');
    // Only the named event's loss differs between the two (the evening set aside counts alike in both).
    const disagreement = (x: typeof held): number => (x.ok && x.events.some((e) => e.id === 'disagreement') ? 1 : 0);
    expect(disagreement(held)).toBe(disagreement(told));
    expect(held.state.unity - told.state.unity).toBe(NAMED_EVENT_LOSS);
    // A state with a region held back is plain data, as every state.
    expect(JSON.parse(JSON.stringify(held.state))).toEqual(held.state);
  });

  it('judges the named event’s region first, then the others in the order of the regions: the second named event takes river_bend, and upper_river, drawn too, is held back', () => {
    // lower_river unsafe: the far east goes home through upper_river or river_bend, not both closed.
    // Seed 12 draws a threat for upper_river at the end of season 0 at level 30; the second named event
    // is due, on river_bend. Judged in the order of the regions alone, upper_river would come first.
    const s = at(0, { lower_river: 'unsafe' }, { seed: 12, violence: 30, namedEvents: 1 });
    const r = endSeason(s);
    if (!r.ok) throw new Error(JSON.stringify(r.failure));
    expect(r.events).toContainEqual({ id: 'nephilim_event_2', params: { region: 'river_bend' } });
    expect(r.state.regions.find((x) => x.id === 'river_bend')).toMatchObject({ status: 'threatened', named: true });
    expect(r.state.regions.find((x) => x.id === 'upper_river')?.status).toBe('safe');
    const course = regionCourse(s.regions, 12, 0, 30, 'river_bend');
    expect(course.heldBack).toEqual(['upper_river']);
    // Without the named event, upper_river comes under threat.
    const plain = regionCourse(s.regions, 12, 0, 30, null);
    expect(plain.regions.find((x) => x.id === 'upper_river')?.status).toBe('threatened');
    expect(plain.heldBack).toEqual([]);
  });

  it('judges regions that would come under threat together one after another, each with those before it applied, on the regions as the season’s end leaves them', () => {
    const statuses = (regions: readonly RtRegion[]): RegionStatus[] => REGIONS.map((id) => regions.find((r) => r.id === id)?.status ?? 'safe');
    const closed = (set: Partial<Record<RegionId, RegionStatus>>): RegionStatus[] => REGIONS.map((id) => set[id] ?? 'safe');
    // lower_river unsafe: upper_river or river_bend may come under threat, each alone, but not the second
    // once the first is applied (the far east would have no way home).
    const one = closed({ lower_river: 'unsafe' });
    expect(mayComeUnderThreat(one, 'upper_river')).toBe(true);
    expect(mayComeUnderThreat(one, 'river_bend')).toBe(true);
    expect(mayComeUnderThreat(closed({ lower_river: 'unsafe', river_bend: 'threatened' }), 'upper_river')).toBe(false);
    expect(mayComeUnderThreat(closed({ lower_river: 'unsafe', upper_river: 'threatened' }), 'river_bend')).toBe(false);
    // upper_river and river_bend unsafe: eastern_plain may come under threat (the far uplands go home
    // through lower_river), far_uplands may not (the eastern plain's only way leads through it), nor may
    // lower_river (the last door to the far east).
    const two = closed({ upper_river: 'unsafe', river_bend: 'unsafe' });
    expect(mayComeUnderThreat(two, 'eastern_plain')).toBe(true);
    expect(mayComeUnderThreat(two, 'far_uplands')).toBe(false);
    expect(mayComeUnderThreat(two, 'lower_river')).toBe(false);
    // The same with lower_river's window ending at this season's end: it turns unsafe first, the far east
    // then has no way home, and a threat there cuts nothing off: the named event comes on eastern_plain.
    const s = at(5, { upper_river: 'unsafe', river_bend: 'unsafe' });
    const closing = s.regions.map((r) => (r.id === 'lower_river' ? { ...r, status: 'threatened' as const, changeAt: 5 } : r));
    const c = regionCourse(closing, 1, 5, 18, 'eastern_plain');
    expect(c.regions.find((r) => r.id === 'lower_river')?.status).toBe('unsafe');
    expect(c.named).toBe(true);
    expect(c.regions.find((r) => r.id === 'eastern_plain')?.status).toBe('threatened');
    expect(mayComeUnderThreat(statuses(c.regions), 'far_uplands')).toBe(true);
  });
});
