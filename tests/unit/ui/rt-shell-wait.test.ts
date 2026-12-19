import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RtController } from '../../../src/app/rt-interface.ts';
import { createRtController } from '../../../src/app/rt/index.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import type { SectionId } from '../../../src/sim/index.ts';
import { carried, harness, started } from '../app/rt/helpers.ts';
import { fakeDocument, installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The title's wait for the map (step 33) in the shell (`mountRtShell`), on the stand-in document over a real controller: with a map that is
 * not whole the title's node stays in front of the play screen (or the closing) until the map's port says it is whole, or the limit has
 * passed; no wait without a map or with a whole one; the sound hears the title until the end; the screens under it are out of reach; a
 * hash change and `dispose` end it. Time and frames come through the shell's `time`, which a test drives by hand.
 */
interface MapPort {
  whole?(): boolean;
  visible?(shown: boolean): void;
}
interface Shell {
  play(): { root: FakeElement } | null;
  shown(): string;
  open(screen: string, section?: SectionId): void;
  refresh(): void;
  dispose(): void;
}
interface Time {
  after(fn: () => void, ms: number): () => void;
  frames(fn: () => void): () => void;
}
interface Situation {
  screen: string;
  texts: readonly string[];
}
interface ShellModule {
  MAP_WAIT_LIMIT_MS: number;
  mountRtShell(
    host: unknown,
    deps: { controller: RtController; arkSketch: () => string; setLanguage: (l: 'en' | 'de') => void; titleFirst?: boolean; map?: MapPort; time?: Time; sound?: { enabled(): boolean; setEnabled(on: boolean): void; realTime(s: Situation): void } },
  ): Shell;
}
interface CtxModule {
  noMap(): Record<string, unknown>;
}
const SHELL = '../../../src/ui/rt/shell.ts';
const CTX = '../../../src/ui/rt/ctx.ts';
let shellModule: ShellModule;
let ctxModule: CtxModule;
beforeAll(async () => {
  installFakeDom();
  shellModule = (await import(/* @vite-ignore */ SHELL)) as ShellModule;
  ctxModule = (await import(/* @vite-ignore */ CTX)) as CtxModule;
});

let hash = '';
const windowListeners = new Map<string, ((event: unknown) => void)[]>();
const typeHash = (next: string): void => {
  hash = next;
  for (const fn of windowListeners.get('hashchange') ?? []) fn(undefined);
};
const live: Shell[] = [];
const controllers: RtController[] = [];

beforeEach(() => {
  installFakeDom();
  setLanguage('en');
  hash = '';
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window;
  win['location'] = {
    search: '',
    get hash() {
      return hash;
    },
  };
  win['history'] = { replaceState: (_s: unknown, _t: string, url: string) => (hash = url) };
  windowListeners.clear();
  win['addEventListener'] = (type: string, fn: (event: unknown) => void) => windowListeners.set(type, [...(windowListeners.get(type) ?? []), fn]);
  win['removeEventListener'] = (type: string, fn: (event: unknown) => void) => windowListeners.set(type, (windowListeners.get(type) ?? []).filter((f) => f !== fn));
  const g = globalThis as Record<string, unknown>;
  g['NodeFilter'] = { SHOW_TEXT: 4 };
  g['MutationObserver'] = class {
    observe(): void {}
    disconnect(): void {}
  };
  (fakeDocument as unknown as Record<string, unknown>)['createTreeWalker'] = () => ({ nextNode: () => null });
  (fakeDocument as unknown as Record<string, unknown>)['createElementNS'] = (_ns: string, tag: string) => fakeDocument.createElement(tag);
});
afterEach(() => {
  for (const shell of live.splice(0)) shell.dispose();
  for (const controller of controllers.splice(0)) controller.dispose();
  removeFakeDom();
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

/** The shell's clock and frames, run by hand. */
function fakeTime() {
  let now = 0;
  let next = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const frames = new Map<number, () => void>();
  const time: Time = {
    after: (fn, ms) => {
      const id = next++;
      timers.set(id, { at: now + ms, fn });
      return () => void timers.delete(id);
    },
    frames: (fn) => {
      const id = next++;
      frames.set(id, fn);
      return () => void frames.delete(id);
    },
  };
  return {
    time,
    /** The two animation frames have passed. */
    paint: (): void => {
      for (const [id, fn] of [...frames]) {
        frames.delete(id);
        fn();
      }
    },
    /** Runs every timer that falls due within `ms`, in order. */
    advance: (ms: number): void => {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = Math.max(now, due[1].at);
        due[1].fn();
      }
      now = end;
    },
    pending: (): number => timers.size + frames.size,
  };
}

/** A map port that records its calls and says whole when the test says so. */
function fakeMap(flag: { whole: boolean }): MapPort & Record<string, unknown> {
  return { ...ctxModule.noMap(), whole: () => flag.whole };
}

interface Mounted {
  controller: RtController;
  shell: Shell;
  host: FakeElement;
  clock: ReturnType<typeof fakeTime>;
  flag: { whole: boolean };
  situations: Situation[];
}
function mount(controller: RtController, over: { map?: boolean; whole?: boolean; titleFirst?: boolean } = {}): Mounted {
  controllers.push(controller);
  const host = fakeDocument.createElement('main');
  fakeDocument.body.append(host);
  const clock = fakeTime();
  const flag = { whole: over.whole ?? false };
  const situations: Situation[] = [];
  let sound = true;
  const shell = shellModule.mountRtShell(host, {
    controller,
    arkSketch: () => '',
    setLanguage: (l) => setLanguage(l),
    titleFirst: over.titleFirst ?? true,
    time: clock.time,
    ...(over.map === false ? {} : { map: fakeMap(flag) }),
    sound: { enabled: () => sound, setEnabled: (on) => (sound = on), realTime: (s) => void situations.push(s) },
  });
  live.push(shell);
  return { controller, shell, host, clock, flag, situations };
}

const one = (root: FakeElement, selector: string): FakeElement => {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`nothing matches ${selector}`);
  return node;
};
const slotNodes = (host: FakeElement): FakeElement[] => one(host, '.shell-slot').children;
const titleNode = (host: FakeElement): FakeElement | null => host.querySelector('.shell-side[data-screen="menu"]');
const waitMark = (host: FakeElement): string | undefined => host.dataset['rtWait'];
const keyListeners = (): number => (windowListeners.get('keydown') ?? []).length;

async function newTitle(over: Parameters<typeof mount>[1] = {}): Promise<Mounted> {
  const made = mount(await createRtController(harness().deps), over);
  await settle();
  return made;
}
async function pressNewGame(made: Mounted): Promise<void> {
  one(made.host, '[data-role="new_game"]').click();
  await settle();
}

describe('with a map that is not whole, the title stays in front of the play screen until it is', () => {
  it('shows the line at once, then puts the play screen under the title when the label has been painted, and takes the title away when the map is whole', async () => {
    const made = await newTitle();
    const { host, shell, clock, flag } = made;
    expect(waitMark(host)).toBeUndefined();
    const title = titleNode(host);
    expect(title).not.toBeNull();
    one(host, '[data-role="new_game"]').click();
    // At the press: the label, and the mark; no play screen yet (the label is painted first).
    expect(one(host, '[data-role="new_game"]').textContent).toBe(t('ui.title.preparing_map'));
    await settle();
    expect(waitMark(host)).toBe('1');
    expect(shell.play()).toBeNull();
    expect(titleNode(host)).toBe(title);
    // Two frames later: the play screen is under the title, and the title is the last in the slot, inert screens under it.
    clock.paint();
    expect(shell.shown()).toBe('play');
    expect(shell.play()).not.toBeNull();
    const nodes = slotNodes(host);
    expect(nodes[nodes.length - 1]).toBe(title);
    expect(shell.play()?.root.inert).toBe(true);
    expect(one(host, '[data-role="new_game"]').textContent).toBe(t('ui.title.preparing_map'));
    expect(one(host, '[data-role="new_game"]').textContent).toBe('Preparing the map…');
    // While the map is not whole, it stays, however long it takes.
    clock.advance(5_000);
    expect(titleNode(host)).toBe(title);
    expect(waitMark(host)).toBe('1');
    flag.whole = true;
    clock.advance(100);
    expect(titleNode(host)).toBeNull();
    expect(waitMark(host)).toBeUndefined();
    expect(shell.play()?.root.inert).toBe(false);
    expect(shell.shown()).toBe('play');
    expect(hash).toBe('#play');
  });

  it('takes the title away at the limit whatever the map says, and never before', async () => {
    const made = await newTitle();
    const { host, clock } = made;
    await pressNewGame(made);
    clock.paint();
    clock.advance(shellModule.MAP_WAIT_LIMIT_MS - 1_000);
    expect(titleNode(host)).not.toBeNull();
    clock.advance(1_200);
    expect(titleNode(host)).toBeNull();
    expect(waitMark(host)).toBeUndefined();
    expect(clock.pending()).toBe(0);
  });

  it('goes on after 200 ms where no frame comes (a hidden tab)', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    expect(made.shell.play()).toBeNull();
    made.clock.advance(199);
    expect(made.shell.play()).toBeNull();
    made.clock.advance(2);
    expect(made.shell.play()).not.toBeNull();
    expect(titleNode(made.host)).not.toBeNull();
  });

  it('gives the focus where leaving the title gives it: to the panel of the play screen', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    made.clock.paint();
    made.flag.whole = true;
    made.clock.advance(100);
    const play = made.shell.play();
    expect(play?.root.contains(fakeDocument.activeElement)).toBe(true);
    expect(made.host.dataset['rtWait']).toBeUndefined();
    expect(fakeDocument.activeElement.dataset['focus']).toBe('commission-next');
  });

  it('keeps the keys from the screens under it, on the window, and lets them go with the wait', async () => {
    const made = await newTitle();
    expect(keyListeners()).toBe(0);
    await pressNewGame(made);
    expect(keyListeners()).toBe(1);
    made.clock.paint();
    expect(keyListeners()).toBe(1);
    made.flag.whole = true;
    made.clock.advance(100);
    expect(keyListeners()).toBe(0);
  });

  it('is the title to the sound until it ends, and the play screen\'s texts count only from then', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    made.clock.paint();
    expect(made.shell.shown()).toBe('play');
    const during = made.situations.slice(-1)[0];
    expect(during?.screen).toBe('title');
    expect(during?.texts).toEqual([]);
    // Nothing the play screen tells while it waits changes that.
    made.clock.advance(1_000);
    expect(made.situations.slice(-3).every((s) => s.screen === 'title' && s.texts.length === 0)).toBe(true);
    made.flag.whole = true;
    made.clock.advance(100);
    const after = made.situations.slice(-1)[0];
    expect(after?.screen).toBe('play');
    expect(after?.texts.length).toBeGreaterThan(0);
  });

  it('says the screen that opened only when the wait ends', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    made.clock.paint();
    const region = one(made.host, '[data-live="shell"]');
    await settle();
    expect(region.textContent).toBe('');
    made.flag.whole = true;
    made.clock.advance(100);
    await settle();
    expect(region.textContent).toBe(t('ui.rt.shell.play'));
  });

  it('ends when another screen is asked for (a hash change), and the title goes with it', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    made.clock.paint();
    expect(titleNode(made.host)).not.toBeNull();
    typeHash('#notes');
    await settle();
    expect(made.shell.shown()).toBe('notes');
    expect(titleNode(made.host)).toBeNull();
    expect(waitMark(made.host)).toBeUndefined();
    expect(keyListeners()).toBe(0);
    expect(made.clock.pending()).toBe(0);
    expect(made.shell.play()?.root.inert).toBe(false);
    // Asking for the screen that shows already ends nothing.
    const again = await newTitle();
    await pressNewGame(again);
    again.clock.paint();
    typeHash('#play');
    expect(waitMark(again.host)).toBe('1');
    expect(titleNode(again.host)).not.toBeNull();
  });

  it('ends too when another screen is asked for while the label is still being painted: the title is put back or goes', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    expect(waitMark(made.host)).toBe('1');
    typeHash('#notes');
    await settle();
    expect(waitMark(made.host)).toBeUndefined();
    expect(made.clock.pending()).toBe(0);
    expect(keyListeners()).toBe(0);
    expect(made.shell.shown()).not.toBe('play');
  });

  it('leaves nothing behind when it is disposed, while the label is painted and while the title waits', async () => {
    for (const painted of [false, true]) {
      const made = await newTitle();
      await pressNewGame(made);
      if (painted) made.clock.paint();
      made.shell.dispose();
      live.splice(live.indexOf(made.shell), 1);
      expect(made.host.children).toHaveLength(0);
      expect(waitMark(made.host)).toBeUndefined();
      expect(keyListeners()).toBe(0);
      expect(made.clock.pending()).toBe(0);
    }
  });

  it('does not redraw the title while it waits: no "Continue" appears under the wait', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    made.clock.paint();
    expect(one(made.host, '[data-role="new_game"]').textContent).toBe(t('ui.title.preparing_map'));
    expect(made.host.querySelector('[data-role="continue"]')).toBeNull();
    expect(made.host.querySelector('[data-role="delete_saved"]')).toBeNull();
  });
});

