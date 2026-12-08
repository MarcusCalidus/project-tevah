import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { inDangerFrom } from '../../../../src/sim/rt/danger.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { lineAhead, lineHexes } from '../../../../src/sim/rt/line.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtMember, RtState } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { allExplored, fedGame, member, patchRt, withMembers } from './helpers.ts';
import { BORDER_LINES, CHANGEABLE, CHANGE_AT, END, linePoints, map, reachTime } from './late-recall.ts';
import type { ZoneLine } from './late-recall.ts';

/*
 * Step 22e (the second review of step 22b, point 2): two regions under threat whose windows end apart. A
 * member who waited on a line in the later region was lost when the land at both ends of the line turned
 * `unsafe` first, though land outside the threat lay two ticks away: a line was left only at its ends.
 * Since step 22e a recalled member may leave a line where they stand, over the land under their point.
 *
 * The sweep: every straight line inside a zone that touches two regions that can change (122 of the 192
 * border lines, all in woods, in both directions), the member at points along it (`linePoints`); one of
 * the two regions (`first`) under threat with its window ending at tick END, the other (`second`) under
 * threat with its window ending with it, one season later, or two seasons later (then it comes under
 * threat at the end of the first's window, as the regions' course would bring it, and is `safe` until
 * then), each region first in turn; the recall 1, 3, 10, 30, 100, 300 or 600 ticks before END. (A
 * window ends only at a season's end, so two windows end together or a season or more apart.) To keep
 * it within a minute, each line, point, order and gap takes one of those numbers of ticks, in turn over
 * the cases in their order (`LEFTS_TWO`), and of these every fourth case is played (`TWO_SAMPLE`; four
 * and seven share no factor, so every number of ticks meets every kind of case). The reviewer's listed
 * cases (`REVIEWED`) are played as well. Every case is played tick by tick until the member is
 * home or stands outside both regions with nothing of them ahead (and the second is under threat), and
 * holds:
 * - nobody is ever on `unsafe` land;
 * - the planner finds a way out at the recall exactly where the tests' own search (`reachTime`, with the
 *   way over the land under the point) finds land outside the threat that can be reached leaving each
 *   region before its own window ends;
 * - whoever is lost is lost at the first window's end, had no such land within reach, and had no plan.
 */

/** The ticks before the first window's end at which the member is recalled. */
export const LEFTS_TWO: readonly number[] = [1, 3, 10, 30, 100, 300, 600];
/** The gaps between the two windows' ends, in seasons. */
export const GAPS: readonly number[] = [0, 1, 2];
const SEED = 3;
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;

/** A case: the line and the point on it, the region whose window ends first and the other, the gap in seasons, and the ticks left of the first window. */
export interface TwoCase {
  readonly line: Pick<ZoneLine, 'from' | 'to' | 'zone'>;
  readonly mm: number;
  readonly first: RegionId;
  readonly second: RegionId;
  readonly gap: number;
  readonly left: number;
}

export const nameOfTwo = (c: TwoCase): string => `line ${c.line.from}-${c.line.to} at ${c.mm}, ${c.first} ends at ${END}, ${c.second} ${c.gap} seasons later, ${c.left} ticks left`;

/** Every line that touches two regions that can change, with the two regions. */
export const TWO_LINES: readonly { readonly line: ZoneLine; readonly regions: readonly [RegionId, RegionId] }[] = BORDER_LINES.flatMap((line) => {
  const regions = [...new Set(lineHexes(line.from, line.to).map(regionOf))].filter((r) => CHANGEABLE.includes(r)).sort();
  return regions.length === 2 ? [{ line, regions: [regions[0] as RegionId, regions[1] as RegionId] as const }] : [];
});

/** Of the cases in their order, every `TWO_SAMPLE`th is played (the first, the fifth, ...): the sweep's fixed rule of sampling, to keep it within a minute. */
export const TWO_SAMPLE = 4;

/** The cases of the sweep: every line of `TWO_LINES`, point, order of the two regions and gap, each with one number of ticks left in turn; of those every `TWO_SAMPLE`th. */
export function twoCases(): TwoCase[] {
  const out: TwoCase[] = [];
  let k = 0;
  for (const { line, regions } of TWO_LINES) {
    for (const mm of linePoints(line.from, line.to)) {
      for (const [first, second] of [regions, [regions[1], regions[0]] as const]) {
        for (const gap of GAPS) {
          // With both windows ending together the order of the two does not matter.
          if (gap === 0 && first !== regions[0]) continue;
          out.push({ line, mm, first, second, gap, left: LEFTS_TWO[k++ % LEFTS_TWO.length] as number });
        }
      }
    }
  }
  return out.filter((_, k) => k % TWO_SAMPLE === 0);
}

