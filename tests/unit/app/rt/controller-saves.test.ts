import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rt, rtEngine, rtSaves } from '../../../../src/sim/index.ts';
import type { ReplaceResult, SaveStores } from '../../../../src/app/controller/store.ts';
import { memoryPair, memorySaveStore } from '../../../../src/app/controller/store.ts';
import { tokenOf } from '../../../../src/app/controller/slot.ts';
import { createRtController, memoryKeptStore } from '../../../../src/app/rt/index.ts';
import type { KeptStore } from '../../../../src/app/rt/index.ts';
import { SAVE_3, causes, harness, started, stepThrough } from './helpers.ts';

const S = rt.SEASON_TICKS;
const WARNED = readFileSync(new URL('../../sim/saves/format5-seed1-warned-turn6.json', import.meta.url), 'utf8');

describe('saving (rules section 18)', () => {
  it('writes at every save moment and at nothing else', async () => {
    const h = harness();
    const c = await started(h);
    // A new campaign is saved when it starts.
    expect(h.writes.length).toBe(1);
    const count = async (): Promise<number> => {
      await c.flush();
      return h.writes.length;
    };
    // The first tick pauses (a design section must be set): a pause is a save moment.
    await c.step(1);
    expect(await count()).toBe(2);
    // Actions of the player, the speed, the switches and a notice are not save moments.
    await c.dispatch({ type: 'set_role', member: 'ham', role: 'farmer' });
    await c.dispatch({ type: 'set_rest', on: false });
    await c.dispatch({ type: 'set_speed', speed: 2 });
    await c.dispatch({ type: 'set_option', option: 'pause_on_alert', on: false });
    expect(await count()).toBe(2);
    // A design change is.
    expect(await c.dispatch({ type: 'set_design', section: 'hull', values: { hull_length: 300 } })).toEqual({ ok: true });
    expect(await count()).toBe(3);
    // Ticks within a season are not; the season's start is.
    await stepThrough(c, S - 2);
    expect(c.view()?.tick).toBe(S - 1);
    expect(await count()).toBe(3);
    await c.step(1);
    expect(c.view()?.tick).toBe(S);
    expect(await count()).toBe(4);
    // Running is not; the player's pause is.
    await c.dispatch({ type: 'resume' });
    h.advance(100);
    h.advance(100);
    expect(await count()).toBe(4);
    await c.dispatch({ type: 'pause' });
    expect(await count()).toBe(5);
    // The page hidden is, while paused too.
    h.visibility(true);
    expect(await count()).toBe(6);
    h.visibility(false);
    expect(await count()).toBe(6);
    // What is written is the game held, read back to the same text.
    const stored = h.campaign.peek() ?? '';
    const loaded = rtSaves.loadRtCampaign(stored);
    expect(loaded.ok && rtSaves.serializeRtCampaign(loaded.campaign)).toBe(stored);
    expect(loaded.ok && loaded.campaign.current.tick).toBe(c.view()?.tick);
    // The plan record of the turn-based game is never written.
    expect(h.plan.peek()).toBeNull();
  });

  it('never makes the clock wait for a write: time goes on while a write hangs, and the newest text replaces one still waiting', async () => {
    const campaign = memorySaveStore();
    const held: (() => void)[] = [];
    let hang = false;
    const attempts: string[] = [];
    const pair = memoryPair(campaign, memorySaveStore());
    const stores: SaveStores = {
      ...pair,
      campaign: {
        ...campaign,
        replace: (expected: string | null, next: string | null) => {
          attempts.push(next ?? '');
          if (!hang) return campaign.replace(expected, next);
          return new Promise<ReplaceResult>((resolve) => held.push(() => void campaign.replace(expected, next).then(resolve)));
        },
      },
    };
    const h = harness({ stores, storageTimeoutMs: 60_000 });
    const c = await started(h);
    await c.step(1);
    await c.flush();
    hang = true;
    attempts.length = 0;
    await c.dispatch({ type: 'set_speed', speed: 4 });
    await c.dispatch({ type: 'resume' });
    // Three seasons' starts go by while the first of their writes hangs. Between frames the page's other work runs, as in a browser.
    for (let i = 0; i < 4000 && (c.view()?.tick ?? 0) < 3 * S + 1; i++) {
      h.advance(100);
      await new Promise((resolve) => setImmediate(resolve));
      if (!c.clock().running) await c.dispatch({ type: 'resume' });
    }
    expect(c.view()?.tick).toBeGreaterThan(3 * S);
    expect(held.length).toBe(1);
    // Let it land: only the newest text waits behind it, and it is the one written next.
    hang = false;
    held.shift()?.();
    await c.flush();
    const last = rtSaves.loadRtCampaign(campaign.peek() ?? '');
    expect(last.ok && last.campaign.current.tick).toBe(3 * S);
    // The text of the second season's start was replaced while it waited: two writes, of the first and the third.
    const ticks = attempts.map((text) => {
      const read = rtSaves.loadRtCampaign(text);
      return read.ok ? read.campaign.current.tick : -1;
    });
    expect(ticks).toEqual([S, 3 * S]);
  });

  it('a second writer: the write is refused, saving says conflict and the notice names the other text, as in the turn-based controller', async () => {
    const h = harness();
    const c = await started(h);
    await c.flush();
    // Another tab wrote another game.
    const other = rtSaves.serializeRtCampaign(rtEngine.newRtCampaign(99));
    h.campaign.poke(other);
    await c.step(1);
    await c.flush();
    expect(h.campaign.peek()).toBe(other);
    expect(c.saving()).toBe('conflict');
    expect(c.notice()).toMatchObject({ id: 'save_conflict', token: tokenOf(other) });
    expect(c.stored()).toMatchObject({ state: 'present', kind: 'readable', tick: 0, year: 1, turnBased: false, token: tokenOf(other) });
    // With its token the player keeps this game over it.
    expect(await c.dispatch({ type: 'keep_this_game', token: tokenOf(other) })).toEqual({ ok: true });
    expect(c.saving()).toBe('ok');
    expect(c.notice()).toBeNull();
    expect(c.stored()).toMatchObject({ kind: 'ours', tick: 1 });
  });

  it('refuses an unreadable or a newer text as the turn-based controller does, and keeps it', async () => {
    for (const [text, notice] of [
      ['{"formatVersion":', 'save_unreadable'],
      ['{"formatVersion":99,"current":{}}', 'save_newer'],
    ] as const) {
      const h = harness({ campaignText: text });
      const c = await createRtController(h.deps);
      expect(c.view()).toBeNull();
      expect(c.status()).toEqual({ kind: 'no_campaign', notice });
      expect(c.notice()).toMatchObject({ id: notice, token: tokenOf(text) });
      expect(await c.dispatch({ type: 'load_save' })).toEqual({ ok: false, reason: notice });
      // A new game without the token is played in memory; the text stays.
      expect(await c.dispatch({ type: 'new_campaign', seed: 3 })).toEqual({ ok: true, notice });
      await c.step(1);
      await c.flush();
      expect(h.campaign.peek()).toBe(text);
      expect(c.saving()).toBe('conflict');
    }
  });

  it('deletes the stored game with its token; the game ends, and the old plan record is left alone', async () => {
    const h = harness();
    h.plan.poke('{"a plan of the turn-based game":true}');
    const c = await started(h);
    const stored = c.stored();
    expect(stored.state).toBe('present');
    expect(await c.dispatch({ type: 'delete_save' })).toEqual({ ok: false, reason: 'save_conflict' });
    expect(await c.dispatch({ type: 'delete_save', token: stored.state === 'present' ? stored.token : '' })).toEqual({ ok: true });
    expect(h.campaign.peek()).toBeNull();
    expect(c.view()).toBeNull();
    expect(c.status()).toEqual({ kind: 'no_campaign', notice: null });
    expect(h.plan.peek()).toBe('{"a plan of the turn-based game":true}');
  });

  it('a reload opens the saved game paused, where it was saved', async () => {
    const h = harness();
    const c = await started(h);
    await stepThrough(c, S + 5);
    await c.dispatch({ type: 'resume' });
    h.advance(100);
    await c.dispatch({ type: 'pause' });
    await c.flush();
    const tick = c.view()?.tick;
    c.dispose();
    const again = await createRtController(h.deps);
    expect(again.view()?.tick).toBe(tick);
    expect(again.clock()).toEqual({ running: false, speed: 1, pausedBy: [{ cause: 'loaded', tick, event: null }], tick });
    expect(again.stored()).toMatchObject({ kind: 'ours', tick });
  });
});

