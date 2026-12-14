import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { HeldFailure, TickedEvent } from '../../../src/app/rt-interface.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import { seasonKey } from '../../../src/i18n/keys.ts';
import { say } from '../../../src/ui/rt/keys.ts';
import { isTextEvent } from '../../../src/ui/rt/logic.ts';
import type { Said } from '../../../src/ui/rt/keys.ts';
import type { RtEvent, RtView } from '../../../src/sim/index.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The notices at the edge of the play screen in real time (src/ui/rt/notices.ts), read as models: a notice stays until it is dismissed
 * or no longer true; beyond a number only the oldest plain ones give way, never one with the focus, never an alert, never one that asks
 * for something; the notice of worn tools leads to the smith for the set it names; after a design failure the design to be corrected.
 */
interface Model {
  readonly id: string;
  readonly kind: string;
  readonly title: Said;
  readonly line: Said | null;
  readonly named: readonly string[];
  readonly actions: readonly { readonly action: { readonly kind: string; readonly set?: string } }[];
}
interface NoticesModule {
  MAX_PLAIN: number;
  EVENT_NOTICES: ReadonlySet<string>;
  eventNoticeId(e: TickedEvent): string;
  noticeModels(input: {
    view: RtView;
    carried: boolean;
    carriedPause: boolean;
    events: readonly TickedEvent[];
    dismissed: ReadonlySet<string>;
    failureSeen: HeldFailure | null;
    focused: string | null;
    opened?: ReadonlySet<string>;
  }): readonly Model[];
  buildNotices(ctx: unknown, handle: () => void): { node: FakeElement; update(input: Parameters<NoticesModule['noticeModels']>[0], refusal: null): void };
}
const MODULE = '../../../src/ui/rt/notices.ts';
let notices: NoticesModule;
beforeAll(async () => {
  installFakeDom();
  notices = (await import(/* @vite-ignore */ MODULE)) as NoticesModule;
});
beforeEach(() => setLanguage('en'));

const VIEW = {
  alerts: [],
  regions: [{ id: 'upper_river', status: 'unsafe', protected: false }],
  tools: { felling: 'worn', shaping: 'sharp' },
  designNeeded: null,
  focus: 'log_sledges',
  complete: false,
  // The food lasts, so that no notice for it stands among these (the food's notice has tests of its own: rt-outlook-lines.test.ts).
  food: { foodSeasons: 5, seasonsToHarvest: 2, foodLastsToHarvest: true, expectedCrop: 0, foodSeasonsWithCrop: 5 },
  season: 'sowing',
  year: 1,
} as unknown as RtView;
const ticked = (tick: number, event: RtEvent): TickedEvent => ({ tick, event });
const learned = (tick: number): TickedEvent => ticked(tick, { id: 'skill_learned', params: { skill: 'log_sledges' } });
const models = (events: readonly TickedEvent[], over: Partial<Parameters<NoticesModule['noticeModels']>[0]> = {}): readonly Model[] =>
  notices.noticeModels({ view: VIEW, carried: false, carriedPause: false, events, dismissed: new Set(), failureSeen: null, focused: null, ...over });
const eventIds = (list: readonly Model[]): string[] => list.filter((m) => m.kind === 'event').map((m) => m.id);

