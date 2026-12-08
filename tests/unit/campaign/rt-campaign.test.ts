import { beforeAll, describe, expect, it } from 'vitest';
import type { RunRecord } from '../../../tools/campaign/types.ts';
import { getMap, rt } from '../../../src/sim/index.ts';
import type { MemberId, RtAction, RtEvent, RtState } from '../../../src/sim/index.ts';
import { CAREFUL, CARELESS, internals } from '../../../tools/campaign/rt-policy.ts';
import type { PolicyDef } from '../../../tools/campaign/rt-policy.ts';
import { RT_QUICK_DEFAULTS, carefulRuns, playPast, rtQuickChecks, sameTwice } from '../../../tools/campaign/rt-quick.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';

/*
 * Step 22, part 2: the driver of the engine in ticks plays a campaign with its restore points (rules section 13); the
 * careful player answers every alert with a recall (rules section 11); the careless policies of rules section 19 reach
 * their failures and play on after them; the quick checks of `npm run campaign -- --quick` for the engine in ticks.
 */

const SEASON = rt.SEASON_TICKS;
const YEAR = 4 * SEASON;
const map = getMap();

const careless = (name: string): PolicyDef => {
  const p = CARELESS.find((x) => x.name === name);
  if (!p) throw new Error(name);
  return p;
};

describe('the driver goes back to the restore point a failure names, and the run goes on', () => {
  // few_farmers on seed 1: food_out at the end of year 3's `harvest` (tick 5999; the values of candidate A, 2026-12-08).
  // Back at the start of that season the careful player cannot feed the household in time and fails again at the same
  // tick; the run then takes the earliest point the panel offers (the start of year 2) and plays on.
  let run: RunRecord;
  beforeAll(() => {
    run = playRun(tickRunDriver(careless('few_farmers')), 1, 12).record;
  }, 120_000);

  it('records the failure, its replay and the points it went back to', () => {
    expect(run.failures).toEqual([
      { turn: 9, kind: 'food_out', step: 'plan', tick: 5999, back: 5400, unexpected: false },
      { turn: 9, kind: 'food_out', step: 'restart', tick: 5999, back: YEAR, unexpected: false },
    ]);
    expect(run.failureCounts.food_out).toBe(2);
    expect(run.stopReason).toBe('turn_limit');
    expect(run.stuck).toBeNull();
  });

  it('takes the units played before the point returned to out of the record, and counts the ticks played again', () => {
    // The record holds each season once, as it stands after the last return: the bands add up to the run.
    expect(run.bands.reduce((sum, b) => sum + b.seasons, 0)).toBe(run.finishTurn);
    expect(run.finishTurn).toBe(12);
    expect(run.rt?.ticks).toBe(12 * SEASON);
    // The ticks to the failure, a season from its start again, then from the start of year 2 to the end of the twelve seasons.
    const failed = (run.failures[0]?.tick ?? NaN) + 1;
    const back = run.failures[1]?.back ?? NaN;
    expect(back).toBe(YEAR);
    expect(run.rt?.ticksPlayed).toBe(failed + SEASON + 12 * SEASON - back);
  });

  it('tells the policy of the failure once, at the restore point, with the view of the state returned to', () => {
    const told: { tick: number; failure: string; triggers: readonly string[] }[] = [];
    const inner = careless('few_farmers');
    const watching: PolicyDef = {
      ...inner,
      make() {
        const policy = inner.make();
        return (input) => {
          if (input.failure !== null) told.push({ tick: input.view.tick, failure: input.failure.id, triggers: input.triggers });
          return policy(input);
        };
      },
    };
    playRun(tickRunDriver(watching), 1, 12);
    expect(told).toEqual([
      { tick: 5400, failure: 'food_out', triggers: ['failure'] },
      { tick: YEAR, failure: 'food_out', triggers: ['failure'] },
    ]);
  });
});

