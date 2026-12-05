import { START_LARDER, START_STORES } from './data/food.ts';
import { START_EXPLORED_RADIUS } from './data/map.ts';
import { TOOL_FULL } from './data/tools.ts';
import { UNITY_START } from './data/unity.ts';
import { VIOLENCE_START } from './data/violence.ts';
import { emptyDesign } from './design.ts';
import { HEX_COUNT, hexesWithin } from './hex.ts';
import { MEMBERS, PRACTICE_GROUPS, REGIONS, SKILLS, STAGES, TOOL_SETS } from './ids.ts';
import type { PracticeGroup, SkillId, StageId, ToolSet } from './ids.ts';
import { getMap } from './mapgen.ts';
import type { GameState } from './types.ts';
import { deepFreeze } from './world.ts';

/** Section 2: the hexes explored at the start: within START_EXPLORED_RADIUS steps of `home`, and the ark's footprint. */
export function startExplored(): ReadonlySet<number> {
  const map = getMap();
  return new Set([...hexesWithin(map.home, START_EXPLORED_RADIUS), ...map.arkFootprint]);
}

/**
 * A new game at turn 0 (sowing of year 1). The map is the same for every seed; the seed drives
 * the events. The commission is in `lastEvents`.
 */
export function newGame(seed: number): GameState {
  const map = getMap();
  const start = startExplored();
  const explored = Array.from({ length: HEX_COUNT }, (_, i) => (start.has(i) ? 1 : 0));
  const zeros = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  return deepFreeze({
    seed: Math.floor(Math.abs(seed)) >>> 0,
    turn: 0,
    complete: false,
    members: MEMBERS.map((id) => ({ id, practice: zeros<PracticeGroup>(PRACTICE_GROUPS), position: map.home })),
    stock: { logs: 0, beams: 0, rawTar: 0, pitch: 0, larder: START_LARDER, stores: START_STORES },
    tools: Object.fromEntries(TOOL_SETS.map((set) => [set, TOOL_FULL])) as Record<ToolSet, number>,
    piles: [],
    timber: map.hexes.map((h) => h.fullTimber),
    fields: map.fields.map((hex) => ({ hex, sown: 0, tended: 0 })),
    explored,
    regions: REGIONS.map((id) => ({ id, status: 'safe', safeAfter: -1, named: false })),
    violence: VIOLENCE_START,
    namedEvents: 0,
    unity: UNITY_START,
    worshipNeglect: 0,
    restNeglect: 0,
    lastWorship: 'none',
    nextTopic: 0,
    preparedUntil: { ridicule: -1, violence: -1 },
    disagreement: null,
    lamechDeathTurn: -1,
    lastWarnTurn: -1,
    smithOfferTold: false,
    skillPoints: zeros<SkillId>(SKILLS),
    learned: [],
    design: emptyDesign(),
    passed: [],
    built: zeros<StageId>(STAGES),
    recentBuilt: [],
    lastReport: [],
    lastEvents: [{ id: 'commission', params: {} }],
  });
}
