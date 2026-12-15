import { describe, expect, it } from 'vitest';
import { deserializeCampaign, serializeCampaign } from '../../../src/sim/campaign.ts';
import type { Campaign } from '../../../src/sim/campaign.ts';
import { endSeason, newCampaign } from '../../../src/sim/season-campaign.ts';
import type { EndSeasonResult } from '../../../src/sim/season-campaign.ts';
import { FIXTURE_SEED, FIXTURE_STAGE_END } from '../../../src/sim/data/fixtures.ts';
import { currentStage, stageList } from '../../../src/sim/design.ts';
import { FIXTURES } from '../../../src/sim/ids.ts';
import type { MemberId } from '../../../src/sim/ids.ts';
import { checkOrder } from '../../../src/sim/orders.ts';
import { fixtureCampaign, fixturePlan, fixtureState } from '../../../src/sim/fixtures.ts';
import { referenceSeason, referenceTurn } from '../../../src/sim/strategy.ts';
import type { GameEvent, Order, ReportEntry, SeasonPlan } from '../../../src/sim/types.ts';
import { invalidStateField } from '../../../src/sim/validate.ts';
import { seasonPlan } from '../../../src/sim/work.ts';

/**
 * Events that have music of their own, and report lines that bring a piece in between, as the
 * sound's wiring reads them (src/app/sound/situation.ts): the Nephilim events, a warning's
 * response, a worship evening, the smith's offer, Lamech's death; danger, a warning, the smith.
 */
const musicEvent = (e: GameEvent): boolean =>
  e.id.startsWith('nephilim_event_') || ['worship', 'warn_response', 'smith_offer', 'lamech_death'].includes(e.id);
const musicLine = (r: ReportEntry): boolean => ['region_threatened', 'region_unsafe', 'warned', 'tools_repaired', 'tools_unpaid'].includes(r.id);

const finished = (report: readonly ReportEntry[]): unknown[] => report.filter((r) => r.id === 'stage_finished').map((r) => r.params['stage']);

function ok(result: EndSeasonResult): Extract<EndSeasonResult, { ok: true }> {
  if (!result.ok) throw new Error(`season_not_ended:${JSON.stringify('failure' in result ? result.failure : result.refusal)}`);
  return result;
}

function planOf(name: 'stage_end' | 'lamech'): SeasonPlan {
  const plan = fixturePlan(name);
  if (!plan) throw new Error(`no_plan:${name}`);
  return plan;
}

/** A fixture campaign and its plan are valid: the state passes the checks, every order can be given, and both survive JSON. */
function expectValid(campaign: Campaign, plan: SeasonPlan): void {
  expect(invalidStateField(campaign.current)).toBeNull();
  const loaded = deserializeCampaign(serializeCampaign(campaign));
  expect(loaded.ok).toBe(true);
  if (loaded.ok) expect(loaded.campaign).toEqual(campaign);
  expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
  for (const [member, order] of Object.entries(plan.orders) as [MemberId, Order][]) {
    expect(checkOrder(campaign.current, member, order).ok, `${member} ${order.task}`).toBe(true);
  }
  expect(plan.worship).toBe('none');
  expect(Object.values(plan.orders).some((o) => o.task === 'warn' || o.task === 'visit_smith')).toBe(false);
}