describe('the sound and the screen reader hear the title from the press, not from the end of the action (contract item 9)', () => {
  // The first variant is the page as it opens (`titleFirst`); the second a shell that did not keep the title's "resume" (no game, no flag):
  // there the action's dispatch changes the status, and the shell draws, before the wait has begun.
  for (const titleFirst of [true, false]) {
    it(`${titleFirst ? 'a fresh page' : 'a shell without the resume flag'}: every situation from the press to the end is the title's with no texts, the first after it is the play screen's, and the screen is said only at the end`, async () => {
      const made = await newTitle({ titleFirst });
      const region = one(made.host, '[data-live="shell"]');
      const from = made.situations.length;
      one(made.host, '[data-role="new_game"]').click();
      await settle();
      made.clock.paint();
      expect(made.shell.shown()).toBe('play');
      made.clock.advance(1_000);
      await settle();
      const during = made.situations.slice(from);
      expect(during.length).toBeGreaterThan(0);
      expect(during.map((s) => [s.screen, s.texts.length])).toEqual(during.map(() => ['title', 0]));
      expect(region.textContent).toBe('');
      made.flag.whole = true;
      made.clock.advance(100);
      await settle();
      const after = made.situations.slice(from + during.length);
      expect(after[0]?.screen).toBe('play');
      expect(region.textContent).toBe(t('ui.rt.shell.play'));
    });
  }
});

