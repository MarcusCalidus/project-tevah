import { afterEach, describe, expect, it } from 'vitest';
import { PAUSE_CAUSES, RT_CONTROLLER_REFUSALS, RT_SAVING_STATUSES } from '../../../src/app/rt-interface.ts';
import type { ClockView, Pause, TickedEvent } from '../../../src/app/rt-interface.ts';
import { english } from '../../../src/i18n/catalog.ts';
import { setLanguage } from '../../../src/i18n/index.ts';
import {
  rtActRefusalKey,
  rtCargoKey,
  rtDoingKey,
  rtEventTitleKey,
  rtGatheringKey,
  rtOrderKindKey,
  rtOrderRefusalKey,
  rtOrderStageKey,
  rtOrderWaitKey,
  rtRecallRefusalKey,
  rtRoleHintKey,
  rtRoleKey,
  rtRoleRefusalKey,
  rtRoutineRefusalKey,
  rtStayKey,
  rtWhyKey,
} from '../../../src/i18n/rt-keys.ts';
import { EVENT_IDS, rt } from '../../../src/sim/index.ts';
import type { RtEvent, RtView, RtViewMember } from '../../../src/sim/index.ts';
import { keysOf, pauseKey, rtControllerRefusalKey, savingLineKey, say } from '../../../src/ui/rt/keys.ts';
import { eventLine, pauseLine, seasonLines, tileModel, timeModel } from '../../../src/ui/rt/logic.ts';
import { explorePlaces, settlementPlaces, zonePlaces } from '../../../src/ui/rt/places.ts';
import { harness, started } from '../app/rt/helpers.ts';

/*
 * What the play screen of the game in real time says (src/ui/rt/logic.ts, keys.ts, places.ts and src/i18n/rt-keys.ts), read as keys: the
 * lines of a tile, of the time bar and of a pause; the season in a few lines; and a line for every id the engine and the controller can
 * send. No DOM: the screen's own nodes are tested in rt-screen.test.ts.
 */

const has = (key: string): boolean => key in english;

afterEach(() => setLanguage('en'));

describe('every id has its words', () => {
  it('every pause cause, role, doing, reason, cargo, order kind, stage, wait, stay and gathering stage has a key with English text', () => {
    const keys = [
      ...PAUSE_CAUSES.map(pauseKey),
      ...[...rt.ROLES, null].flatMap((role) => [rtRoleKey(role), rtRoleHintKey(role)]),
      ...rt.MEMBER_DOINGS.map(rtDoingKey),
      ...rt.IDLE_REASONS.map(rtWhyKey),
      ...rt.LOAD_CARGOS.map(rtCargoKey),
      ...rt.ORDER_KINDS.map(rtOrderKindKey),
      ...rt.ORDER_STAGES.map(rtOrderStageKey),
      ...rt.ORDER_WAITS.map(rtOrderWaitKey),
      ...rt.STAY_STAGES.flatMap((stage) => [rtStayKey(stage) ?? 'ui.rt.stay.called']),
      ...rt.GATHERING_STAGES.flatMap((stage) => [rtGatheringKey('talk', stage) ?? 'ui.rt.stay.called', rtGatheringKey('comfort', stage) ?? 'ui.rt.stay.called']),
      ...RT_SAVING_STATUSES.map(savingLineKey),
      ...[...EVENT_IDS, ...rt.RT_EVENT_IDS].map(rtEventTitleKey),
    ];
    expect(keys.filter((key) => !has(key))).toEqual([]);
    // Only "none" is said by nothing: a stay that is not under way, a gathering that is done.
    expect(rtStayKey('none')).toBeNull();
    expect(rtGatheringKey('talk', 'done')).toBeNull();
  });

  it('every refusal of the controller and of each action has a key, and only programming errors share the plain one', () => {
    const internal = 'ui.controller_refusal.internal';
    const keys = [
      ...RT_CONTROLLER_REFUSALS.map(rtControllerRefusalKey),
      ...rt.ROLE_REFUSALS.map(rtRoleRefusalKey),
      ...rt.ORDER_REFUSALS.map(rtOrderRefusalKey),
      ...rt.RECALL_REFUSALS.map(rtRecallRefusalKey),
      ...rt.ROUTINE_REFUSALS.map(rtRoutineRefusalKey),
      ...rt.FOCUS_REFUSALS.map((reason) => rtActRefusalKey('focus', reason)),
    ];
    expect(keys.filter((key) => !has(key))).toEqual([]);
    // What a player can meet is said in its own words.
    for (const reason of ['skill_missing', 'zone_empty', 'unexplored', 'region_unsafe', 'region_threatened'] as const) expect(rtRoleRefusalKey(reason)).not.toBe(internal);
    for (const reason of ['no_smith', 'nothing_to_repair', 'set_on_its_way', 'water', 'deep_unexplored', 'unexplored', 'region_unsafe', 'no_way'] as const) {
      expect(rtOrderRefusalKey(reason)).not.toBe(internal);
    }
    expect(rtActRefusalKey('order', 'region_unsafe')).toBe(rtOrderRefusalKey('region_unsafe'));
    expect(rtActRefusalKey('role', 'unknown_thing')).toBe(internal);
  });
});