describe('notices of events', () => {
  it('stay until dismissed, and up to the limit every one stands', () => {
    const events = Array.from({ length: notices.MAX_PLAIN }, (_, i) => learned(i + 1));
    expect(eventIds(models(events))).toHaveLength(notices.MAX_PLAIN);
    const first = notices.eventNoticeId(events[0] as TickedEvent);
    expect(eventIds(models(events, { dismissed: new Set([first]) }))).not.toContain(first);
  });

  it('beyond the limit, the oldest plain ones give way, but never the one with the focus nor one that asks for something', () => {
    const worn = ticked(1, { id: 'tools_worn', params: { set: 'felling', condition: 'worn' } });
    const plain = Array.from({ length: notices.MAX_PLAIN + 2 }, (_, i) => learned(i + 2));
    const focused = notices.eventNoticeId(plain[0] as TickedEvent);
    const ids = eventIds(models([worn, ...plain], { focused }));
    expect(ids).toContain(notices.eventNoticeId(worn));
    expect(ids).toContain(focused);
    // The two that gave way are the oldest plain ones that do not hold the focus.
    expect(ids).not.toContain(notices.eventNoticeId(plain[1] as TickedEvent));
    expect(ids).not.toContain(notices.eventNoticeId(plain[2] as TickedEvent));
    expect(ids.filter((id) => id !== notices.eventNoticeId(worn))).toHaveLength(notices.MAX_PLAIN);
  });

  it('one with a text the player has not opened never gives way, however many plain ones come; once opened, it may', () => {
    const offer = ticked(1, { id: 'smith_offer', params: {} });
    const reminder = ticked(2, { id: 'warn_reminder', params: { ever_warned: true } });
    const plain = Array.from({ length: notices.MAX_PLAIN + 4 }, (_, i) => learned(i + 3));
    const ids = eventIds(models([offer, reminder, ...plain]));
    expect(ids).toContain(notices.eventNoticeId(offer));
    expect(ids).toContain(notices.eventNoticeId(reminder));
    expect(ids.filter((id) => id !== notices.eventNoticeId(offer) && id !== notices.eventNoticeId(reminder))).toHaveLength(notices.MAX_PLAIN);
    // Opened, the offer is a plain notice again, and the oldest gives way.
    const opened = new Set([notices.eventNoticeId(offer)]);
    const after = eventIds(models([offer, reminder, ...plain], { opened }));
    expect(after).not.toContain(notices.eventNoticeId(offer));
    expect(after).toContain(notices.eventNoticeId(reminder));
  });

  it('of each kind of text only the newest unopened one stands: forty years of reminders and twelve plain notices give nine', () => {
    const YEAR = 4 * 600;
    const reminders = Array.from({ length: 40 }, (_, i) => ticked((i + 1) * YEAR, { id: 'warn_reminder', params: { ever_warned: true } }));
    const plain = Array.from({ length: 12 }, (_, i) => learned(41 * YEAR + i));
    const ids = eventIds(models([...reminders, ...plain]));
    expect(ids).toHaveLength(notices.MAX_PLAIN + 1);
    expect(ids).toContain(notices.eventNoticeId(reminders[39] as TickedEvent));
    expect(ids.filter((id) => id.includes('warn_reminder'))).toHaveLength(1);
    // An opened older one is a plain notice: it gives way as the oldest; the newest unopened one still stands.
    const opened = new Set([notices.eventNoticeId(reminders[0] as TickedEvent)]);
    expect(eventIds(models([...reminders, ...plain], { opened })).filter((id) => id.includes('warn_reminder'))).toEqual([notices.eventNoticeId(reminders[39] as TickedEvent)]);
  });

  it('different kinds of text never push each other out, and so at most one of each kind stands beside the plain ones', () => {
    const kinds = [...notices.EVENT_NOTICES].filter((id) => isTextEvent({ id, params: {} } as RtEvent));
    // The kinds of text a notice tells: the bound is the limit of plain notices and one of each kind of these (a response for each
    // settlement, a peace for each pair of couples), up to two of worn tools (one for each set) and the one with the focus.
    expect(kinds.sort()).toEqual(['disagreement_resolved', 'settlement_ridicule', 'smith_offer', 'warn_reminder', 'warn_response', 'worship'].sort());
    const texts = kinds.flatMap((id, k) => [1, 2, 3].map((n) => ticked(k * 10 + n, { id, params: {} } as RtEvent)));
    const plain = Array.from({ length: 20 }, (_, i) => learned(100 + i));
    const ids = eventIds(models([...texts, ...plain]));
    expect(ids).toHaveLength(notices.MAX_PLAIN + kinds.length);
    for (const [k, id] of kinds.entries()) expect(ids, id).toContain(notices.eventNoticeId(texts[k * 3 + 2] as TickedEvent));
  });

  it("a response to a warning is its settlement's: two settlements' unopened responses both stand, and a second from one replaces its first", () => {
    const response = (tick: number, hex: number, member: string): TickedEvent =>
      ticked(tick, { id: 'warn_response', params: { kind: 'ridicule', variant: 0, hex, member } } as RtEvent);
    const north = response(10, 120, 'noah');
    const south = response(12, 340, 'shem');
    const plain = Array.from({ length: notices.MAX_PLAIN + 3 }, (_, i) => learned(20 + i));
    const both = eventIds(models([north, south, ...plain]));
    expect(both).toContain(notices.eventNoticeId(north));
    expect(both).toContain(notices.eventNoticeId(south));
    // The same settlement answers again: its newer response tells how it answered, and the older one gives way; the other stands.
    const northAgain = response(30, 120, 'ham');
    const after = eventIds(models([north, south, northAgain, ...plain]));
    expect(after).not.toContain(notices.eventNoticeId(north));
    expect(after).toContain(notices.eventNoticeId(northAgain));
    expect(after).toContain(notices.eventNoticeId(south));
  });

  it('a peace made is its two couples\': another pair\'s does not push it out, the same pair\'s newer one does', () => {
    const peace = (tick: number, a: string, b: string): TickedEvent => ticked(tick, { id: 'disagreement_resolved', params: { couple_a: a, couple_b: b } } as RtEvent);
    const first = peace(10, 'shem', 'ham');
    const other = peace(12, 'ham', 'japheth');
    const again = peace(14, 'shem', 'ham');
    expect(eventIds(models([first, other]))).toEqual([notices.eventNoticeId(first), notices.eventNoticeId(other)]);
    expect(eventIds(models([first, other, again]))).toEqual([notices.eventNoticeId(other), notices.eventNoticeId(again)]);
  });

  it('of an event with no line of its own shows its heading once, with no second line', () => {
    const offer = ticked(1, { id: 'smith_offer', params: {} });
    const reminder = ticked(2, { id: 'warn_reminder', params: { ever_warned: false } });
    for (const model of models([offer, reminder]).filter((m) => m.kind === 'event')) {
      expect(say(model.title)).not.toBe('');
      expect(model.line, model.id).toBeNull();
    }
    // A notice with a line of its own keeps it, and it is not its heading.
    const [skill] = models([learned(3)]).filter((m) => m.kind === 'event');
    expect(skill?.line).not.toBeNull();
    expect(say(skill!.line!)).not.toBe(say(skill!.title));
  });

  it('go when no longer true: a region safe again, tools repaired, unity told in another word', () => {
    const unsafe = ticked(5, { id: 'region_unsafe', params: { region: 'upper_river' } });
    const worn = ticked(6, { id: 'tools_worn', params: { set: 'felling', condition: 'worn' } });
    const word = ticked(7, { id: 'unity_word', params: { word: 'steady' } });
    expect(eventIds(models([unsafe, worn, word], { view: { ...VIEW, unity: 'steady' } as RtView }))).toHaveLength(3);
    const later = { ...VIEW, unity: 'strained', regions: [{ id: 'upper_river', status: 'safe', protected: false }], tools: { felling: 'sharp', shaping: 'sharp' } } as unknown as RtView;
    expect(eventIds(models([unsafe, worn, word], { view: later }))).toEqual([]);
  });

  it('of worn tools leads to the smith for the set the event names, and no other', () => {
    const worn = ticked(6, { id: 'tools_worn', params: { set: 'felling', condition: 'worn' } });
    const notice = models([worn]).find((m) => m.kind === 'event');
    expect(notice?.actions.map((a) => a.action)).toContainEqual({ kind: 'smith', set: 'felling' });
  });

  it('an alert never gives way, however many plain notices come', () => {
    const view = { ...VIEW, alerts: [{ region: 'lower_river', members: ['shem', 'ham', 'japheth', 'ham_wife', 'japheth_wife'], unsafeAfter: { season: 'harvest', year: 3 } }] } as unknown as RtView;
    const many = Array.from({ length: notices.MAX_PLAIN * 2 }, (_, i) => learned(i + 1));
    const list = models(many, { view });
    expect(list[0]?.id).toBe('alert:lower_river');
    expect(list[0]?.named).toHaveLength(5);
  });
});

