import { describe, expect, it } from 'vitest';
import { getMap, rt, rtEngine } from '../../../../src/sim/index.ts';
import type { RtCampaign, RegionId } from '../../../../src/sim/index.ts';
import { createRtController } from '../../../../src/app/rt/index.ts';
import type { RtController } from '../../../../src/app/rt/index.ts';
import { carried, causes, harness, started, stepThrough, stepUntil } from './helpers.ts';
import type { Harness } from './helpers.ts';

const S = rt.SEASON_TICKS;

/** A campaign with `member` standing in a piece of land of `region`. */
function withMemberIn(campaign: RtCampaign, member: string, region: RegionId): RtCampaign {
  const map = getMap();
  const hex = map.hexes.findIndex((h) => h.region === region && h.terrain !== 'water');
  const members = campaign.current.members.map((m) => (m.id === member ? { ...m, where: { kind: 'place' as const, hex } } : m));
  return { ...campaign, current: { ...campaign.current, members } };
}

/** The `early` fixture (carried over): its next season's end makes the eastern plain threatened, by a draw. */
const early = (): RtCampaign => carried('early');

/** Resumes and runs frames of a tenth of a second at 4× until the game pauses (or `limit` frames). */
async function runUntilPaused(h: Harness, c: RtController, limit = 20_000): Promise<void> {
  await c.dispatch({ type: 'set_speed', speed: 4 });
  await c.dispatch({ type: 'resume' });
  for (let i = 0; i < limit && c.clock().running; i++) h.advance(100);
}

