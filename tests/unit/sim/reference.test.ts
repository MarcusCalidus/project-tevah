import { describe, expect, it } from 'vitest';
import { newCampaign } from '../../../src/sim/season-campaign.ts';
import type { Campaign } from '../../../src/sim/campaign.ts';
import { STAGE_DEFS } from '../../../src/sim/data/stages.ts';
import { REFERENCE_MIN_BATCH } from '../../../src/sim/data/strategy.ts';
import { currentStage, sectionIsSet } from '../../../src/sim/design.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';
import { forecast } from '../../../src/sim/queries.ts';
import { REFERENCE_DEFAULTS, referenceSeason, referenceTurn } from '../../../src/sim/strategy.ts';
import type { ReferenceOptions } from '../../../src/sim/strategy.ts';
import type { GameState, SeasonPlan } from '../../../src/sim/types.ts';
import { checkOrder } from '../../../src/sim/orders.ts';
import { getMap } from '../../../src/sim/mapgen.ts';
import { hexStatus, pathTo, yearOf } from '../../../src/sim/world.ts';
import { unityWordOf } from '../../../src/sim/work.ts';

const SEEDS = [1, 2, 3, 4, 5, 6];

interface Run {
  readonly campaign: Campaign;
  /** Turns at whose start a warning reminder was shown. */
  readonly reminders: readonly number[];
  /** Turns whose season started with a settlement that Noah could have been sent to (safe region, possible order). */
  readonly warnPossible: ReadonlySet<number>;
  readonly refused: number;
  readonly worstUnity: number;
  /** Lowest unity outside the season of Lamech's death and the two seasons of comfort after it. */
  readonly worstUnityOutsideMourning: number;
  readonly warnings: number;
  readonly threatenedOrders: number;
}

function play(seed: number): Run {
  const map = getMap();
  let campaign = newCampaign(seed);
  const reminders: number[] = [];
  const warnPossible = new Set<number>();
  let refused = 0;
  let warnings = 0;
  let threatenedOrders = 0;
  let worstUnity = campaign.current.unity;
  const unityAt: { turn: number; unity: number }[] = [];
  while (!campaign.current.complete && campaign.current.turn < 400) {
    const state = campaign.current;
    if (map.settlements.some((hex) => hexStatus(state, hex) === 'safe' && checkOrder(state, 'noah', { task: 'warn', hex }).ok)) warnPossible.add(state.turn);
    const turn = referenceTurn(state);
    for (const order of Object.values(turn.plan.orders)) {
      if (order.task !== 'stay' && hexStatus(state, order.hex) !== 'safe') threatenedOrders++;
      if (order.task === 'warn') warnings++;
    }
    const result = referenceSeason(campaign);
    if (!result.ok) throw new Error(`seed ${seed}, turn ${state.turn}: ${JSON.stringify('failure' in result ? result.failure : result.refusal)}`);
    campaign = result.campaign;
    if (result.events.some((e) => e.id === 'warn_reminder')) reminders.push(campaign.current.turn);
    refused += result.report.filter((r) => r.id === 'order_refused').length;
    worstUnity = Math.min(worstUnity, campaign.current.unity);
    unityAt.push({ turn: state.turn, unity: campaign.current.unity });
  }
  const lamech = campaign.current.lamechDeathTurn;
  const outside = unityAt.filter((u) => u.turn < lamech || u.turn > lamech + 2).map((u) => u.unity);
  return { campaign, reminders, warnPossible, refused, worstUnity, worstUnityOutsideMourning: Math.min(...outside), warnings, threatenedOrders };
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
      expect(['close', 'steady']).toContain(unityWordOf(run.worstUnityOutsideMourning));
      // Lamech's death (−20, never halved) may drop the household one word further, briefly.
      expect(['close', 'steady', 'strained']).toContain(unityWordOf(run.worstUnity));
    }
  });

  it('sends Noah to warn about once a year', () => {
    for (const run of runs.values()) {
      const years = run.campaign.current.turn / 4;
      expect(run.warnings).toBeGreaterThanOrEqual(years * 0.8);
      expect(run.warnings).toBeLessThanOrEqual(years * 1.2);
      // A reminder only comes after a year in which Noah could not be sent safely to any settlement.
      for (const at of run.reminders) {
        for (const t of [at - 4, at - 3, at - 2, at - 1]) expect(run.warnPossible.has(t), `reminder at turn ${at}, season ${t}`).toBe(false);
      }
    }
  });

  it('sets every design section as commanded and fills the ark stores', () => {
    for (const run of runs.values()) {
      expect(run.campaign.current.passed).toHaveLength(6);
      expect(run.campaign.current.stock.stores).toBeGreaterThanOrEqual(240);
    }
  });
});

