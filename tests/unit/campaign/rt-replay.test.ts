import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rtEngine, rtSaves } from '../../../src/sim/index.ts';
import type { RtAction, RtCampaign } from '../../../src/sim/index.ts';
import { STORES_TARGET } from '../../../src/sim/data/food.ts';
import { CAREFUL } from '../../../tools/campaign/rt-policy.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';

/*
 * Step 22g, rules section 19 (the same seed twice gives the same saved text, byte for byte), across the storekeeper's
 * loop of decision 203: a whole campaign of the careful player, to the finished ark, is replayed from nothing but its
 * seed and the actions the harness recorded at their ticks, through the engine's own campaign functions, and gives the
 * same saved campaign (restore points included), byte for byte. The campaign stores its food load by load: storekeepers
 * take loads from the larder, carry them to the ark and lay them in, and the ark is completed when the stores are full.
 */

const SEED = 4;
const TURN_LIMIT = 280;
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('a whole campaign replayed from its recorded actions', () => {
  it('gives the same saved campaign, byte for byte, through the storekeepers’ walks to the finished ark', { timeout: 180_000 }, () => {
    const actions = new Map<number, RtAction[]>();
    let carried = 0;
    let laidIn = 0;
    const session = tickRunDriver(CAREFUL, () => ({
      tick(before, after) {
        // Food taken from the larder for the stores (a load of food that names no field) and laid in at the ark.
        if (after.members.some((m) => m.load?.cargo === 'food' && m.job.field < 0)) carried += 1;
        if (after.members.some((m) => m.doing === 'store') && after.stock.stores > before.stock.stores) laidIn += 1;
      },
      acted(before, _after, action) {
        const list = actions.get(before.tick) ?? [];
        list.push(action);
        actions.set(before.tick, list);
      },
    })).open(SEED, TURN_LIMIT);
    let status = 'playing';
    for (let guard = 0; status === 'playing' && guard < 2000; guard++) {
      const step = session.advance();
      expect(step.failures).toEqual([]);
      status = step.status;
    }
    expect(status).toBe('complete');
    const played = session.serialize();
    expect(carried).toBeGreaterThan(0);
    expect(laidIn).toBeGreaterThan(0);

    let campaign: RtCampaign = rtEngine.newRtCampaign(SEED);
    for (let guard = 0; !campaign.current.complete && guard < 1_000_000; guard++) {
      for (const action of actions.get(campaign.current.tick) ?? []) {
        const done = rtEngine.actCampaign(campaign, action);
        if (!done.ok) throw new Error(`refused at ${campaign.current.tick}: ${done.reason}`);
        campaign = done.campaign;
      }
      const next = rtEngine.tickCampaign(campaign);
      if (!next.ok) throw new Error(`failed at ${campaign.current.tick}`);
      campaign = next.campaign;
    }
    expect(campaign.current.complete).toBe(true);
    expect(campaign.current.stock.stores).toBeGreaterThanOrEqual(STORES_TARGET - 1e-6);
    const replayed = rtSaves.serializeRtCampaign(campaign);
    expect(sha(replayed)).toBe(sha(played));
    expect(replayed).toBe(played);
  });
});
