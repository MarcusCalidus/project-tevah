import { describe, expect, it } from 'vitest';
import { rt, rtSaves } from '../../../../src/sim/index.ts';
import { causes, harness, started, stepUntil } from './helpers.ts';

const S = rt.SEASON_TICKS;

describe('a failure (rules sections 13 and 18)', () => {
  it('stops the clock, holds the failure with its offers, writes nothing, and lets the player return to an offered point', async () => {
    // A new campaign with nobody at work eats its larder in six seasons (tests/unit/sim/rt/campaign.test.ts).
    const h = harness();
    const c = await started(h);
    await c.step(1);
    await c.dispatch({ type: 'set_speed', speed: 4 });
    await c.dispatch({ type: 'resume' });
    // Run in real time to the last season's start before the failure, and let its save land.
    while (c.view()?.tick !== 5 * S) {
      h.advance(c.view()!.tick > 5 * S - 8 ? 25 : 200);
      if (!c.clock().running) await c.dispatch({ type: 'resume' });
    }
    await c.flush();
    const writes = h.writes.length;
    const stored = h.campaign.peek();
    for (let i = 0; i < 1000 && c.clock().running; i++) h.advance(200);
    expect(c.clock().running).toBe(false);
    expect(h.frameLoops()).toBe(0);
    expect(causes(c.clock().pausedBy)).toEqual(['failure']);
    expect(c.status()).toEqual({ kind: 'failed', failure: 'food_out' });
    expect(c.failure()).toEqual({
      failure: { id: 'food_out', params: expect.anything() as unknown },
      offers: [
        { kind: 'year', year: 2 },
        { kind: 'year', year: 1 },
      ],
    });
    // Back at the start of that season, which is what was stored at its start.
    expect(c.view()?.tick).toBe(5 * S);
    await c.flush();
    expect(h.writes.length).toBe(writes);
    expect(h.campaign.peek()).toBe(stored);
    // The failure stays held while the player reads, acts and waits.
    expect(await c.dispatch({ type: 'set_role', member: 'ham', role: 'farmer' })).toEqual({ ok: true });
    h.advance(1000);
    expect(c.failure()?.failure.id).toBe('food_out');
    // Afterwards the ordinary save moments apply to the campaign as it was returned: the page hidden writes it.
    h.visibility(true);
    await c.flush();
    expect(h.writes.length).toBe(writes + 1);
    const loaded = rtSaves.loadRtCampaign(h.campaign.peek() ?? '');
    expect(loaded.ok && loaded.campaign.current.tick).toBe(5 * S);
    // Returning to an offered point ends the failure; the game stays paused and is saved there.
    expect(await c.dispatch({ type: 'return_to', point: { kind: 'year', year: 1 } })).toEqual({ ok: true });
    expect(c.failure()).toBeNull();
    expect(c.status()).toEqual({ kind: 'playing' });
    expect(c.view()?.tick).toBe(0);
    expect(c.clock().running).toBe(false);
    await c.flush();
    const back = rtSaves.loadRtCampaign(h.campaign.peek() ?? '');
    expect(back.ok && back.campaign.current.tick).toBe(0);
    expect(await c.dispatch({ type: 'return_to', point: { kind: 'year', year: 9 } })).toEqual({ ok: false, reason: 'no_restore_point' });
  });

  it('is held until the player resumes; the same choices fail again at the same tick', async () => {
    const h = harness();
    const c = await started(h);
    const first = await stepUntil(c, (p) => p.cause === 'failure', 8 * S);
    const at = first.at(-1);
    expect(at?.cause).toBe('failure');
    expect(c.failure()).not.toBeNull();
    await c.dispatch({ type: 'resume' });
    expect(c.failure()).toBeNull();
    expect(c.clock()).toMatchObject({ running: true, pausedBy: [] });
    await c.dispatch({ type: 'pause' });
    const again = await stepUntil(c, (p) => p.cause === 'failure', 2 * S);
    expect(again.at(-1)?.cause).toBe('failure');
    expect(c.view()?.tick).toBe(5 * S);
  });
});
