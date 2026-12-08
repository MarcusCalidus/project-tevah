import { describe, expect, it } from 'vitest';
import { rtSaves } from '../../../../src/sim/index.ts';
import { createRtController } from '../../../../src/app/rt/index.ts';
import type { RtController } from '../../../../src/app/rt/index.ts';
import { carried, harness, started } from './helpers.ts';

/** The token of what is stored now, as the controller says it. */
const tokenNow = (c: RtController): string | undefined => {
  const stored = c.stored();
  return stored.state === 'present' ? stored.token : undefined;
};

/*
 * The two writes over another text that need the player's token (review of step 28, S2): each refusal has its
 * own test, so that removing either check turns a test red, not only the model of the saves.
 */
describe('the writes that need the player’s token', () => {
  it('keep_this_game writes over the other tab’s game only with the token of what is stored now', async () => {
    const h = harness();
    const a = await started(h, 1);
    // A second tab on the same store starts its own game over the first, with the token.
    const b = await createRtController(h.deps);
    expect(await b.dispatch({ type: 'new_campaign', seed: 2, replace: true, token: tokenNow(b) })).toEqual({ ok: true });
    await b.flush();
    const theirs = h.campaign.peek();
    // The first tab's next save finds the change: a conflict, and its game is not written.
    await a.dispatch({ type: 'set_rest', on: false });
    await a.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 300 } });
    await a.flush();
    expect(a.saving()).toBe('conflict');
    expect(h.campaign.peek()).toBe(theirs);
    for (const token of [undefined, 'not-a-token']) {
      expect(await a.dispatch({ type: 'keep_this_game', token })).toEqual({ ok: false, reason: 'save_conflict' });
      await a.flush();
      expect(h.campaign.peek()).toBe(theirs);
      expect(a.saving()).toBe('conflict');
    }
    expect(await a.dispatch({ type: 'keep_this_game', token: tokenNow(a) })).toEqual({ ok: true });
    await a.flush();
    expect(h.campaign.peek()).not.toBe(theirs);
    expect(a.saving()).toBe('ok');
  });

  it('a return from the completed ark writes over it only with its token; a refusal changes nothing', async () => {
    const complete = rtSaves.serializeRtCampaign(carried('complete'));
    const h = harness({ campaignText: complete });
    const c = await createRtController(h.deps);
    expect(c.status()).toEqual({ kind: 'complete' });
    const pausedBy = c.clock().pausedBy;
    const view = c.view();
    for (const token of [undefined, 'not-a-token']) {
      expect(await c.dispatch({ type: 'return_to', point: { kind: 'year', year: 30 }, token })).toEqual({ ok: false, reason: 'save_conflict' });
      await c.flush();
      expect(h.campaign.peek()).toBe(complete);
      expect(c.status()).toEqual({ kind: 'complete' });
      expect(c.view()).toBe(view);
      expect(c.clock().pausedBy).toEqual(pausedBy);
    }
    expect(h.writes).toEqual([]);
    expect(await c.dispatch({ type: 'return_to', point: { kind: 'year', year: 30 }, token: tokenNow(c) })).toEqual({ ok: true });
    await c.flush();
    expect(c.status()).toEqual({ kind: 'playing' });
    expect(h.campaign.peek()).not.toBe(complete);
    // What is stored now is the game returned to.
    const stored = rtSaves.loadRtCampaign(h.campaign.peek() ?? '');
    expect(stored.ok && stored.campaign.current.tick).toBe(c.view()?.tick);
    expect(stored.ok && stored.campaign.current.complete).toBe(false);
  });
});
