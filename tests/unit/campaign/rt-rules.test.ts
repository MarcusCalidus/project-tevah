import { describe, expect, it } from 'vitest';
import { rt } from '../../../src/sim/index.ts';
import { SKILL_DEFS } from '../../../src/sim/data/skills.ts';
import * as food from '../../../src/sim/data/food.ts';
import * as rtData from '../../../src/sim/data/rt.ts';
import * as skills from '../../../src/sim/data/skills.ts';
import * as strategy from '../../../src/sim/data/strategy.ts';
import * as tools from '../../../src/sim/data/tools.ts';
import * as warning from '../../../src/sim/data/warning.ts';
import * as work from '../../../src/sim/data/work.ts';
import { ROLE_TASKS, RT_WORK_FACTOR, RULES, SKILL_PRACTICE, seasonWork } from '../../../tools/campaign/rt-rules.ts';

/*
 * The careful player's copy of the rule values (tools/campaign/rt-rules.ts) is held to src/sim/data: when the balance
 * pass changes a value there, this fails until the copy follows. The harness itself may import only src/sim/index.ts.
 */

const SOURCE: Readonly<Record<keyof typeof RULES, number>> = {
  BASE_WORK: work.BASE_WORK,
  FELL_FACTOR: work.FELL_FACTOR,
  HEW_FACTOR: work.HEW_FACTOR,
  JOIN_FACTOR: work.JOIN_FACTOR,
  GATHER_FACTOR: work.GATHER_FACTOR,
  BOIL_FACTOR: work.BOIL_FACTOR,
  COAT_FACTOR: work.COAT_FACTOR,
  STORE_FACTOR: work.STORE_FACTOR,
  HAUL_LOAD: rtData.HAUL_LOAD,
  WALK_MM_PER_TICK: rtData.WALK_MM_PER_TICK,
  LOADED_PACE: rtData.LOADED_PACE,
  STORE_RESERVE: rtData.STORE_RESERVE,
  WOOD_ZONE_REACH_MM: rtData.WOOD_ZONE_REACH_MM,
  TAR_ZONE_REACH_MM: rtData.TAR_ZONE_REACH_MM,
  FIELD_ZONE_REACH_MM: rtData.FIELD_ZONE_REACH_MM,
  EVENING_TICKS: rtData.EVENING_TICKS,
  TALK_TICKS: rtData.TALK_TICKS,
  EXPLORE_REACH_MM: rtData.EXPLORE_REACH_MM,
  FOOD_PER_SEASON: food.FOOD_PER_SEASON,
  LARDER_SPOILAGE: food.LARDER_SPOILAGE,
  LARDER_SPOILAGE_KEPT: food.LARDER_SPOILAGE_KEPT,
  STORES_SPOILAGE: food.STORES_SPOILAGE,
  STORES_SPOILAGE_KEPT: food.STORES_SPOILAGE_KEPT,
  SOWN_MAX: food.SOWN_MAX,
  FIELD_CARE_FACTOR: skills.FIELD_CARE_FACTOR,
  FARM_FACTOR: work.FARM_FACTOR,
  TEAM_STEP: work.TEAM_STEP,
  TEAM_MAX: work.TEAM_MAX,
  HARVEST_FACTOR: food.HARVEST_FACTOR,
  STORES_TARGET: food.STORES_TARGET,
  SMITH_PRICE: tools.SMITH_PRICE,
  WARN_REMINDER_SEASONS: warning.WARN_REMINDER_SEASONS,
  REFERENCE_FOOD_MARGIN: strategy.REFERENCE_FOOD_MARGIN,
};

describe('the careful player of the engine in ticks reasons with the rules as they are', () => {
  it('every mirrored rule value equals its source', () => {
    expect(Object.keys(RULES).sort()).toEqual(Object.keys(SOURCE).sort());
    for (const key of Object.keys(SOURCE) as (keyof typeof RULES)[]) expect({ key, value: RULES[key] }).toEqual({ key, value: SOURCE[key] });
  });

  it("the tick engine's factor on each task's work equals its source, and a season's work is BASE_WORK times it", () => {
    expect(RT_WORK_FACTOR).toEqual(rtData.RT_WORK_FACTOR);
    for (const task of Object.keys(rtData.RT_WORK_FACTOR) as (keyof typeof rtData.RT_WORK_FACTOR)[]) {
      expect({ task, work: seasonWork(task) }).toEqual({ task, work: work.BASE_WORK * rtData.RT_WORK_FACTOR[task] });
    }
    // FELL_MIN_LOGS (data/rt.ts) is a season's felling for one member: the policy's season of felling is the same.
    expect(seasonWork('fell') * RULES.FELL_FACTOR).toBe(rtData.FELL_MIN_LOGS);
  });

  it("every skill's practice tasks are those of SKILL_DEFS", () => {
    expect(Object.keys(SKILL_PRACTICE).sort()).toEqual(Object.keys(SKILL_DEFS).sort());
    for (const [skill, def] of Object.entries(SKILL_DEFS)) expect({ skill, tasks: SKILL_PRACTICE[skill as keyof typeof SKILL_PRACTICE] }).toEqual({ skill, tasks: def.practiceTasks });
  });

  it("every role has its loop's tasks, the role's own first", () => {
    expect(Object.keys(ROLE_TASKS).sort()).toEqual([...rt.ROLES].sort());
    expect(ROLE_TASKS.feller[0]).toBe('fell');
    expect(ROLE_TASKS.farmer[0]).toBe('farm');
    expect(ROLE_TASKS.pitch_worker).toEqual(['boil_tar', 'coat']);
  });
});
