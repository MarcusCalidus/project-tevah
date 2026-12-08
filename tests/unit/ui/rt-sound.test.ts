import { describe, expect, it } from 'vitest';
import type { HeldFailure, RtController, RtStatus, SeasonEvents, TickedEvent } from '../../../src/app/rt-interface.ts';
import { START_INSTRUCTIONS } from '../../../src/ui/play/places.ts';
import { commissionTexts, happeningsOf, orderStroke, panelSound, panelTexts, situationOf } from '../../../src/ui/rt/sound.ts';
import type { PanelShown, ShellSight } from '../../../src/ui/rt/sound.ts';
import type { RtEvent, RtView } from '../../../src/sim/index.ts';
import { installFakeDom, removeFakeDom } from './fake-dom.ts';

/*
 * What the interface of the game in real time tells the sound (src/ui/rt/sound.ts, step 30): the situation from a stand-in controller,
 * with a happening for each event that is one and for nothing else, the texts its panels show, and when an action gives the stroke.
 */

const ticked = (tick: number, id: string, params: Record<string, unknown> = {}): TickedEvent => ({ tick, event: { id, params } as RtEvent });

function controller(over: { status?: RtStatus['kind']; events?: Partial<SeasonEvents>; view?: Partial<RtView> | null } = {}) {
  const view = over.view === null ? null : ({ tick: 120, currentStage: 'door', stages: [{ built: 400, finished: true }, { built: 3, finished: false }], ...over.view } as unknown as RtView);
  const status = (over.status === 'failed' ? { kind: 'failed', failure: 'food_out' } : { kind: over.status ?? 'playing' }) as RtStatus;
  const fake: Pick<RtController, 'status' | 'seasonEvents' | 'view'> = {
    status: () => status,
    seasonEvents: () => ({ running: over.events?.running ?? [], ended: over.events?.ended ?? [] }),
    view: () => view,
  };
  return fake;
}

const sight = (over: Partial<ShellSight> = {}): ShellSight => ({ title: false, shown: 'play', playTexts: [], sideText: null, ...over });

describe('the happenings, from the controller\'s events and nothing else', () => {
  it('makes a happening of every event that is one, with its tick, in the order they came', () => {
    const events = [
      ticked(10, 'stage_finished', { stage: 'frame' }),
      ticked(11, 'region_threatened', { region: 'eastern_plain', concerns: true }),
      ticked(13, 'worship', { format: 'prayer' }),
      ticked(14, 'warn_response', { kind: 'ridicule', variant: 0, hex: 3, member: 'shem' }),
      ticked(15, 'tools_repaired', { member: 'ham', set: 'felling', food: 4 }),
      ticked(16, 'tools_unpaid', { member: 'ham', set: 'shaping', price: 4 }),
      ticked(17, 'lamech_death'),
      ticked(18, 'skill_learned', { skill: 'carpentry' }),
    ];
    expect(happeningsOf(events)).toEqual([
      { id: 'stage_finished', tick: 10, stage: 'frame' },
      { id: 'alert', tick: 11 },
      { id: 'evening', tick: 13 },
      { id: 'warned', tick: 14 },
      { id: 'smith', tick: 15 },
      { id: 'smith', tick: 16 },
      { id: 'lamech_death', tick: 17 },
      { id: 'skill_learned', tick: 18 },
    ]);
  });

  it('makes none of an alert that concerns nobody, of a region that becomes unsafe, nor of any other event (a season\'s end has no sound: decision 179)', () => {
    const none = ['region_unsafe', 'commission', 'settlement_ridicule', 'disagreement', 'disagreement_resolved', 'nephilim_event_1', 'warn_reminder', 'smith_offer', 'complete', 'region_safe', 'section_passed', 'design_needed', 'tools_worn', 'explored', 'unity_word', 'newer_engine_event'];
    expect(happeningsOf([ticked(5, 'region_threatened', { region: 'eastern_plain', concerns: false }), ...none.map((id) => ticked(5, id))])).toEqual([]);
  });

  it('takes the season that just ended first and the running one after it', () => {
    const s = situationOf(controller({ events: { ended: [ticked(599, 'lamech_death')], running: [ticked(600, 'worship', { format: 'prayer' })] } }), sight());
    expect(s.happenings).toEqual([{ id: 'lamech_death', tick: 599 }, { id: 'evening', tick: 600 }]);
  });
});

