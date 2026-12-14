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
import { EVENT_IDS, getMap, rt } from '../../../src/sim/index.ts';
import type { RtEvent, RtView, RtViewMember } from '../../../src/sim/index.ts';
import { keysOf, pauseKey, rtControllerRefusalKey, savingLineKey, say } from '../../../src/ui/rt/keys.ts';
import { eventLine, pauseLine, seasonLines, tileModel, timeModel } from '../../../src/ui/rt/logic.ts';
import { explorePlaces, listHeading, roleHasZone, settlementPlaces, workLine, workPlace, zoneOptional, zonePlaces } from '../../../src/ui/rt/places.ts';
import type { ZoneQueries } from '../../../src/ui/rt/places.ts';
import { readFileSync, readdirSync } from 'node:fs';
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
      alerts: [{ region: 'lower_river', members: ['shem'], unsafeAfter: { season: 'growing', year: 2 } }],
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
    // Only explored land: no unexplored wood is ever offered as a place to work.
    for (const place of [...woods, ...zonePlaces(view, 'hauler'), ...zonePlaces(view, 'tar_gatherer')]) {
      if (place.point) expect(view.explored[rt.hexAt(place.point)], place.id).toBe(1);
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

  it('names unexplored land only as unexplored land and its direction from home, one place for each direction, water too', async () => {
    const controller = await started(harness(), 12);
    const view = controller.view() as RtView;
    const edge = explorePlaces(view);
    for (const place of edge) {
      // Nothing of the land itself: no region, only the direction.
      expect(place.label.key).toBe('ui.rt.place.edge_dir');
      expect(Object.keys(place.label.params ?? {})).toEqual(['direction']);
    }
    const directions = edge.map((place) => JSON.stringify(place.label.params));
    expect(new Set(directions).size).toBe(directions.length);
    // Water is not left out: with everything explored but one piece of water, that piece is the one place to explore.
    const map = getMap();
    const water = map.hexes.find((hex) => hex.terrain === 'water');
    expect(water).toBeDefined();
    const all = map.hexes.map((hex) => (hex.index === water?.index ? 0 : 1));
    const only = explorePlaces({ explored: all });
    expect(only.map((place) => rt.hexAt(place.point!))).toEqual([water?.index]);
  });
});

describe('where a member works, and the heading of a list', () => {
  it('reads as one sentence for each kind of work, in both languages: no "Works at: At …"', () => {
    const wood = rt.centreOf(getMap().forests[0] ?? 0);
    for (const language of ['en', 'de'] as const) {
      setLanguage(language);
      const lines = [
        workLine('hewer', null),
        workLine('joiner', null),
        workLine('storekeeper', null),
        workLine('farmer', null),
        workLine('hauler', null),
        workLine('feller', wood),
        workLine('hauler', wood),
      ].map(say);
      for (const line of lines) expect(line, line).not.toMatch(/:\s*(At|Zu|An|Am)\b/);
      // The hewer and the joiner both work at the ark site; a feller and a hauler in one wood both name it.
      expect(new Set(lines).size).toBe(lines.length - 2);
    }
    // The storekeeper's work begins at home, as the engine has it, and is carried to the ark (step 22g): between home and the ark site.
    expect(rt.workPlaceOf('storekeeper')).toBe(getMap().home);
    expect(workLine('storekeeper', null).key).toBe('ui.rt.member.works_home_and_ark');
    expect(workPlace('storekeeper', null).key).toBe('ui.rt.place.home_and_ark');
    // A member with no role is at home.
    expect(workPlace(null, null).key).toBe('ui.rt.place.home');
    expect(workLine('hewer', null).key).toBe('ui.rt.member.works_ark');
  });

  it('names each list by what it offers, never by a role or an order put into a frame', () => {
    expect(listHeading({ kind: 'role', role: 'feller' }).key).toBe('ui.rt.member.list_feller');
    expect(listHeading({ kind: 'role', role: 'tar_gatherer' }).key).toBe('ui.rt.member.list_tar_gatherer');
    expect(listHeading({ kind: 'order', order: 'visit_smith' }).key).toBe('ui.rt.member.list_visit_smith');
    expect(listHeading({ kind: 'order', order: 'explore' }).key).toBe('ui.rt.member.list_explore');
    for (const key of ['places_for', 'places_for_order']) expect(has(`ui.rt.member.${key}`)).toBe(false);
  });
});

