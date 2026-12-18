import { deserializeCampaign } from './campaign.ts';
import type { Campaign } from './campaign.ts';
import type { FixtureName } from './ids.ts';
import type { GameState } from './types.ts';
import complete from './fixture-records/complete.json' with { type: 'json' };
import design from './fixture-records/design.json' with { type: 'json' };
import early from './fixture-records/early.json' with { type: 'json' };
import lamech from './fixture-records/lamech.json' with { type: 'json' };
import late from './fixture-records/late.json' with { type: 'json' };
import midgame from './fixture-records/midgame.json' with { type: 'json' };
import stageEnd from './fixture-records/stage_end.json' with { type: 'json' };
import start from './fixture-records/start.json' with { type: 'json' };

/*
 * The eight fixtures, read synchronously from their records (`src/sim/fixture-records/`) for the unit tests and the checkpoint
 * tool: the records are the campaigns that the turn-based reference strategy played from the fixture seed (step 32a froze them
 * as data; step 32d deleted the season engine that computed them). Each is read through the path a stored game takes
 * (`deserializeCampaign` and its migrations). This file is not exported by src/sim/index.ts (step 32d's review): its users (the
 * unit tests, the browser tests' own side, tools/checkpoint/views.ts and tools/art-sheet/sheet.html) import it directly, and no
 * other layer of src may (`tevah/layers`). The page loads a record on demand instead (`fixtureText` in fixture-records.ts);
 * tests/unit/page-graph.test.ts fails when the static import graph of src/app/main.ts reaches this file or a record.
 */

const RECORDS: Readonly<Record<FixtureName, unknown>> = {
  start,
  early,
  midgame,
  design,
  late,
  complete,
  stage_end: stageEnd,
  lamech,
};

const found = new Map<FixtureName, Campaign>();

/**
 * A named prepared campaign: `start` (turn 0), `early` (year 3, the frame under way), `midgame` (the frame and the entrance
 * built, decks under way, a region unsafe and one threatened), `design` (a stage waiting for its design: after the entrance, the
 * decks), `late` (coating under way), `complete`, `stage_end` (one season before the hull's frame is finished) and `lamech` (one
 * season before Lamech's death, which comes in the season the compartments are finished).
 */
export function fixtureCampaign(name: FixtureName): Campaign {
  const cached = found.get(name);
  if (cached) return cached;
  const loaded = deserializeCampaign(JSON.stringify(RECORDS[name]));
  if (!loaded.ok) throw new Error(`fixture_unreadable:${name}`);
  found.set(name, loaded.campaign);
  return loaded.campaign;
}

/** The current state of a named fixture. */
export function fixtureState(name: FixtureName): GameState {
  return fixtureCampaign(name).current;
}