describe('games of the turn-based version (decision 175)', () => {
  it('opens a text of format 3 carried over, paused, with the notice; nothing is written until a save moment', async () => {
    const h = harness({ campaignText: SAVE_3 });
    const c = await createRtController(h.deps);
    const view = c.view();
    expect(view?.tick).toBe(22 * S);
    expect(causes(c.clock().pausedBy)).toEqual(['carried_over']);
    expect(c.rtNotice()).toBe('carried_over');
    expect(c.stored()).toMatchObject({ kind: 'ours', turnBased: true });
    await c.flush();
    expect(h.writes).toEqual([]);
    expect(h.kept.texts.filter((t) => t !== null)).toEqual([]);
  });

  it('copies the old text byte for byte before the first write in the new format, and never touches it again', async () => {
    const h = harness({ campaignText: SAVE_3 });
    const c = await createRtController(h.deps);
    await c.step(1);
    await c.dispatch({ type: 'pause' });
    h.visibility(true);
    await c.flush();
    // Written in the new format; the old text is kept beside it, exactly.
    expect(h.writes.length).toBeGreaterThan(0);
    expect(h.campaign.peek()?.startsWith('{"formatVersion":6,')).toBe(true);
    expect(h.kept.texts[0]).toBe(SAVE_3);
    // Named as stored() names a game: the token, and where it stands (turn 22 of the turn-based game is year 6, `harvest`).
    expect(c.kept()).toEqual([{ token: tokenOf(SAVE_3), kind: 'readable', tick: 22 * S, year: 6, season: 'harvest' }]);
    expect(c.stored()).toMatchObject({ kind: 'ours', turnBased: false });
    // Many saves later it is the same text, and the only one kept.
    for (let i = 0; i < 5; i++) {
      await stepThrough(c, S);
      h.visibility(true);
      h.visibility(false);
    }
    await c.flush();
    expect(h.writes.length).toBeGreaterThan(6);
    expect(h.kept.texts).toEqual([SAVE_3, null, null, null]);
    // After a reload it is still there, and the game loads in the new format.
    c.dispose();
    const again = await createRtController(h.deps);
    expect(causes(again.clock().pausedBy)).toEqual(['loaded']);
    expect(again.rtNotice()).toBeNull();
    expect(again.kept()?.map((k) => k.token)).toEqual([tokenOf(SAVE_3)]);
    expect(h.kept.texts[0]).toBe(SAVE_3);
    // Deleting the saved game leaves it; only its own action deletes it.
    const stored = again.stored();
    await again.dispatch({ type: 'delete_save', token: stored.state === 'present' ? stored.token : '' });
    expect(h.kept.texts[0]).toBe(SAVE_3);
    expect(await again.dispatch({ type: 'delete_kept', token: 'not-a-token' })).toEqual({ ok: false, reason: 'no_kept' });
    expect(await again.dispatch({ type: 'delete_kept', token: tokenOf(SAVE_3) })).toEqual({ ok: true });
    expect(h.kept.texts[0]).toBeNull();
    expect(again.kept()).toEqual([]);
  });

  it('a copy that fails stops the write of the new format, says so as a save problem, and is tried again at the next save moment', async () => {
    const real = memoryKeptStore();
    let fail = true;
    const kept: KeptStore = {
      list: () => real.list(),
      keep: (text) => (fail ? Promise.reject(new Error('QuotaExceededError')) : real.keep(text)),
      remove: (text) => real.remove(text),
    };
    const h = harness({ campaignText: SAVE_3, kept });
    const c = await createRtController(h.deps);
    await c.step(1);
    h.visibility(true);
    await c.flush();
    expect(h.campaign.peek()).toBe(SAVE_3);
    expect(h.writes).toEqual([]);
    expect(c.saving()).toBe('keep_failed');
    // Storage takes it again: the next save moment copies first, then writes.
    fail = false;
    h.visibility(false);
    h.visibility(true);
    await c.flush();
    expect(real.texts[0]).toBe(SAVE_3);
    expect(h.campaign.peek()?.startsWith('{"formatVersion":6,')).toBe(true);
    expect(c.saving()).toBe('ok');
  });

  it('a new game over an old text with its token keeps the old text too', async () => {
    const h = harness({ campaignText: SAVE_3 });
    const c = await createRtController(h.deps);
    expect(await c.dispatch({ type: 'new_campaign', seed: 4, replace: true, token: tokenOf(SAVE_3) })).toEqual({ ok: true });
    await c.flush();
    expect(h.kept.texts[0]).toBe(SAVE_3);
    expect(c.view()?.tick).toBe(0);
  });

  it('keeps a second old game in a record of its own, and never writes over one kept', async () => {
    const other = SAVE_3.replace('"seed":5', '"seed":6');
    const h = harness({ campaignText: SAVE_3 });
    h.kept.texts[0] = other;
    const c = await createRtController(h.deps);
    h.visibility(true);
    await c.flush();
    expect(h.kept.texts).toEqual([other, SAVE_3, null, null]);
  });

  /*
   * Step 32d's review (item 4.6): slot.test.ts at cf51d0b8 opened saves of formats 1 and 2 through the turn-based
   * controller ("stays untouched until the campaign is next written, then is exact serializeCampaign output"). Here
   * through the controller in real time. The source is the same as there: a campaign of seed 1 whose household has
   * warned, at turn 6, recorded with the base's code (tests/unit/sim/saves/format5-seed1-warned-turn6.json), written
   * back as format 2 and as format 1 the way slot.test.ts did it (warn_response loses the member; format 1 loses the
   * tools and the smith's flag; nothing else is changed, so the later migrations run over it as they did there).
   */
  const older = (version: 1 | 2): string => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type Json = Record<string, any>;
    const each = (data: Json, change: (s: Json) => Json): Json => ({ ...data, current: change(data.current), seasonStart: change(data.seasonStart), restorePoints: data.restorePoints.map(change) });
    const noMember = (s: Json): Json => ({
      ...s,
      lastEvents: s.lastEvents.map((e: Json) => (e.id === 'warn_response' ? { ...e, params: Object.fromEntries(Object.entries(e.params as Json).filter(([k]) => k !== 'member')) } : e)),
    });
    const noTools = (s: Json): Json => Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'tools' && k !== 'smithOfferTold'));
    const data = each(JSON.parse(WARNED) as Json, noMember);
    return JSON.stringify(version === 2 ? { ...data, formatVersion: 2 } : each({ ...data, formatVersion: 1 }, noTools));
  };

  for (const version of [2, 1] as const) {
    it(`a format-${version} save opens carried over, stays untouched until the next save moment, then is written as the engine writes it with the old text kept`, async () => {
      const text = older(version);
      expect(JSON.parse(text)).toMatchObject({ formatVersion: version });
      const warnings = (JSON.parse(text) as { current: { lastEvents: { id: string; params: object }[] } }).current.lastEvents.filter((e) => e.id === 'warn_response');
      expect(warnings.length).toBeGreaterThan(0);
      for (const w of warnings) expect(w.params).not.toHaveProperty('member');
      if (version === 1) expect(text).not.toContain('smithOfferTold');
      if (version === 1) expect(text).not.toContain('"tools"');
      const loaded = rtSaves.loadRtCampaign(text);
      if (!loaded.ok) throw new Error(JSON.stringify(loaded));
      expect(loaded.carriedOver).toBe(true);
      const h = harness({ campaignText: text });
      const c = await createRtController(h.deps);
      expect(c.view()).toEqual(rtEngine.view(loaded.campaign.current));
      expect(c.view()?.tick).toBe(6 * S);
      expect(causes(c.clock().pausedBy)).toEqual(['carried_over']);
      expect(c.rtNotice()).toBe('carried_over');
      // An action that is not a save moment writes nothing.
      expect(await c.dispatch({ type: 'set_rest', on: true })).toEqual({ ok: true });
      await c.flush();
      expect(h.writes).toEqual([]);
      expect(h.campaign.peek()).toBe(text);
      // A design change is a save moment: the old text is kept byte for byte, and the game is written in format 6, as the engine writes it.
      expect(await c.dispatch({ type: 'set_design', section: 'door', values: { door_position: 'side' } })).toEqual({ ok: true });
      await c.flush();
      expect(h.kept.texts[0]).toBe(text);
      const rest = rtEngine.actCampaign(loaded.campaign, { type: 'set_rest', on: true });
      const door = rest.ok && rtEngine.actCampaign(rest.campaign, { type: 'set_design', section: 'door', values: { door_position: 'side' } });
      if (!door || !door.ok) throw new Error('refused');
      expect(h.campaign.peek()).toBe(rtSaves.serializeRtCampaign(door.campaign));
      expect(h.campaign.peek()?.startsWith('{"formatVersion":6,')).toBe(true);
    });
  }
});