describe('the careful player answers every alert that lists somebody with a recall of its region', () => {
  // Seed 14 (the values of candidate A, 2026-12-08; seeds 1 to 20 probed, 14 and 18 have such an alert in their first
  // eight seasons): at the end of tick 3599 southern_hills comes under threat while Japheth's wife is in danger from it;
  // it turns unsafe at the end of the second season after (tick 4799).
  const seen: { tick: number; event: RtEvent }[] = [];
  const acted: { tick: number; action: RtAction }[] = [];
  const states = new Map<number, RtState>();
  let run: RunRecord;
  beforeAll(() => {
    run = playRun(
      tickRunDriver(CAREFUL, () => ({
        tick(before, after, events) {
          for (const event of events) seen.push({ tick: before.tick, event });
          if (before.tick === 3599 || before.tick === 3600 || before.tick === 4799) states.set(before.tick, after);
        },
        acted(before, _after, action) {
          acted.push({ tick: before.tick, action });
        },
      })),
      14,
      8,
    ).record;
  }, 120_000);

  it('the alert lists the two, and the next decision recalls its region', () => {
    const alert = seen.find((e) => e.event.id === 'region_threatened' && e.event.params.region === 'southern_hills');
    expect(alert).toEqual({ tick: 3599, event: { id: 'region_threatened', params: { region: 'southern_hills', concerns: true } } });
    expect(states.get(3599)?.alerts.find((a) => a.region === 'southern_hills')?.members).toEqual(['japheth_wife']);
    expect(acted.filter((a) => a.action.type === 'recall').slice(0, 1)).toEqual([{ tick: 3600, action: { type: 'recall', region: 'southern_hills' } }]);
    const after = states.get(3600);
    for (const id of ['japheth_wife'] as MemberId[]) expect({ id, recalled: after?.members.find((m) => m.id === id)?.recall !== null }).toEqual({ id, recalled: true });
  });

  it('nobody is lost: the region turns unsafe with nobody in it, and the campaign plays on with no failure', () => {
    expect(seen.some((e) => e.tick === 4799 && e.event.id === 'region_unsafe' && e.event.params.region === 'southern_hills')).toBe(true);
    const unsafe = states.get(4799);
    const inside = unsafe?.members.filter((m) => {
      const hex = m.where.kind === 'place' ? m.where.hex : m.where.from;
      return map.hexes[hex]?.region === 'southern_hills';
    });
    expect(inside).toEqual([]);
    expect(run.failures).toEqual([]);
    expect(run.rt?.refusedActions).toEqual([]);
  });

  it('gives no role, zone or order to a member an alert lists, and no yes into a threatened region', () => {
    const between = acted.filter((a) => a.tick >= 3599 && a.tick <= 4799);
    for (const { action } of between) {
      if (action.type === 'set_role' || action.type === 'set_zone' || action.type === 'order') {
        expect({ action, confirmed: 'confirmed' in action ? action.confirmed : undefined }).toEqual({ action, confirmed: undefined });
      }
    }
    // While the alert lists them, nobody gives them anything (they are on their way home).
    const listedUntilHome = acted.filter((a) => a.tick > 3600 && a.tick < 3700 && 'member' in a.action && ['japheth_wife'].includes(a.action.member));
    expect(listedUntilHome).toEqual([]);
  });

  it('planRecall sends one recall for a member two alerts list, and none for members already recalled', () => {
    const view = (alerts: { region: string; members: string[] }[], recalled: string[]) =>
      ({ alerts, members: ['noah', 'shem', 'ham'].map((id) => ({ id, recalled: recalled.includes(id) })) }) as never;
    expect(internals.planRecall(view([{ region: 'upper_river', members: ['noah'] }, { region: 'eastern_plain', members: ['noah'] }], []))).toEqual([{ type: 'recall', region: 'upper_river' }]);
    expect(internals.planRecall(view([{ region: 'upper_river', members: ['noah'] }, { region: 'eastern_plain', members: ['noah', 'shem'] }], []))).toEqual([
      { type: 'recall', region: 'upper_river' },
      { type: 'recall', region: 'eastern_plain' },
    ]);
    expect(internals.planRecall(view([{ region: 'upper_river', members: ['noah'] }], ['noah']))).toEqual([]);
    expect(internals.planRecall(view([{ region: 'upper_river', members: [] }], []))).toEqual([]);
  });
});

