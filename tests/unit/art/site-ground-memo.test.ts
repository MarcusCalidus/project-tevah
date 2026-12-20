import { afterEach, describe, expect, it } from 'vitest';
import { keepSiteGround, siteKey, siteWorkFresh, warmSiteGround } from '../../../src/art/ark.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { getMap, playerView, rtEngine } from '../../../src/sim/index.ts';
import type { RtView } from '../../../src/sim/index.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from '../render/rt-harness.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/**
 * Step 25b, round 2: the building ground's layout keeps what it learned of the ground (whether a room
 * lies on trodden earth all round) and samples ahead the rooms its search may try next
 * (`warmSiteGround`). The layout must be the same as one worked out with every room sampled afresh:
 * on three seeds of the careful player, at every change of the layout's key, with the ground warmed
 * between the changes; and on the season engine's fixtures.
 */

const map = getMap();

afterEach(() => keepSiteGround(true));

/** The layout with the kept answers, then with none: the same. */
function same(view: Parameters<typeof siteWorkFresh>[1], label: string): void {
  keepSiteGround(true);
  const kept = JSON.stringify(siteWorkFresh(map, view));
  keepSiteGround(false);
  const fresh = JSON.stringify(siteWorkFresh(map, view));
  keepSiteGround(true);
  if (kept !== fresh) expect(kept, label).toBe(fresh);
}

describe('the building ground’s layout with its ground kept (art/ark.ts)', () => {
  for (const seed of [1, 3, 5]) {
    it(`seed ${seed}, 12 seasons: at every change of the key the same layout as with every room sampled afresh`, () => {
      let last = '';
      let changes = 0;
      let warmed = 0;
      const session = tickRunDriver(policyOf('reference'), () => ({
        tick: (_b, after) => {
          const view: RtView = rtEngine.view(after);
          // The plots read only the land shown, as the map's land tells them.
          showPlots(map, (h) => shownHex(map, view, h));
          const key = siteKey(map, view);
          if (key === last) {
            if (warmSiteGround(map, 2)) warmed++;
            return;
          }
          last = key;
          changes++;
          same(view, `seed ${seed}, tick ${view.tick}`);
        },
      })).open(seed, 12);
      for (let i = 0; i < 12; i++) if (session.advance().status !== 'playing') break;
      expect(changes).toBeGreaterThan(15);
      expect(warmed).toBeGreaterThan(100);
    }, 240_000);
  }

  it('on the season engine’s fixtures, cold and warm', () => {
    for (const f of ['start', 'early', 'midgame', 'design', 'late', 'complete', 'stage_end', 'lamech'] as const) {
      const view = playerView(fixtureState(f));
      same(view, `${f}, cold`);
      while (!warmSiteGround(map, 50));
      same(view, `${f}, warm`);
    }
  }, 240_000);
});
