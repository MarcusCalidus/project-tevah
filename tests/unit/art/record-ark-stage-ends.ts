/**
 * Records `ark-stage-ends.json`: the ark's plan, hashed, at the start and the end of every stage of
 * every design the tests use (ark-views.ts `stageEndHashes`). Run from the repository's root:
 *
 *   node tests/unit/art/record-ark-stage-ends.ts
 *
 * The file was recorded on the code of 57f792a0, before step 26d laid the decks bay by bay, and
 * ark.test.ts holds the plan to it: step 26d changed only what stands in the middle of a deck. Record it
 * again only for an intended change of what stands at a stage's start or end, and name that change in
 * the commit.
 */
import { writeFileSync } from 'node:fs';
import { stageEndHashes } from './ark-views.ts';

writeFileSync(new URL('./ark-stage-ends.json', import.meta.url), JSON.stringify(stageEndHashes(), null, 2) + '\n');
