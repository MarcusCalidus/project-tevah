import { describe, expect, it } from 'vitest';
import { newCampaign } from '../../../src/sim/campaign.ts';
import type { Campaign } from '../../../src/sim/campaign.ts';
import { STAGE_DEFS } from '../../../src/sim/data/stages.ts';
import { currentStage, sectionIsSet } from '../../../src/sim/design.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';
import { referenceSeason, referenceTurn } from '../../../src/sim/strategy.ts';
import { hexStatus, yearOf } from '../../../src/sim/world.ts';
import { unityWordOf } from '../../../src/sim/work.ts';

const SEEDS = [1, 2, 3, 4, 5, 6];

interface Run {
  readonly campaign: Campaign;
  readonly reminders: number;
  readonly refused: number;
  readonly worstUnity: number;
  readonly warnings: number;
  readonly threatenedOrders: number;
}

function play(seed: number): Run {
  let campaign = newCampaign(seed);
  let reminders = 0;
  let refused = 0;
  let warnings = 0;
  let threatenedOrders = 0;
  let worstUnity = campaign.current.unity;
  while (!campaign.current.complete && campaign.current.turn < 400) {
    const turn = referenceTurn(campaign.current);
    for (const order of Object.values(turn.plan.orders)) {
      if (order.task !== 'stay' && hexStatus(campaign.current, order.hex) !== 'safe') threatenedOrders++;
      if (order.task === 'warn') warnings++;
    }
    const result = referenceSeason(campaign);
    if (!result.ok) throw new Error(`seed ${seed}, turn ${campaign.current.turn}: ${JSON.stringify('failure' in result ? result.failure : result.refusal)}`);
    campaign = result.campaign;
    reminders += result.events.filter((e) => e.id === 'warn_reminder').length;
    refused += result.report.filter((r) => r.id === 'order_refused').length;
    worstUnity = Math.min(worstUnity, campaign.current.unity);
  }
  return { campaign, reminders, refused, worstUnity, warnings, threatenedOrders };
}

describe('the reference strategy', () => {
  const runs = new Map(SEEDS.map((seed) => [seed, play(seed)]));

  it('completes the campaign from several seeds without any failure', () => {
    const years: string[] = [];
    for (const [seed, run] of runs) {
      expect(run.campaign.current.complete, `seed ${seed}`).toBe(true);
      years.push(`seed ${seed}: year ${yearOf(run.campaign.current.turn - 1)} (turn ${run.campaign.current.turn})`);
    }
    console.log(`reference strategy finished: ${years.join('; ')}`);
  });

  it('is careful: never orders anyone into a threatened region, gives only possible orders, keeps unity steady', () => {
    for (const run of runs.values()) {
      expect(run.threatenedOrders).toBe(0);
      expect(run.refused).toBe(0);
      expect(['close', 'steady']).toContain(unityWordOf(run.worstUnity));
    }
  });

  it('sends Noah to warn about once a year', () => {
    for (const run of runs.values()) {
      const years = run.campaign.current.turn / 4;
      expect(run.warnings).toBeGreaterThanOrEqual(years * 0.8);
      expect(run.warnings).toBeLessThanOrEqual(years * 1.2);
      // A reminder only comes when every settlement was unsafe or threatened for a whole year.
      expect(run.reminders).toBeLessThanOrEqual(2);
    }
  });

  it('sets every design section as commanded and fills the ark stores', () => {
    for (const run of runs.values()) {
      expect(run.campaign.current.passed).toHaveLength(6);
      expect(run.campaign.current.stock.stores).toBeGreaterThanOrEqual(240);
    }
  });
});

describe('fixtures', () => {
  it('start: turn 0', () => {
    expect(fixtureState('start').turn).toBe(0);
  });

  it('early: about year 3', () => {
    expect(yearOf(fixtureState('early').turn)).toBe(3);
  });

  it('midgame: decks under way, at least one region unsafe and one threatened', () => {
    const s = fixtureState('midgame');
    const stage = currentStage(s)!;
    expect(stage).toMatch(/^deck_/);
    expect(s.built[stage]).toBeGreaterThan(0);
    expect(s.regions.some((r) => r.status === 'unsafe')).toBe(true);
    expect(s.regions.some((r) => r.status === 'threatened')).toBe(true);
  });

  it('design: a stage waiting for its design', () => {
    const s = fixtureState('design');
    const stage = currentStage(s)!;
    expect(s.turn).toBeGreaterThan(0);
    expect(sectionIsSet(s.design, STAGE_DEFS[stage].section)).toBe(false);
  });

  it('late: coating under way', () => {
    const s = fixtureState('late');
    expect(currentStage(s)).toBe('coating');
    expect(s.built.coating).toBeGreaterThan(0);
  });

  it('complete: the end of tier 1', () => {
    expect(fixtureState('complete').complete).toBe(true);
  });
});