const member = (over: Partial<RtViewMember> = {}): RtViewMember =>
  ({
    id: 'shem',
    point: { x: 0, y: 0 },
    place: 203,
    heading: null,
    role: null,
    zone: null,
    doing: 'idle',
    why: 'no_role',
    load: null,
    practice: {},
    order: null,
    consent: [],
    cutOff: false,
    recalled: false,
    ...over,
  }) as RtViewMember;

describe('a tile', () => {
  it('says the name, the role, what the member is doing and why, as keys', () => {
    const model = tileModel(member(), { alerts: [] });
    expect(keysOf(model.name)).toEqual(['member.shem']);
    expect(keysOf(model.role)).toEqual(['ui.rt.role.none']);
    expect(keysOf(model.doing)).toEqual(['ui.rt.doing.idle']);
    expect(model.why && keysOf(model.why)).toEqual(['ui.rt.why.no_role']);
    expect(model.marks).toEqual([]);
  });

  it('marks carrying, being called home, being cut off and being named in an open alert, each with its words', () => {
    const model = tileModel(member({ role: 'feller', doing: 'carry', why: null, load: { cargo: 'logs', amount: 3 } as RtViewMember['load'], recalled: true, cutOff: true }), {
      alerts: [{ region: 'lower_river', members: ['shem'] }],
    });
    expect(model.why).toBeNull();
    expect(model.marks.map((m) => m.id)).toEqual(['carrying', 'recalled', 'cut_off', 'alert']);
    expect(model.marks.map((m) => keysOf(m.line))).toEqual([
      ['ui.rt.mark.carrying', 'ui.rt.cargo.logs'],
      ['ui.rt.mark.recalled'],
      ['ui.rt.mark.cut_off'],
      ['ui.rt.mark.in_danger', 'region.lower_river.in'],
    ]);
    // The load's amount is not said on the tile.
    expect(say(model.marks[0]!.line)).not.toMatch(/\d/);
  });
});

const clock = (over: Partial<ClockView> = {}): ClockView => ({ running: false, speed: 1, pausedBy: [], tick: 0, ...over });
const pause = (cause: Pause['cause'], event: RtEvent | null = null): Pause => ({ cause, tick: 10, event });

describe('the time bar and the pause', () => {
  it('says why the game is paused, for the cause that came last, and nothing while it runs', () => {
    const view = { season: 'sowing', year: 1, seasonTicks: 0, seasonLength: 300 } as const;
    expect(timeModel(view, clock({ running: true })).paused).toBeNull();
    const paused = timeModel(view, clock({ pausedBy: [pause('start'), pause('player')] }));
    expect(paused.paused && keysOf(paused.paused)).toEqual(['ui.rt.paused.player']);
    expect(keysOf(paused.calendar)).toEqual(['ui.rt.time.calendar', 'season.sowing', 'ui.rt.time.season_early']);
  });

  it('names what paused it: the event, the region of an alert, the failure', () => {
    expect(keysOf(pauseLine(pause('event', { id: 'design_needed', params: { section: 'hull' } })))).toEqual(['ui.rt.paused.event', 'ui.rt.event.design_needed']);
    expect(keysOf(pauseLine(pause('event', { id: 'lamech_death', params: {} })))).toEqual(['ui.rt.paused.event', 'event.lamech_death.title']);
    expect(keysOf(pauseLine(pause('alert', { id: 'region_threatened', params: { region: 'lower_river' } })))).toEqual(['ui.rt.paused.alert', 'region.lower_river.in']);
    expect(keysOf(pauseLine(pause('failure')))).toEqual(['ui.rt.paused.failure', 'failure.headline']);
    for (const cause of PAUSE_CAUSES) expect(say(pauseLine(pause(cause))).length).toBeGreaterThan(0);
  });

  it('says how far the season has run in words, never as a count', () => {
    const at = (ticks: number) => timeModel({ season: 'harvest', year: 3, seasonTicks: ticks, seasonLength: 300 }, clock());
    expect([at(0).part, at(150).part, at(290).part]).toEqual(['early', 'middle', 'late']);
    expect(say(at(150).calendar)).toBe('Year 3, Harvest. The season is halfway through.');
  });
});

