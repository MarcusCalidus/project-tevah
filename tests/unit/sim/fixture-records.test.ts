import { describe, expect, it } from 'vitest';
import { deserializeCampaign, serializeCampaign } from '../../../src/sim/campaign.ts';
import { fixtureText, isFixtureName } from '../../../src/sim/fixture-records.ts';
import { FIXTURES } from '../../../src/sim/ids.ts';
import { loadRtCampaign } from '../../../src/sim/rt/saves.ts';
import { invalidStateField } from '../../../src/sim/validate.ts';

/*
 * Step 32a: the eight fixtures as recorded data (src/sim/fixture-records/), read through the path a stored
 * game takes. Step 32d: the season engine that computed them is gone; the records are the fixtures
 * (`fixtures.ts` reads them).
 */

describe('the fixtures as recorded data', () => {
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
