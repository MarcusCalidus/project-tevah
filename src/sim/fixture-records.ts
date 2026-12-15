import { FIXTURES } from './ids.ts';
import type { FixtureName } from './ids.ts';

/*
 * The eight fixtures as recorded data (step 32a). Each record in `fixture-records/` is the campaign of the
 * season engine that `fixtureCampaign(name)` in fixtures.ts plays from its definition, written exactly as
 * `serializeCampaign` writes a stored game (format 5). It is read through the path a stored game takes:
 * `deserializeCampaign` and its migrations, and in real time `rtSaves.loadRtCampaign`, which carries it over.
 * `tests/unit/sim/fixture-records.test.ts` holds each record equal to what its definition computes today;
 * once the season engine is deleted (step 32d), the records are the fixtures.
 *
 * The records weigh about 1 MB together (about 69 kB gzipped as texts; the built chunks come to about 78 kB gzipped). Each is a module of its own, imported only
 * when its fixture is asked for (`?fixture=` and the tests), so the build puts each in a chunk of its own,
 * apart from the first chunk a player loads.
 */

/** Whether a name is one of the simulation's fixtures (for `?fixture=`). */
export function isFixtureName(name: string): name is FixtureName {
  return (FIXTURES as readonly string[]).includes(name);
}

const RECORDS: Readonly<Record<FixtureName, () => Promise<{ readonly default: unknown }>>> = {
  start: () => import('./fixture-records/start.json', { with: { type: 'json' } }),
  early: () => import('./fixture-records/early.json', { with: { type: 'json' } }),
  midgame: () => import('./fixture-records/midgame.json', { with: { type: 'json' } }),
  design: () => import('./fixture-records/design.json', { with: { type: 'json' } }),
  late: () => import('./fixture-records/late.json', { with: { type: 'json' } }),
  complete: () => import('./fixture-records/complete.json', { with: { type: 'json' } }),
  stage_end: () => import('./fixture-records/stage_end.json', { with: { type: 'json' } }),
  lamech: () => import('./fixture-records/lamech.json', { with: { type: 'json' } }),
};

/**
 * The recorded campaign of a fixture as the text of a stored game (format 5): the same bytes as the
 * record, which was written by `serializeCampaign`. Loaded on demand; read it with `deserializeCampaign`
 * or `rtSaves.loadRtCampaign`.
 */
export async function fixtureText(name: FixtureName): Promise<string> {
  const record = await RECORDS[name]();
  return JSON.stringify(record.default);
}