describe('what pauses the game (rules section 15, decisions 174, 200 and 201)', () => {
  it('a new campaign starts paused at tick 0, after the commission', async () => {
    const c = await started(harness());
    expect(c.view()?.tick).toBe(0);
    expect(c.clock()).toEqual({ running: false, speed: 1, pausedBy: [{ cause: 'start', tick: 0, event: { id: 'commission', params: {} } }], tick: 0 });
    expect(c.seasonEvents()).toEqual({ running: [{ tick: 0, event: { id: 'commission', params: {} } }], ended: [] });
  });

  it('a design section that must be set pauses the game (the first tick of a campaign tells it)', async () => {
    const h = harness();
    const c = await started(h);
    await runUntilPaused(h, c);
    expect(c.view()?.tick).toBe(1);
    expect(causes(c.clock().pausedBy)).toEqual(['event:design_needed']);
  });

  it('the player pauses, and resume clears the list; reading or closing a notice never starts time', async () => {
    // `?fixture=` carries a campaign of the season engine over, as a saved game of the turn-based version is.
    const h = harness({ fixture: 'early' });
    const c = await createRtController(h.deps);
    expect(causes(c.clock().pausedBy)).toEqual(['carried_over']);
    expect(c.rtNotice()).toBe('carried_over');
    expect(await c.dispatch({ type: 'dismiss', notice: 'carried_over' })).toEqual({ ok: true });
    expect(c.rtNotice()).toBeNull();
    expect(c.clock().running).toBe(false);
    expect(await c.dispatch({ type: 'dismiss', notice: 'carried_over' })).toEqual({ ok: false, reason: 'nothing_to_dismiss' });
    await c.dispatch({ type: 'resume' });
    expect(c.clock()).toMatchObject({ running: true, pausedBy: [] });
    h.advance(100);
    h.advance(100);
    await c.dispatch({ type: 'pause' });
    expect(c.clock()).toMatchObject({ running: false, pausedBy: [{ cause: 'player', tick: c.view()?.tick, event: null }] });
    // Pausing again changes nothing.
    await c.dispatch({ type: 'pause' });
    expect(c.clock().pausedBy).toHaveLength(1);
  });

  it('the page hidden pauses a running game, and on its return the game stays paused', async () => {
    const h = harness({ testCampaignOverStoredText: early() });
    const c = await createRtController(h.deps);
    await c.dispatch({ type: 'resume' });
    h.advance(100);
    h.advance(100);
    const tick = c.view()?.tick;
    h.visibility(true);
    expect(c.clock()).toMatchObject({ running: false, pausedBy: [{ cause: 'hidden', tick, event: null }] });
    h.visibility(false);
    for (let i = 0; i < 10; i++) h.advance(100);
    expect(c.clock().running).toBe(false);
    expect(c.view()?.tick).toBe(tick);
  });

  it('a season’s end pauses only with its switch on, before the first tick of the next season; the panel’s events are the season’s', async () => {
    for (const on of [false, true]) {
      const h = harness();
      const c = await started(h);
      await c.step(1);
      if (on) await c.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
      expect(h.options.pauseAtSeasonEnd).toBe(on ? true : undefined);
      const seen = await stepThrough(c, S - 1);
      expect(c.view()?.tick).toBe(S);
      expect(causes(seen)).toEqual(on ? ['season_end'] : []);
      if (on) expect(c.clock().pausedBy.at(-1)).toEqual({ cause: 'season_end', tick: S, event: null });
      // The season that ended told the commission, the design needed and the word of unity at its end.
      expect(c.seasonEvents().ended.map((e) => [e.tick, e.event.id])).toEqual([
        [0, 'commission'],
        [0, 'design_needed'],
        [S - 1, 'unity_word'],
      ]);
      expect(c.seasonEvents().running).toEqual([]);
    }
  });

  it('a switch changed while the game runs holds from the next event on', async () => {
    const h = harness();
    const c = await started(h);
    await c.step(1);
    await c.dispatch({ type: 'resume' });
    await c.dispatch({ type: 'set_speed', speed: 4 });
    for (let i = 0; i < 20; i++) h.advance(100);
    expect(c.clock().running).toBe(true);
    await c.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    for (let i = 0; i < 2000 && c.clock().running; i++) h.advance(100);
    expect(c.view()?.tick).toBe(S);
    expect(causes(c.clock().pausedBy)).toEqual(['season_end']);
  });

  it('an alert that concerns a member pauses with its switch on; with it off, or when it concerns nobody, it is a notice', async () => {
    const cases: { readonly member: boolean; readonly on: boolean; readonly pauses: boolean }[] = [
      { member: true, on: true, pauses: true },
      { member: true, on: false, pauses: false },
      { member: false, on: true, pauses: false },
    ];
    for (const { member, on, pauses } of cases) {
      const h = harness({ testCampaignOverStoredText: member ? withMemberIn(early(), 'shem', 'eastern_plain') : early() });
      if (!on) h.options = { pauseOnAlert: false };
      const c = await createRtController(h.deps);
      expect(c.options().pause_on_alert).toBe(on);
      const told: string[] = [];
      c.subscribeEvents((events) => told.push(...events.filter((e) => e.event.id === 'region_threatened').map((e) => JSON.stringify(e.event.params))));
      const seen = await stepThrough(c, 2 * S);
      expect(told[0], JSON.stringify({ member, on })).toBe(JSON.stringify({ region: 'eastern_plain', concerns: member }));
      expect(causes(seen).includes('alert:region_threatened'), JSON.stringify({ member, on })).toBe(pauses);
    }
  });

  it('two pauses on one tick are one pause, with both in pausedBy in order: a named event, its alert and the season’s end', async () => {
    const base = withMemberIn(early(), 'shem', 'eastern_plain');
    // The violence level reaches the first named event: it falls on the eastern plain at the next season's end.
    const campaign = { ...base, current: { ...base.current, violence: 18 } };
    const h = harness({ testCampaignOverStoredText: campaign });
    h.options = { pauseAtSeasonEnd: true };
    const c = await createRtController(h.deps);
    const seen = await stepUntil(c, (p) => p.cause !== 'start', 2 * S);
    const tick = c.view()?.tick;
    expect(tick !== undefined && rt.ticksIntoSeason(tick)).toBe(0);
    expect(causes(seen)).toEqual(['event:nephilim_event_1', 'alert:region_threatened', 'season_end']);
    expect(causes(c.clock().pausedBy)).toEqual(['start', 'event:nephilim_event_1', 'alert:region_threatened', 'season_end']);
    expect(c.clock().pausedBy.slice(1).every((p) => p.tick === tick)).toBe(true);
  });

  it('a stage finished and checked pauses; the stage finished alone is a notice', async () => {
    let campaign = carried('stage_end');
    for (const member of ['noah', 'shem', 'ham', 'japheth'] as const) {
      const r = rtEngine.actCampaign(campaign, { type: 'set_role', member, role: 'joiner' });
      if (r.ok) campaign = r.campaign;
    }
    const c = await createRtController(harness({ testCampaignOverStoredText: campaign }).deps);
    const seen = await stepUntil(c, (p) => p.cause === 'event', 4 * S);
    expect(causes(seen)).toEqual(['event:section_passed']);
    expect(c.seasonEvents().running.map((e) => e.event.id).slice(-2)).toEqual(['stage_finished', 'section_passed']);
  });

  it('Lamech’s death pauses', async () => {
    const late = carried('late');
    const c = await createRtController(harness({ testCampaignOverStoredText: { ...late, current: { ...late.current, lamechDeathSeason: -1 } } }).deps);
    const seen = await stepUntil(c, (p) => p.cause === 'event', 2 * S);
    expect(causes(seen)).toEqual(['event:lamech_death']);
  });

  it('a disagreement beginning pauses', async () => {
    // Seed 15 draws a disagreement at the end of its second season.
    const h = harness();
    const c = await started(h, 15);
    const seen = await stepUntil(c, (p) => p.event?.id === 'disagreement', 3 * S);
    expect(causes(seen)).toEqual(['event:design_needed', 'event:disagreement']);
  });

  it('the ark complete pauses, and then time cannot be started', async () => {
    const done = carried('complete');
    const h = harness({ testCampaignOverStoredText: { ...done, current: { ...done.current, complete: false } } });
    const c = await createRtController(h.deps);
    await c.dispatch({ type: 'resume' });
    h.advance(100);
    expect(c.clock()).toMatchObject({ running: false, pausedBy: [{ cause: 'complete', event: { id: 'complete', params: {} } }] });
    expect(c.status()).toEqual({ kind: 'complete' });
    expect(await c.dispatch({ type: 'resume' })).toEqual({ ok: false, reason: 'campaign_complete' });
    expect(await c.step(10)).toMatchObject({ ran: 0, stoppedBy: [] });
  });

  it('a failure pauses (the failure tests are in controller-failure.test.ts)', async () => {
    const h = harness();
    const c = await started(h);
    const seen = await stepUntil(c, (p) => p.cause === 'failure', 8 * S);
    expect(causes(seen).at(-1)).toBe('failure');
    expect(c.clock().running).toBe(false);
  });
});