describe('the situation', () => {
  it('on the play screen: its panel\'s texts, the stage with what each stage holds and the tick; not the speed', () => {
    expect(situationOf(controller(), sight({ playTexts: ['event.commission'] }))).toEqual({
      screen: 'play',
      texts: ['event.commission'],
      build: { id: 'door', stages: [{ built: 400, finished: true }, { built: 3, finished: false }] },
      tick: 120,
      happenings: [],
    });
  });

  it('on the title: no texts, whatever the play screen holds', () => {
    const s = situationOf(controller({ status: 'no_campaign', view: null }), sight({ title: true, shown: 'menu', playTexts: ['event.commission'] }));
    expect(s).toEqual({ screen: 'title', texts: [], happenings: [] });
  });

  it('under a screen that covers the game: the design\'s instruction panel, the notes view, or nothing', () => {
    expect(situationOf(controller(), sight({ shown: 'design', sideText: 'instruction.hull' }))).toMatchObject({ screen: 'cover', texts: ['instruction.hull'] });
    expect(situationOf(controller(), sight({ shown: 'notes' }))).toMatchObject({ screen: 'cover', texts: [], notes: true });
    for (const shown of ['menu', 'skills', 'options', 'restore'] as const) expect(situationOf(controller(), sight({ shown, sideText: 'instruction.hull', playTexts: ['x'] }))).toMatchObject({ screen: 'cover', texts: [] });
  });

  it('a failure held, and the closing over the map with its page', () => {
    expect(situationOf(controller({ status: 'failed' }), sight({ playTexts: ['failure.food_out'] }))).toMatchObject({ screen: 'play', phase: 'failed', texts: ['failure.food_out'] });
    expect(situationOf(controller({ status: 'complete' }), sight({ shown: 'complete', sideText: 'instruction.did_so' }))).toMatchObject({ screen: 'play', phase: 'complete', texts: ['instruction.did_so'] });
  });
});

describe('the texts of the play screen\'s panels', () => {
  it('the commission: its opening text, then each instruction panel, one at a time', () => {
    const commission: PanelShown = { kind: 'commission' };
    expect(commissionTexts()).toEqual(['event.commission', ...START_INSTRUCTIONS]);
    expect([0, 1, 2, 3, 4, 9].map((step) => panelTexts(commission, step))).toEqual([['event.commission'], ...START_INSTRUCTIONS.map((id) => [id]), [START_INSTRUCTIONS.at(-1)]]);
  });

  it('names the commission\'s pages as its panel shows them (`commissionSteps` in panels.ts)', async () => {
    installFakeDom();
    try {
      const MODULE = '../../../src/ui/rt/panels.ts';
      const panels = (await import(/* @vite-ignore */ MODULE)) as { commissionSteps(): readonly { readonly contentId: string | null }[] };
      expect(panels.commissionSteps().map((step) => step.contentId)).toEqual(commissionTexts());
    } finally {
      removeFakeDom();
    }
  });

  it('an event\'s text, a text a notice opened, a failure; nothing for a question, the season\'s lines or no panel', () => {
    expect(panelTexts({ kind: 'event', event: { id: 'lamech_death', params: {} } }, 0)).toEqual(['event.lamech_death']);
    expect(panelTexts({ kind: 'event', event: { id: 'section_passed', params: { section: 'hull' } } }, 0)).toEqual([]);
    expect(panelTexts({ kind: 'reading', event: ticked(40, 'warn_response', { kind: 'ridicule' }) }, 0)).toEqual(['response.ridicule']);
    const held: HeldFailure = { failure: { id: 'food_out', params: {} }, offers: [] };
    expect(panelTexts({ kind: 'failure', held }, 0)).toEqual(['failure.food_out']);
    expect(panelTexts({ kind: 'season' }, 0)).toEqual([]);
    expect(panelTexts({ kind: 'question' }, 0)).toEqual([]);
    expect(panelTexts(null, 0)).toEqual([]);
  });
});

