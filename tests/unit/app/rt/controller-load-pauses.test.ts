import { describe, expect, it } from 'vitest';
import { DESIGN_PARAMETERS, getMap, rt, rtEngine, rtSaves } from '../../../../src/sim/index.ts';
import type { RegionId, RtCampaign, SectionId } from '../../../../src/sim/index.ts';
import { createRtController } from '../../../../src/app/rt/index.ts';
import type { Pause, RtController, RtControllerDeps } from '../../../../src/app/rt/index.ts';
import { carried, causes, harness, started, stepThrough, stepUntil } from './helpers.ts';
import type { Harness } from './helpers.ts';

/*
 * A game loaded at a pause (rules sections 15 and 18): a game is saved at every pause, and the state keeps the events of the tick that led
 * to it, so the pauses that tick made stand again after a load, before `loaded`, made by the clock's own function. A game saved while it
 * ran stands paused by the load only, and nothing pauses twice.
 */

const S = rt.SEASON_TICKS;

/** The deps of a page that reloads: the same slot, the same options, no campaign of a test's own. */
function reloaded(h: Harness): RtControllerDeps {
  const { testCampaignOverStoredText: _start, ...deps } = h.deps;
  void _start;
  return deps;
}

/** Saves, closes the page and opens it again: the game in the slot is loaded. */
async function reload(h: Harness, c: RtController): Promise<RtController> {
  await c.flush();
  c.dispose();
  return createRtController(reloaded(h));
}

/** No pause stands twice: each cause, tick and event once. */
const once = (pauses: readonly Pause[]): boolean => new Set(pauses.map((p) => JSON.stringify(p))).size === pauses.length;

/** The commanded values of one design section. */
const commanded = (section: SectionId) => Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => [p.id, p.commanded]));

/** A campaign with `member` standing in a piece of land of `region` (as controller-pauses.test.ts builds it). */
function withMemberIn(campaign: RtCampaign, member: string, region: RegionId): RtCampaign {
  const map = getMap();
  const hex = map.hexes.findIndex((h) => h.region === region && h.terrain !== 'water');
  const members = campaign.current.members.map((m) => (m.id === member ? { ...m, where: { kind: 'place' as const, hex } } : m));
  return { ...campaign, current: { ...campaign.current, members } };
}

