import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RtController, RtStayAnswer, RtStayCost, RtStayLoss } from '../../../src/app/rt-interface.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import { PREPARE_TOPICS, rt, rtEngine, WORSHIP_FORMATS } from '../../../src/sim/index.ts';
import type { MemberId, RtCampaign, RtView, RtWorship } from '../../../src/sim/index.ts';
import { keysOf, say } from '../../../src/ui/rt/keys.ts';
import { schedule } from '../../../src/ui/rt/budget.ts';
import { EVENING_ASKED, stayLine } from '../../../src/ui/rt/stay-line.ts';
import type { StayChoice, StayHost } from '../../../src/ui/rt/stay-line.ts';
import { STAY_ANSWER_LIMIT_MS, createStayAsker } from '../../../src/app/rt/stay-asker.ts';
import type { StayWorkerPort } from '../../../src/app/rt/stay-asker.ts';
import { stayHandler } from '../../../src/app/rt/stay-work.ts';
import type { StayAsk, StayReply } from '../../../src/app/rt/stay-work.ts';
import { harness, started } from '../app/rt/helpers.ts';
import { restCases } from '../sim/rt/stay-rest-cases.ts';
import { FakeEvent, fakeDocument, installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * Decision 204 on the play screen: the line that says what a stay at home would keep the family from, before the choice. What the line
 * says for every answer the engine can give, in both languages; when the screen asks the controller (once when the choice comes into view,
 * again only for a new season or after going back, never on a tick); and the line in each place where the choice is made: under the
 * evening's switches in the overview, under comforting in the overview, in a member's panel and in the panel of Lamech's death.
 */

const KINDS = ['harvest', 'sowing', 'tending'] as const;
type Kind = (typeof KINDS)[number];
const SEASON_OF: Readonly<Record<Kind, RtStayLoss['season']>> = { harvest: 'harvest', sowing: 'sowing', tending: 'growing' };
const loss = (kind: Kind, when: 'this' | 'next'): RtStayLoss => ({ when, season: SEASON_OF[kind], year: 12, fields: 3, amount: 27.4 });
const cost = (parts: Partial<Record<Kind, 'this' | 'next'>>): RtStayCost => ({
  harvest: parts.harvest ? loss('harvest', parts.harvest) : null,
  sowing: parts.sowing ? loss('sowing', parts.sowing) : null,
  tending: parts.tending ? loss('tending', parts.tending) : null,
  home: 100,
  back: 400,
});

/** Every answer the engine can give that holds something: each kind alone, each pair, all three, with each kind under way or about to begin. */
function everyAnswer(): RtStayCost[] {
  const out: RtStayCost[] = [];
  for (let mask = 1; mask < 8; mask++) {
    const kinds = KINDS.filter((_, k) => mask & (1 << k));
    for (let whens = 0; whens < 1 << kinds.length; whens++) {
      out.push(cost(Object.fromEntries(kinds.map((kind, k) => [kind, whens & (1 << k) ? 'next' : 'this']))));
    }
  }
  return out;
}

afterEach(() => setLanguage('en'));

/** An answer of the controller that was not overtaken (no newer ask of its question came before it). */
function known(answer: RtStayAnswer): RtStayCost | null {
  if (answer === 'dropped') throw new Error('the answer was dropped');
  return answer;
}

describe('the line, for every answer', () => {
  it('names the harvest, the sowing or the tending, under way or about to begin, and that nobody will be at the fields for it', () => {
    expect(say(stayLine(cost({ harvest: 'this' })) ?? { key: 'ui.rt.panel.close' })).toBe('While everyone\'s home, nobody will be at the fields for the harvest under way.');
    expect(say(stayLine(cost({ harvest: 'next' })) ?? { key: 'ui.rt.panel.close' })).toBe('While everyone\'s home, nobody will be at the fields for the harvest about to begin.');
    expect(keysOf(stayLine(cost({ sowing: 'this' })) ?? { key: 'ui.rt.panel.close' })).toEqual(['ui.rt.stay_fields.one', 'ui.rt.stay_fields.sowing_this']);
    expect(keysOf(stayLine(cost({ sowing: 'next' })) ?? { key: 'ui.rt.panel.close' })).toEqual(['ui.rt.stay_fields.one', 'ui.rt.stay_fields.sowing_next']);
    expect(keysOf(stayLine(cost({ tending: 'this' })) ?? { key: 'ui.rt.panel.close' })).toEqual(['ui.rt.stay_fields.one', 'ui.rt.stay_fields.tending_this']);
    expect(keysOf(stayLine(cost({ tending: 'next' })) ?? { key: 'ui.rt.panel.close' })).toEqual(['ui.rt.stay_fields.one', 'ui.rt.stay_fields.tending_next']);
    setLanguage('de');
    expect(say(stayLine(cost({ harvest: 'this' })) ?? { key: 'ui.rt.panel.close' })).toBe('Solange alle zu Hause sind, ist niemand für die laufende Ernte auf den Feldern.');
    expect(say(stayLine(cost({ tending: 'next' })) ?? { key: 'ui.rt.panel.close' })).toBe('Solange alle zu Hause sind, ist niemand für die bevorstehende Pflege auf den Feldern.');
  });

  it('names two in the order harvest, sowing, tending, as one sentence, and all three by name', () => {
    expect(keysOf(stayLine(cost({ tending: 'next', sowing: 'this' })) ?? { key: 'ui.rt.panel.close' })).toEqual(['ui.rt.stay_fields.two', 'ui.rt.stay_fields.sowing_this', 'ui.rt.stay_fields.tending_next']);
    expect(keysOf(stayLine(cost({ tending: 'this', harvest: 'next' })) ?? { key: 'ui.rt.panel.close' })).toEqual(['ui.rt.stay_fields.two', 'ui.rt.stay_fields.harvest_next', 'ui.rt.stay_fields.tending_this']);
    expect(keysOf(stayLine(cost({ harvest: 'next', sowing: 'next' })) ?? { key: 'ui.rt.panel.close' })).toEqual(['ui.rt.stay_fields.two', 'ui.rt.stay_fields.harvest_next', 'ui.rt.stay_fields.sowing_next']);
    expect(say(stayLine(cost({ harvest: 'next', sowing: 'this' })) ?? { key: 'ui.rt.panel.close' })).toBe('While everyone\'s home, nobody will be at the fields for the harvest about to begin or the sowing under way.');
    expect(keysOf(stayLine(cost({ harvest: 'next', sowing: 'this', tending: 'next' })) ?? { key: 'ui.rt.panel.close' })).toEqual(['ui.rt.stay_fields.three']);
    setLanguage('de');
    expect(say(stayLine(cost({ harvest: 'next', sowing: 'this' })) ?? { key: 'ui.rt.panel.close' })).toBe('Solange alle zu Hause sind, ist niemand für die bevorstehende Ernte oder die laufende Aussaat auf den Feldern.');
  });

  it('says nothing where the engine answers null: no line that nothing will be lost', () => {
    expect(stayLine(null)).toBeNull();
    expect(stayLine(cost({}))).toBeNull();
  });

  it('holds no digit, no number of fields and no amount, in either language, and stays about twenty words at most', () => {
    const answers = everyAnswer();
    expect(answers).toHaveLength(26);
    for (const lang of ['en', 'de'] as const) {
      setLanguage(lang);
      for (const answer of answers) {
        const line = stayLine(answer);
        expect(line).not.toBeNull();
        const text = say(line ?? { key: 'ui.rt.panel.close' });
        expect(text, text).not.toMatch(/\d/);
        expect(text.split(/\s+/).length, text).toBeLessThanOrEqual(22);
        // Nothing that is a word of loss, warning, cost or advice; the worship evening is not named in it.
        expect(text.toLowerCase(), text).not.toMatch(/lose|lost|loss|cost|warn|should|better|verlier|verlust|kost|warn|solltet|besser|worship|evening|studierabend|abend/);
      }
    }
  });
});

// ---------------------------------------------------------------- When the controller is asked, on a stand-in host

/** The screen's parts are loaded by name, as the other tests of the screen do: they need the DOM's types, which the tests are checked without. */
interface StayModule {
  REASK_MS: number;
  stayLines(host: StayHost, later: (run: () => void) => void, after?: (ms: number, run: () => void) => () => void): {
    line(choice: StayChoice, describes: readonly unknown[]): FakeElement;
    update(view: RtView): void;
  };
}
interface ScreenModule {
  mountRtScreen(host: unknown, deps: { controller: RtController; size: () => { width: number; height: number } }): { root: FakeElement; dispose(): void };
}
const STAY_MODULE = '../../../src/ui/rt/stay.ts';
const MODULE = '../../../src/ui/rt/screen.ts';
let stayLines: StayModule['stayLines'];
let REASK_MS: number;
let mountRtScreen: ScreenModule['mountRtScreen'];
beforeAll(async () => {
  installFakeDom();
  ({ stayLines, REASK_MS } = (await import(/* @vite-ignore */ STAY_MODULE)) as StayModule);
  ({ mountRtScreen } = (await import(/* @vite-ignore */ MODULE)) as ScreenModule);
  removeFakeDom();
});

/** The answers sent so far have come (the stand-in's answers are promises that are settled when asked: a task lets their reactions run). */
const answered = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A host that counts its questions and answers with what the test sets (as promises, as the controller does since step 22k). */
function countingHost(answer: () => RtStayCost | null): StayHost & { evening: number; comfort: number; rest: number; rotations: (readonly RtWorship[])[]; time: { running: boolean; speed: number } } {
  const host = {
    evening: 0,
    comfort: 0,
    rest: 0,
    rotations: [] as (readonly RtWorship[])[],
    time: { running: true, speed: 1 },
    clock() {
      return host.time;
    },
    eveningCost(rotation: readonly RtWorship[]) {
      host.evening++;
      host.rotations.push(rotation);
      return Promise.resolve(answer());
    },
    comfortCost() {
      host.comfort++;
      return Promise.resolve(answer());
    },
    restCost() {
      host.rest++;
      return Promise.resolve(answer());
    },
  };
  return host;
}

/** A view with the routine and comfort as a test sets them (the lines read nothing else of it). */
const viewAt = (tick: number, arranged: boolean, comfortPossible: boolean, roles: readonly (string | null)[] = [], regions: readonly string[] = []): RtView =>
  ({
    tick,
    routine: { arranged },
    comfortPossible,
    members: roles.map((role) => ({ role, zone: null })),
    regions: regions.map((status, k) => ({ id: `region_${String(k)}`, status, protected: false })),
    alerts: [],
  }) as unknown as RtView;

describe('the lines ask once when the choice comes into view', () => {
  // Time runs (the stand-in's clock) and the real time stands still unless a test moves it.
  let clockNow = 0;
  const realNow = schedule.now;
  beforeEach(() => {
    installFakeDom();
    clockNow = 0;
    schedule.now = () => clockNow;
  });
  afterEach(() => {
    schedule.now = realNow;
    removeFakeDom();
  });

  function setup(answer: () => RtStayCost | null = () => cost({ harvest: 'this' })) {
    const host = countingHost(answer);
    const waiting: (() => void)[] = [];
    const lines = stayLines(host, (run) => waiting.push(run));
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    const toggle = fakeDocument.createElement('button');
    group.append(toggle);
    const node = lines.line('evening', [toggle]);
    group.append(node);
    const run = async (): Promise<void> => {
      for (const job of waiting.splice(0)) job();
      await answered();
    };
    return { host, lines, group, toggle, node, run };
  }

  it('asks off the frame that shows it, shows nothing until the answer is there, then the line, described for the switch', async () => {
    const { host, lines, toggle, node, run } = setup();
    lines.update(viewAt(1200, false, false));
    expect(host.evening).toBe(0);
    expect(node.hidden).toBe(true);
    expect(node.textContent).toBe('');
    await run();
    expect(host.evening).toBe(1);
    expect(host.rotations[0]).toEqual(EVENING_ASKED);
    expect(node.hidden).toBe(false);
    expect(node.textContent).toBe(t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') }));
    expect(toggle.getAttribute('aria-describedby')).toBe((node as unknown as { id: string }).id);
  });

  it('is not asked again on the ticks of a season, on refreshes or for a place drawn anew; it is for a new season, after going back, and when the choice comes into view again', async () => {
    const { host, lines, group, node, run } = setup();
    lines.update(viewAt(1200, false, false));
    await run();
    for (let tick = 1201; tick < 1800; tick++) {
      lines.update(viewAt(tick, false, false));
      await run();
    }
    expect(host.evening).toBe(1);
    // The place is drawn anew while the choice stays in view (the overview rebuilt): the answer held is written into the new line.
    node.remove();
    const again = lines.line('evening', []);
    group.append(again);
    lines.update(viewAt(1799, false, false));
    await run();
    expect(host.evening).toBe(1);
    expect(again.hidden).toBe(false);
    // A new season: asked again; the line before it stands until the new answer is there.
    lines.update(viewAt(1800, false, false));
    expect(again.hidden).toBe(false);
    await run();
    expect(host.evening).toBe(2);
    // The game went back: asked again, and nothing of the later answer shows meanwhile.
    lines.update(viewAt(1500, false, false));
    expect(again.hidden).toBe(true);
    await run();
    expect(host.evening).toBe(3);
    // Out of view (the overview closed) and in view again: asked again.
    group.hidden = true;
    lines.update(viewAt(1501, false, false));
    group.hidden = false;
    lines.update(viewAt(1502, false, false));
    await run();
    expect(host.evening).toBe(4);
  });

  it('is not asked while the evening is arranged, and a question that waits is dropped when the choice goes', async () => {
    const { host, lines, node, run } = setup();
    lines.update(viewAt(1200, true, false));
    await run();
    expect(host.evening).toBe(0);
    lines.update(viewAt(1201, false, false));
    lines.update(viewAt(1202, true, false));
    await run();
    expect(host.evening).toBe(0);
    expect(node.hidden).toBe(true);
  });

  it('is asked again when the family\'s work changes while it is in view, and not for the same work again', async () => {
    const { host, lines, run } = setup();
    lines.update(viewAt(1200, false, false, ['farmer', null]));
    await run();
    lines.update(viewAt(1201, false, false, ['farmer', null]));
    await run();
    expect(host.evening).toBe(1);
    lines.update(viewAt(1202, false, false, [null, null]));
    await run();
    expect(host.evening).toBe(2);
    lines.update(viewAt(1203, false, false, [null, null]));
    await run();
    expect(host.evening).toBe(2);
  });

  it('changes nothing while the player is on the button: a line that would change keeps its box, empty; one that would come waits until they leave', async () => {
    let answer: RtStayCost | null = cost({ harvest: 'this' });
    const { lines, toggle, node, run } = setup(() => answer);
    const said = (): string => t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') });
    const enter = (): void => toggle.dispatchEvent(new FakeEvent('pointerenter'));
    const leave = (): void => toggle.dispatchEvent(new FakeEvent('pointerleave'));
    const height = (): string | undefined => (node as unknown as { style: { props: Map<string, string> } }).style.props.get('height');
    // A line that would come while a pointer is over the button: not put in until it leaves.
    lines.update(viewAt(1200, false, false));
    enter();
    await run();
    expect(node.hidden).toBe(true);
    leave();
    expect(node.hidden).toBe(false);
    expect(node.textContent).toBe(said());
    // A new season takes the line away while the pointer rests on the button: its box stays, empty, at its height, and describes nothing.
    answer = null;
    enter();
    lines.update(viewAt(1800, false, false));
    await run();
    expect(node.hidden).toBe(false);
    expect(node.textContent).toBe('');
    expect(height()).toMatch(/px$/);
    expect(toggle.getAttribute('aria-describedby')).toBeNull();
    // The pointer leaves: the box goes.
    leave();
    expect(node.hidden).toBe(true);
    expect(height()).toBe('');
  });

  for (const choice of ['evening', 'comfort'] as const) {
    it(`holds nothing for the focus alone (${choice}): with the focus on the button, the text and the description follow the answer at once`, async () => {
      let answer: RtStayCost | null = cost({ harvest: 'this' });
      const host = countingHost(() => answer);
      const waiting: (() => void)[] = [];
      const lines = stayLines(host, (job) => waiting.push(job));
      const run = async (): Promise<void> => {
        for (const job of waiting.splice(0)) job();
        await answered();
      };
      const group = fakeDocument.createElement('div');
      fakeDocument.body.append(group);
      const button = fakeDocument.createElement('button');
      const node = lines.line(choice, [button]);
      group.append(node, button);
      const id = (node as unknown as { id: string }).id;
      // The focus is on the button before the answer comes (a keyboard, or a click that left it there): the line comes all the same.
      button.focus();
      lines.update(viewAt(1200, false, true));
      await run();
      expect(node.hidden).toBe(false);
      expect(node.textContent).toBe(t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') }));
      expect(button.getAttribute('aria-describedby')).toBe(id);
      // Another answer at a new season: the text and the description follow while the focus stays.
      answer = cost({ sowing: 'next' });
      lines.update(viewAt(1800, false, true));
      await run();
      expect(node.textContent).toBe(t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.sowing_next') }));
      expect(button.getAttribute('aria-describedby')).toBe(id);
      // None: the line and the description go at once.
      answer = null;
      lines.update(viewAt(2400, false, true));
      await run();
      expect(node.hidden).toBe(true);
      expect(button.getAttribute('aria-describedby')).toBeNull();
    });
  }

  it('while time runs, asks again once every six seconds of real time, on a change of speed, and not between', async () => {
    const { host, lines, run } = setup();
    lines.update(viewAt(1200, false, false));
    await run();
    expect(host.evening).toBe(1);
    clockNow = REASK_MS - 1;
    lines.update(viewAt(1260, false, false));
    await run();
    expect(host.evening).toBe(1);
    clockNow = REASK_MS;
    lines.update(viewAt(1261, false, false));
    await run();
    expect(host.evening).toBe(2);
    host.time = { running: true, speed: 4 };
    lines.update(viewAt(1262, false, false));
    await run();
    expect(host.evening).toBe(3);
    lines.update(viewAt(1263, false, false));
    await run();
    expect(host.evening).toBe(3);
  });

  it('while the clock stands, asks again for every other state it stands on, and never for the same one', async () => {
    const { host, lines, run } = setup();
    host.time = { running: false, speed: 1 };
    const view = viewAt(1200, false, false);
    lines.update(view);
    await run();
    lines.update(view);
    await run();
    expect(host.evening).toBe(1);
    // A refresh with the same state, however much real time passes: nothing.
    clockNow = 10 * REASK_MS;
    lines.update(view);
    await run();
    expect(host.evening).toBe(1);
    // The clock stopped a tick later, or the player changed something while it stands: another state, asked again.
    lines.update(viewAt(1200, false, false));
    await run();
    expect(host.evening).toBe(2);
  });

  it('sends the questions due together, in one task after a painted frame (step 22k: sending blocks nothing), none while a pointer is pressed on the page, and none for a place a panel covers', async () => {
    // Before step 22k a painted frame came between two questions, each worked out in its own task (stay.ts then asked the engine itself,
    // on the main thread); the controller keeps that where no worker runs (tests/unit/app/rt/stay-asker.test.ts).
    const host = countingHost(() => cost({ harvest: 'this' }));
    const waiting: (() => void)[] = [];
    const lines = stayLines(host, (job) => waiting.push(job));
    const runOne = async (): Promise<void> => {
      waiting.shift()?.();
      await answered();
    };
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    group.append(lines.line('evening', []), lines.line('comfort', []));
    lines.update(viewAt(1200, false, true));
    expect(waiting).toHaveLength(1);
    expect(host.evening + host.comfort).toBe(0);
    await runOne();
    expect([host.evening, host.comfort]).toEqual([1, 1]);
    expect(waiting).toHaveLength(0);
    // A pointer pressed on the page (the map, a panel): nothing is asked until it lifts.
    clockNow = REASK_MS;
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerdown'), { pointerId: 1 }));
    lines.update(viewAt(1201, false, true));
    await runOne();
    expect([host.evening, host.comfort]).toEqual([1, 1]);
    expect(waiting).toHaveLength(0);
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerup'), { pointerId: 1 }));
    expect(waiting).toHaveLength(1);
    await runOne();
    expect([host.evening, host.comfort]).toEqual([2, 2]);
    // A panel of the game over the places: nothing asked while it covers them; asked when it is gone.
    const overlay = fakeDocument.createElement('div');
    overlay.className = 'rt-overlay';
    const dialog = fakeDocument.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    overlay.append(dialog);
    fakeDocument.body.append(overlay);
    clockNow = 2 * REASK_MS;
    lines.update(viewAt(1202, false, true));
    while (waiting.length > 0) await runOne();
    expect([host.evening, host.comfort]).toEqual([2, 2]);
    overlay.hidden = true;
    lines.update(viewAt(1203, false, true));
    while (waiting.length > 0) await runOne();
    expect([host.evening, host.comfort]).toEqual([3, 3]);
  });

  it('takes an answer only for the question held: one that comes after the question was asked again, after going back or after the choice went is dropped; one the controller dropped is asked again', async () => {
    // Step 22k: the answers come later, so the lines decide which answer they still want, by the question they hold (`receive`).
    const answers: ((given: RtStayCost | null | 'dropped') => void)[] = [];
    const host: StayHost & { evening: number } = {
      evening: 0,
      clock: () => ({ running: false, speed: 1 }),
      eveningCost() {
        host.evening++;
        return new Promise((resolve) => answers.push(resolve));
      },
      comfortCost: () => Promise.resolve(null),
      restCost: () => Promise.resolve(null),
    };
    const waiting: (() => void)[] = [];
    const lines = stayLines(host, (job) => waiting.push(job));
    const run = async (): Promise<void> => {
      for (const job of waiting.splice(0)) job();
      await answered();
    };
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    const node = lines.line('evening', []);
    group.append(node);
    const harvest = t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') });
    const sowing = t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.sowing_next') });
    // Asked on one state; while it is worked out the clock stands on another: asked again, and the first answer is dropped.
    const first = viewAt(1200, false, false);
    lines.update(first);
    await run();
    expect(host.evening).toBe(1);
    lines.update(first);
    await run();
    expect(host.evening).toBe(1);
    lines.update(viewAt(1201, false, false));
    await run();
    expect(host.evening).toBe(2);
    answers[0]?.(cost({ harvest: 'this' }));
    await answered();
    expect(node.hidden).toBe(true);
    // The controller drops the newer one (a newer ask overtook it there): asked again at once, and that answer stands.
    answers[1]?.('dropped');
    await answered();
    await run();
    expect(host.evening).toBe(3);
    answers[2]?.(cost({ sowing: 'next' }));
    await answered();
    expect(node.textContent).toBe(sowing);
    // Gone back while a question is worked out: nothing of the later answer shows, and the answer of the later moment is dropped.
    lines.update(viewAt(1300, false, false));
    await run();
    expect(host.evening).toBe(4);
    lines.update(viewAt(1250, false, false));
    expect(node.hidden).toBe(true);
    await run();
    expect(host.evening).toBe(5);
    answers[3]?.(cost({ harvest: 'this' }));
    await answered();
    expect(node.hidden).toBe(true);
    answers[4]?.(cost({ harvest: 'this' }));
    await answered();
    expect(node.textContent).toBe(harvest);
    // The choice goes while its question is worked out (the evening arranged): its answer is never written.
    lines.update(viewAt(1251, false, false));
    await run();
    expect(host.evening).toBe(6);
    lines.update(viewAt(1252, true, false));
    expect(node.hidden).toBe(true);
    answers[5]?.(cost({ sowing: 'next' }));
    await answered();
    expect(node.hidden).toBe(true);
  });

  it('writes an answer that comes while a pointer is pressed on the page only when the press lifts (step 22k: it was sent before the press)', async () => {
    let answer: (given: RtStayCost | null) => void = () => undefined;
    const host: StayHost = {
      clock: () => ({ running: false, speed: 1 }),
      eveningCost: () => new Promise((resolve) => (answer = resolve)),
      comfortCost: () => Promise.resolve(null),
      restCost: () => Promise.resolve(null),
    };
    const waiting: (() => void)[] = [];
    const lines = stayLines(host, (job) => waiting.push(job));
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    const node = lines.line('evening', []);
    group.append(node);
    lines.update(viewAt(1200, false, false));
    for (const job of waiting.splice(0)) job();
    // Sent; then a finger goes down on the map, and the answer comes.
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerdown'), { pointerId: 3 }));
    answer(cost({ harvest: 'this' }));
    await answered();
    expect(node.hidden).toBe(true);
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerup'), { pointerId: 3 }));
    expect(node.hidden).toBe(false);
    expect(node.textContent).toBe(t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') }));
  });

  it('writes nothing while a pointer is pressed: an answer that came during the press and was overtaken on another state of the stopped clock never shows, and the line shown stands until the lift (step 22k)', async () => {
    const answers: ((given: RtStayCost | null) => void)[] = [];
    const host: StayHost & { evening: number } = {
      evening: 0,
      clock: () => ({ running: false, speed: 1 }),
      eveningCost() {
        host.evening++;
        return new Promise((resolve) => answers.push(resolve));
      },
      comfortCost: () => Promise.resolve(null),
      restCost: () => Promise.resolve(null),
    };
    const waiting: (() => void)[] = [];
    const lines = stayLines(host, (job) => waiting.push(job));
    const run = async (): Promise<void> => {
      for (const job of waiting.splice(0)) job();
      await answered();
    };
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    const toggle = fakeDocument.createElement('button');
    group.append(toggle);
    const node = lines.line('evening', [toggle]);
    group.append(node);
    const id = (node as unknown as { id: string }).id;
    const height = (): string | undefined => (node as unknown as { style: { props: Map<string, string> } }).style.props.get('height');
    const harvest = t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') });
    // The node as it stands: its text, whether it is hidden, its kept height and whom it describes.
    const looks = (): unknown[] => [node.textContent, node.hidden, height() ?? '', toggle.getAttribute('aria-describedby')];
    lines.update(viewAt(1200, false, false));
    await run();
    answers[0]?.(cost({ harvest: 'this' }));
    await answered();
    expect(node.textContent).toBe(harvest);
    const standing = looks();
    expect(standing).toEqual([harvest, false, '', id]);
    // The clock stands on another state: asked again, the line shown stands meanwhile.
    lines.update(viewAt(1201, false, false));
    await run();
    expect(host.evening).toBe(2);
    expect(looks()).toEqual(standing);
    // A finger goes down on the map; the answer of that state comes, and is held back.
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerdown'), { pointerId: 4 }));
    answers[1]?.(cost({ sowing: 'next' }));
    await answered();
    expect(looks()).toEqual(standing);
    // During the same press the stopped clock moves to another state (a step, an order taken): asked again, and the answer held back is
    // not of the moment any more. Nothing on the line moves, and nothing is sent, until the lift.
    lines.update(viewAt(1202, false, false));
    await run();
    expect(looks()).toEqual(standing);
    expect(host.evening).toBe(2);
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerup'), { pointerId: 4 }));
    expect(looks()).toEqual(standing);
    await run();
    expect(host.evening).toBe(3);
    answers[2]?.(cost({ harvest: 'next' }));
    await answered();
    expect(node.textContent).toBe(t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_next') }));
    // Gone back during a press: what was said of a later moment is taken out at once, its box kept so that nothing under the finger
    // moves; the box goes when the press lifts.
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerdown'), { pointerId: 5 }));
    lines.update(viewAt(1100, false, false));
    expect([node.textContent, node.hidden, height()]).toEqual(['', false, expect.stringMatching(/px$/)]);
    expect(toggle.getAttribute('aria-describedby')).toBeNull();
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerup'), { pointerId: 5 }));
    expect([node.hidden, height()]).toEqual([true, '']);
  });

  describe('a worker that never answers (step 22k: the controller then works the answers out on the main thread)', () => {
    /**
     * The real asker with a stand-in worker that answers its first `replies` asks and then never again, on one state (the engine's case
     * rest 12 errand @1230, where switching the rest days on would keep the family from the harvest), and the rest days' line.
     */
    function silentAfter(replies: number, running = false) {
      const found = restCases().find((c) => c.name === 'rest 12 errand @1230');
      if (!found) throw new Error('the engine\'s case is gone');
      const state = found.state;
      const timers: { ms: number; run: () => void; cancelled: boolean }[] = [];
      const after = (ms: number, run: () => void): (() => void) => {
        const timer = { ms, run, cancelled: false };
        timers.push(timer);
        return () => {
          timer.cancelled = true;
        };
      };
      const fire = (): void => {
        for (const timer of timers.splice(0)) if (!timer.cancelled) timer.run();
      };
      const handle = stayHandler();
      let reply: ((r: StayReply) => void) | null = null;
      let posted = 0;
      const port: StayWorkerPort = {
        post(ask: StayAsk) {
          posted++;
          const copy = structuredClone(ask);
          if (posted > replies) return;
          setTimeout(() => reply?.(structuredClone(handle(copy))), 0);
        },
        listen(onReply) {
          reply = onReply;
          setTimeout(() => onReply({ kind: 'ready' }), 0);
        },
        stop() {
          reply = null;
        },
      };
      const tasks: (() => void)[] = [];
      const asker = createStayAsker({ worker: port, after, later: (run) => tasks.push(run) });
      const host: StayHost = {
        clock: () => ({ running, speed: 1 }),
        eveningCost: (rotation) => asker.ask(state, { kind: 'evening', rotation }),
        comfortCost: () => asker.ask(state, { kind: 'comfort' }),
        restCost: () => asker.ask(state, { kind: 'rest' }),
      };
      const waiting: (() => void)[] = [];
      const lines = stayLines(host, (job) => waiting.push(job), after);
      const group = fakeDocument.createElement('div');
      fakeDocument.body.append(group);
      const node = lines.line('rest', []);
      group.append(node);
      const run = async (): Promise<void> => {
        for (const job of waiting.splice(0)) job();
        await answered();
        await answered();
      };
      const line = stayLine(rtEngine.restCost(state));
      if (!line) throw new Error('the engine\'s case answers null');
      const height = (): string | undefined => (node as unknown as { style: { props: Map<string, string> } }).style.props.get('height');
      return { asker, lines, node, run, fire, timers, tasks, said: say(line), height };
    }

    it('the limit is REASK_MS, the time an answer is held while time runs', () => {
      expect(STAY_ANSWER_LIMIT_MS).toBe(REASK_MS);
    });

    it('first ask: no line until the limit, then the main thread\'s answer', async () => {
      const { asker, lines, node, run, fire, timers, tasks, said } = silentAfter(0);
      lines.update(restViewAt(1200, false, true));
      await run();
      expect(node.hidden).toBe(true);
      expect(tasks).toHaveLength(0);
      expect(timers.map((timer) => timer.ms)).toEqual([REASK_MS, STAY_ANSWER_LIMIT_MS]);
      fire();
      expect(asker.mode()).toBe('main');
      expect(node.hidden).toBe(true);
      expect(tasks).toHaveLength(1);
      tasks.shift()?.();
      await answered();
      expect(node.hidden).toBe(false);
      expect(node.textContent).toBe(said);
      asker.dispose();
    });

    it('asked again: the line before it stands until the limit, is then taken out of its box, and the main thread\'s answer follows', async () => {
      const { asker, lines, node, run, fire, tasks, said, height } = silentAfter(1);
      lines.update(restViewAt(1200, false, true));
      await run();
      expect(asker.mode()).toBe('worker');
      expect(node.textContent).toBe(said);
      // The clock stands on another state: asked again, and the worker says nothing more.
      lines.update(restViewAt(1201, false, true));
      await run();
      expect(node.textContent).toBe(said);
      expect(tasks).toHaveLength(0);
      fire();
      expect(node.hidden).toBe(false);
      expect(node.textContent).toBe('');
      expect(height()).toMatch(/px$/);
      expect(asker.mode()).toBe('main');
      tasks.shift()?.();
      await answered();
      expect(node.textContent).toBe(said);
      expect(height()).toBe('');
      asker.dispose();
    });

    it('while time runs, the question asked again at the limit (the update before the timer) keeps the line out until the answer is there', async () => {
      const { asker, lines, node, run, fire, tasks, said } = silentAfter(1, true);
      lines.update(restViewAt(1200, false, true));
      await run();
      expect(node.textContent).toBe(said);
      // Six seconds on: asked again, and the worker says nothing more.
      clockNow = REASK_MS;
      lines.update(restViewAt(1260, false, true));
      await run();
      expect(node.textContent).toBe(said);
      // Six seconds more: the update comes before the limit's timer, asks again, and the line it cannot vouch for is taken out.
      clockNow = 2 * REASK_MS;
      lines.update(restViewAt(1320, false, true));
      expect(node.hidden).toBe(false);
      expect(node.textContent).toBe('');
      await run();
      fire();
      expect(node.textContent).toBe('');
      // On the main thread: the question overtaken is answered dropped without being worked out, then the newest is worked out.
      expect(tasks).toHaveLength(1);
      tasks.shift()?.();
      await answered();
      expect(node.textContent).toBe('');
      expect(tasks).toHaveLength(1);
      tasks.shift()?.();
      await answered();
      expect(node.textContent).toBe(said);
      asker.dispose();
    });
  });

  it('is asked again at once when a region changes while time runs (a region safe or unsafe again never stops the clock)', async () => {
    const { host, lines, run } = setup();
    lines.update(viewAt(1200, false, false, [], ['safe', 'threatened']));
    await run();
    lines.update(viewAt(1201, false, false, [], ['safe', 'threatened']));
    await run();
    expect(host.evening).toBe(1);
    lines.update(viewAt(1202, false, false, [], ['safe', 'unsafe']));
    await run();
    expect(host.evening).toBe(2);
  });

  it('takes the line out of its box when a question that is due has waited six seconds behind a press, unless the press is on its own button', async () => {
    let answer: RtStayCost | null = cost({ harvest: 'this' });
    const { host, lines, toggle, node, run } = setup(() => answer);
    const id = (node as unknown as { id: string }).id;
    const height = (): string | undefined => (node as unknown as { style: { props: Map<string, string> } }).style.props.get('height');
    const down = (pointerId: number): void => fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerdown'), { pointerId }));
    const up = (pointerId: number): void => fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerup'), { pointerId }));
    const said = t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') });
    lines.update(viewAt(1200, false, false));
    await run();
    expect(node.textContent).toBe(said);
    // A press on the map (a drag) while time runs; the next question is due and waits behind it.
    answer = cost({ sowing: 'next' });
    down(1);
    clockNow = REASK_MS;
    lines.update(viewAt(1260, false, false));
    await run();
    expect(host.evening).toBe(1);
    expect(node.textContent).toBe(said);
    // Six seconds later it still waits: the line is taken out, its box kept, describing nothing.
    clockNow = 2 * REASK_MS - 1;
    lines.update(viewAt(1320, false, false));
    expect(node.textContent).toBe(said);
    clockNow = 2 * REASK_MS;
    lines.update(viewAt(1321, false, false));
    expect(node.hidden).toBe(false);
    expect(node.textContent).toBe('');
    expect(height()).toMatch(/px$/);
    expect(toggle.getAttribute('aria-describedby')).toBeNull();
    // The press lifts: asked, and the new line stands.
    up(1);
    await run();
    expect(host.evening).toBe(2);
    expect(node.textContent).toBe(t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.sowing_next') }));
    expect(height()).toBe('');
    expect(toggle.getAttribute('aria-describedby')).toBe(id);
    // The press on the line's own button: the button's rule holds, and the line it shows stays.
    answer = cost({ harvest: 'next' });
    toggle.dispatchEvent(new FakeEvent('pointerenter'));
    down(2);
    clockNow = 3 * REASK_MS;
    lines.update(viewAt(1400, false, false));
    clockNow = 4 * REASK_MS;
    lines.update(viewAt(1401, false, false));
    expect(node.textContent).toBe(t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.sowing_next') }));
    up(2);
  });

  it('forgets a press whose lift is never heard: on the window losing the focus, on the page hidden or shown, on a cancel; a second press of one pointer counts once', async () => {
    const { host, lines, run } = setup();
    const event = (type: string, pointerId: number): void => fakeDocument.dispatchEvent(Object.assign(new FakeEvent(type), { pointerId }));
    lines.update(viewAt(1200, false, false));
    await run();
    expect(host.evening).toBe(1);
    const due = (k: number): void => {
      clockNow = k * REASK_MS;
      lines.update(viewAt(1200 + k, false, false));
    };
    // The mouse released outside the window: the window's blur forgets it.
    event('pointerdown', 1);
    due(1);
    await run();
    expect(host.evening).toBe(1);
    ((globalThis as unknown as { window: unknown }).window as unknown as { dispatchEvent(e: FakeEvent): void }).dispatchEvent(new FakeEvent('blur'));
    await run();
    expect(host.evening).toBe(2);
    // The page hidden and shown again.
    event('pointerdown', 1);
    due(2);
    await run();
    expect(host.evening).toBe(2);
    fakeDocument.dispatchEvent(new FakeEvent('visibilitychange'));
    await run();
    expect(host.evening).toBe(3);
    // A cancel; and the same pointer pressed twice is lifted once.
    event('pointerdown', 4);
    event('pointerdown', 4);
    due(3);
    await run();
    expect(host.evening).toBe(3);
    event('pointerup', 4);
    await run();
    expect(host.evening).toBe(4);
    event('pointerdown', 5);
    due(4);
    await run();
    event('pointercancel', 5);
    await run();
    expect(host.evening).toBe(5);
  });

  it('when the screen is thrown away, takes its listeners away, and a question that waited is never asked nor written', async () => {
    const count = (map: Map<string, unknown[]>): number => [...map.values()].reduce((n, list) => n + list.length, 0);
    const windowListeners = ((globalThis as unknown as { window: unknown }).window as unknown as { listeners: Map<string, unknown[]> }).listeners;
    const before = [count(fakeDocument.listeners), count(windowListeners)];
    const host = countingHost(() => cost({ harvest: 'this' }));
    const waiting: (() => void)[] = [];
    let cancelled = 0;
    const lines = stayLines(host, (job) => {
      waiting.push(job);
      return () => cancelled++;
    }) as ReturnType<StayModule['stayLines']> & { dispose(): void };
    expect(count(fakeDocument.listeners)).toBeGreaterThan(before[0] ?? 0);
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    const node = lines.line('evening', []);
    group.append(node);
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerdown'), { pointerId: 1 }));
    lines.update(viewAt(1200, false, false));
    lines.dispose();
    expect(cancelled).toBe(1);
    expect([count(fakeDocument.listeners), count(windowListeners)]).toEqual(before);
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerup'), { pointerId: 1 }));
    for (const job of waiting.splice(0)) job();
    lines.update(viewAt(1201, false, false));
    for (const job of waiting.splice(0)) job();
    expect(host.evening).toBe(0);
    expect(node.hidden).toBe(true);
    expect(node.textContent).toBe('');
  });

  it('shows nothing, and describes nothing, where the answer is null', async () => {
    const { host, lines, toggle, node, run } = setup(() => null);
    lines.update(viewAt(1200, false, false));
    await run();
    expect(host.evening).toBe(1);
    expect(node.hidden).toBe(true);
    expect(node.textContent).toBe('');
    expect(toggle.getAttribute('aria-describedby')).toBeNull();
  });
});

// ---------------------------------------------------------------- The rest days' line (decision 234, step 22i), on a stand-in host

/** A view with the rest switch, whether rest counts as neglected, the evening arranged or not and comfort as a test sets them. */
const restViewAt = (tick: number, rest: boolean, neglected: boolean, opts: { arranged?: boolean; comfort?: boolean; roles?: readonly (string | null)[] } = {}): RtView =>
  ({
    tick,
    routine: { arranged: opts.arranged ?? true, rest, restNeglected: neglected },
    comfortPossible: opts.comfort ?? false,
    members: (opts.roles ?? []).map((role) => ({ role, zone: null })),
    regions: [],
    alerts: [],
  }) as unknown as RtView;

describe('the rest days\' line: above the rest switch, while switching it on would call the family home (decision 234)', () => {
  let clockNow = 0;
  const realNow = schedule.now;
  beforeEach(() => {
    installFakeDom();
    clockNow = 0;
    schedule.now = () => clockNow;
  });
  afterEach(() => {
    schedule.now = realNow;
    removeFakeDom();
  });

  /** The rest group as the overview builds it: the line, then the switch. */
  function setup(answer: () => RtStayCost | null = () => cost({ sowing: 'this' })) {
    const host = countingHost(answer);
    const waiting: (() => void)[] = [];
    const lines = stayLines(host, (run) => waiting.push(run));
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    const toggle = fakeDocument.createElement('button');
    const node = lines.line('rest', [toggle]);
    group.append(node, toggle);
    const run = async (): Promise<void> => {
      for (const job of waiting.splice(0)) job();
      await answered();
    };
    return { host, lines, group, toggle, node, run, waiting, id: (node as unknown as { id: string }).id };
  }
  const sowing = (): string => t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.sowing_this') });

  it('stands while the switch is off and the engine answers, whether or not rest counts as neglected (a coming home under way); it is read with the switch', async () => {
    // Fails on 3276759a: the lines know no rest days (`line('rest', …)` has no place to go, and nothing asks `restCost`). Fails on
    // e785bbf4: there the line was asked only while rest counted as neglected.
    let answer: RtStayCost | null = cost({ sowing: 'this' });
    const { host, lines, toggle, node, run, id } = setup(() => answer);
    // The switch on: nothing is asked, nothing stands.
    lines.update(restViewAt(300, true, false));
    await run();
    expect(host.rest).toBe(0);
    expect(node.hidden).toBe(true);
    // The switch off, rest not neglected (a coming home under way that its rest would make longer): asked off the frame that shows it,
    // then the line, described for the switch.
    lines.update(restViewAt(301, false, false));
    expect(host.rest).toBe(0);
    expect(node.hidden).toBe(true);
    await run();
    expect(host.rest).toBe(1);
    expect([host.evening, host.comfort]).toEqual([0, 0]);
    expect(node.hidden).toBe(false);
    expect(node.textContent).toBe(sowing());
    expect(toggle.getAttribute('aria-describedby')).toBe(id);
    // Rest neglected: the same line, asked again for the other state of the routine.
    lines.update(restViewAt(302, false, true));
    await run();
    expect(host.rest).toBe(2);
    expect(node.textContent).toBe(sowing());
    // The engine answers null (switching on would change nothing, or the stay costs nothing): no line, no description.
    answer = null;
    lines.update(restViewAt(900, false, true));
    await run();
    expect(host.rest).toBe(3);
    expect(node.hidden).toBe(true);
    expect(toggle.getAttribute('aria-describedby')).toBeNull();
  });

  it('goes at once when the switch is switched on, in that very update, before any question could run, and nothing is asked for it', async () => {
    // Fails on 3276759a: there is no rest line to take away.
    const { host, lines, toggle, node, run, waiting } = setup();
    lines.update(restViewAt(300, false, true));
    await run();
    expect(node.textContent).toBe(sowing());
    // Switched on while the clock stands (another state): the line and its description go in the update itself.
    lines.update(restViewAt(300, true, false));
    expect(node.hidden).toBe(true);
    expect(node.textContent).toBe('');
    expect(toggle.getAttribute('aria-describedby')).toBeNull();
    expect(waiting).toHaveLength(0);
    await run();
    expect(host.rest).toBe(1);
    // Off again and still neglected: it comes into view again and is asked again.
    lines.update(restViewAt(301, false, true));
    await run();
    expect(host.rest).toBe(2);
    expect(node.hidden).toBe(false);
  });

  it('is asked again at a new season, on a change of speed, on a change of the family\'s work, every six seconds of real time, and for every other state the stopped clock stands on; never between', async () => {
    // Fails on 3276759a: nothing asks `restCost`.
    const { host, lines, run } = setup();
    const at = async (tick: number, roles: readonly (string | null)[] = ['farmer']): Promise<void> => {
      lines.update(restViewAt(tick, false, true, { roles }));
      await run();
    };
    await at(300);
    expect(host.rest).toBe(1);
    // Ticks of the season, less than six real seconds apart: nothing.
    clockNow = REASK_MS - 1;
    await at(360);
    await at(361);
    expect(host.rest).toBe(1);
    // Six seconds: the line is no older than that.
    clockNow = REASK_MS;
    await at(362);
    expect(host.rest).toBe(2);
    // A change of speed.
    host.time = { running: true, speed: 4 };
    await at(363);
    expect(host.rest).toBe(3);
    // A change of the family's work.
    await at(364, [null]);
    expect(host.rest).toBe(4);
    await at(365, [null]);
    expect(host.rest).toBe(4);
    // A new season.
    await at(600, [null]);
    expect(host.rest).toBe(5);
    // The clock stopped: asked for another state it stands on, never for a refresh of the same.
    host.time = { running: false, speed: 4 };
    const view = restViewAt(600, false, true, { roles: [null] });
    lines.update(view);
    await run();
    expect(host.rest).toBe(6);
    clockNow = 10 * REASK_MS;
    lines.update(view);
    await run();
    expect(host.rest).toBe(6);
  });

  it('is sent with the evening\'s and comfort\'s question, in the order evening, comfort, rest, in one task after a painted frame', async () => {
    // Fails on 3276759a: the rest days are not among the questions. Before step 22k each had a task of its own.
    const host = countingHost(() => cost({ sowing: 'this' }));
    const waiting: (() => void)[] = [];
    const order: string[] = [];
    const lines = stayLines(
      {
        clock: () => host.clock(),
        eveningCost: (rotation) => (order.push('evening'), host.eveningCost(rotation)),
        comfortCost: () => (order.push('comfort'), host.comfortCost()),
        restCost: () => (order.push('rest'), host.restCost()),
      },
      (job) => waiting.push(job),
    );
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    group.append(lines.line('evening', []), lines.line('comfort', []), lines.line('rest', []));
    lines.update(restViewAt(300, false, true, { arranged: false, comfort: true }));
    expect(order).toEqual([]);
    expect(waiting).toHaveLength(1);
    waiting.shift()?.();
    expect(waiting).toHaveLength(0);
    expect(order).toEqual(['evening', 'comfort', 'rest']);
    await answered();
  });

  it('changes nothing while a pointer is on the switch: a line that would come waits until it leaves', async () => {
    // Fails on 3276759a: there is no rest line.
    const { lines, toggle, node, run } = setup();
    lines.update(restViewAt(300, false, true));
    toggle.dispatchEvent(new FakeEvent('pointerenter'));
    await run();
    expect(node.hidden).toBe(true);
    toggle.dispatchEvent(new FakeEvent('pointerleave'));
    expect(node.hidden).toBe(false);
    expect(node.textContent).toBe(sowing());
  });

  it('when the screen is thrown away, a rest question that waited is never asked nor written', async () => {
    // Fails on 3276759a: there is no rest line.
    const host = countingHost(() => cost({ sowing: 'this' }));
    const waiting: (() => void)[] = [];
    let cancelled = 0;
    const lines = stayLines(host, (job) => {
      waiting.push(job);
      return () => cancelled++;
    }) as ReturnType<StayModule['stayLines']> & { dispose(): void };
    const group = fakeDocument.createElement('div');
    fakeDocument.body.append(group);
    const node = lines.line('rest', []);
    group.append(node);
    lines.update(restViewAt(300, false, true));
    expect(waiting).toHaveLength(1);
    lines.dispose();
    expect(cancelled).toBe(1);
    for (const job of waiting.splice(0)) job();
    lines.update(restViewAt(301, false, true));
    for (const job of waiting.splice(0)) job();
    expect(host.rest).toBe(0);
    expect(node.hidden).toBe(true);
    expect(node.textContent).toBe('');
  });
});

// ---------------------------------------------------------------- On the real controller and the screen


const FARMERS: readonly MemberId[] = ['noah', 'noah_wife', 'shem_wife', 'ham_wife'];

/**
 * Seed 12 with four farmers and no evening arranged, played to `tick` (the start of the harvest of year 1 is 1200: arranging the evening
 * there calls the family home from it; at 1800 the fallow season begins and it keeps them from nothing). With `comfort`, Lamech's death
 * is put into the season before, so that comfort can be taken now (the game reaches it only late; the lines need only the choice).
 */
function prepared(tick: number, comfort = false): RtCampaign {
  let c = rtEngine.newRtCampaign(12);
  for (const member of FARMERS) {
    const r = rtEngine.actCampaign(c, { type: 'set_role', member, role: 'farmer', zone: null });
    if (!r.ok) throw new Error(r.reason);
    c = r.campaign;
  }
  while (c.current.tick < tick) {
    const r = rtEngine.tickCampaign(c);
    if (!r.ok) throw new Error(`tick ${c.current.tick}`);
    c = r.campaign;
  }
  return comfort ? { ...c, current: { ...c.current, lamechDeathSeason: rt.seasonIndexOf(c.current.tick) - 1 } } : c;
}

/** The element after `node` in its parent (the fake document keeps no sibling links). */
/**
 * Decision 234: seed 12 with four farmers and the rest days switched off, rest made neglected by play as the engine's cases make it
 * (stay-rest-cases.ts): 60 ticks in, a coming home made due with no evening arranged, the evening arranged and so called at once and held
 * without its rest; then played to `tick` with the evening still arranged. At 300 (the first sowing) switching the rest days on would call
 * the family home from the sowing under way; the evening's line does not stand (it is arranged).
 */
function preparedRest(tick: number): RtCampaign {
  let c = prepared(0);
  const act = (action: Parameters<typeof rtEngine.actCampaign>[1]): void => {
    const r = rtEngine.actCampaign(c, action);
    if (!r.ok) throw new Error(r.reason);
    c = r.campaign;
  };
  const tickOnce = (): void => {
    const r = rtEngine.tickCampaign(c);
    if (!r.ok) throw new Error(`tick ${c.current.tick}`);
    c = r.campaign;
  };
  act({ type: 'set_rest', on: false });
  while (c.current.tick < 60) tickOnce();
  c = { ...c, current: { ...c.current, routine: { ...c.current.routine, worshipKept: false, dueSeason: rt.seasonIndexOf(c.current.tick) } } };
  act({ type: 'set_worship', rotation: [...EVENING_ASKED] });
  for (let i = 0; i < 2000 && c.current.routine.stay !== 'none'; i++) tickOnce();
  while (c.current.tick < tick) tickOnce();
  if (c.current.routine.rest || c.current.routine.restKept !== false || c.current.routine.stay !== 'none') throw new Error('rest did not come to be neglected');
  return c;
}

/**
 * Both switches off past a coming home (seed 12, four farmers): rest off from the start, a coming home made due at tick 60 with no evening
 * arranged, so that nobody is called and worship and rest count as neglected (routine.ts); then played to `tick`. Arranging the evening
 * would call the family home for the evening, and switching the rest days on would call them home for a rest alone.
 */
function preparedBothOff(tick: number): RtCampaign {
  let c = prepared(0);
  const r = rtEngine.actCampaign(c, { type: 'set_rest', on: false });
  if (!r.ok) throw new Error(r.reason);
  c = r.campaign;
  const step = (): void => {
    const next = rtEngine.tickCampaign(c);
    if (!next.ok) throw new Error(`tick ${c.current.tick}`);
    c = next.campaign;
  };
  while (c.current.tick < 60) step();
  c = { ...c, current: { ...c.current, routine: { ...c.current.routine, dueSeason: rt.seasonIndexOf(c.current.tick) } } };
  while (c.current.tick < tick) step();
  if (c.current.routine.worshipKept !== false || c.current.routine.restKept !== false || c.current.routine.stay !== 'none') throw new Error('both did not come to be neglected');
  return c;
}

function nextOf(node: FakeElement | null): FakeElement | undefined {
  const parent = node?.parentElement;
  if (!node || !parent) return undefined;
  return parent.children[parent.children.indexOf(node) + 1];
}

describe('the line in the four places, on the real controller', () => {
  let controller: RtController;
  let root: FakeElement;
  let dispose: () => void;
  let asked: { evening: number; comfort: number; rest: number };

  async function open(campaign: RtCampaign, lang: 'en' | 'de' = 'en'): Promise<void> {
    installFakeDom();
    setLanguage(lang);
    controller = await started(harness({ testCampaignOverStoredText: campaign }), 12);
    asked = { evening: 0, comfort: 0, rest: 0 };
    const evening = controller.eveningCost.bind(controller);
    const comfort = controller.comfortCost.bind(controller);
    const rest = controller.restCost.bind(controller);
    (controller as { eveningCost: RtController['eveningCost'] }).eveningCost = (rotation) => (asked.evening++, evening(rotation));
    (controller as { comfortCost: RtController['comfortCost'] }).comfortCost = () => (asked.comfort++, comfort());
    (controller as { restCost: RtController['restCost'] }).restCost = () => (asked.rest++, rest());
    const host = fakeDocument.createElement('div');
    fakeDocument.body.append(host);
    ({ root, dispose } = mountRtScreen(host, { controller, size: () => ({ width: 1440, height: 900 }) }));
    await settle();
    await closePanels();
  }
  async function closePanels(): Promise<void> {
    for (let i = 0; i < 10 && root.dataset['panel']; i++) {
      q('.rt-overlay [data-focus="panel-close"], .rt-overlay [data-focus="commission-next"]').click();
      await settle();
    }
  }
  /** Steps to `tick` through every pause, a few ticks at a time, letting the screen update between. */
  async function stepTo(tick: number): Promise<void> {
    for (let i = 0; i < 200 && (controller.view()?.tick ?? tick) < tick; i++) {
      await controller.step(Math.min(50, tick - (controller.view()?.tick ?? tick)));
      await settle();
    }
  }
  afterEach(() => {
    dispose();
    controller.dispose();
    removeFakeDom();
  });

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const q = (selector: string): FakeElement => {
    const node = root.querySelector(selector);
    if (!node) throw new Error(`nothing matches ${selector}`);
    return node;
  };
  const lineIn = (selector: string): FakeElement | null => root.querySelector(`${selector} .rt-stay-line`);
  const shown = (node: FakeElement | null): string | null => (node && !node.hidden ? node.textContent : null);
  async function openDrawer(): Promise<void> {
    q('[data-focus="drawer"]').click();
    await settle();
  }

  it('under the evening\'s switches: the harvest under way, read with each switch; paused, asked again for each moment the game stands on and not for a refresh', { timeout: 60_000 }, async () => {
    await open(prepared(1200));
    expect(controller.view()?.season).toBe('harvest');
    expect(asked.evening).toBe(0);
    await openDrawer();
    expect(asked.evening).toBe(1);
    const node = lineIn('.rt-worship');
    expect(shown(node)).toBe(t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') }));
    // Last in the group of the evening, after its other lines: nothing in the group moves when it comes.
    expect(q('.rt-worship').children.at(-1) === node).toBe(true);
    const toggles = q('.rt-worship').querySelectorAll('.rt-toggle');
    expect(toggles.length).toBe(WORSHIP_FORMATS.length - 1 + PREPARE_TOPICS.length);
    for (const toggle of toggles) expect(toggle.getAttribute('aria-describedby')).toBe((node as unknown as { id: string }).id);
    // Refreshes of the screen with the game where it stands (a change of speed while paused): no question more.
    for (const speed of [2, 4, 1] as const) await controller.dispatch({ type: 'set_speed', speed });
    await settle();
    expect(asked.evening).toBe(1);
    // Stepped on while paused: each moment it stands on is asked; the last of the harvest still keeps the family from nothing more.
    await controller.step(599);
    await settle();
    expect(controller.view()?.tick).toBe(1799);
    expect(asked.evening).toBe(2);
    // The fallow season begins: asked once more, and it keeps the family from nothing: no line.
    await controller.step(1);
    await settle();
    expect(asked.evening).toBe(3);
    expect(shown(lineIn('.rt-worship'))).toBeNull();
    // The evening arranged: no question, no line.
    await controller.dispatch({ type: 'set_worship', rotation: [...EVENING_ASKED] });
    await settle();
    expect(asked.evening).toBe(3);
    expect(shown(lineIn('.rt-worship'))).toBeNull();
  });

  it('follows the rest switch while the game is paused: rest on keeps the family from the harvest about to begin, rest off from nothing (seed 12, tick 1150)', { timeout: 60_000 }, async () => {
    await open(prepared(1150));
    expect(controller.view()?.routine.rest).toBe(true);
    expect(controller.clock().running).toBe(false);
    await openDrawer();
    const harvestNext = t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_next') });
    expect(shown(lineIn('.rt-worship'))).toBe(harvestNext);
    q('[data-focus="rest"]').click();
    await settle();
    expect(controller.view()?.routine.rest).toBe(false);
    expect(controller.view()?.tick).toBe(1150);
    expect(shown(lineIn('.rt-worship'))).toBeNull();
    for (const toggle of q('.rt-worship').querySelectorAll('.rt-toggle')) expect(toggle.getAttribute('aria-describedby')).toBeNull();
    // And back on: the line again.
    q('[data-focus="rest"]').click();
    await settle();
    expect(shown(lineIn('.rt-worship'))).toBe(harvestNext);
  });

  /** The line of the engine's own answer now, as the screen would put it (the controller keeps its answer for the state: no work twice). */
  const truth = async (): Promise<string | null> => {
    const line = stayLine(known(await controller.eveningCost(EVENING_ASKED)));
    return line ? say(line) : null;
  };
  type Item = 'harvest_this' | 'harvest_next' | 'sowing_this' | 'sowing_next' | 'tending_this' | 'tending_next';
  const one = (item: Item): string => t('ui.rt.stay_fields.one', { first: t(`ui.rt.stay_fields.${item}`) });
  const two = (a: Item, b: Item): string => t('ui.rt.stay_fields.two', { first: t(`ui.rt.stay_fields.${a}`), second: t(`ui.rt.stay_fields.${b}`) });

  it('a paused game shows the answer of the moment it stands on, over the season the review measured (seed 12, four farmers)', { timeout: 120_000 }, async () => {
    await open(prepared(600));
    await openDrawer();
    const measured: [number, string | null][] = [
      [600, one('tending_this')],
      [1100, two('harvest_next', 'tending_this')],
      [1150, one('harvest_next')],
      [1500, one('harvest_this')],
      [1700, null],
    ];
    for (const [tick, said] of measured) {
      await stepTo(tick);
      await settle();
      expect(controller.view()?.tick).toBe(tick);
      expect(shown(lineIn('.rt-worship')), `tick ${String(tick)}`).toBe(said);
      expect(await truth(), `tick ${String(tick)}`).toBe(said);
    }
  });

  for (const speed of [1, 4] as const) {
    it(`while time runs at ${String(speed)}x, no line outlives its truth by more than six seconds of real time (seed 12, ticks 600 to 1800)`, { timeout: 180_000 }, async () => {
      await open(prepared(600));
      const realNow = schedule.now;
      let now = 0;
      schedule.now = () => now;
      try {
        const real = controller.clock.bind(controller);
        (controller as { clock: RtController['clock'] }).clock = () => ({ ...real(), running: true, speed });
        // Each question is of the tick the game stands on when it is asked.
        const askedAt: { tick: number; said: string | null }[] = [];
        const evening = controller.eveningCost.bind(controller);
        (controller as { eveningCost: RtController['eveningCost'] }).eveningCost = (rotation) => {
          const asked: { tick: number; said: string | null } = { tick: controller.view()?.tick ?? -1, said: null };
          askedAt.push(asked);
          const answer = evening(rotation);
          void answer.then((given) => {
            const line = stayLine(known(given));
            asked.said = line ? say(line) : null;
          });
          return answer;
        };
        await openDrawer();
        // A real second at a time: TICKS_PER_SECOND ticks at 1x, four times as many at 4x.
        const perSecond = rt.TICKS_PER_SECOND * speed;
        let seconds = 0;
        while ((controller.view()?.tick ?? 1800) + perSecond <= 1800) {
          await controller.step(perSecond);
          now += 1000;
          seconds++;
          await settle();
          const tick = controller.view()?.tick ?? 0;
          const last = askedAt.at(-1);
          // The answer that stands is of a moment at most six real seconds ago, and says what the engine said at that moment.
          expect(tick - (last?.tick ?? -1), `tick ${String(tick)}`).toBeLessThanOrEqual((REASK_MS / 1000) * perSecond);
          expect(shown(lineIn('.rt-worship')), `tick ${String(tick)}`).toBe(last?.said ?? null);
        }
        // Not asked on every tick: about once every six seconds, and at the season's change.
        expect(askedAt.length).toBeLessThanOrEqual(Math.ceil(seconds / (REASK_MS / 1000)) + 3);
        // Stopped at the end: the answer of the moment it stands on.
        (controller as { clock: RtController['clock'] }).clock = () => ({ ...real(), running: false, speed });
        await controller.dispatch({ type: 'set_speed', speed });
        await settle();
        expect(shown(lineIn('.rt-worship'))).toBe(await truth());
      } finally {
        schedule.now = realNow;
      }
    });
  }

  it('a play screen thrown away with a question waiting never asks it, writes nothing and leaves no listener of the lines', { timeout: 60_000 }, async () => {
    await open(prepared(1200));
    const pointerListeners = (): number => ['pointerdown', 'pointerup', 'pointercancel', 'visibilitychange'].reduce((n, type) => n + (fakeDocument.listeners.get(type)?.length ?? 0), 0);
    const blurListeners = (): number => ((globalThis as unknown as { window: unknown }).window as unknown as { listeners: Map<string, unknown[]> }).listeners.get('blur')?.length ?? 0;
    expect(pointerListeners()).toBeGreaterThan(0);
    // A pointer down on the page, then the overview: its question waits behind the press.
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerdown'), { pointerId: 1 }));
    await openDrawer();
    expect(asked.evening).toBe(0);
    const node = lineIn('.rt-worship');
    dispose();
    dispose = () => undefined;
    expect(pointerListeners()).toBe(0);
    expect(blurListeners()).toBe(0);
    fakeDocument.dispatchEvent(Object.assign(new FakeEvent('pointerup'), { pointerId: 1 }));
    await settle();
    expect(asked.evening).toBe(0);
    expect(node?.hidden).toBe(true);
    expect(node?.textContent).toBe('');
  });

  it('in German, under the switches', { timeout: 60_000 }, async () => {
    await open(prepared(1200), 'de');
    await openDrawer();
    expect(shown(lineIn('.rt-worship'))).toBe('Solange alle zu Hause sind, ist niemand für die laufende Ernte auf den Feldern.');
  });

  it('none where arranging the evening keeps the family from nothing (the fallow season)', { timeout: 60_000 }, async () => {
    await open(prepared(1800));
    await openDrawer();
    expect(asked.evening).toBe(1);
    expect(shown(lineIn('.rt-worship'))).toBeNull();
    for (const toggle of q('.rt-worship').querySelectorAll('.rt-toggle')) expect(toggle.getAttribute('aria-describedby')).toBeNull();
  });

  it('every switch of the evening would cost the same: the one rotation the line is asked with answers for each', { timeout: 60_000 }, async () => {
    await open(prepared(1200));
    const options: RtWorship[] = WORSHIP_FORMATS.flatMap<RtWorship>((format) => (format === 'prepare' ? PREPARE_TOPICS.map((topic) => ({ format, topic })) : [{ format, topic: null }]));
    const first = JSON.stringify(await controller.eveningCost(EVENING_ASKED));
    expect(first).not.toBe('null');
    for (const option of options) expect(JSON.stringify(await controller.eveningCost([option])), JSON.stringify(option)).toBe(first);
  });

  it('directly above comforting, in the overview and in a member\'s panel, and in the panel of Lamech\'s death, before the choice', { timeout: 60_000 }, async () => {
    await open(prepared(1200, true));
    expect(controller.view()?.comfortPossible).toBe(true);
    // Two seasons at home from the start of the harvest: the harvest under way and the sowing after the fallow season.
    const expected = t('ui.rt.stay_fields.two', { first: t('ui.rt.stay_fields.harvest_this'), second: t('ui.rt.stay_fields.sowing_next') });
    // The overview.
    await openDrawer();
    expect(asked.comfort).toBe(1);
    const inDrawer = lineIn('.rt-together');
    expect(shown(inDrawer)).toBe(expected);
    // Directly above the button, read before the choice.
    expect(nextOf(inDrawer) === q('.rt-together [data-focus="drawer-comfort"]')).toBe(true);
    expect(q('.rt-together [data-focus="drawer-comfort"]').getAttribute('aria-describedby')).toBe((inDrawer as unknown as { id: string }).id);
    // A member's panel, opened from the overview: comfort stays in view, so the answer held is shown and nothing is asked.
    q('.rt-member[data-member="shem"]').click();
    await settle();
    const inPanel = lineIn('.rt-side .rt-together');
    expect(shown(inPanel)).toBe(expected);
    expect(q('[data-focus="member-comfort"]').getAttribute('aria-describedby')).toBe((inPanel as unknown as { id: string }).id);
    expect(nextOf(inPanel) === q('[data-focus="member-comfort"]')).toBe(true);
    expect(asked.comfort).toBe(1);
    // The panel closed and opened again: comfort came into view again, and is asked again.
    q('.rt-side .rt-close').click();
    await settle();
    q('.rt-member[data-member="shem"]').click();
    await settle();
    expect(asked.comfort).toBe(2);
    // The panel of Lamech's death (the pause put over the real clock, as the event would bring it).
    const tick = controller.view()?.tick ?? 0;
    const real = controller.clock.bind(controller);
    (controller as { clock: RtController['clock'] }).clock = () => ({ ...real(), running: false, pausedBy: [...real().pausedBy, { cause: 'event', tick, event: { id: 'lamech_death', params: {} } }] });
    await controller.dispatch({ type: 'set_speed', speed: 2 });
    await settle();
    expect(root.dataset['panel']).toBe('event');
    const foot = q('.rt-overlay .sheet-foot');
    const inEvent = foot.querySelector('.rt-stay-line');
    expect(shown(inEvent)).toBe(expected);
    expect(q('.rt-overlay [data-focus="offer:comfort"]').getAttribute('aria-describedby')).toBe((inEvent as unknown as { id: string }).id);
    // The line first, then the buttons: it is read before the choice.
    expect(foot.children[0] === inEvent).toBe(true);
    expect(foot.children.slice(1).map((node) => node.dataset['focus'])).toEqual(['offer:comfort', 'panel-close']);
    // While the game stands on the panel, refreshes ask nothing again and the line stays as it is.
    for (let i = 0; i < 5; i++) {
      await controller.dispatch({ type: 'set_speed', speed: i % 2 === 0 ? 1 : 4 });
      await settle();
    }
    expect(asked.comfort).toBe(2);
    expect(controller.view()?.tick).toBe(tick);
    expect(q('.rt-overlay .sheet-foot .rt-stay-line') === inEvent).toBe(true);
    expect(shown(inEvent)).toBe(expected);
  });

  it('directly above the rest switch while it is off and rest is neglected, read with it, and gone at once when it is switched on (decision 234; seed 12, the sowing, tick 300)', { timeout: 60_000 }, async () => {
    // Fails on 3276759a: the controller has no restCost, and the overview no line above the rest switch.
    await open(preparedRest(300));
    expect(controller.view()?.routine.rest).toBe(false);
    expect(controller.view()?.routine.restNeglected).toBe(true);
    expect(asked.rest).toBe(0);
    await openDrawer();
    expect(asked.rest).toBe(1);
    // The evening is arranged: its line is not asked.
    expect(asked.evening).toBe(0);
    const node = lineIn('.rt-rest');
    const sowing = t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.sowing_this') });
    expect(shown(node)).toBe(sowing);
    expect(say(stayLine(known(await controller.restCost())) ?? { key: 'ui.rt.panel.close' })).toBe(sowing);
    // Directly above the switch, after the heading of the rest days, and read with the switch.
    const toggle = q('.rt-rest [data-focus="rest"]');
    expect(nextOf(node) === toggle).toBe(true);
    expect(q('.rt-rest').children[0]?.className).toBe('rt-sub-h');
    expect(toggle.getAttribute('aria-describedby')).toBe((node as unknown as { id: string }).id);
    // Switched on: the line is gone with the switch's new state, and nothing is asked for it.
    const before = asked.rest;
    toggle.click();
    await settle();
    expect(controller.view()?.routine.rest).toBe(true);
    expect(asked.rest).toBe(before);
    expect(shown(lineIn('.rt-rest'))).toBeNull();
    expect(q('.rt-rest [data-focus="rest"]').getAttribute('aria-describedby')).toBeNull();
    expect(await controller.restCost()).toBeNull();
  });

  it('in German, above the rest switch', { timeout: 60_000 }, async () => {
    // Fails on 3276759a: no line above the rest switch.
    await open(preparedRest(300), 'de');
    await openDrawer();
    expect(shown(lineIn('.rt-rest'))).toBe('Solange alle zu Hause sind, ist niemand für die laufende Aussaat auf den Feldern.');
  });

  it('above the switch while a coming home is under way that its rest would make longer (the engine\'s case rest 12 coming home @1206): the harvest under way; the evening is arranged, so its own line does not stand', { timeout: 60_000 }, async () => {
    // Fails on e785bbf4: there the engine answered null for a coming home under way (139c4b37 made it tell what the rest adds).
    const found = restCases().find((c) => c.name === 'rest 12 coming home @1206');
    if (!found) throw new Error('the engine\'s case is gone');
    expect(found.state.routine.stay).toBe('called');
    await open({ ...rtEngine.newRtCampaign(12), current: found.state });
    expect(controller.view()?.routine.arranged).toBe(true);
    await openDrawer();
    expect(asked.rest).toBe(1);
    expect(asked.evening).toBe(0);
    const harvest = t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') });
    expect(shown(lineIn('.rt-rest'))).toBe(harvest);
    expect(nextOf(lineIn('.rt-rest')) === q('.rt-rest [data-focus="rest"]')).toBe(true);
    expect(shown(lineIn('.rt-worship'))).toBeNull();
  });

  for (const lang of ['en', 'de'] as const) {
    it(`both lines at once where both switches are off after a missed coming home (seed 12, tick 1200, ${lang}): each above its own choice, each the engine's answer for its own stay`, { timeout: 60_000 }, async () => {
      // Fails on 3276759a: no line above the rest switch.
      await open(preparedBothOff(1200), lang);
      await openDrawer();
      expect([asked.evening, asked.rest]).toEqual([1, 1]);
      const harvest = t('ui.rt.stay_fields.one', { first: t('ui.rt.stay_fields.harvest_this') });
      expect(shown(lineIn('.rt-worship'))).toBe(harvest);
      expect(shown(lineIn('.rt-rest'))).toBe(harvest);
      expect(say(stayLine(known(await controller.eveningCost(EVENING_ASKED))) ?? { key: 'ui.rt.panel.close' })).toBe(harvest);
      expect(say(stayLine(known(await controller.restCost())) ?? { key: 'ui.rt.panel.close' })).toBe(harvest);
    });
  }

  it('none above the rest switch in a new game: the rest days are on, and nothing is asked', { timeout: 60_000 }, async () => {
    // Fails on 3276759a only by its count of questions (the controller has no restCost to count).
    await open(rtEngine.newRtCampaign(12));
    await openDrawer();
    expect(controller.view()?.routine.rest).toBe(true);
    expect(asked.rest).toBe(0);
    expect(shown(lineIn('.rt-rest'))).toBeNull();
    expect(q('.rt-rest [data-focus="rest"]').getAttribute('aria-describedby')).toBeNull();
  });
});

describe('the controller answers what the engine answers', () => {
  it('for the evening and for comfort, once for a state however often it is asked, and null without a campaign', { timeout: 60_000 }, async () => {
    const campaign = prepared(1200, true);
    const controller = await started(harness({ testCampaignOverStoredText: campaign }), 12);
    const evening = controller.eveningCost(EVENING_ASKED);
    expect(await evening).toEqual(rtEngine.eveningCost(campaign.current, EVENING_ASKED));
    expect(known(await evening)?.harvest?.when).toBe('this');
    // Asked again on the same state, the same answer is handed back without working it out again.
    expect(controller.eveningCost(EVENING_ASKED)).toBe(evening);
    const comfort = controller.comfortCost();
    expect(await comfort).toEqual(rtEngine.comfortCost(campaign.current));
    expect(controller.comfortCost()).toBe(comfort);
    // A tick later the state is another, and so is the answer's object.
    await controller.step(1);
    expect(controller.eveningCost(EVENING_ASKED)).not.toBe(evening);
    controller.dispose();
    const none = await createEmpty();
    expect(await none.eveningCost(EVENING_ASKED)).toBeNull();
    expect(await none.comfortCost()).toBeNull();
    none.dispose();
  });

  it('for switching the rest days on: the engine\'s answer on a state made rest-neglected in a harvest (the engine\'s case rest 12 errand @1230), once for a state, and null without a campaign', { timeout: 60_000 }, async () => {
    // Fails on 3276759a: the controller has no restCost.
    const found = restCases().find((c) => c.name === 'rest 12 errand @1230');
    if (!found) throw new Error('the engine\'s case is gone');
    expect(rt.seasonOfTick(found.state.tick)).toBe('harvest');
    const campaign: RtCampaign = { ...rtEngine.newRtCampaign(12), current: found.state };
    const controller = await started(harness({ testCampaignOverStoredText: campaign }), 12);
    expect(controller.view()?.tick).toBe(found.state.tick);
    const asked = controller.restCost();
    const rest = known(await asked);
    expect(rest).not.toBeNull();
    expect(rest).toEqual(rtEngine.restCost(found.state));
    expect(rest?.sowing?.when).toBe('next');
    expect(controller.restCost()).toBe(asked);
    // Switched on: null.
    expect(await controller.dispatch({ type: 'set_rest', on: true })).toMatchObject({ ok: true });
    expect(await controller.restCost()).toBeNull();
    controller.dispose();
    const none = await createEmpty();
    expect(await none.restCost()).toBeNull();
    none.dispose();
  });
});

async function createEmpty(): Promise<RtController> {
  const { createRtController } = await import('../../../src/app/rt/index.ts');
  return createRtController(harness().deps);
}