/** The press of "New game" on a fresh page, stopped where the action is under way: the status already reads as a game, and nothing has answered yet. */
async function pressDuringDispatch(made: Mounted): Promise<void> {
  one(made.host, '[data-role="new_game"]').click();
  for (let i = 0; i < 200 && made.shell.play() === null && controllerOf(made).status().kind === 'no_campaign'; i++) await Promise.resolve();
  expect(controllerOf(made).status().kind).not.toBe('no_campaign');
  expect(made.shell.shown()).toBe('menu');
  expect(waitMark(made.host)).toBe('1');
}
const controllerOf = (made: Mounted): RtController => made.controller;

describe('another screen is asked for, or the shell is disposed, while the action is under way', () => {
  it('a hash change to the play screen leaves a play screen that stands, and no mark (the game is built as it was before the wait)', async () => {
    const made = await newTitle();
    await pressDuringDispatch(made);
    typeHash('#play');
    await settle();
    expect(made.shell.shown()).toBe('play');
    expect(made.shell.play()).not.toBeNull();
    expect(waitMark(made.host)).toBeUndefined();
    expect(titleNode(made.host)).toBeNull();
    expect(made.clock.pending()).toBe(0);
    expect(keyListeners()).toBe(0);
    expect(made.shell.play()?.root.inert).toBeFalsy();
    expect(made.shell.play()?.root.hidden).toBe(false);
    expect(hash).toBe('#play');
  });

  it('a hash change to the notes leaves the notes, and no mark', async () => {
    const made = await newTitle();
    await pressDuringDispatch(made);
    typeHash('#notes');
    await settle();
    expect(made.shell.shown()).toBe('notes');
    expect(waitMark(made.host)).toBeUndefined();
    expect(titleNode(made.host)).toBeNull();
    expect(one(made.host, '.shell-side[data-screen="notes"]')).not.toBeNull();
    expect(made.clock.pending()).toBe(0);
    expect(keyListeners()).toBe(0);
    expect(hash).toBe('#notes');
  });

  it('dispose leaves no mark, and what was on its way does nothing afterwards', async () => {
    const made = await newTitle();
    await pressDuringDispatch(made);
    made.shell.dispose();
    live.splice(live.indexOf(made.shell), 1);
    expect(waitMark(made.host)).toBeUndefined();
    await settle();
    expect(waitMark(made.host)).toBeUndefined();
    expect(made.host.children).toHaveLength(0);
    expect(made.shell.play()).toBeNull();
    expect(made.clock.pending()).toBe(0);
    expect(keyListeners()).toBe(0);
  });
});

