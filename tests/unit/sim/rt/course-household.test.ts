import { describe, expect, it } from 'vitest';
import { NAMED_EVENT_REGIONS, REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { NAMED_EVENT_LEVELS, VIOLENCE_MAX, VIOLENCE_RISE, VIOLENCE_START } from '../../../../src/sim/data/violence.ts';
import { neighbours } from '../../../../src/sim/hex.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { regionCourse } from '../../../../src/sim/rt/course.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { lineHexes } from '../../../../src/sim/rt/line.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { endSeason } from '../../../../src/sim/rt/season.ts';
import type { RtEvent, RtMember, RtRegion, RtState } from '../../../../src/sim/rt/types.ts';
import { allExplored, lastTickOf, patchRt, withoutRoutine } from './helpers.ts';

/*
 * The review of step 22b (point 3, the reviewer's mutation C2): rules section 11, "The regions' course
 * still follows from the seed alone, never from where a member stands, from what is explored or from
 * anything the player did." The test of course.test.ts that plays two households reaches only the first
 * named event in its twelve years. This one reaches every named event and every region directly: for
 * several seeds and every season's end of fifty years it ends the season (endSeason) from the regions,
 * the violence level and the named events of the seed's own course, with four households that differ in
 * where every member stands (at home; at places, on ways and on lines spread over the regions, and all
 * of them inside the region of a named event in the season it is due), in what is explored and in what
 * was ordered (roles, zones, orders, the player's yes, recalls). The regions and the events told about
 * them are the same in all four, and the seed's own.
 */

const map = getMap();
const SEEDS = [1, 7, 18, 2968];
/** Fifty years of four seasons: every named event comes within them on these seeds. */
const SEASONS = 200;
const CHANGEABLE = REGIONS.filter((r) => !REGION_DEFS[r].protected);

/** The violence level at the start of season `turn`, as the season's end leaves it (season.ts). */
const violenceAt = (turn: number): number => (turn === 0 ? VIOLENCE_START : Math.round(Math.min(VIOLENCE_MAX, VIOLENCE_START + VIOLENCE_RISE * turn) * 100) / 100);

/** A seed's course, from the seed alone: the regions at each season's start, the named events told before it, the named event due. */
function courseOf(seed: number): { readonly start: readonly RtRegion[]; readonly told: number; readonly due: RegionId | null; readonly after: readonly RtRegion[]; readonly named: boolean }[] {
  let regions: readonly RtRegion[] = newRtGame(seed).regions;
  let told = 0;
  const out = [];
  for (let turn = 0; turn < SEASONS; turn++) {
    const level = NAMED_EVENT_LEVELS[told];
    const due = level !== undefined && violenceAt(turn) >= level ? (NAMED_EVENT_REGIONS[told] as RegionId) : null;
    const course = regionCourse(regions, seed, turn, violenceAt(turn), due);
    out.push({ start: regions, told, due, after: course.regions, named: course.named });
    if (course.named) told++;
    regions = course.regions;
  }
  return out;
}

/** The land of each region (no water), in order. */
const LAND_OF: Readonly<Record<RegionId, readonly number[]>> = Object.fromEntries(REGIONS.map((r) => [r, map.hexes.filter((h) => h.region === r && h.terrain !== 'water').map((h) => h.index)])) as unknown as Record<RegionId, readonly number[]>;

/** A piece of land of `region` for member `k` in season `turn`, and one next to it in the same region (or itself). */
function landIn(region: RegionId, k: number, turn: number): readonly [number, number] {
  const land = LAND_OF[region];
  const h = land[(k * 7 + turn * 3) % land.length] as number;
  const next = neighbours(h).find((n) => land.includes(n)) ?? h;
  const far = neighbours(next).find((n) => n !== h && land.includes(n) && !neighbours(h).includes(n)) ?? next;
  return [h, far === h ? next : far];
}

/** The regions whose window ends at the end of season `turn`: nobody may stand in them then. */
const closingAt = (step: { readonly start: readonly RtRegion[] }, turn: number): Set<RegionId> => new Set(step.start.filter((r) => r.status === 'threatened' && r.changeAt <= turn).map((r) => r.id));

type Household = 'at_home' | 'at_places' | 'on_ways' | 'on_lines';
const HOUSEHOLDS: readonly Household[] = ['at_home', 'at_places', 'on_ways', 'on_lines'];

/**
 * The state at the last tick of season `turn` for a household: the regions, the violence and the named
 * events of the seed's course; unity, food and the routine such that the season's end cannot fail for
 * them. The members stand in the region of the named event that is due, if one is, and otherwise spread
 * over every region in turn; never in a region whose window ends at this season's end (the safety check
 * would fail the season, which the rule lets happen, but then no course would be told).
 */
function stateFor(seed: number, turn: number, step: ReturnType<typeof courseOf>[number], household: Household): RtState {
  const fresh = withoutRoutine(newRtGame(seed));
  const s = patchRt(fresh, { tick: lastTickOf(turn), regions: step.start, violence: violenceAt(turn), namedEvents: step.told, unity: 95, disagreement: null, stock: { ...fresh.stock, larder: 500 } });
  if (household === 'at_home') return s;
  const closing = closingAt(step, turn);
  const members = s.members.map((m, k): RtMember => {
    let region: RegionId = step.due ?? (REGIONS[(k + turn) % REGIONS.length] as RegionId);
    if (closing.has(region)) region = 'home_valley';
    const [h, other] = landIn(region, k, turn);
    const threatened = step.start.filter((r) => r.status === 'threatened').map((r) => r.id);
    const base: RtMember = { ...m, role: 'feller', zone: centreOf(h), consent: k % 2 === 0 ? threatened : [], recall: k % 3 === 0 ? { from: threatened } : null, doing: 'walk_to_work', why: null };
    if (household === 'at_places') return { ...base, where: { kind: 'place', hex: h }, route: [], doing: 'fell' };
    if (household === 'on_ways') {
      const next = neighbours(h).find((n) => LAND_OF[region].includes(n)) ?? h;
      const order = { order: { kind: 'explore' as const, x: centreOf(other).x, y: centreOf(other).y }, stage: 'going' as const, waits: null, target: other, until: -1, consent: threatened };
      return next === h ? { ...base, where: { kind: 'place', hex: h }, route: [] } : { ...base, where: { kind: 'way', from: h, to: next, mm: 7000 }, route: [], order };
    }
    const overLand = other !== h && lineHexes(h, other).every((x) => map.hexes[x]?.terrain !== 'water');
    return overLand ? { ...base, where: { kind: 'line', from: h, to: other, mm: 9000 }, route: [] } : { ...base, where: { kind: 'place', hex: h }, route: [] };
  });
  const explored = household === 'on_ways' ? s.explored : allExplored(s).explored;
  return patchRt(s, { members, explored });
}

/** What a season's end told about the regions: the named event and the regions' changes, each with its region (not whom an alert concerns: that is the household's). */
const toldOf = (events: readonly RtEvent[]): string[] =>
  events.filter((e) => e.id.startsWith('nephilim_event_') || e.id.startsWith('region_')).map((e) => `${e.id}:${String(e.params.region)}`);

describe('rules section 11 and the review of step 22b (mutation C2): the regions’ course follows from the seed alone', () => {
  it(`is the same at every season’s end of ${SEASONS / 4} years on ${SEEDS.length} seeds, whoever stands where, whatever is explored and ordered, and reaches every named event and every region`, () => {
    for (const seed of SEEDS) {
      const course = courseOf(seed);
      // Every named event is told, and every region that can change comes under threat.
      expect(course.filter((c) => c.named)).toHaveLength(NAMED_EVENT_LEVELS.length);
      const threatened = new Set(course.flatMap((c) => c.after.filter((r) => r.status === 'threatened').map((r) => r.id)));
      expect([...threatened].sort()).toEqual([...CHANGEABLE].sort());
      let inNamed = 0;
      for (const [turn, step] of course.entries()) {
        let told: string[] | null = null;
        for (const household of HOUSEHOLDS) {
          const s = stateFor(seed, turn, step, household);
          const name = `seed ${seed}, season ${turn}, ${household}`;
          if (step.named && household === 'at_places' && !closingAt(step, turn).has(step.due as RegionId)) {
            // All eight stand at a place inside the named event's region as it falls.
            expect(s.members.every((m) => m.where.kind === 'place' && map.hexes[m.where.hex]?.region === step.due), name).toBe(true);
            inNamed++;
          }
          const r = endSeason(s);
          if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.failure)}`);
          expect(r.state.regions, name).toEqual(step.after);
          const events = toldOf(r.events);
          expect(events.some((e) => e.startsWith('nephilim_event_')), name).toBe(step.named);
          if (told === null) told = events;
          else expect(events, name).toEqual(told);
        }
      }
      // A named event that falls on a region whose window ends at that season's end finds nobody inside:
      // anybody there would fail the season. Every other one finds all eight there.
      const open = course.filter((c, turn) => c.named && !closingAt(c, turn).has(c.due as RegionId)).length;
      expect(inNamed, `seed ${seed}`).toBe(open);
      expect(open, `seed ${seed}`).toBeGreaterThanOrEqual(NAMED_EVENT_LEVELS.length - 1);
    }
  }, 300_000);
});