describe('what a role takes is the simulation\'s answer', () => {
  it('lists, headings and "works at" lines follow the three queries, even where they answer differently from today\'s rules', async () => {
    const controller = await started(harness(), 12);
    const view = controller.view() as RtView;
    // A world where the feller works at home with no zone, the hewer must work in tar, and the storekeeper may fetch from any pile.
    const fake: ZoneQueries = {
      zoneRuleOf: (role) => (role === 'feller' ? 'none' : role === 'hewer' ? 'needed' : role === 'storekeeper' ? 'optional' : rt.zoneRuleOf(role)),
      zoneKindOf: (role) => (role === 'feller' ? null : role === 'hewer' ? 'tar' : role === 'storekeeper' ? 'piles' : rt.zoneKindOf(role)),
      workPlaceOf: (role) => (role === 'feller' ? getMap().home : role === 'hewer' || role === 'storekeeper' ? null : rt.workPlaceOf(role)),
    };
    expect([roleHasZone('feller', fake), roleHasZone('hewer', fake), zoneOptional('storekeeper', fake)]).toEqual([false, true, true]);
    expect(zonePlaces(view, 'feller', fake)).toEqual([]);
    // A role whose work the queries put at home works between home and the ark site (the storekeeper's loop, step 22g).
    expect(workLine('feller', null, fake).key).toBe('ui.rt.member.works_home_and_ark');
    expect(workPlace('feller', null, fake).key).toBe('ui.rt.place.home_and_ark');
    expect(listHeading({ kind: 'role', role: 'hewer' }, fake).key).toBe('ui.rt.member.list_tar_gatherer');
    expect(zonePlaces(view, 'hewer', fake)).toEqual(zonePlaces(view, 'tar_gatherer'));
    expect(zonePlaces(view, 'storekeeper', fake)[0]?.label.key).toBe('ui.rt.place.any_pile');
    expect(workLine('storekeeper', null, fake).key).toBe('ui.rt.member.works_any_pile');
  });

  it('the interface holds no table of roles and their land: no role is named in its code but where the words of a role are looked up', () => {
    const dir = new URL('../../../src/ui/rt/', import.meta.url);
    const roles = rt.ROLES.map((role) => `'${role}'`);
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.ts'))) {
      const text = readFileSync(new URL(file, dir), 'utf8');
      for (const role of roles) expect(text.includes(role), `${file} names ${role}`).toBe(false);
    }
  });

  it('nor as a key, an identifier, a property or inside a key: a role id stands nowhere in the code of the play screen, comments left out', () => {
    const named = (source: string): string[] => {
      const code = codeOf(source);
      return rt.ROLES.filter((role) => new RegExp(`(?<![\\w$-])${role}(?![\\w$-])`).test(code));
    };
    // The scan itself: it finds a table keyed by roles, a property, a quoted id and an id inside a key, and leaves comments alone.
    expect(named('const KINDS = { feller: 1, hauler: 2 };')).toEqual(['feller', 'hauler']);
    expect(named('const x = zones.tar_gatherer;')).toEqual(['tar_gatherer']);
    expect(named('const k = "ui.rt.role.joiner";')).toEqual(['joiner']);
    expect(named('// a feller works the wood\n/* the hauler */ const list_farmer = 1;')).toEqual([]);
    const dir = new URL('../../../src/ui/rt/', import.meta.url);
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.ts'))) {
      expect(named(readFileSync(new URL(file, dir), 'utf8')), file).toEqual([]);
    }
  });
});

/** The source without its comments: strings and template literals are kept as they are, so that an id inside a key is still found. */
function codeOf(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? '';
    const next = text[i + 1];
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      out += ' ';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      out += c;
      i++;
      while (i < text.length && text[i] !== c) {
        if (text[i] === '\\') out += text[i++] ?? '';
        out += text[i++] ?? '';
      }
      out += c;
      i++;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}
