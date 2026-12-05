import { newCampaign } from './campaign.ts';
import type { Campaign } from './campaign.ts';
import { FIXTURE_EARLY_TURN, FIXTURE_SEED, REFERENCE_TURN_LIMIT } from './data/fixtures.ts';
import { STAGE_DEFS } from './data/stages.ts';
import { currentStage, sectionIsSet } from './design.ts';
import type { FixtureName } from './ids.ts';
import { referenceSeason } from './strategy.ts';
import type { GameState } from './types.ts';

const isDeck = (state: GameState): boolean => {
  const stage = currentStage(state);
  return stage !== null && stage.startsWith('deck_') && state.built[stage] > 0;
};

/** What each fixture is: the first season start of the reference game that matches. */
const MATCHERS: Readonly<Record<FixtureName, (state: GameState) => boolean>> = {
  start: (s) => s.turn === 0,
  early: (s) => s.turn === FIXTURE_EARLY_TURN,
  midgame: (s) =>
    isDeck(s) && s.regions.some((r) => r.status === 'unsafe') && s.regions.some((r) => r.status === 'threatened'),
  design: (s) => {
    const stage = currentStage(s);
    return s.turn > 0 && stage !== null && !sectionIsSet(s.design, STAGE_DEFS[stage].section);
  },
  late: (s) => currentStage(s) === 'coating' && s.built.coating > 0,
  complete: (s) => s.complete,
};

let history: Campaign[] | null = null;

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
 * A named prepared campaign, played with the reference strategy from a fixed seed: `start`
 * (turn 0), `early` (year 3), `midgame` (decks under way, a region unsafe and one threatened),
 * `design` (a stage waiting for its design), `late` (coating under way), `complete`.
 */
export function fixtureCampaign(name: FixtureName): Campaign {
  const match = MATCHERS[name];
  const found = referenceHistory().find((c) => match(c.current));
  if (!found) throw new Error(`fixture_not_reached:${name}`);
  return found;
}

/** The current state of a named fixture. */
export function fixtureState(name: FixtureName): GameState {
  return fixtureCampaign(name).current;
}
