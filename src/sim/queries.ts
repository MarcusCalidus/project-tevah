import { FOOD_PER_SEASON, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from './data/food.ts';
import { FORECAST_MAX_SEASONS } from './data/forecast.ts';
import { FIELD_CARE_FACTOR, SKILL_DEFS } from './data/skills.ts';
import { STAGE_DEFS } from './data/stages.ts';
import { SEASONS_PER_YEAR } from './data/time.ts';
import { DESIGN_PARAMETERS } from './data/design.ts';
import { currentStage, designMissingFor, sectionStages, stageAmount, stageFinished, stageList } from './design.ts';
import { DESIGN_SECTIONS, MEMBERS, SEASONS, SKILLS, TOOL_SETS } from './ids.ts';
import type { MaterialId, MemberId, RefusalReason, SectionId, SkillBranch, SkillId, StageId, ToolSet, UnityWord } from './ids.ts';
import { getMap } from './mapgen.ts';
import { doWork } from './resolve.ts';
import type { Output } from './resolve.ts';
import type { DesignValues, GameState, SeasonPlan } from './types.ts';
import { canFocus, normalizePlan, toolWordOf, unityWordOf } from './work.ts';
import { hexStatus, isSealed, seasonOf } from './world.ts';

/** Section 12: the word for the household's unity (the number is never shown). */
export function unityWord(state: GameState): UnityWord {
  return unityWordOf(state.unity);
}

/** Section 11: whether a hex lies in a `threatened` region (the interface warns before accepting an order there). */
export function isThreatened(state: GameState, hex: number): boolean {
  return hexStatus(state, hex) === 'threatened';
}

export interface SkillInfo {
  readonly skill: SkillId;
  readonly branch: SkillBranch;
  readonly requires: SkillId | null;
  readonly cost: number;
  readonly points: number;
  readonly learned: boolean;
  /** Can be chosen as `focusSkill` now. */
  readonly canFocus: boolean;
}

/** Section 6: every skill with its progress and whether it can be the focus. */
export function skillStatus(state: GameState): SkillInfo[] {
  return SKILLS.map((skill) => ({
    skill,
    branch: SKILL_DEFS[skill].branch,
    requires: SKILL_DEFS[skill].requires,
    cost: SKILL_DEFS[skill].cost,
    points: state.skillPoints[skill],
    learned: state.learned.includes(skill),
    canFocus: canFocus(state, skill),
  }));
}

export interface StageInfo {
  readonly stage: StageId;
  readonly section: SectionId;
  readonly skill: SkillId;
  readonly material: MaterialId;
  /** `null` while its design section (or the hull) is not set. */
  readonly amount: number | null;
  readonly built: number;
  readonly finished: boolean;
  readonly current: boolean;
  /**
   * Section 8: the sections that must still be set before the stage can be worked on, the hull
   * first; empty once it can be. The frame waits for the hull and the entrance (decision 91).
   */
  readonly designMissing: readonly SectionId[];
}

/** Section 7: the stages of the current design, with their progress; `current` marks the stage being built. */
export function stageStatus(state: GameState): StageInfo[] {
  const current = currentStage(state);
  return stageList(state.design).map((stage) => ({
    stage,
    section: STAGE_DEFS[stage].section,
    skill: STAGE_DEFS[stage].skill,
    material: STAGE_DEFS[stage].material,
    amount: stageAmount(state.design, stage),
    built: state.built[stage],
    finished: stageFinished(state, stage),
    current: stage === current,
    designMissing: designMissingFor(state.design, stage),
  }));
}

export interface Forecast {
  /** What each member's order is expected to produce this season (orders that are not possible count as `stay`). */
  readonly outputs: readonly Output[];
  /** Orders in the plan that are not possible, with the reason. */
  readonly refused: readonly { readonly member: MemberId; readonly reason: RefusalReason }[];
  /** How many season ends the food lasts, counting this one, if no more food came in after this season's work. */
  readonly foodSeasons: number;
  /**
   * Section 9: the crop that the household's fields are expected to give at the next harvest,
   * with `sown` and `tended` as they are after this season's work (and `field_care`). 0 in
   * `harvest` and `fallow`: the next harvest is then a year away and nothing is sown for it yet.
   */
  readonly expectedCrop: number;
  /** Section 9: season ends, counting this one, before the next harvest brings food in (sowing 2, growing 1, harvest 4, fallow 3). */
  readonly seasonsToHarvest: number;
  /** Section 9: whether the food in stock after this season's work lasts until the next harvest brings food in. */
  readonly foodLastsToHarvest: boolean;
  /**
   * Section 9: how many season ends the food lasts, counting this one, if the expected crop comes
   * in at the next harvest and nothing else does. The interface warns when it is short, seasons
   * before the household would run out.
   */
  readonly foodSeasonsWithCrop: number;
  /** Section 22: each set of tools that is `worn` or `blunt` now; the outputs are expected with the tools as they are. */
  readonly wornTools: readonly { readonly set: ToolSet; readonly condition: 'worn' | 'blunt' }[];
  /** The current stage after this season's work, and what it still needs. `null` when every stage is finished. */
  readonly stage: {
    readonly stage: StageId;
    readonly material: MaterialId;
    readonly amount: number | null;
    readonly built: number;
    readonly remaining: number | null;
    /** Section 8: the sections that must still be set before it can be worked on, the hull first (decision 91: the frame waits for the hull and the entrance). */
    readonly designMissing: readonly SectionId[];
  } | null;
  /** Years the build still takes at the pace of the last four seasons; `null` without four seasons of progress. */
  readonly yearsLeft: number | null;
  /**
   * Section 13 (decision 64): two or more `warn` orders of the plan are possible and the household
   * is not prepared for ridicule this season. A `prepare` evening planned for this season does not
   * count: it prepares for the seasons after it (section 12; `resolve.ts` halves a drop by the
   * preparation at the season's start).
   */
  readonly severalWarnUnprepared: boolean;
}

/** Every way to set the unset parameters of `section` in `design` (just `design` when none is unset). */
function choices(design: DesignValues, section: SectionId): DesignValues[] {
  let out: DesignValues[] = [design];
  for (const p of DESIGN_PARAMETERS) {
    if (p.section !== section || design[p.id] !== null) continue;
    out = out.flatMap((d) => p.options.map((option) => ({ ...d, [p.id]: option })));
  }
  return out;
}

/**
 * Sections 7 and 20: material all stages still need. A section that is not set is counted at the
 * most any of its options would need (with the other sections as they are), never at its commanded
 * values, so that the estimate tells nothing of them. A section's stages depend only on the hull
 * and on the section itself, so each section is taken at its most for each way the hull may be set.
 */
export function remainingMaterial(state: GameState): number {
  // Cached only for a design and built amounts that the core sealed, as world.ts does for path costs.
  const cacheable = isSealed(state.design) && isSealed(state.built);
  const cached = cacheable ? remainingCache.get(state.design)?.get(state.built) : undefined;
  if (cached !== undefined) return cached;
  const most = computeRemaining(state);
  if (cacheable) {
    const inner = remainingCache.get(state.design) ?? new WeakMap<GameState['built'], number>();
    inner.set(state.built, most);
    remainingCache.set(state.design, inner);
  }
  return most;
}

const remainingCache = new WeakMap<DesignValues, WeakMap<GameState['built'], number>>();

function computeRemaining(state: GameState): number {
  const left = (design: DesignValues, section: SectionId) =>
    sectionStages(design, section).reduce((sum, stage) => sum + Math.max(0, (stageAmount(design, stage) ?? 0) - state.built[stage]), 0);
  let most = 0;
  for (const hull of choices(state.design, 'hull')) {
    const total = DESIGN_SECTIONS.reduce((sum, section) => sum + Math.max(...choices(hull, section).map((d) => left(d, section))), 0);
    most = Math.max(most, total);
  }
  return most;
}

/** A forecast for a plan without resolving the season (no random draw is made). Pure. */
export function forecast(state: GameState, plan: SeasonPlan): Forecast {
  const work = doWork(state, normalizePlan(state, plan));
  const after = work.draft;
  const refused = work.report
    .filter((r) => r.id === 'order_refused')
    .map((r) => ({ member: r.params.member as MemberId, reason: r.params.reason as RefusalReason }));

  const kept = state.learned.includes('store_keeping');
  /** Season ends the food lasts from this season's end on; `crop` comes into the larder before the eating of season end `cropAt` (1 = this one). */
  const lasts = (crop: number, cropAt: number): number => {
    let larder = after.stock.larder;
    let stores = after.stock.stores;
    let seasons = 0;
    while (seasons < FORECAST_MAX_SEASONS) {
      if (seasons + 1 === cropAt) larder += crop;
      if (larder + stores < FOOD_PER_SEASON - 1e-9) break;
      const fromLarder = Math.min(FOOD_PER_SEASON, larder);
      larder -= fromLarder;
      stores = Math.max(0, stores - (FOOD_PER_SEASON - fromLarder));
      larder *= 1 - (kept ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE);
      stores *= 1 - (kept ? STORES_SPOILAGE_KEPT : STORES_SPOILAGE);
      seasons++;
    }
    return seasons;
  };
  const foodSeasons = lasts(0, 0);

  // Section 9: the next harvest after this season, and the crop the fields are expected to give then.
  const season = seasonOf(state.turn);
  const seasonsToHarvest = (SEASONS.indexOf('harvest') - SEASONS.indexOf(season) + SEASONS.length - 1) % SEASONS.length + 1;
  const growingNow = season === 'sowing' || season === 'growing';
  const map = getMap();
  const care = state.learned.includes('field_care') ? FIELD_CARE_FACTOR : 1;
  const expectedCrop = growingNow
    ? after.fields.reduce((sum, f) => {
        if (f.sown <= 0 || map.settlementFields.includes(f.hex)) return sum;
        return sum + f.sown * (1 + f.tended / f.sown) * (map.hexes[f.hex]?.fertility ?? 0) * care;
      }, 0)
    : 0;
  const foodLastsToHarvest = foodSeasons >= seasonsToHarvest;
  const foodSeasonsWithCrop = lasts(expectedCrop, seasonsToHarvest + 1);
  const wornTools = TOOL_SETS.flatMap((set) => {
    const condition = toolWordOf(state.tools[set]);
    return condition === 'sharp' ? [] : [{ set, condition }];
  });

  const current = currentStage(after);
  const amount = current ? stageAmount(after.design, current) : null;
  const stage = current
    ? {
        stage: current,
        material: STAGE_DEFS[current].material,
        amount,
        built: after.built[current],
        remaining: amount === null ? null : Math.max(0, amount - after.built[current]),
        designMissing: designMissingFor(after.design, current),
      }
    : null;

  const pace = state.recentBuilt.reduce((a, b) => a + b, 0);
  const yearsLeft =
    state.recentBuilt.length >= SEASONS_PER_YEAR && pace > 0 ? Math.round((remainingMaterial(state) / pace) * 10) / 10 : null;

  // Section 13 (decision 64): orders that are not possible are `stay` in `work.effective`. As in
  // resolution, preparation is read from the state at the season's start.
  const warners = MEMBERS.filter((m) => work.effective[m].order.task === 'warn').length;
  const severalWarnUnprepared = warners >= 2 && state.preparedUntil.ridicule < state.turn;

  return {
    outputs: work.outputs,
    refused,
    foodSeasons,
    expectedCrop,
    seasonsToHarvest,
    foodLastsToHarvest,
    foodSeasonsWithCrop,
    wornTools,
    stage,
    yearsLeft,
    severalWarnUnprepared,
  };
}
