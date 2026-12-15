import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserializeCampaign, serializeCampaign } from '../../../src/sim/campaign.ts';
import { fixtureText, isFixtureName } from '../../../src/sim/fixture-records.ts';
import { fixtureCampaign } from '../../../src/sim/fixtures.ts';
import { FIXTURES } from '../../../src/sim/ids.ts';
import { loadRtCampaign } from '../../../src/sim/rt/saves.ts';
import { invalidStateField } from '../../../src/sim/validate.ts';

/*
 * Step 32a: the eight fixtures as recorded data (src/sim/fixture-records/), read through the path a stored
 * game takes.
 *
 * STEP 32d: the first test holds each record to what its definition computes today (fixtures.ts plays the
 * reference strategy through the season engine); it goes with the season engine. The others stay.
 */

describe('the fixtures as recorded data', () => {
  it.each(FIXTURES)('%s: the record is, byte for byte, the campaign its definition computes today', async (name) => {
    const text = await fixtureText(name);
    expect(text).toBe(serializeCampaign(fixtureCampaign(name)));
    // The file holds exactly that text, and the loader gives it back unchanged.
    expect(readFileSync(new URL(`../../../src/sim/fixture-records/${name}.json`, import.meta.url), 'utf8')).toBe(text);
  });

  it.each(FIXTURES)('%s: loads as a stored game does: format 5, every state valid, written again to the same bytes, and carried over into real time', async (name) => {
    const text = await fixtureText(name);
    const loaded = deserializeCampaign(text);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    const c = loaded.campaign;
    expect(c.formatVersion).toBe(5);
    for (const [k, s] of [c.current, c.seasonStart, ...c.restorePoints].entries()) expect(invalidStateField(s), `state ${k}`).toBeNull();
    expect(serializeCampaign(c)).toBe(text);
    const rt = loadRtCampaign(text);
    expect(rt.ok && rt.carriedOver).toBe(true);
    expect(rt.ok && rt.campaign.current.complete).toBe(c.current.complete);
  });

  it('knows the fixtures by name and nothing else', () => {
    for (const name of FIXTURES) expect(isFixtureName(name)).toBe(true);
    for (const name of ['nonsense', '', 'Start', 'start ', 'constructor', 'toString']) expect(isFixtureName(name)).toBe(false);
  });
});
