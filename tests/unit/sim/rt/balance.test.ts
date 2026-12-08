import { describe, expect, it } from 'vitest';
import { CROP_LOAD, FELL_MIN_LOGS, HAUL_LOAD, RT_WORK_FACTOR, SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { BASE_WORK, FELL_FACTOR } from '../../../../src/sim/data/work.ts';
import { TASKS } from '../../../../src/sim/ids.ts';
import type { TaskId } from '../../../../src/sim/ids.ts';
import { TASK_OF, workPerTick } from '../../../../src/sim/rt/labour.ts';
import { practiceMultiplier, skillFactor, teamFactor, toolFactor, unityFactorOf } from '../../../../src/sim/work.ts';
import { fedGame } from './helpers.ts';
import { ZERO } from './tier1.ts';

/*
 * The lead's balance of step 22b and balance pass 4 (rules section 9): the tick engine's own factor on
 * work by task, and the hauler's load. crafts.test.ts and loops.test.ts hold a whole season of each task in ticks against
 * tier 1's season times its factor.
 */

const PLACE_TASKS = [...new Set(Object.values(TASK_OF))] as TaskId[];

describe('the lead’s balance of step 22b: work by task and the load', () => {
  it('gives 1.5 for every task but farming, which stays at tier 1’s rate (balance pass 4; until then 1.5 for farming and 3 for the tar’s three tasks and for storing)', () => {
    for (const t of TASKS) expect(RT_WORK_FACTOR[t], t).toBe(t === 'farm' ? 1 : 1.5);
    expect(PLACE_TASKS.sort()).toEqual(['boil_tar', 'coat', 'farm', 'fell', 'gather_tar', 'hew', 'join', 'store']);
  });

  it('multiplies a tick of work by the task’s factor, once, on top of tier 1’s rate', () => {
    for (const s of [fedGame(1), { ...fedGame(1), unity: 70, learned: ['felling_craft', 'carpentry', 'tar_boiling'] as const, tools: { felling: 40, shaping: 10 } }]) {
      for (const t of PLACE_TASKS) {
        const tier1 = practiceMultiplier(0) * teamFactor(1) * unityFactorOf(s.unity) * skillFactor(s, t) * toolFactor(s, t);
        expect(workPerTick(s, ZERO, t, 1) * SEASON_TICKS, t).toBeCloseTo(BASE_WORK * RT_WORK_FACTOR[t] * tier1, 12);
      }
    }
  });

  it('carries 45 logs or raw tar in a hauler’s load and 30 food in a farmer’s; a feller seeks a piece with a season’s work for one at the new rate', () => {
    expect(HAUL_LOAD).toBe(45);
    expect(CROP_LOAD).toBe(30);
    expect(FELL_MIN_LOGS).toBe(BASE_WORK * FELL_FACTOR * 1.5);
  });
});
