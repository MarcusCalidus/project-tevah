import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ClockView, HeldFailure, RtControllerAction } from '../../../src/app/rt-interface.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import { FAILURES } from '../../../src/sim/index.ts';
import type { FailureId, RtEvent, RtRestorePoint, RtView } from '../../../src/sim/index.ts';
import { fakeDocument, installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The panels over the play screen of the game in real time (src/ui/rt/panels.ts), built on the stand-in document with a stand-in of the
 * screen's context: the failure's ways on (the first always stays where the game went back to, rules section 13), the question's Yes and
 * No, and what an event's panel offers beside Close (decision 173). Where choices stand, none is drawn as the one to take.
 */
interface Parts {
  readonly nodes: readonly FakeElement[];
  readonly focus: string;
  readonly escape: (() => void) | null;
}
interface PanelsModule {
  buildPanel(ctx: unknown, panel: unknown, done: () => void): Parts;
  pauseId(pause: ClockView['pausedBy'][number]): string;
  panelFor(clock: ClockView, failure: HeldFailure | null, question: unknown, reading: unknown, closed: ReadonlySet<string>, failureSeen?: string | null): { kind: string } | null;
  failureId(held: HeldFailure, clock: ClockView): string;
}
const MODULE = '../../../src/ui/rt/panels.ts';
let panels: PanelsModule;
beforeAll(async () => {
  installFakeDom();
  panels = (await import(/* @vite-ignore */ MODULE)) as PanelsModule;
});
beforeEach(() => {
  installFakeDom();
  setLanguage('en');
});
afterEach(() => {
  removeFakeDom();
  setLanguage('en');
});

interface Stub {
  readonly ctx: unknown;
  readonly acts: RtControllerAction[];
  done: number;
  after: number;
  /** Whether the stub's clock runs. */
  running: boolean;
}
function stub(view: Partial<RtView> = {}): Stub {
  const acts: RtControllerAction[] = [];
  const self: Stub = {
    acts,
    done: 0,
    after: 0,
    running: false,
    ctx: {
      host: {
        view: () => ({ talkPossible: false, comfortPossible: false, ...view }),
        seasonEvents: () => ({ running: [], ended: [] }),
        clock: () => ({ running: self.running, speed: 1, pausedBy: [], tick: 10 }),
      },
      ui: { side: null, commissionStep: 0, question: null },
      map: { canPick: false },
      act: (action: RtControllerAction) => {
        acts.push(action);
        return Promise.resolve(true);
      },
      refresh: () => undefined,
      open: (change: () => void) => change(),
      close: (change: () => void) => change(),
      layout: () => 'full',
    },
  };
  return self;
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const footButtons = (parts: Parts): FakeElement[] => parts.nodes.flatMap((node) => node.querySelectorAll('.sheet-foot button'));
const build = (s: Stub, panel: unknown): Parts => {
  const host = fakeDocument.createElement('div');
  const parts = panels.buildPanel(s.ctx, panel, () => s.done++);
  host.append(...parts.nodes);
  fakeDocument.body.append(host);
  return parts;
};

const PARAMS: Readonly<Record<FailureId, Record<string, string | number>>> = {
  member_in_danger: { member: 'shem', region: 'lower_river', count: 1 },
  design_mismatch: { section: 'hull' },
  food_out: { needed: 8, available: 5.9 },
  unity_lost: {},
};
const YEARS: readonly RtRestorePoint[] = [
  { kind: 'year', year: 2 },
  { kind: 'year', year: 1 },
];

describe('a failure always leaves a way on (rules section 13)', () => {
  for (const id of FAILURES) {
    for (const offers of [[], YEARS] as const) {
      it(`${id}, with ${offers.length} earlier points offered: the first way stays where the game went back to, and every way is an equal`, async () => {
        const s = stub();
        const held: HeldFailure = { failure: { id, params: PARAMS[id] }, offers };
        const parts = build(s, { kind: 'failure', held });
        const buttons = footButtons(parts);
        expect(buttons).toHaveLength(1 + offers.length);
        const [stay, ...rest] = buttons;
        expect(stay?.textContent).toBe(t(id === 'design_mismatch' ? 'ui.rt.failure.to_design' : 'ui.rt.failure.stay'));
        expect(parts.focus).toBe('restore:stay');
        // Equals: none is drawn as the main one.
        for (const button of buttons) expect(button.classList.contains('btn-primary')).toBe(false);
        expect(rest.map((b) => b.textContent)).toEqual(offers.map((point) => (point.kind === 'year' ? t('ui.rt.failure.back_year', { year: point.year }) : t('ui.rt.failure.back_season'))));
        // Escape does not close it: a failure is answered by one of its ways.
        expect(parts.escape).toBeNull();
        // Staying closes the panel and sends nothing: the game stands paused where it went back to.
        stay?.click();
        await settle();
        expect(s.done).toBe(1);
        expect(s.acts).toEqual([]);
        if (rest[0]) {
          rest[0].click();
          await settle();
          expect(s.acts).toEqual([{ type: 'return_to', point: offers[0] }]);
        }
      });
    }
  }

  it('a failure the player stayed with stands no longer, and a new failure stands again', () => {
    const held: HeldFailure = { failure: { id: 'food_out', params: PARAMS.food_out }, offers: [] };
    const clock: ClockView = { running: false, speed: 1, tick: 1799, pausedBy: [{ cause: 'failure', tick: 1799, event: null }] };
    expect(panels.panelFor(clock, held, null, null, new Set())?.kind).toBe('failure');
    const seen = panels.failureId(held, clock);
    expect(panels.panelFor(clock, held, null, null, new Set(), seen)).toBeNull();
    const later: ClockView = { ...clock, tick: 3599, pausedBy: [{ cause: 'failure', tick: 3599, event: null }] };
    expect(panels.panelFor(later, held, null, null, new Set(), seen)?.kind).toBe('failure');
  });
});

describe('which panel stands', () => {
  it('a pause with a panel of its own goes before a question and a text; a pause without one leaves them standing', () => {
    const question = { lines: [], yes: { key: 'ui.rt.confirm.no' }, action: { type: 'talk' } };
    const reading = { tick: 5, event: { id: 'smith_offer', params: {} } };
    const at = (pausedBy: ClockView['pausedBy']): ClockView => ({ running: false, speed: 1, tick: 10, pausedBy });
    const event = { id: 'lamech_death', params: {} } as const;
    const kinds = (clock: ClockView, closed: ReadonlySet<string> = new Set()) =>
      [panels.panelFor(clock, null, question, null, closed)?.kind, panels.panelFor(clock, null, null, reading, closed)?.kind];
    expect(kinds(at([{ cause: 'season_end', tick: 10, event: null }]))).toEqual(['season', 'season']);
    expect(kinds(at([{ cause: 'event', tick: 10, event }]))).toEqual(['event', 'event']);
    expect(kinds(at([{ cause: 'start', tick: 0, event: { id: 'commission', params: {} } }]))).toEqual(['commission', 'commission']);
    // Closed, it gives the question or the text back.
    const season = { cause: 'season_end', tick: 10, event: null } as const;
    expect(kinds(at([season]), new Set([panels.pauseId(season)]))).toEqual(['question', 'reading']);
    for (const cause of ['player', 'hidden', 'alert', 'complete', 'loaded', 'carried_over'] as const) {
      expect(kinds(at([{ cause, tick: 10, event: null }])), cause).toEqual(['question', 'reading']);
    }
    // While time runs nothing stands paused, and a question or a text stands.
    expect(kinds({ running: true, speed: 1, tick: 10, pausedBy: [] })).toEqual(['question', 'reading']);
  });
});

describe('the question', () => {
  it('has a heading of its own, Yes and No as equals, and Yes sends the action with what follows it', async () => {
    const s = stub();
    let after = 0;
    const action: RtControllerAction = { type: 'order', member: 'ham', order: { kind: 'warn', settlement: 5 }, confirmed: true } as RtControllerAction;
    const parts = build(s, { kind: 'question', question: { lines: [{ key: 'ui.rt.confirm.send', params: { member: { key: 'member.ham' } } }], yes: { key: 'ui.rt.confirm.yes', params: { member: { key: 'member.ham' } } }, action, after: () => after++ } });
    const title = parts.nodes[0]?.querySelector('.sheet-title');
    expect(title?.textContent).toBe(t('ui.rt.confirm.title'));
    expect(title?.textContent).not.toBe(t('ui.play.dialog'));
    const [yes, no] = footButtons(parts);
    expect([yes?.className, no?.className]).toEqual(['btn', 'btn']);
    expect(parts.focus).toBe('question-no');
    yes?.click();
    await settle();
    expect(s.acts).toEqual([action]);
    expect(after).toBe(1);
    expect(s.done).toBe(1);
  });
});

describe('the question, when Yes is pressed', () => {
  const line = (region: string) => ({ key: 'ui.rt.confirm.region_under_threat', params: { region_in: { key: `region.${region}.in` } } });
  const plain = { type: 'order', member: 'ham', order: { kind: 'explore', x: 1, y: 2 } } as RtControllerAction;
  const asked = (regions: string[]) => ({ lines: regions.map(line), yes: { key: 'ui.rt.confirm.yes', params: { member: { key: 'member.ham' } } }, action: { ...plain, confirmed: true } as RtControllerAction });

  it('asks the simulation again: the same question sends its action', async () => {
    const s = stub();
    const footOf = build(s, { kind: 'question', question: { ...asked(['lower_river']), again: () => asked(['lower_river']), plain } });
    footButtons(footOf)[0]?.click();
    await settle();
    expect(s.acts).toEqual([{ ...plain, confirmed: true }]);
    expect(s.done).toBe(1);
  });

  it('another question now: it stands again with its new lines, and nothing is sent', async () => {
    const s = stub();
    const ui = (s.ctx as { ui: { question: unknown } }).ui;
    const footOf = build(s, { kind: 'question', question: { ...asked(['lower_river']), again: () => asked(['lower_river', 'eastern_plain']), plain } });
    footButtons(footOf)[0]?.click();
    await settle();
    expect(s.acts).toEqual([]);
    expect(s.done).toBe(0);
    expect((ui.question as { lines: unknown[] }).lines).toEqual([line('lower_river'), line('eastern_plain')]);
  });

  it('the regions change twice: the question stands again each time, and the second Yes asks a third time and sends nothing', async () => {
    const s = stub();
    const ui = (s.ctx as { ui: { question: unknown } }).ui;
    const answers = [asked(['lower_river', 'eastern_plain']), asked(['eastern_plain'])];
    let calls = 0;
    const again = () => answers[Math.min(calls++, answers.length - 1)] ?? null;
    let parts = build(s, { kind: 'question', question: { ...asked(['lower_river']), again, plain } });
    footButtons(parts)[0]?.click();
    await settle();
    expect((ui.question as { lines: unknown[] }).lines).toEqual([line('lower_river'), line('eastern_plain')]);
    parts = build(s, { kind: 'question', question: ui.question });
    footButtons(parts)[0]?.click();
    await settle();
    expect(calls).toBe(2);
    expect(s.acts).toEqual([]);
    expect((ui.question as { lines: unknown[] }).lines).toEqual([line('eastern_plain')]);
  });

  it('nothing to ask now: the action goes as it is, without the yes', async () => {
    const s = stub();
    const footOf = build(s, { kind: 'question', question: { ...asked(['lower_river']), again: () => null, plain } });
    footButtons(footOf)[0]?.click();
    await settle();
    expect(s.acts).toEqual([plain]);
  });
});

const asked = () => ({ lines: [{ key: 'ui.rt.confirm.send', params: { member: { key: 'member.ham' } } }], yes: { key: 'ui.rt.confirm.yes', params: { member: { key: 'member.ham' } } }, action: { type: 'talk' } });

describe('a question or a text, while time may run', () => {
  it('says that the game stands only while it stands, and offers to pause or resume it', async () => {
    for (const running of [false, true]) {
      const s = stub();
      s.running = running;
      const parts = build(s, { kind: 'question', question: asked() });
      const row = parts.nodes.flatMap((node) => node.querySelectorAll('.rt-panel-time'))[0];
      expect(row?.querySelector('.rt-paused-note')?.hidden).toBe(running);
      const toggle = row?.querySelector('[data-focus="panel-time"]');
      expect(toggle?.textContent).toBe(t(running ? 'ui.rt.time.pause' : 'ui.rt.time.resume'));
      toggle?.click();
      await settle();
      expect(s.acts).toEqual([{ type: running ? 'pause' : 'resume' }]);
    }
    const s = stub();
    const parts = build(s, { kind: 'reading', event: { tick: 5, event: { id: 'smith_offer', params: {} } } });
    expect(parts.nodes.flatMap((node) => node.querySelectorAll('.rt-panel-time .rt-paused-note'))).toHaveLength(1);
  });
});

describe("an event's panel offers what decision 173 says", () => {
  const panelOf = (event: RtEvent) => ({ kind: 'event', event, pause: { cause: 'event', tick: 10, event } });

  it('talking the disagreement through, where the view says it can be taken, beside Close as an equal', async () => {
    const s = stub({ talkPossible: true });
    const parts = build(s, panelOf({ id: 'disagreement', params: { variant: 0, couple_a: 'shem', couple_b: 'ham' } }));
    const buttons = footButtons(parts);
    expect(buttons.map((b) => b.textContent)).toEqual([t('ui.plan.talk'), t('ui.rt.panel.close')]);
    for (const button of buttons) expect(button.classList.contains('btn-primary')).toBe(false);
    buttons[0]?.click();
    await settle();
    expect(s.acts).toEqual([{ type: 'talk' }]);
    expect(s.done).toBe(1);
  });

  it("comforting one another on Lamech's death, where the view says so", async () => {
    const s = stub({ comfortPossible: true });
    const buttons = footButtons(build(s, panelOf({ id: 'lamech_death', params: {} })));
    expect(buttons.map((b) => b.textContent)).toEqual([t('ui.plan.comfort'), t('ui.rt.panel.close')]);
    buttons[0]?.click();
    await settle();
    expect(s.acts).toEqual([{ type: 'comfort' }]);
  });

  it('nothing but Close where the view says it cannot be taken, or for another event', () => {
    expect(footButtons(build(stub({ talkPossible: false }), panelOf({ id: 'disagreement', params: { variant: 0, couple_a: 'shem', couple_b: 'ham' } }))).map((b) => b.textContent)).toEqual([t('ui.rt.panel.close')]);
    expect(footButtons(build(stub({ talkPossible: true, comfortPossible: true }), panelOf({ id: 'design_needed', params: { section: 'hull' } }))).map((b) => b.textContent)).toEqual([t('ui.rt.panel.close')]);
  });
});

describe('what is asked before an order (rules section 6, decision 64)', () => {
  interface MemberModule {
    questionFor(member: string, ask: { regions: readonly string[]; warners: boolean }, action: RtControllerAction): { lines: { key: string }[]; action: RtControllerAction } | null;
  }
  const MEMBER = '../../../src/ui/rt/member.ts';
  const load = async (): Promise<MemberModule> => (await import(/* @vite-ignore */ MEMBER)) as MemberModule;
  const warn = { type: 'order', member: 'ham', order: { kind: 'warn', settlement: 5 } } as RtControllerAction;

  it('nothing where nothing is to be asked', async () => {
    expect((await load()).questionFor('ham', { regions: [], warners: false }, warn)).toBeNull();
  });

  it('several warners with the family not prepared: said before the order is taken, which needs no yes of the controller', async () => {
    const q = (await load()).questionFor('ham', { regions: [], warners: true }, warn);
    expect(q?.lines.map((line) => line.key)).toEqual(['ui.forecast.several_warn_unprepared', 'ui.rt.confirm.send']);
    expect(q?.action).toEqual(warn);
  });

  it('a line for each region under threat, and the yes goes with the action', async () => {
    const q = (await load()).questionFor('ham', { regions: ['upper_river', 'lower_river'], warners: true }, warn);
    expect(q?.lines.map((line) => line.key)).toEqual([
      'ui.rt.confirm.region_under_threat',
      'ui.rt.confirm.region_under_threat',
      'ui.rt.confirm.only_with_yes',
      'ui.forecast.several_warn_unprepared',
      'ui.rt.confirm.send_there',
    ]);
    expect(q?.action).toEqual({ ...warn, confirmed: true });
  });
});