describe('the reference strategy’s felling (section 10, decision 54)', () => {
  it('never sends a member to fell for less than a batch, and fells farther out as the near forest is spent', () => {
    for (const seed of [1, 2, 3]) {
      let campaign = newCampaign(seed);
      const costs: { year: number; cost: number }[] = [];
      while (!campaign.current.complete && campaign.current.turn < 400) {
        const state = campaign.current;
        const turn = referenceTurn(state);
        for (const out of forecast(state, turn.plan).outputs) {
          if (out.task === 'fell') expect(out.amount, `seed ${seed}, turn ${state.turn}, ${out.member}`).toBeGreaterThanOrEqual(REFERENCE_MIN_BATCH);
        }
        for (const order of Object.values(turn.plan.orders)) {
          if (order.task === 'fell') costs.push({ year: yearOf(state.turn), cost: pathTo(state, order.hex)!.cost });
        }
        const result = referenceSeason(campaign);
        if (!result.ok) throw new Error(`seed ${seed} failed`);
        campaign = result.campaign;
      }
      const mean = (from: number, to: number) => {
        const xs = costs.filter((c) => c.year >= from && c.year <= to).map((c) => c.cost);
        return xs.reduce((a, b) => a + b, 0) / xs.length;
      };
      expect(mean(11, 25), `seed ${seed}`).toBeGreaterThan(mean(1, 5));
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

describe('the reference strategy’s food planning (balance report, H1 to H3)', () => {
  const FINAL = ['coating', 'window', 'door', null];

  /** Plays a campaign and checks every season's plan with `check`. */
  function each(seed: number, options: Partial<ReferenceOptions>, check: (state: GameState, plan: SeasonPlan) => void): Campaign {
    let campaign = newCampaign(seed);
    while (!campaign.current.complete && campaign.current.turn < 400) {
      check(campaign.current, referenceTurn(campaign.current, options).plan);
      const result = referenceSeason(campaign, options);
      if (!result.ok) throw new Error(`seed ${seed} failed`);
      campaign = result.campaign;
    }
    return campaign;
  }

  it('never assigns work to a field that cannot take it, with one farmer fewer, the same, or one more', () => {
    for (const farmers of [-1, 0, 1] as const) {
      let farming = 0;
      each(2, { farmers }, (state, plan) => {
        for (const out of forecast(state, plan).outputs) {
          if (out.task !== 'farm') continue;
          farming++;
          expect(out.amount, `farmers ${farmers}, turn ${state.turn}, ${out.member}`).toBeGreaterThan(0.01);
        }
      });
      expect(farming).toBeGreaterThan(0);
    }
  });

  it('farms what the household needs with a margin: about a fifth of the work before the coating', () => {
    let farm = 0;
    let all = 0;
    each(3, {}, (state, plan) => {
      if (FINAL.includes(currentStage(state))) return;
      all += 8;
      farm += Object.values(plan.orders).filter((o) => o.task === 'farm').length;
    });
    // The balance report: the household needs about 19 % of its work for food; the old plan used 38 % in years 1 to 5.
    expect(farm / all).toBeGreaterThan(0.12);
    expect(farm / all).toBeLessThan(0.25);
  });

  it('stores food for the ark only from the coating on, as its option says, and not beyond the stores it aims for', () => {
    expect(REFERENCE_DEFAULTS.storeFood).toBe('final_phase');
    let storedEarly = 0;
    let storedLate = 0;
    each(4, {}, (state, plan) => {
      const storing = Object.values(plan.orders).some((o) => o.task === 'store');
      if (!storing) return;
      if (FINAL.includes(currentStage(state))) storedLate++;
      else storedEarly++;
      expect(state.stock.stores, `turn ${state.turn}`).toBeLessThan(270);
    });
    expect(storedEarly).toBe(0);
    expect(storedLate).toBeGreaterThan(0);
  });

  it('farms less once the ark stores are full, and stores no more', () => {
    const late = fixtureState('late');
    const sowing = { ...late, turn: late.turn - (late.turn % 4), stock: { ...late.stock, larder: 20 } };
    const farmers = (stores: number) =>
      Object.values(referenceTurn({ ...sowing, stock: { ...sowing.stock, stores } }).plan.orders).filter((o) => o.task === 'farm').length;
    expect(farmers(280)).toBeLessThan(farmers(0));
    const full = { ...sowing, stock: { ...sowing.stock, stores: 280, larder: 200 } };
    expect(Object.values(referenceTurn(full).plan.orders).some((o) => o.task === 'store')).toBe(false);
  });
});