describe('a game loaded at a pause shows that pause again', () => {
  it('a design section to set: after a reload and after load_save, the design pause stands beside loaded, at its tick', async () => {
    const h = harness();
    const c = await started(h);
    await c.step(1);
    expect(causes(c.clock().pausedBy)).toEqual(['start:commission', 'event:design_needed']);
    const needed = c.clock().pausedBy[1] as Pause;
    const again = await reload(h, c);
    expect(again.clock().pausedBy).toEqual([needed, { cause: 'loaded', tick: 1, event: null }]);
    expect(again.clock().running).toBe(false);
    // The same through the action, in the same controller.
    expect(await again.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    expect(again.clock().pausedBy).toEqual([needed, { cause: 'loaded', tick: 1, event: null }]);
    expect(once(again.clock().pausedBy)).toBe(true);
  });

  it('a design section set since (a design change is a save moment) is no longer called for: loaded only', async () => {
    const h = harness();
    const c = await started(h);
    await c.step(1);
    const section = c.clock().pausedBy[1]?.event?.params['section'] as SectionId;
    expect(c.view()?.designMissing).toContain(section);
    expect(await c.dispatch({ type: 'set_design', section, values: commanded(section) })).toEqual({ ok: true });
    expect(c.view()?.designMissing).not.toContain(section);
    const again = await reload(h, c);
    expect(causes(again.clock().pausedBy)).toEqual(['loaded']);
  });

  it('a stage finished and checked: the pause of the section passed stands again', async () => {
    let campaign = carried('stage_end');
    for (const member of ['noah', 'shem', 'ham', 'japheth'] as const) {
      const r = rtEngine.actCampaign(campaign, { type: 'set_role', member, role: 'joiner' });
      if (r.ok) campaign = r.campaign;
    }
    const h = harness({ testCampaignOverStoredText: campaign });
    const c = await createRtController(h.deps);
    await stepUntil(c, (p) => p.cause === 'event', 4 * S);
    const passed = c.clock().pausedBy.find((p) => p.event?.id === 'section_passed');
    expect(passed).toBeDefined();
    const again = await reload(h, c);
    expect(again.clock().pausedBy).toEqual([passed, { cause: 'loaded', tick: passed?.tick, event: null }]);
  });

  it("a season's end with its switch on stands again; with the switch turned off since, it does not", async () => {
    const h = harness();
    h.options = { pauseAtSeasonEnd: true };
    const c = await started(h);
    await stepThrough(c, S);
    expect(c.view()?.tick).toBe(S);
    expect(causes(c.clock().pausedBy).slice(-1)).toEqual(['season_end']);
    const again = await reload(h, c);
    expect(again.clock().pausedBy).toEqual([
      { cause: 'season_end', tick: S, event: null },
      { cause: 'loaded', tick: S, event: null },
    ]);
    // The switches as they stand now, as for any tick.
    h.options = { pauseAtSeasonEnd: false };
    const off = await reload(h, again);
    expect(causes(off.clock().pausedBy)).toEqual(['loaded']);
  });

  it('a named event, its alert and the season’s end on one tick all stand again, in their order, before loaded', async () => {
    const base = withMemberIn(carried('early'), 'shem', 'eastern_plain');
    const campaign = { ...base, current: { ...base.current, violence: 18 } };
    const h = harness({ testCampaignOverStoredText: campaign });
    h.options = { pauseAtSeasonEnd: true };
    const c = await createRtController(h.deps);
    await stepUntil(c, (p) => p.cause !== 'start', 2 * S);
    const stood = c.clock().pausedBy.slice(1);
    expect(causes(stood)).toEqual(['event:nephilim_event_1', 'alert:region_threatened', 'season_end']);
    const again = await reload(h, c);
    expect(again.clock().pausedBy).toEqual([...stood, { cause: 'loaded', tick: stood[0]?.tick, event: null }]);
    expect(once(again.clock().pausedBy)).toBe(true);
  });

  it("Lamech's death, saved with the state that told it, stands again with its text's event", async () => {
    // Constructed: a state in the middle of a season whose last tick told Lamech's death (as the screen's tests construct named events),
    // saved in the format of the game in real time and loaded.
    const base = carried('early');
    const lamech: RtCampaign = { ...base, current: { ...base.current, tick: base.current.tick + 7, lastEvents: [{ id: 'lamech_death', params: {} }] } };
    const h = harness({ campaignText: rtSaves.serializeRtCampaign(lamech) });
    const c = await createRtController(h.deps);
    const pauses = c.clock().pausedBy;
    expect(pauses).toEqual([
      { cause: 'event', tick: lamech.current.tick, event: { id: 'lamech_death', params: {} } },
      { cause: 'loaded', tick: lamech.current.tick, event: null },
    ]);
  });

  it('a new game saved at its start loads with its commission, as a new game starts', async () => {
    const h = harness();
    const c = await started(h);
    const again = await reload(h, c);
    expect(again.clock().pausedBy).toEqual([
      { cause: 'start', tick: 0, event: { id: 'commission', params: {} } },
      { cause: 'loaded', tick: 0, event: null },
    ]);
  });
});

describe('a game loaded where nothing paused it but the player', () => {
  it('saved while it ran (the player paused it): loaded only', async () => {
    const h = harness();
    const c = await started(h);
    await stepThrough(c, S + 5);
    await c.dispatch({ type: 'resume' });
    h.advance(100);
    await c.dispatch({ type: 'pause' });
    const again = await reload(h, c);
    expect(causes(again.clock().pausedBy)).toEqual(['loaded']);
  });

  it('after a failure (nothing is written at a failure, rules section 18): the game saved before it, with no failure held, loaded only', async () => {
    const h = harness();
    const c = await started(h, 12);
    await stepUntil(c, (p) => p.cause === 'failure', 8 * S);
    expect(c.failure()).not.toBeNull();
    const again = await reload(h, c);
    expect(again.failure()).toBeNull();
    expect(causes(again.clock().pausedBy)).toEqual(['loaded']);
  });
});

describe('nothing pauses twice after a load', () => {
  it('resumed after a load at the design pause, the game runs on without that pause again', async () => {
    const h = harness();
    const c = await started(h);
    await c.step(1);
    const again = await reload(h, c);
    expect(causes(again.clock().pausedBy)).toEqual(['event:design_needed', 'loaded']);
    await again.dispatch({ type: 'resume' });
    expect(again.clock().pausedBy).toEqual([]);
    const seen = await stepThrough(again, 2 * S);
    expect(causes(seen)).not.toContain('event:design_needed');
  });
});

describe('the pause that began a game', () => {
  it('is the same object while it stands, and a new game or a second load at the same tick makes a new one (the play screen tells games apart by it)', async () => {
    const h = harness();
    const c = await started(h);
    const start = c.clock().pausedBy[0];
    await c.step(1);
    expect(c.clock().pausedBy[0]).toBe(start);
    expect(await c.dispatch({ type: 'new_campaign', seed: 1, replace: true })).toEqual({ ok: true });
    const again = c.clock().pausedBy[0];
    expect(again).toEqual(start);
    expect(again).not.toBe(start);
    await c.step(1);
    await c.flush();
    expect(await c.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    const loaded = c.clock().pausedBy.find((p) => p.cause === 'loaded');
    await c.dispatch({ type: 'set_speed', speed: 2 });
    expect(c.clock().pausedBy.find((p) => p.cause === 'loaded')).toBe(loaded);
    expect(await c.dispatch({ type: 'load_save', replace: true })).toEqual({ ok: true });
    const second = c.clock().pausedBy.find((p) => p.cause === 'loaded');
    expect(second).toEqual(loaded);
    expect(second).not.toBe(loaded);
  });
});
