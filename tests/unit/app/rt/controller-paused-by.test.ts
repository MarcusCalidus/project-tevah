import { describe, expect, it } from 'vitest';
import { rt, rtSaves } from '../../../../src/sim/index.ts';
import { createRtController } from '../../../../src/app/rt/index.ts';
import type { RtController, RtControllerAction } from '../../../../src/app/rt/index.ts';
import { SAVE_3, carried, causes, harness, started, stepUntil } from './helpers.ts';

const S = rt.SEASON_TICKS;

/** The token of what is stored now. */
const tokenNow = (c: RtController): string | undefined => {
  const stored = c.stored();
  return stored.state === 'present' ? stored.token : undefined;
};

/*
 * What `pausedBy` holds (review of step 28, S3, the lead's reading): it lists what stopped the game since it
 * last ran, and only `resume` empties it. A game that is replaced (returned to, loaded, started) stands paused
 * by what replaced it alone: what stopped the state left behind does not belong to it.
 */
describe('what pausedBy holds', () => {
  it('after a return from a failure: exactly [player] at the tick returned to, with the failure gone', async () => {
    const c = await started(harness());
    await stepUntil(c, (p) => p.cause === 'failure', 8 * S);
    expect(causes(c.clock().pausedBy)).toEqual(['start:commission', 'event:design_needed', 'failure']);
    expect(await c.dispatch({ type: 'return_to', point: { kind: 'year', year: 1 } })).toEqual({ ok: true });
    expect(c.clock().pausedBy).toEqual([{ cause: 'player', tick: 0, event: null }]);
    expect(c.failure()).toBeNull();
    expect(c.status()).toEqual({ kind: 'playing' });
  });

  it('after a return to this season’s start from a failure: [player] too, not the failure', async () => {
    const c = await started(harness());
    await stepUntil(c, (p) => p.cause === 'failure', 8 * S);
    const tick = c.view()?.tick;
    expect(await c.dispatch({ type: 'return_to', point: { kind: 'season' } })).toEqual({ ok: true });
    expect(c.clock().pausedBy).toEqual([{ cause: 'player', tick, event: null }]);
  });

  it('after a return from the completed ark: exactly [player], not `complete`', async () => {
    const h = harness({ campaignText: rtSaves.serializeRtCampaign(carried('complete')) });
    const c = await createRtController(h.deps);
    expect(c.status()).toEqual({ kind: 'complete' });
    expect(await c.dispatch({ type: 'return_to', point: { kind: 'year', year: 30 }, token: tokenNow(c) })).toEqual({ ok: true });
    expect(c.clock().pausedBy).toEqual([{ cause: 'player', tick: c.view()?.tick, event: null }]);
    expect(c.status()).toEqual({ kind: 'playing' });
  });

  it('after a return while running: [player]; while paused by events: [player], the events dropped', async () => {
    const c = await started(harness());
    await c.step(1);
    expect(causes(c.clock().pausedBy)).toEqual(['start:commission', 'event:design_needed']);
    expect(await c.dispatch({ type: 'return_to', point: { kind: 'season' } })).toEqual({ ok: true });
    expect(c.clock().pausedBy).toEqual([{ cause: 'player', tick: 0, event: null }]);
    // Running (a carried-over game with its design set, so that nothing stops it in the first ticks).
    const r = harness({ fixture: 'early' });
    const d = await createRtController(r.deps);
    const start = d.view()?.tick ?? 0;
    expect(await d.dispatch({ type: 'resume' })).toEqual({ ok: true });
    r.advance(1000);
    expect(d.clock().running).toBe(true);
    expect(d.view()?.tick).toBeGreaterThan(start);
    expect(await d.dispatch({ type: 'return_to', point: { kind: 'season' } })).toEqual({ ok: true });
    expect(d.clock()).toMatchObject({ running: false, pausedBy: [{ cause: 'player', tick: start, event: null }] });
  });

  it('a refused return changes nothing', async () => {
    const c = await started(harness());
    await c.step(1);
    const before = c.clock().pausedBy;
    expect(await c.dispatch({ type: 'return_to', point: { kind: 'year', year: 4 } })).toEqual({ ok: false, reason: 'no_restore_point' });
    expect(c.clock().pausedBy).toEqual(before);
  });

  it('after load_save: the pauses the state as saved calls for, then loaded, or [carried_over] for a game of the turn-based version; nothing older', async () => {
    const h = harness();
    const c = await started(h);
    await c.step(1);
    await c.dispatch({ type: 'pause' });
    const needed = c.clock().pausedBy.find((p) => p.cause === 'event');
    expect(needed?.event?.id).toBe('design_needed');
    expect(await c.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    // The start and the first tick's pause stood before the load: only the pause the saved state calls for stands again, not the start.
    expect(c.clock().pausedBy).toEqual([needed, { cause: 'loaded', tick: 1, event: null }]);
    const old = harness({ campaignText: SAVE_3 });
    const d = await createRtController(old.deps);
    await d.step(1);
    await d.dispatch({ type: 'dismiss', notice: 'carried_over' });
    expect(await d.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    expect(d.clock().pausedBy).toEqual([{ cause: 'carried_over', tick: 22 * S, event: null }]);
    expect(d.rtNotice()).toBe('carried_over');
  });

  it('after new_campaign: exactly [start] with the commission, nothing older', async () => {
    const h = harness();
    const c = await started(h);
    await c.step(1);
    expect(await c.dispatch({ type: 'new_campaign', seed: 2, replace: true, token: tokenNow(c) })).toEqual({ ok: true });
    expect(c.clock().pausedBy).toEqual([{ cause: 'start', tick: 0, event: { id: 'commission', params: {} } }]);
  });

  it('dismiss, the switches, the speed, reading and every action of the simulation leave it as it is; only resume empties it', async () => {
    const c = await createRtController(harness({ fixture: 'early' }).deps);
    await c.step(1);
    const before = c.clock().pausedBy;
    expect(causes(before)).toEqual(['carried_over']);
    const actions: RtControllerAction[] = [
      { type: 'dismiss', notice: 'carried_over' },
      { type: 'set_option', option: 'pause_at_season_end', on: true },
      { type: 'set_option', option: 'pause_on_alert', on: false },
      { type: 'set_speed', speed: 4 },
      { type: 'set_rest', on: false },
      { type: 'set_role', member: 'ham', role: 'farmer' },
      { type: 'set_focus', skill: null },
      { type: 'set_worship', rotation: [] },
      { type: 'set_design', section: 'hull', values: { hull_length: 300 } },
      { type: 'pause' },
    ];
    for (const action of actions) {
      await c.dispatch(action);
      expect(c.clock().pausedBy, JSON.stringify(action)).toEqual(before);
    }
    c.view();
    c.seasonEvents();
    c.stored();
    c.kept();
    c.failure();
    c.returnYears();
    expect(c.clock().pausedBy).toEqual(before);
    expect(await c.dispatch({ type: 'resume' })).toEqual({ ok: true });
    expect(c.clock().pausedBy).toEqual([]);
  });
});
