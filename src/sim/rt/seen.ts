import { PRACTICE_LEVELS } from '../data/household.ts';
import { TOOL_LEVELS } from '../data/tools.ts';
import { UNITY_LEVELS } from '../data/unity.ts';
import { PRACTICE_GROUPS, TOOL_SETS } from '../ids.ts';
import type { PracticeGroup, ToolSet } from '../ids.ts';
import { practiceLevel, toolWordOf, unityWordOf } from '../work.ts';
import { deepFreeze, isSealed } from '../world.ts';
import { seasonIndexOf } from './time.ts';
import type { RtRegion, RtState } from './types.ts';

/*
 * Rules section 17 and tier 1 section 21 (step 22c): the state as the player sees it. What the view
 * tells about food and what a member's role brings in a season (food.ts, outlook.ts) is worked out from
 * this alone, so that nothing hidden can move it: two states that are equal in everything the view
 * shows give the same `seenState`, field for field, wherever the outlook and the forecast read it.
 */

/** The lowest value of each word of unity and of the tools, and of each practice level: any value in its band gives the same factor (work.ts). */
const unityOf = (unity: number): number => UNITY_LEVELS.find((l) => l.word === unityWordOf(unity))?.min ?? 0;
const toolOf = (condition: number): number => TOOL_LEVELS.find((l) => l.word === toolWordOf(condition))?.min ?? 0;
const practiceOf = (points: number): number => PRACTICE_LEVELS[practiceLevel(points)]?.points ?? 0;

/** The regions with their state only (their times are hidden), sealed once for each list of regions the core sealed, so that the ways made from them are cached by identity (draft.ts `networkOf`). */
const seenRegions = new WeakMap<RtState['regions'], RtState['regions']>();
function regionsSeen(regions: RtState['regions']): RtState['regions'] {
  const known = seenRegions.get(regions);
  if (known) return known;
  const out: RtState['regions'] = deepFreeze(regions.map((r): RtRegion => ({ id: r.id, status: r.status, changeAt: -1, named: false })));
  if (isSealed(regions)) seenRegions.set(regions, out);
  return out;
}

/**
 * The state with every value the view hides replaced by one that tells nothing beyond the view
 * (rules section 17): unity by the lowest value of its word, each set of tools by the lowest condition
 * of its word, each member's practice by the lowest points of its level, what lies on land that is not
 * explored by nothing, the regions' times by none, being prepared by this season's yes or no, and the
 * seed, the violence level, the named events told, the seasons of the last warnings and of Lamech's
 * death, the routine's times and counting, the counts of neglect, the season's hidden yes-or-no values
 * and what a member's loop remembers (`job`, the route ahead, an errand's target and time there, where
 * a recall came from) by fixed values. Not frozen; the caller works on a copy of it (`working`).
 */
export function seenState(state: RtState): RtState {
  const season = seasonIndexOf(state.tick);
  const explored = state.explored;
  const seen = (hex: number): boolean => explored[hex] === 1;
  return {
    ...state,
    seed: 0,
    members: state.members.map((m) => ({
      ...m,
      practice: Object.fromEntries(PRACTICE_GROUPS.map((g) => [g, practiceOf(m.practice[g])])) as Record<PracticeGroup, number>,
      route: [],
      // Decision 203: whether a load of food is the crop going home or food from the larder going to the
      // ark is kept (`storesLoad`): the player saw where it was taken up and sees where it goes.
      job: { claim: null, walkTicks: 0, field: m.load?.cargo === 'food' ? m.job.field : -1 },
      order: m.order ? { ...m.order, target: -1, until: -1 } : null,
      lastWarnSeason: -1,
      recall: m.recall ? { from: [] } : null,
    })),
    tools: Object.fromEntries(TOOL_SETS.map((set) => [set, toolOf(state.tools[set])])) as Record<ToolSet, number>,
    piles: state.piles.filter((p) => seen(p.hex)),
    timber: state.timber.map((logs, hex) => (seen(hex) ? logs : 0)),
    fields: state.fields.filter((f) => seen(f.hex)),
    regions: regionsSeen(state.regions),
    routine: { ...state.routine, worshipKept: false, lastSeason: -1, callDue: -1, ends: -1 },
    violence: 0,
    namedEvents: 0,
    unity: unityOf(state.unity),
    worshipNeglect: 0,
    restNeglect: 0,
    preparedUntil: { ridicule: state.preparedUntil.ridicule >= season ? season : -1, violence: state.preparedUntil.violence >= season ? season : -1 },
    ridiculed: false,
    nearSettlement: false,
    lamechDeathSeason: -1,
    lastWarnSeason: -1,
  };
}