describe("an alert's window", () => {
  it('is told in the calendar\'s words, the season by name and the year, with no other number, in both languages', () => {
    const view = { ...VIEW, alerts: [{ region: 'upper_river', members: [], unsafeAfter: { season: 'fallow', year: 7 } }] } as unknown as RtView;
    for (const language of ['en', 'de'] as const) {
      setLanguage(language);
      const alert = models([], { view }).find((m) => m.kind === 'alert') as Model & { window?: { key: string } };
      const line = say(alert.window as Said);
      expect(line).toContain(t(seasonKey('fallow')));
      expect(line.replace('7', '')).not.toMatch(/\d/);
      expect(line).toMatch(/\b7\b/);
    }
    setLanguage('en');
  });
});

describe('after a design that does not match', () => {
  it('stands the design to be corrected, once the player has stayed where the game went back to', () => {
    const held: HeldFailure = { failure: { id: 'design_mismatch', params: { section: 'hull' } }, offers: [] };
    expect(models([]).map((m) => m.kind)).not.toContain('design_fix');
    expect(models([], { failureSeen: held }).map((m) => m.id)).toContain('design_fix:hull');
  });
});

describe('the column of notices', () => {
  it('draws a notice whose words changed again in its place, first in the column too, and keeps the order', () => {
    const built = notices.buildNotices({ ui: {}, close: () => undefined }, () => undefined);
    // The first notice in the column is drawn again when the region's alert changes its names: here, an alert that loses its member.
    const alertView = (members: string[]) => ({
      view: { ...VIEW, focus: null, alerts: [{ region: 'lower_river', members, unsafeAfter: { season: 'fallow', year: 2 } }] } as unknown as RtView,
      carried: false,
      carriedPause: false,
      events: [learned(2), learned(3)],
      dismissed: new Set<string>(),
      failureSeen: null,
      focused: null,
    });
    built.update(alertView(['shem']), null);
    const ids = () => built.node.querySelectorAll('[data-notice]').map((node) => node.dataset['notice']);
    const before = ids();
    expect(before[0]).toBe('alert:lower_river');
    built.update(alertView([]), null);
    expect(ids()).toEqual(before);
    expect(built.node.querySelectorAll('.rt-named-member')).toEqual([]);
  });
});
