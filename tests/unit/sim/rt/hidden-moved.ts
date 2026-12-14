import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { practiceLevel, toolWordOf, unityWordOf } from '../../../../src/sim/work.ts';

/*
 * Rules section 17: the values the view hides, moved inside what the view tells of them, for the tests
 * that hold an answer to what the player sees (staycost.test.ts, from step 22g; stay-rest.test.ts, step
 * 22i).
 */

/** The highest value from `value` up (in steps of `step`, to `max`) that `band` puts in the same band: a hidden value moved inside its word or level. */
function topOf(value: number, band: (v: number) => unknown, step: number, max: number): number {
  const b = band(value);
  let v = value;
  while (v + step <= max && band(v + step) === b) v += step;
  return v;
}

/** Every value the view hides moved, one at a time and all at once, each inside what the view tells of it (rules section 17). */
export function hiddenMoved(s: RtState): [string, RtState][] {
  const season = Math.floor(s.tick / SEASON_TICKS);
  const prepared = (until: number) => (until >= season ? until + 30 : until - 7);
  const warned = (m: RtState['members'][number]) => ({ lastWarnSeason: m.lastWarnSeason - 5 });
  const practised = (m: RtState['members'][number]) => ({ practice: Object.fromEntries(Object.entries(m.practice).map(([g, p]) => [g, topOf(p, practiceLevel, 0.25, p + 50)])) as typeof m.practice });
  const moved: [string, Partial<RtState>][] = [
    ['unity', { unity: topOf(s.unity, unityWordOf, 0.25, 100) }],
    ['seed', { seed: s.seed + 977 }],
    ['violence', { violence: s.violence + 3 }],
    ['last warning', { lastWarnSeason: s.lastWarnSeason - 5, members: s.members.map((m) => ({ ...m, ...warned(m) })) }],
    ['unsafe regions’ times', { regions: s.regions.map((r) => (r.status === 'unsafe' ? { ...r, changeAt: r.changeAt + 5 } : r)) }],
    ['prepared', { preparedUntil: { ridicule: prepared(s.preparedUntil.ridicule), violence: prepared(s.preparedUntil.violence) } }],
    ['neglect', { worshipNeglect: s.worshipNeglect + 3, restNeglect: s.restNeglect + 2 }],
    ['named events', { namedEvents: s.namedEvents + 1 }],
    ['practice', { members: s.members.map((m) => ({ ...m, ...practised(m) })) }],
    ['tools', { tools: Object.fromEntries(Object.entries(s.tools).map(([set, c]) => [set, topOf(c, toolWordOf, 0.25, 100)])) as typeof s.tools }],
  ];
  const all: RtState = { ...s, ...Object.assign({}, ...moved.map(([, change]) => change)), members: s.members.map((m) => ({ ...m, ...warned(m), ...practised(m) })) };
  return [...moved.map(([name, change]): [string, RtState] => [name, { ...s, ...change }]), ['all at once', all]];
}