/** The reviewer's cases (the second review of step 22b, `sampled.log`): the 25 of his 109 that he listed, 17 of them distinct. Zone points as he set them. */
const Z18 = { x: 385000, y: 20208 };
const Z19 = { x: 390000, y: 28868 };
const Z90 = { x: 385000, y: 37529 };
const R: [number, number, number, RegionId, RegionId, number, { x: number; y: number }][] = [
  [18, 43, 11548, 'upper_river', 'eastern_plain', 3, Z18],
  [18, 43, 17320, 'upper_river', 'eastern_plain', 8, Z18],
  [18, 43, 18021, 'upper_river', 'eastern_plain', 3, Z18],
  [18, 43, 16621, 'eastern_plain', 'upper_river', 3, Z18],
  [18, 43, 18021, 'eastern_plain', 'upper_river', 8, Z18],
  [18, 43, 23095, 'eastern_plain', 'upper_river', 3, Z18],
  [18, 43, 17320, 'eastern_plain', 'upper_river', 3, Z18],
  [18, 43, 22394, 'eastern_plain', 'upper_river', 8, Z18],
  [18, 43, 23444, 'eastern_plain', 'upper_river', 3, Z18],
  [18, 43, 11548, 'upper_river', 'eastern_plain', 3, Z18],
  [18, 43, 17320, 'upper_river', 'eastern_plain', 8, Z18],
  [18, 43, 18021, 'upper_river', 'eastern_plain', 3, Z18],
  [19, 67, 10847, 'eastern_plain', 'upper_river', 30, Z19],
  [19, 67, 11897, 'eastern_plain', 'upper_river', 8, Z19],
  [19, 67, 23094, 'eastern_plain', 'upper_river', 3, Z19],
  [19, 67, 23095, 'eastern_plain', 'upper_river', 30, Z19],
  [19, 67, 25000, 'eastern_plain', 'upper_river', 8, Z19],
  [19, 67, 10847, 'eastern_plain', 'upper_river', 30, Z19],
  [19, 67, 11897, 'eastern_plain', 'upper_river', 8, Z19],
  [19, 67, 23094, 'eastern_plain', 'upper_river', 3, Z19],
  [19, 67, 23095, 'eastern_plain', 'upper_river', 30, Z19],
  [19, 67, 25000, 'eastern_plain', 'upper_river', 8, Z19],
  [19, 90, 10583, 'eastern_plain', 'upper_river', 8, Z90],
  [19, 90, 15000, 'eastern_plain', 'upper_river', 3, Z90],
  [19, 90, 25000, 'eastern_plain', 'upper_river', 30, Z90],
];
/** The reviewer's listed cases, each once (17): the first region's window ending at END, the second's a season later, recalled 3, 8 or 30 ticks before END. */
export const REVIEWED: readonly TwoCase[] = [...new Map(R.map(([from, to, mm, first, second, left, zone]) => [`${from}-${to}-${mm}-${first}-${left}`, { line: { from, to, zone }, mm, first, second, gap: 1, left }])).values()];

const base = ((): RtState => allExplored(fedGame(SEED, 1e6)))();

/** The state of a case at the recall (before it): Shem a feller on the line, both regions as the case sets them, every other region safe. */
export function twoState(c: TwoCase): RtState {
  const second = c.gap < 2 ? { status: 'threatened' as const, changeAt: CHANGE_AT + c.gap } : { status: 'safe' as const, changeAt: -1 };
  const regions = base.regions.map((r) => (r.id === c.first ? { ...r, status: 'threatened' as const, changeAt: CHANGE_AT, named: false } : r.id === c.second ? { ...r, ...second, named: false } : { ...r, status: 'safe' as const, changeAt: -1, named: false }));
  const alerting = regions.filter((r) => r.status === 'threatened').map((r) => r.id);
  const s = withMembers(patchRt(base, { tick: END - c.left, violence: 0, regions, alerts: alerting.map((region) => ({ region, members: [] })) }), {
    shem: { where: { kind: 'line', from: c.line.from, to: c.line.to, mm: c.mm }, route: [], role: 'feller', zone: c.line.zone, load: null, job: { claim: null, walkTicks: 0, field: -1 }, doing: 'walk_to_work', why: null },
  });
  return patchRt(s, { alerts: alerting.map((region) => ({ region, members: inDangerFrom(s, region) })) });
}