describe('a change of language (refresh) while the title waits', () => {
  it('while the label is being painted: the title goes back to itself, and nothing is left behind', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    expect(waitMark(made.host)).toBe('1');
    setLanguage('de');
    made.shell.refresh();
    expect(waitMark(made.host)).toBeUndefined();
    expect(made.clock.pending()).toBe(0);
    expect(keyListeners()).toBe(0);
    expect(made.host.querySelectorAll('[data-role="new_game"]').length).toBe(1);
    expect(one(made.host, '[data-role="new_game"]').textContent).toBe(t('ui.title.new_game'));
  });

  it('after the wait has started: the title that stands apart stays as it is, and the wait ends as it would', async () => {
    const made = await newTitle();
    await pressNewGame(made);
    made.clock.paint();
    const title = titleNode(made.host);
    expect(title).not.toBeNull();
    setLanguage('de');
    made.shell.refresh();
    expect(titleNode(made.host)).toBe(title);
    expect(one(made.host, '[data-role="new_game"]').textContent).toBe('Preparing the map…');
    expect(waitMark(made.host)).toBe('1');
    const nodes = slotNodes(made.host);
    expect(nodes[nodes.length - 1]).toBe(title);
    expect(made.shell.play()?.root.inert).toBe(true);
    made.flag.whole = true;
    made.clock.advance(100);
    expect(titleNode(made.host)).toBeNull();
    expect(waitMark(made.host)).toBeUndefined();
    expect(made.shell.play()?.root.inert).toBe(false);
    expect(made.shell.shown()).toBe('play');
    expect(made.clock.pending()).toBe(0);
    expect(keyListeners()).toBe(0);
  });
});

