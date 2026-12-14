import { describe, expect, it } from 'vitest';
import { rt, rtEngine } from '../../../src/sim/index.ts';
import type { RtFoodForecast } from '../../../src/sim/index.ts';
import { CAREFUL, CARELESS } from '../../../tools/campaign/rt-policy.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';

/*
 * Step 22c (rules section 8): the view's food forecast never says the food lasts until the next harvest
 * when a household that goes on as it does then runs out (`food_out`) before that harvest: at none of the
 * season ends the forecast counts (`seasonsToHarvest`, the meal at the harvest's own end being the
 * crop's). Played with the careful player and with few_farmers, who is built to run out of food, over
 * several years of seeded campaigns. A failure returns the campaign to a restore point; the forecasts of
 * the seasons after that point are made again on the way back.
 */

const S = rt.SEASON_TICKS;

interface Said {
  readonly season: number;
  readonly food: RtFoodForecast;
}

/** Plays a campaign and returns every forecast said at a season's start, with each `food_out` and the forecasts standing when it came. */
function play(policyName: string, seed: number, years: number) {
  const policy = policyName === 'careful' ? CAREFUL : CARELESS.find((p) => p.name === policyName);
  if (!policy) throw new Error(policyName);
  let said: Said[] = [];
  let all = 0;
  let lasting = 0;
  const jumps: { tick: number; standing: Said[] }[] = [];
  let last = -1;
  const run = playRun(
    tickRunDriver(policy, () => ({
      tick(before) {
        // A tick before the last one played: a failure came at the last one, and the campaign went back.
        if (last >= 0 && before.tick < last) {
          jumps.push({ tick: last, standing: said });
          const back = rt.seasonIndexOf(before.tick);
          said = said.filter((x) => x.season < back);
        }
        last = before.tick + 1;
        if (before.tick % S !== 0) return;
        const food = rtEngine.view(before).food;
        said = [...said.filter((x) => x.season !== before.tick / S), { season: before.tick / S, food }];
        all++;
        if (food.foodLastsToHarvest) lasting++;
      },
    })),
    seed,
    years * 4,
  ).record;
  return { run, jumps, all, lasting };
}

describe('step 22c: the food forecast against seeded campaigns', () => {
  it.each([
    ['few_farmers', 1, 6],
    ['few_farmers', 2, 6],
    ['few_farmers', 5, 6],
    ['careful', 1, 6],
    ['careful', 2, 6],
  ] as const)('%s, seed %i, %i years: never says the food lasts when it runs out before the harvest', { timeout: 120_000 }, (policy, seed, years) => {
    const { run, jumps, all, lasting } = play(policy, seed, years);
    expect(all).toBeGreaterThanOrEqual(years * 4);
    expect(lasting).toBeGreaterThan(0);
    let outs = 0;
    for (const f of run.failures) {
      if (f.kind !== 'food_out' || f.tick === undefined) continue;
      outs++;
      const at = jumps.find((j) => j.tick === f.tick);
      expect(at, `the failure at ${f.tick} was seen`).toBeDefined();
      const failed = rt.seasonIndexOf(f.tick);
      for (const x of at?.standing ?? []) {
        // The meals the forecast covers: the season ends from its own to the last before the harvest's.
        const covered = failed >= x.season && failed < x.season + x.food.seasonsToHarvest;
        if (covered) expect(x.food.foodLastsToHarvest, `said at season ${x.season}, food_out at tick ${f.tick}`).toBe(false);
      }
    }
    if (policy === 'few_farmers') expect(outs).toBeGreaterThan(0);
    else expect(outs).toBe(0);
  });
});
