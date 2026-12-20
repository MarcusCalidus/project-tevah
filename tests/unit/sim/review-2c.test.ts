import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import type { GameState } from '../../../src/sim/types.ts';

/*
 * Leftover of the review of step 2c: the restore points of a save are migrated too (format 2 to 3).
 */

// A save as plain JSON, to be edited by hand.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

describe('save format 2 to 3: the restore points are migrated too', () => {
  /**
   * Six seasons in which Noah warns at a settlement in a safe region: the restore point of year 2 holds a response. Played
   * by the season engine of commit cf51d0b8 and recorded (`saves/format5-seed1-warned-turn6.json`; the folder's README says
   * how), because that engine was deleted in step 32d.
   */
  function campaignWithWarnings(): sim.Campaign {
    const loaded = sim.deserializeCampaign(readFileSync(new URL('./saves/format5-seed1-warned-turn6.json', import.meta.url), 'utf8'));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    if (!loaded.campaign.restorePoints[1]?.lastEvents.some((e) => e.id === 'warn_response')) throw new Error('no campaign');
    return loaded.campaign;
  }

  it('a warn_response without member in a restore point names Noah after loading', () => {
    const c = campaignWithWarnings();
    expect(c.restorePoints).toHaveLength(2);
    const old = JSON.parse(sim.serializeCampaign(c)) as Json;
    old.formatVersion = 2;
    const stripped = { current: 0, seasonStart: 0, restorePoints: 0 };
    const strip = (s: Json, where: keyof typeof stripped) => {
      for (const e of s.lastEvents) {
        if (e.id !== 'warn_response') continue;
        delete e.params.member;
        stripped[where]++;
      }
    };
    strip(old.current, 'current');
    strip(old.seasonStart, 'seasonStart');
    for (const s of old.restorePoints) strip(s, 'restorePoints');
    expect(stripped.restorePoints).toBeGreaterThan(0);
    const loaded = sim.deserializeCampaign(JSON.stringify(old));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    const responses = (s: GameState) => s.lastEvents.filter((e) => e.id === 'warn_response');
    expect(responses(loaded.campaign.restorePoints[1]!).length).toBeGreaterThan(0);
    for (const e of responses(loaded.campaign.restorePoints[1]!)) expect(e.params.member).toBe('noah');
    expect(loaded.campaign.restorePoints).toEqual(c.restorePoints);
    expect(loaded.campaign).toEqual(c);
  });
});