/** Whether the node or one of its ancestors is inert. */
const inertAbove = (node: FakeElement | null): boolean => {
  for (let at: FakeElement | null = node; at; at = at.parentNode) if (at.inert) return true;
  return false;
};

describe('the pause line of the play screen is read after the wait (contract item 8)', () => {
  const lines = (made: Mounted): string[] => (one(made.host, '[data-live="rt"]').textContent ?? '').split('\n').filter((line) => line !== '');

  it('a new game: the live region of the play screen holds the pause line once, when the title is gone, as it does where the map is whole at once', async () => {
    const quick = await newTitle({ whole: true });
    await pressNewGame(quick);
    await settle();
    const expected = lines(quick);
    expect(expected).toContain(t('ui.rt.paused.start'));
    expect(expected.filter((line) => line === t('ui.rt.paused.start'))).toHaveLength(1);

    const made = await newTitle();
    await pressNewGame(made);
    made.clock.paint();
    // Every write into the region, with whether it stood in an inert subtree then (an inert region is not read by a screen reader).
    const region = one(made.host, '[data-live="rt"]');
    const writes: { text: string; inert: boolean }[] = [];
    let held = region.textContent;
    Object.defineProperty(region, 'textContent', {
      get: () => held,
      set: (value: string) => {
        held = value;
        writes.push({ text: value, inert: inertAbove(region) });
      },
    });
    await settle();
    made.flag.whole = true;
    made.clock.advance(100);
    await settle();
    expect(lines(made)).toEqual(expected);
    // What the screen reader has read last was written where it could be read.
    const last = writes.filter((write) => write.text !== '').slice(-1)[0];
    expect(last).toEqual({ text: t('ui.rt.paused.start'), inert: false });
  });

  it('"Continue" over a loaded game says what it said before the wait existed (the hidden screen had used the line up)', async () => {
    const h = harness({ testCampaignOverStoredText: carried('stage_end') });
    const quick = mount(await started(h), { titleFirst: true, whole: true });
    await settle();
    one(quick.host, '[data-role="continue"]').click();
    await settle();
    const expected = lines(quick);

    const h2 = harness({ testCampaignOverStoredText: carried('stage_end') });
    const made = mount(await started(h2), { titleFirst: true });
    await settle();
    one(made.host, '[data-role="continue"]').click();
    await settle();
    made.clock.paint();
    made.flag.whole = true;
    made.clock.advance(100);
    await settle();
    expect(lines(made)).toEqual(expected);
  });
});