describe('fixture stage_end: one season before the hull frame is finished', () => {
  it('is valid, and its plan finishes the frame with no event or line that has music of its own', () => {
    const campaign = fixtureCampaign('stage_end');
    const plan = planOf('stage_end');
    expectValid(campaign, plan);
    expect(currentStage(campaign.current)).toBe(FIXTURE_STAGE_END);
    const result = ok(endSeason(campaign, plan));
    expect(finished(result.report)).toEqual([FIXTURE_STAGE_END]);
    expect(result.events.filter(musicEvent)).toEqual([]);
    expect(result.report.filter(musicLine)).toEqual([]);
    // Neither the campaign's end nor the compartments.
    expect(result.campaign.current.complete).toBe(false);
    expect(currentStage(result.campaign.current)).not.toBeNull();
    expect(FIXTURE_STAGE_END).not.toBe('compartments');
    expect(result.campaign.current.lamechDeathTurn).toBe(-1);
  });

  it('can be put off for one or two seasons with the plan a new season starts with, and its plan then still finishes the frame quietly', () => {
    const plan = planOf('stage_end');
    for (const seasons of [1, 2]) {
      let campaign = fixtureCampaign('stage_end');
      let previous: SeasonPlan | null = plan;
      for (let k = 0; k < seasons; k++) {
        const fresh = seasonPlan(campaign.current, previous);
        const result = ok(endSeason(campaign, fresh));
        expect(finished(result.report)).toEqual([]);
        expect(result.events.filter(musicEvent)).toEqual([]);
        expect(result.report.filter(musicLine)).toEqual([]);
        campaign = result.campaign;
        previous = fresh;
      }
      const result = ok(endSeason(campaign, plan));
      expect(finished(result.report), `after ${seasons}`).toEqual([FIXTURE_STAGE_END]);
      expect(result.events.filter(musicEvent), `after ${seasons}`).toEqual([]);
      expect(result.report.filter(musicLine), `after ${seasons}`).toEqual([]);
    }
  });
});

describe('fixture lamech: one season before Lamech’s death', () => {
  it('is valid, and its plan finishes the compartments and brings lamech_death in the same report', () => {
    const campaign = fixtureCampaign('lamech');
    const plan = planOf('lamech');
    expectValid(campaign, plan);
    expect(currentStage(campaign.current)).toBe('compartments');
    expect(campaign.current.lamechDeathTurn).toBe(-1);
    const result = ok(endSeason(campaign, plan));
    expect(finished(result.report)).toEqual(['compartments']);
    expect(result.events.filter(musicEvent).map((e) => e.id)).toEqual(['lamech_death']);
    expect(result.report.filter(musicLine)).toEqual([]);
    expect(currentStage(result.campaign.current)).toBe('coating');
  });

  it('lamech_death always comes in the season the compartments are finished (seeds 7, 3, 11)', () => {
    for (const seed of [FIXTURE_SEED, 3, 11]) {
      let campaign = newCampaign(seed);
      const seen: number[] = [];
      while (!campaign.current.complete && campaign.current.turn < 400) {
        const result = ok(referenceSeason(campaign));
        const lamech = result.events.some((e) => e.id === 'lamech_death');
        const compartments = finished(result.report).includes('compartments');
        expect(lamech, `seed ${seed} turn ${campaign.current.turn}`).toBe(compartments);
        if (lamech) seen.push(campaign.current.turn);
        campaign = result.campaign;
      }
      expect(seen, `seed ${seed}`).toHaveLength(1);
      expect(stageList(campaign.current.design).indexOf('coating')).toBe(stageList(campaign.current.design).indexOf('compartments') + 1);
    }
  });
});

describe('fixtures with a plan', () => {
  it('only stage_end and lamech have a plan of their own', () => {
    for (const name of FIXTURES) expect(fixturePlan(name) !== null, name).toBe(name === 'stage_end' || name === 'lamech');
  });

  it('are the same when built again from the seed: the reference game to that season, and the same plan', () => {
    for (const name of ['stage_end', 'lamech'] as const) {
      const target = fixtureState(name).turn;
      let campaign = newCampaign(FIXTURE_SEED);
      while (campaign.current.turn < target) campaign = ok(referenceSeason(campaign)).campaign;
      expect(referenceTurn(campaign.current).design).toEqual([]);
      expect(JSON.stringify(campaign)).toBe(JSON.stringify(fixtureCampaign(name)));
      const plan = referenceTurn(campaign.current).plan;
      expect(planOf(name).orders).toEqual(
        Object.fromEntries(Object.entries(plan.orders).filter(([, o]) => o.task !== 'warn' && o.task !== 'visit_smith')),
      );
      const a = ok(endSeason(campaign, planOf(name)));
      const b = ok(endSeason(fixtureCampaign(name), planOf(name)));
      expect(JSON.stringify(a.campaign)).toBe(JSON.stringify(b.campaign));
    }
  });
});