describe('each careless policy reaches its failure, and the campaign goes on after it as the careful player plays', () => {
  // Rules section 19 asks that each such campaign can still be completed after its failure. With today's values no
  // campaign completes (the balance pass has not set them), so this asserts what holds now: five years of play after
  // the restore point with no failure of that kind again. Completion is owed once the values are decided.
  it.each([
    ['careless_design', 3, 'design_mismatch'],
    ['ignore_threat', 1, 'member_in_danger'],
    ['no_worship', 1, 'unity_lost'],
    ['few_farmers', 1, 'food_out'],
  ] as const)('%s on seed %i: %s, then five years without it', (name, seed, kind) => {
    const past = playPast(careless(name), seed, 5, 30);
    expect(past.failure).toMatchObject({ kind, step: 'plan', unexpected: false });
    expect(past.from).not.toBeNull();
    expect(past.ticksAfter).toBeGreaterThanOrEqual(5 * YEAR);
    expect(past.again).toEqual([]);
    expect(past.status).toBe('playing');
  });

  it('the careless design is the hull with every parameter off the commanded value', () => {
    const cut = internals.cutValues('hull');
    expect(cut).toEqual({ hull_material: 'any_wood', hull_length: 200, hull_width: 40, hull_height: 20 });
  });

  it('every careless policy names the failure it is built for, and the careful player none', () => {
    expect(CARELESS.map((p) => [p.name, p.expects])).toEqual([
      ['careless_design', 'design_mismatch'],
      ['ignore_threat', 'member_in_danger'],
      ['no_worship', 'unity_lost'],
      ['few_farmers', 'food_out'],
    ]);
    expect(CAREFUL.expects).toBeUndefined();
  });
});

describe('the quick checks of the engine in ticks', () => {
  it('the same seed twice gives the same saved campaign', () => {
    const twice = sameTwice(2, 3);
    expect(twice.same).toBe(true);
    expect(twice.bytes).toBeGreaterThan(0);
  });

  it('the careful runs have no failure and no refused action', () => {
    const [run] = carefulRuns([2], 1);
    expect(run?.failures).toEqual([]);
    expect(run?.rt?.refusedActions).toEqual([]);
    expect(run?.rt?.ticks).toBe(YEAR);
  });

  it('are all green on one seed, one check each, and name what they check', () => {
    const checks = rtQuickChecks({ seeds: [1], carefulYears: 1, sameSeasons: 2, yearsAfter: 1, yearLimit: 25 });
    expect(checks.map((c) => c.name.split(' ')[1])).toEqual(['the', 'the', 'careless_design', 'ignore_threat', 'no_worship', 'few_farmers']);
    expect(checks.filter((c) => !c.ok)).toEqual([]);
  });

  it('fail when a careless policy does not reach its failure within the years looked at', () => {
    const checks = rtQuickChecks({ seeds: [1], carefulYears: 1, sameSeasons: 2, yearsAfter: 1, yearLimit: 1 });
    const design = checks.find((c) => c.name.includes('careless_design'));
    expect(design?.ok).toBe(false);
    expect(design?.detail).toContain('not within 1 years');
  });

  it('the gate plays three seeds, ten years of the careful player and five years after each failure', () => {
    expect(RT_QUICK_DEFAULTS).toEqual({ seeds: [1, 2, 3], carefulYears: 10, sameSeasons: 8, yearsAfter: 5, yearLimit: 30 });
  });
});
