import { describe, expect, it } from 'vitest';
import { deserializeCampaign, FORMAT_VERSION, MIGRATIONS, serializeCampaign } from '../../../src/sim/campaign.ts';
import { fixtureCampaign } from '../../../src/sim/fixtures.ts';


describe('saving: versioned JSON with a place for migrations', () => {
  it('round-trips a campaign', () => {
    const campaign = fixtureCampaign('early');
    const text = serializeCampaign(campaign);
    const loaded = deserializeCampaign(text);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.campaign).toEqual(campaign);
    expect(JSON.parse(text).formatVersion).toBe(FORMAT_VERSION);
  });

  it('refuses text that is not a campaign, and formats it does not know', () => {
    expect(deserializeCampaign('not json')).toEqual({ ok: false, reason: 'invalid', field: null });
    expect(deserializeCampaign('[]')).toEqual({ ok: false, reason: 'invalid', field: null });
    expect(deserializeCampaign('{"formatVersion":1}')).toEqual({ ok: false, reason: 'invalid_state', field: 'restorePoints' });
    const text = serializeCampaign(fixtureCampaign('start'));
    expect(deserializeCampaign(text.replace(`"formatVersion":${FORMAT_VERSION}`, '"formatVersion":99'))).toEqual({ ok: false, reason: 'unknown_version', field: null });
    expect(deserializeCampaign(text.replace(`"formatVersion":${FORMAT_VERSION}`, '"formatVersion":0'))).toEqual({ ok: false, reason: 'unknown_version', field: null });
  });

  it('format 2 (section 22): a format-1 save loads, every state with the tools in full condition; the save itself is not changed', () => {
    const campaign = fixtureCampaign('early');
    expect(FORMAT_VERSION).toBe(5);
    const old = JSON.parse(serializeCampaign(campaign)) as Record<string, unknown> & { current: Record<string, unknown>; seasonStart: Record<string, unknown>; restorePoints: Record<string, unknown>[] };
    old.formatVersion = 1;
    for (const s of [old.current, old.seasonStart, ...old.restorePoints]) {
      delete s.tools;
      delete s.smithOfferTold;
    }
    const v1 = JSON.stringify(old);
    const migrated = MIGRATIONS[1]!(JSON.parse(v1) as Record<string, unknown>);
    const loaded = deserializeCampaign(v1);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    expect(loaded.campaign.formatVersion).toBe(FORMAT_VERSION);
    for (const s of [loaded.campaign.current, loaded.campaign.seasonStart, ...loaded.campaign.restorePoints]) {
      expect(s.tools).toEqual({ felling: 100, shaping: 100 });
      expect(s.smithOfferTold).toBe(false);
    }
    expect(JSON.stringify(old)).toBe(v1);
    expect((migrated.current as { tools: unknown }).tools).toEqual({ felling: 100, shaping: 100 });
    // A format-2 save without tools is broken, not old.
    const broken = JSON.parse(serializeCampaign(campaign)) as { current: Record<string, unknown> };
    delete broken.current.tools;
    expect(deserializeCampaign(JSON.stringify(broken))).toEqual({ ok: false, reason: 'invalid_state', field: 'current.tools' });
  });
});