describe('the stroke for an order', () => {
  const view = {
    members: [
      { id: 'shem', role: 'feller', zone: { x: 5, y: 6 }, order: null, recalled: false },
      { id: 'ham', role: 'hewer', zone: null, order: { kind: 'warn', settlement: 4, point: null, sets: [] }, recalled: false },
      { id: 'japheth', role: null, zone: null, order: { kind: 'explore', settlement: null, point: { x: 3, y: 2 }, sets: [] }, recalled: false },
      { id: 'noah', role: null, zone: null, order: { kind: 'visit_smith', settlement: 7, point: null, sets: ['shaping', 'felling'] }, recalled: true },
      { id: 'noah_wife', role: 'farmer', zone: null, order: null, recalled: true },
    ],
    alerts: [
      { region: 'lower_river', members: ['noah', 'noah_wife'] },
      { region: 'eastern_plain', members: ['shem', 'noah'] },
    ],
  } as unknown as RtView;

  it('sounds for a role, a zone or a direct order that is new, and for a recall', () => {
    expect(orderStroke({ type: 'set_role', member: 'shem', role: 'hauler' }, view)).toBe(true);
    expect(orderStroke({ type: 'set_role', member: 'shem', role: 'feller', zone: { x: 9, y: 9 } }, view)).toBe(true);
    expect(orderStroke({ type: 'set_role', member: 'ham', role: 'hewer' }, view)).toBe(true);
    expect(orderStroke({ type: 'set_zone', member: 'shem', zone: { x: 1, y: 1 } }, view)).toBe(true);
    expect(orderStroke({ type: 'order', member: 'shem', order: { kind: 'warn', settlement: 4 } }, view)).toBe(true);
    expect(orderStroke({ type: 'order', member: 'ham', order: { kind: 'warn', settlement: 5 } }, view)).toBe(true);
    expect(orderStroke({ type: 'order', member: 'ham', order: { kind: 'explore', x: 3, y: 2 } }, view)).toBe(true);
    expect(orderStroke({ type: 'order', member: 'japheth', order: { kind: 'explore', x: 3, y: 3 } }, view)).toBe(true);
    expect(orderStroke({ type: 'order', member: 'noah', order: { kind: 'visit_smith', settlement: 7, sets: ['felling'] } }, view)).toBe(true);
    // A recall that reaches somebody not recalled yet: by region, or by name.
    expect(orderStroke({ type: 'recall', region: 'eastern_plain' }, view)).toBe(true);
    expect(orderStroke({ type: 'recall', members: ['noah', 'shem'] }, view)).toBe(true);
  });

  it('is silent for the same role and zone given again, an order taken back, and every other action', () => {
    expect(orderStroke({ type: 'set_role', member: 'shem', role: 'feller' }, view)).toBe(false);
    expect(orderStroke({ type: 'set_role', member: 'shem', role: 'feller', zone: { x: 5, y: 6 } }, view)).toBe(false);
    expect(orderStroke({ type: 'set_zone', member: 'shem', zone: { x: 5, y: 6 } }, view)).toBe(false);
    expect(orderStroke({ type: 'order', member: 'ham', order: null }, view)).toBe(false);
    // The same direct order given again.
    expect(orderStroke({ type: 'order', member: 'ham', order: { kind: 'warn', settlement: 4 } }, view)).toBe(false);
    expect(orderStroke({ type: 'order', member: 'japheth', order: { kind: 'explore', x: 3, y: 2 } }, view)).toBe(false);
    expect(orderStroke({ type: 'order', member: 'noah', order: { kind: 'visit_smith', settlement: 7, sets: ['felling', 'shaping'] } }, view)).toBe(false);
    // A recall of members who are all recalled already.
    expect(orderStroke({ type: 'recall', region: 'lower_river' }, view)).toBe(false);
    expect(orderStroke({ type: 'recall', members: ['noah', 'noah_wife'] }, view)).toBe(false);
    for (const action of [{ type: 'pause' }, { type: 'set_speed', speed: 4 }, { type: 'set_worship', rotation: [] }, { type: 'talk' }, { type: 'set_focus', skill: null }] as const) expect(orderStroke(action, view), action.type).toBe(false);
  });
});

describe('the short sounds of the screens over the game', () => {
  it('the skills, the menu and the earlier years open from the play screen and close back to it with the panel sounds', () => {
    for (const screen of ['skills', 'menu', 'restore'] as const) {
      expect(panelSound('play', screen, false), screen).toBe('sound.panel_open');
      expect(panelSound(screen, 'play', false), screen).toBe('sound.panel_close');
    }
  });

  it('none over the title, none from one of them to another (the menu to the options), and none for any other screen', () => {
    for (const screen of ['skills', 'menu', 'restore'] as const) {
      expect(panelSound('play', screen, true), screen).toBeNull();
      expect(panelSound(screen, 'play', true), screen).toBeNull();
    }
    expect(panelSound('menu', 'options', false)).toBeNull();
    expect(panelSound('options', 'menu', false)).toBeNull();
    expect(panelSound('menu', 'restore', false)).toBeNull();
    expect(panelSound('options', 'play', false)).toBeNull();
    for (const screen of ['options', 'design', 'notes', 'complete', 'play'] as const) expect(panelSound('play', screen, false), screen).toBeNull();
    for (const screen of ['design', 'notes', 'complete'] as const) expect(panelSound(screen, 'play', false), screen).toBeNull();
  });
});