/** The hexes the member's walk still leads through. */
function ahead(m: RtMember): number[] {
  if (m.where.kind === 'place') return [m.where.hex, ...m.route];
  if (m.where.kind === 'line') return [...lineAhead(m.where.from, m.where.to, m.where.mm), ...m.route];
  if (m.where.kind === 'off_line') return [hexOfMember(m), ...m.route];
  return [hexOfMember(m), m.where.to, ...m.route];
}

/** Plays a case: 'lost' or 'out'. */
export function playTwo(c: TwoCase): 'lost' | 'out' {
  const name = nameOfTwo(c);
  const before = twoState(c);
  const recalled = act(before, { type: 'recall', members: ['shem'] });
  if (!recalled.ok) throw new Error(`${name}: recall refused, ${recalled.reason}`);
  let s = recalled.state;
  const reach = reachTime(before, before.members.find((m) => m.id === 'shem')?.where as RtMember['where']);
  const w = working(s);
  const planned = escape(w, w.members.find((x) => x.id === 'shem') as WorkingMember) !== null;
  const inThreat = (st: RtState, h: number): boolean => st.regions.find((r) => r.id === regionOf(h))?.status === 'threatened';
  const fromThreat = inThreat(before, hexOfMember(member(before, 'shem')));
  // The planner and the tests' own search agree exactly.
  const within = Number.isFinite(reach);
  if (fromThreat && planned !== within) expect({ planned, reach }, name).toEqual({ planned: within, reach });
  const last = END + (c.gap + 2) * SEASON_TICKS;
  while (s.tick < last) {
    const r = tick(s);
    if (!r.ok) {
      // Lost: only where the window of a region he was in ends, and only where nothing was within reach.
      const region = (r.failure.params as { readonly region?: RegionId }).region;
      expect(r.failure.id, name).toBe('member_in_danger');
      expect([c.first, c.second], name).toContain(region);
      expect(s.tick + 1, name).toBe(region === c.first ? END : END + c.gap * SEASON_TICKS);
      expect(fromThreat, name).toBe(true);
      if (within) expect(reach, `${name}: lost though land outside was within reach`).toBe(Infinity);
      expect(planned, `${name}: lost on a way the planner found`).toBe(false);
      return 'lost';
    }
    s = r.state;
    // The second region comes under threat as the first turns unsafe, where the case says so (the course would).
    if (c.gap === 2 && s.tick === END) {
      const regions = s.regions.map((x) => (x.id === c.second ? { ...x, status: 'threatened' as const, changeAt: CHANGE_AT + 2 } : x));
      s = patchRt(s, { regions, alerts: [...s.alerts, { region: c.second, members: [] }] });
      s = patchRt(s, { alerts: s.alerts.map((a) => ({ region: a.region, members: inDangerFrom(s, a.region) })) });
    }
    const m = member(s, 'shem');
    const here = s.regions.find((x) => x.id === regionOf(hexOfMember(m)))?.status;
    if (here === 'unsafe') expect(here, `${name}: on unsafe land at ${s.tick}`).not.toBe('unsafe');
    const home = m.where.kind === 'place' && m.where.hex === map.home;
    const settled = (c.gap < 2 || s.tick >= END) && !ahead(m).some((h) => regionOf(h) === c.first || regionOf(h) === c.second);
    if (home || settled) return 'out';
  }
  return 'out';
}

/** The test of a share of the sweep. */
export function describeTwo(title: string, cases: () => readonly TwoCase[], pinned: { readonly cases: number; readonly lost: number }): void {
  describe(`step 22e: two regions under threat whose windows end apart, ${title}`, () => {
    it('loses nobody who had land outside the threat within reach, puts nobody on unsafe land, and plans a way out exactly where there is one', () => {
      const played = cases().map(playTwo);
      expect({ cases: played.length, lost: played.filter((p) => p === 'lost').length }).toEqual(pinned);
    }, 300_000);
  });
}