describe('Continue on a finished game', () => {
  it('waits for the map too, with the closing over the play screen and the title over both, and the focus in the closing at the end', async () => {
    const h = harness({ testCampaignOverStoredText: carried('complete') });
    const made = mount(await started(h), { titleFirst: true });
    await settle();
    const title = titleNode(made.host);
    one(made.host, '[data-role="continue"]').click();
    expect(one(made.host, '[data-role="continue"]').textContent).toBe(t('ui.title.preparing_map'));
    await settle();
    made.clock.paint();
    expect(made.shell.shown()).toBe('complete');
    const closing = one(made.host, '.shell-side.closing');
    const nodes = slotNodes(made.host);
    expect(nodes[nodes.length - 1]).toBe(title);
    expect(nodes.indexOf(closing)).toBeLessThan(nodes.indexOf(title as FakeElement));
    expect(closing.inert).toBe(true);
    expect(made.shell.play()?.root.inert).toBe(true);
    made.flag.whole = true;
    made.clock.advance(100);
    expect(titleNode(made.host)).toBeNull();
    expect(closing.inert).toBe(false);
    expect(closing.contains(fakeDocument.activeElement)).toBe(true);
  });
});

describe('no wait where none is needed', () => {
  for (const [name, over] of [
    ['no map on the page', { map: false }],
    ['the map already whole', { whole: true }],
  ] as const) {
    it(`${name}: the screen changes in the same step as before, and the line is never painted`, async () => {
      const made = await newTitle(over);
      const labels: (string | undefined)[] = [];
      const button = one(made.host, '[data-role="new_game"]');
      button.click();
      labels.push(button.textContent);
      await settle();
      expect(labels).toEqual([t('ui.title.new_game')]);
      expect(waitMark(made.host)).toBeUndefined();
      expect(titleNode(made.host)).toBeNull();
      expect(made.shell.shown()).toBe('play');
      expect(made.clock.pending()).toBe(0);
      expect(keyListeners()).toBe(0);
      expect(made.shell.play()?.root.inert).toBeFalsy();
    });
  }

  it('the menu over a running game never waits', async () => {
    const h = harness();
    const made = mount(await started(h, 12), { titleFirst: false });
    await settle();
    made.shell.open('menu');
    await settle();
    expect(titleNode(made.host)).not.toBeNull();
    one(made.host, '[data-role="new_game"]').click();
    // A game is played: the question comes first, and its Yes goes on at once (the map is whole: it is the page's one map).
    expect(one(made.host, '[data-role="confirm_new"]').textContent).toBe(t('ui.title.ask_confirm'));
    one(made.host, '[data-role="confirm_new"]').click();
    expect(one(made.host, '[data-role="confirm_new"]').textContent).toBe(t('ui.title.ask_confirm'));
    await settle();
    expect(waitMark(made.host)).toBeUndefined();
    expect(made.clock.pending()).toBe(0);
    expect(keyListeners()).toBe(0);
    expect(titleNode(made.host)).toBeNull();
    expect(made.shell.shown()).toBe('play');
  });

  it('the menu over a game never waits even where the map is not whole: the wait is for the title of a fresh page', async () => {
    const h = harness();
    const made = mount(await started(h, 12), { titleFirst: false, whole: false });
    await settle();
    made.shell.open('menu');
    await settle();
    one(made.host, '[data-role="new_game"]').click();
    one(made.host, '[data-role="confirm_new"]').click();
    await settle();
    expect(waitMark(made.host)).toBeUndefined();
    expect(made.clock.pending()).toBe(0);
    expect(made.shell.shown()).toBe('play');
  });
});

describe('a refusal', () => {
  it('leaves the title as it was before the press', async () => {
    const h = harness();
    const controller = await createRtController(h.deps);
    // The controller refuses a new game while its record cannot be reached: here, the action is refused by the stand-in below.
    const refusing: RtController = { ...controller, dispatch: () => Promise.resolve({ ok: false, reason: 'save_unreachable' }) } as unknown as RtController;
    const made = mount(refusing, { titleFirst: true });
    await settle();
    one(made.host, '[data-role="new_game"]').click();
    expect(one(made.host, '[data-role="new_game"]').textContent).toBe(t('ui.title.preparing_map'));
    await settle();
    expect(waitMark(made.host)).toBeUndefined();
    expect(one(made.host, '[data-role="new_game"]').textContent).toBe(t('ui.title.new_game'));
    expect(made.clock.pending()).toBe(0);
    expect(made.host.querySelector('.is-refusal')).not.toBeNull();
  });
});
