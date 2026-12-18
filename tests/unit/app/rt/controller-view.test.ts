import { describe, expect, it } from 'vitest';
import { rt, rtSaves } from '../../../../src/sim/index.ts';
import { createRtController } from '../../../../src/app/rt/index.ts';
import type { TickedEvent } from '../../../../src/app/rt/index.ts';
import { carried, harness, started, stepThrough } from './helpers.ts';

const S = rt.SEASON_TICKS;

describe('what the interface reads (rules section 17)', () => {
  it('the view is worked out once per change of the state and handed out as it is until the state changes', async () => {
    const h = harness();
    const c = await started(h);
    const first = c.view();
    expect(c.view()).toBe(first);
    expect(Object.isFrozen(first)).toBe(true);
    // An action changes the state: a new view.
    await c.dispatch({ type: 'set_role', member: 'ham', role: 'farmer' });
    const second = c.view();
    expect(second).not.toBe(first);
    expect(c.view()).toBe(second);
    // A refused action does not.
    expect(await c.dispatch({ type: 'set_role', member: 'ham', role: 'joiner' })).toEqual({ ok: false, reason: 'skill_missing' });
    expect(c.view()).toBe(second);
    await c.step(1);
    expect(c.view()).not.toBe(second);
    expect(c.view()?.tick).toBe(1);
  });

  it('a frame that only moves time calls the light listener once; one that pauses calls the full one; events come first, in order, with their ticks', async () => {
    const h = harness();
    const c = await started(h);
    await c.step(1);
    const calls: string[] = [];
    const events: TickedEvent[] = [];
    c.subscribe(() => calls.push('change'));
    c.subscribeTime(() => calls.push('time'));
    c.subscribeEvents((batch) => {
      calls.push(`events ${batch.length}`);
      events.push(...batch);
    });
    await c.dispatch({ type: 'resume' });
    expect(calls).toEqual(['change']);
    calls.length = 0;
    h.advance(100);
    h.advance(50);
    h.advance(100);
    expect(calls).toEqual(['time', 'time']);
    calls.length = 0;
    // Up to the season's end with its switch on: the frame that ends the season tells its events, then the change.
    await c.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    calls.length = 0;
    await c.dispatch({ type: 'set_speed', speed: 4 });
    for (let i = 0; i < 1000 && c.clock().running; i++) h.advance(200);
    expect(calls.slice(-2)).toEqual(['events 1', 'change']);
    expect(events.at(-1)).toEqual({ tick: S - 1, event: { id: 'unity_word', params: { word: 'steady' } } });
    expect(calls.filter((x) => x === 'change')).toHaveLength(2);
  });

  it('clock() gives the tick now, so that a listener of time needs no view; null without a campaign', async () => {
    const empty = await createRtController(harness().deps);
    expect(empty.clock().tick).toBeNull();
    const h = harness({ fixture: 'early' });
    const c = await createRtController(h.deps);
    const start = c.view()?.tick ?? -1;
    expect(c.clock().tick).toBe(start);
    const seen: (number | null)[] = [];
    c.subscribeTime(() => seen.push(c.clock().tick));
    await c.dispatch({ type: 'resume' });
    h.advance(100);
    h.advance(100);
    h.advance(300);
    expect(seen).toEqual([start + 1, start + 2, start + 5]);
    expect(c.clock().tick).toBe(c.view()?.tick);
  });

  // Step 32d's review (item 4.8): controller.test.ts at cf51d0b8 held this for the turn-based controller.
  it('listeners are called once per changing action, after it and never during it, and can unsubscribe', async () => {
    const h = harness();
    const c = await started(h);
    await c.step(1);
    const seen: string[] = [];
    // Called after the action: the view it reads shows the whole action already (the role, and the design with its save).
    const off = c.subscribe(() => {
      const ham = c.view()?.members.find((m) => m.id === 'ham');
      seen.push(`${ham?.role ?? 'none'} ${String(c.view()?.design.hull_length)}`);
    });
    const act = (a: Parameters<typeof c.dispatch>[0]) => {
      const before = seen.length;
      const done = c.dispatch(a);
      // Never during it: nothing is called before the action's promise is handed back.
      expect(seen).toHaveLength(before);
      return done;
    };
    expect(await act({ type: 'set_role', member: 'ham', role: 'farmer' })).toEqual({ ok: true });
    expect(seen).toEqual(['farmer null']);
    // A design change is a save moment as well: still one call.
    expect(await act({ type: 'set_design', section: 'hull', values: { hull_length: 300 } })).toEqual({ ok: true });
    await c.flush();
    expect(seen).toEqual(['farmer null', 'farmer 300']);
    // A refused action changes nothing and calls nobody.
    expect(await act({ type: 'set_role', member: 'ham', role: 'joiner' })).toEqual({ ok: false, reason: 'skill_missing' });
    expect(seen).toHaveLength(2);
    off();
    expect(await act({ type: 'set_role', member: 'ham', role: 'hauler' })).toEqual({ ok: true });
    await c.flush();
    expect(seen).toHaveLength(2);
    expect(c.view()?.members.find((m) => m.id === 'ham')?.role).toBe('hauler');
  });

  it('a listener that throws stops neither the game nor the other listeners', async () => {
    const errors: unknown[] = [];
    const h = harness({ onListenerError: (error) => errors.push(error) });
    const c = await started(h);
    let heard = 0;
    c.subscribe(() => {
      throw new Error('listener');
    });
    c.subscribe(() => (heard += 1));
    await c.dispatch({ type: 'set_role', member: 'ham', role: 'farmer' });
    expect(heard).toBe(1);
    expect(errors).toHaveLength(1);
  });

  it('passes the order and role checks through, and the years that can be returned to', async () => {
    const c = await started(harness());
    expect(c.checkRole('ham', 'farmer', null)).toEqual({ ok: true, notes: [], consentFor: [] });
    expect(c.checkRole('ham', 'joiner', null)).toEqual({ ok: false, reason: 'skill_missing' });
    // Step 22c: what a role would bring, as the view shows it once given; refused as the check refuses.
    const asked = c.outlook('ham', 'farmer', null);
    expect(asked?.ok && asked.outlook?.role).toBe('farmer');
    expect(c.outlook('ham', 'joiner', null)).toEqual({ ok: false, reason: 'skill_missing' });
    expect(c.outlook('ham', null, null)).toEqual({ ok: true, outlook: null });
    await c.dispatch({ type: 'set_role', member: 'ham', role: 'farmer' });
    expect(asked).toEqual({ ok: true, outlook: c.view()?.members.find((m) => m.id === 'ham')?.brings });
    expect(c.checkOrder('noah', { kind: 'explore', x: -1, y: -1 })).toMatchObject({ ok: false });
    expect(c.returnYears()).toEqual([1]);
    await stepThrough(c, 4 * S);
    expect(c.returnYears()).toEqual([1, 2]);
  });

  it('a loaded game’s season lists come from the events of the tick that led to it; nothing else of a season is saved', async () => {
    // A carried-over campaign at a season's start: its events (the season engine's last ones) belong to the season before.
    const c = await started(harness({ testCampaignOverStoredText: carried('early') }));
    expect(c.view()?.tick).toBe(9 * S);
    expect(c.seasonEvents().running).toEqual([]);
    expect(c.seasonEvents().ended.every((e) => e.tick === 9 * S - 1)).toBe(true);
  });

  it('refuses what it does not know and what needs a game it does not hold', async () => {
    const h = harness();
    const c = await started(h);
    expect(await c.dispatch({ type: 'fight' } as never)).toEqual({ ok: false, reason: 'unknown_action' });
    expect(await c.dispatch({ type: 'set_option', option: 'louder' as never, on: true })).toEqual({ ok: false, reason: 'invalid_option' });
    expect(await c.dispatch({ type: 'new_campaign', seed: 2 })).toEqual({ ok: false, reason: 'replace_needed' });
    const stored = c.stored();
    await c.dispatch({ type: 'delete_save', token: stored.state === 'present' ? stored.token : '' });
    expect(c.view()).toBeNull();
    expect(c.clock()).toEqual({ running: false, speed: 1, pausedBy: [], tick: null });
    expect(await c.dispatch({ type: 'resume' })).toEqual({ ok: false, reason: 'no_campaign' });
    expect(await c.dispatch({ type: 'set_role', member: 'ham', role: 'farmer' })).toEqual({ ok: false, reason: 'no_campaign' });
    expect(await c.step(5)).toEqual({ ran: 0, tick: 0, stoppedBy: [] });
  });

  it('a new campaign that names no seed takes the seed of `?seed=` once, then the seed source', async () => {
    const h = harness({ seed: 7, newSeed: () => 8 });
    const c = await createRtController(h.deps);
    const seedOf = async (): Promise<number> => {
      await c.flush();
      const loaded = rtSaves.loadRtCampaign(h.campaign.peek() ?? '');
      return loaded.ok ? loaded.campaign.current.seed : -1;
    };
    expect(await c.dispatch({ type: 'new_campaign' })).toEqual({ ok: true });
    expect(await seedOf()).toBe(7);
    // The new game goes over the stored one with its token (without it, it would be played in memory: as in the turn-based controller).
    const token = (): string | undefined => {
      const stored = c.stored();
      return stored.state === 'present' ? stored.token : undefined;
    };
    expect(await c.dispatch({ type: 'new_campaign', replace: true, token: token() })).toEqual({ ok: true });
    expect(await seedOf()).toBe(8);
    expect(await c.dispatch({ type: 'new_campaign', replace: true, seed: 12, token: token() })).toEqual({ ok: true });
    expect(await seedOf()).toBe(12);
    expect(await c.dispatch({ type: 'new_campaign', replace: true, seed: Number.NaN })).toEqual({ ok: false, reason: 'invalid_seed' });
  });
});
