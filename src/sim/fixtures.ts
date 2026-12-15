import type { Campaign } from './campaign.ts';
import { changeDesign, newCampaign } from './season-campaign.ts';
import { FIXTURE_EARLY_TURN, FIXTURE_QUIET_TASKS, FIXTURE_SEED, FIXTURE_STAGE_END, REFERENCE_TURN_LIMIT } from './data/fixtures.ts';
import { currentStage } from './design.ts';
import type { FixtureName, MemberId } from './ids.ts';
import { referenceSeason, referenceTurn } from './strategy.ts';
import type { GameState, Order, SeasonPlan } from './types.ts';
import { designNeeded } from './view.ts';
import { deepFreeze } from './world.ts';

const isDeck = (state: GameState): boolean => {
  const stage = currentStage(state);
  return stage !== null && stage.startsWith('deck_') && state.built[stage] > 0;
};

/**
 * What each fixture is: the first season start of the reference game that matches. `next` is the
 * state at the start of the following season of the reference game (null after the last).
 */
const MATCHERS: Readonly<Record<FixtureName, (state: GameState, next: GameState | null) => boolean>> = {
  start: (s) => s.turn === 0,
  early: (s) => s.turn === FIXTURE_EARLY_TURN,
  midgame: (s) =>
    isDeck(s) && s.regions.some((r) => r.status === 'unsafe') && s.regions.some((r) => r.status === 'threatened'),
  design: (s) => s.turn > 0 && designNeeded(s) !== null,
  late: (s) => currentStage(s) === 'coating' && s.built.coating > 0,
  complete: (s) => s.complete,
  stage_end: (_s, next) => next !== null && next.lastReport.some((e) => e.id === 'stage_finished' && e.params['stage'] === FIXTURE_STAGE_END),
  lamech: (_s, next) => next !== null && next.lastEvents.some((e) => e.id === 'lamech_death'),
};

/** The fixtures that come with a plan for their season (`fixturePlan`). */
const PLANNED: readonly FixtureName[] = ['stage_end', 'lamech'];

let history: Campaign[] | null = null;
const found = new Map<FixtureName, Campaign>();
const plans = new Map<FixtureName, SeasonPlan>();

/** The reference game from the fixture seed: the campaign at the start of every season, and at the end. */
function referenceHistory(): Campaign[] {
  if (history) return history;
  const list: Campaign[] = [];
  let campaign = newCampaign(FIXTURE_SEED);
  list.push(campaign);
  while (!campaign.current.complete && campaign.current.turn < REFERENCE_TURN_LIMIT) {
    const result = referenceSeason(campaign);
    if (!result.ok) break;
    campaign = result.campaign;
    list.push(campaign);
  }
  history = list;
  return list;
}

/**
 * The reference strategy's plan for a season, made quiet: no worship evening, and every member
 * whose order is one of FIXTURE_QUIET_TASKS (a warning, a visit to the smith) stays instead.
 */
function quietPlan(plan: SeasonPlan): SeasonPlan {
  const orders: Partial<Record<MemberId, Order>> = {};
  for (const [member, order] of Object.entries(plan.orders) as [MemberId, Order][]) {
    if (!FIXTURE_QUIET_TASKS.includes(order.task)) orders[member] = order;
  }
  return { ...plan, worship: 'none', prepareTopic: null, orders };
}

/**
 * A named prepared campaign, played with the reference strategy from a fixed seed: `start`
 * (turn 0), `early` (year 3, the frame under way), `midgame` (the frame and the entrance built,
 * decks under way, a region unsafe and one threatened), `design` (a stage waiting for its design:
 * after the entrance, the decks), `late` (coating under way), `complete`, `stage_end` (one season
 * before the hull's frame is finished: FIXTURE_STAGE_END) and `lamech` (one season before Lamech's
 * death, which comes in the season the compartments are finished). For `stage_end` and `lamech`
 * the reference strategy's design changes for that season are already made, and `fixturePlan`
 * gives the plan that ends the season as described.
 */
export function fixtureCampaign(name: FixtureName): Campaign {
  const cached = found.get(name);
  if (cached) return cached;
  const list = referenceHistory();
  const match = MATCHERS[name];
  const index = list.findIndex((c, i) => match(c.current, list[i + 1]?.current ?? null));
  const campaign = list[index];
  if (!campaign) throw new Error(`fixture_not_reached:${name}`);
  let result = campaign;
  if (PLANNED.includes(name)) {
    const turn = referenceTurn(campaign.current);
    for (const change of turn.design) {
      const changed = changeDesign(result, change.section, change.values);
      if (changed.ok) result = changed.campaign;
    }
    plans.set(name, deepFreeze(quietPlan(turn.plan)));
  }
  found.set(name, result);
  return result;
}

/** The current state of a named fixture. */
export function fixtureState(name: FixtureName): GameState {
  return fixtureCampaign(name).current;
}

/**
 * The plan a fixture comes with for its season, or null if it has none (it then starts with the
 * plan of a new season). `stage_end`: ending the season with it finishes the hull's frame, with no
 * worship evening, warning, smith's visit or other event that has music of its own in the season's
 * report (for the fixture seed). `lamech`: ending the season with it finishes the compartments and
 * brings `lamech_death`, with no worship evening, warning or smith's visit. Each is the reference
 * strategy's plan for that season without its worship evening, warnings and smith's visits.
 */
export function fixturePlan(name: FixtureName): SeasonPlan | null {
  if (!PLANNED.includes(name)) return null;
  fixtureCampaign(name);
  return plans.get(name) ?? null;
}