const ticked = (tick: number, id: RtEvent['id'], params: RtEvent['params'] = {}): TickedEvent => ({ tick, event: { id, params } });

describe('the season in a few lines (decision 201)', () => {
  const events: TickedEvent[] = [
    ticked(10, 'worship', { format: 'prayer' }),
    ticked(20, 'warn_response', { member: 'shem', settlement: 5, response: 'ridicule' }),
    ticked(30, 'warn_response', { member: 'ham', settlement: 7, response: 'indifference' }),
    ticked(40, 'worship', { format: 'account' }),
    ticked(50, 'region_threatened', { region: 'lower_river', concerns: true }),
    ticked(60, 'region_threatened', { region: 'eastern_plain', concerns: false }),
    ticked(70, 'tools_unpaid', { member: 'ham', set: 'felling', price: 4 }),
    ticked(80, 'tools_repaired', { member: 'ham', set: 'shaping', food: 3 }),
    ticked(90, 'unity_word', { word: 'strained' }),
    ticked(99, 'unity_word', { word: 'steady' }),
    ticked(99, 'explored', { member: 'ham', hexes: 30 }),
    ticked(99, 'explored', { member: 'shem', hexes: 12 }),
  ];

  it('tells each kind once, keeps what each region and set needs of its own, and lets the last word of unity hold', () => {
    const lines = seasonLines(events);
    const keys = lines.map((line) => keysOf(line).join(' '));
    expect(keys).toEqual([
      'ui.rt.season.worship',
      'ui.rt.season.warned',
      'ui.report.region_threatened region.lower_river.in',
      'ui.report.region_threatened region.eastern_plain.in',
      'ui.rt.season.tools_unpaid tools.felling',
      'ui.rt.season.tools_repaired tools.shaping',
      'ui.report.unity_word ui.unity.steady',
      'ui.rt.season.explored',
    ]);
  });

  it('counts nothing: no line holds a digit, in either language', () => {
    for (const language of ['en', 'de'] as const) {
      setLanguage(language);
      for (const line of seasonLines(events)) expect(say(line)).not.toMatch(/\d/);
    }
  });

  it('has a line, or a reason for none, for every event of either engine', () => {
    for (const id of [...EVENT_IDS, ...rt.RT_EVENT_IDS]) {
      const line = eventLine({ id, params: { region: 'home_valley', stage: 'frame', section: 'hull', skill: 'joinery', set: 'felling', condition: 'worn', word: 'steady' } });
      if (id === 'commission') expect(line).toBeNull();
      else expect(line, id).not.toBeNull();
    }
  });
});

describe('the places a list offers', () => {
  it('offers the explored woods for a feller, unexplored land next to explored land for exploring, and only explored settlements', async () => {
    const controller = await started(harness(), 12);
    const view = controller.view() as RtView;
    const woods = zonePlaces(view, 'feller');
    expect(woods.length).toBeGreaterThan(0);
    for (const place of woods) {
      expect(place.point).not.toBeNull();
      // Every place the list offers is one the controller can be asked about; the list itself decides nothing.
      expect(controller.checkRole('japheth', 'feller', place.point)).not.toBeNull();
    }
    expect(zonePlaces(view, 'hewer')).toEqual([]);
    expect(zonePlaces(view, 'farmer').map((place) => place.point)).toEqual([null]);
    const edge = explorePlaces(view);
    expect(edge.length).toBeGreaterThan(0);
    for (const place of edge) expect(view.explored[rt.hexAt(place.point!)]).toBe(0);
    expect(settlementPlaces(view, false).every((place) => view.explored[place.settlement] === 1)).toBe(true);
    // Labels are keys with the region's words: no number, no id.
    for (const place of [...woods, ...edge]) expect(say(place.label)).not.toMatch(/\d|_/);
  });
});
