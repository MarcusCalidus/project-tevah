import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RtController, RtControllerAction } from '../../../src/app/rt-interface.ts';
import { createRtController } from '../../../src/app/rt/index.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import type { SectionId } from '../../../src/sim/index.ts';
import { rt } from '../../../src/sim/index.ts';
import { RT_SCREENS, covers, hashOf, rtScreenFor } from '../../../src/ui/rt/shell-logic.ts';
import type { RtScreenName } from '../../../src/ui/rt/shell-logic.ts';
import { carried, fixtureRecord, harness, started, stepThrough } from '../app/rt/helpers.ts';
import type { Harness } from '../app/rt/helpers.ts';
import { fakeDocument, installFakeDom, pressKey, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The shell of the game in real time itself (`mountRtShell`, step 29c), mounted on the stand-in document (fake-dom.ts) over a real
 * controller on the tests' harness, with every action it sends recorded: for every status and every screen asked for, what shows, what
 * `open` and the hash say, and whether the game was paused; a status that changes under each covering screen; the reviewer's case (a
 * screen refused while the game has failed is not opened later over a running game); the focus taken and given back, Escape, the
 * live region, the play screen of an old game gone with it, a change of language, and the class of the design's page. The module is
 * type-checked with the DOM's types (tsconfig.app.json) and loaded here from a computed address (as rt-screen.test.ts).
 */
interface Shell {
  play(): { root: FakeElement } | null;
  shown(): RtScreenName;
  open(screen: RtScreenName, section?: SectionId): void;
  refresh(): void;
  dispose(): void;
}
interface ShellModule {
  mountRtShell(host: unknown, deps: { controller: RtController; arkSketch: () => string; setLanguage: (l: 'en' | 'de') => void; titleFirst?: boolean; sound?: { enabled(): boolean; setEnabled(on: boolean): void } }): Shell;
}
const MODULE = '../../../src/ui/rt/shell.ts';
let shellModule: ShellModule;
beforeAll(async () => {
  installFakeDom();
  shellModule = (await import(/* @vite-ignore */ MODULE)) as ShellModule;
});

let hash = '';
const windowListeners = new Map<string, (() => void)[]>();
/** The player types a hash into the address bar. */
function typeHash(next: string): void {
  hash = next;
  for (const fn of windowListeners.get('hashchange') ?? []) fn();
}
let sent: RtControllerAction[] = [];
const live: Shell[] = [];
const controllers: RtController[] = [];

beforeEach(() => {
  installFakeDom();
  setLanguage('en');
  hash = '';
  sent = [];
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window;
  win['location'] = {
    search: '',
    get hash() {
      return hash;
    },
  };
  win['history'] = { replaceState: (_s: unknown, _t: string, url: string) => (hash = url) };
  windowListeners.clear();
  win['addEventListener'] = (type: string, fn: () => void) => windowListeners.set(type, [...(windowListeners.get(type) ?? []), fn]);
  win['removeEventListener'] = (type: string, fn: () => void) => windowListeners.set(type, (windowListeners.get(type) ?? []).filter((f) => f !== fn));
  // What keeps references whole (references.ts) walks text in the browser: here there is none to walk.
  const g = globalThis as Record<string, unknown>;
  g['NodeFilter'] = { SHOW_TEXT: 4 };
  g['MutationObserver'] = class {
    observe(): void {}
    disconnect(): void {}
  };
  (fakeDocument as unknown as Record<string, unknown>)['createTreeWalker'] = () => ({ nextNode: () => null });
  // The skills draw their links in SVG: an element of the stand-in does for it.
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

/** The controller with every action the shell (and the screens it mounts) sends recorded in `sent`. */
function recorded(controller: RtController): RtController {
  controllers.push(controller);
  return { ...controller, dispatch: (action: RtControllerAction) => (sent.push(action), controller.dispatch(action)) } as RtController;
}

function mount(controller: RtController, over: { titleFirst?: boolean } = {}): { shell: Shell; host: FakeElement } {
  const host = fakeDocument.createElement('main');
  fakeDocument.body.append(host);
  const shell = shellModule.mountRtShell(host, { controller, arkSketch: () => '', setLanguage: (l) => setLanguage(l), ...over });
  live.push(shell);
  return { shell, host };
}

/** A controller of the tests' harness in each status, running where the status lets a game run. */
async function inStatus(status: 'no_campaign' | 'playing' | 'failed' | 'complete'): Promise<{ controller: RtController; h: Harness }> {
  if (status === 'no_campaign') {
    const h = harness();
    return { controller: await createRtController(h.deps), h };
  }
  if (status === 'playing') {
    const h = harness();
    const controller = await started(h, 12);
    await stepThrough(controller, 2);
    await controller.dispatch({ type: 'resume' });
    return { controller, h };
  }
  if (status === 'complete') {
    const h = harness({ testCampaignOverStoredText: carried('complete') });
    return { controller: await started(h), h };
  }
  const h = harness({ testCampaignOverStoredText: carried('stage_end') });
  const controller = await started(h);
  await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_material: 'any_wood' } });
  await stepThrough(controller, 1);
  return { controller, h };
}

const STATUSES = ['no_campaign', 'playing', 'failed', 'complete'] as const;

describe('the shell chooses the screen shown, and a screen the status refuses changes nothing', () => {
  for (const status of STATUSES) {
    for (const asked of RT_SCREENS) {
      it(`${status}: asked for ${asked}`, async () => {
        const made = await inStatus(status);
        expect(made.controller.status().kind).toBe(status);
        const running = made.controller.clock().running;
        expect(running).toBe(status === 'playing');
        const { shell, host } = mount(recorded(made.controller));
        await settle();
        const first = shell.shown();
        const firstHash = hash;
        sent = [];
        const liveRegion = host.querySelector('[data-live="shell"]');
        const before = liveRegion?.textContent;
        shell.open(asked);
        await settle();
        const allowed = rtScreenFor(status, asked, first === 'complete' && asked !== 'complete') === asked;
        if (allowed) {
          expect(shell.shown()).toBe(asked);
          expect(hash).toBe(`#${hashOf(asked)}`);
          expect(host.dataset['shown']).toBe(asked);
          // Pausing is the only thing sent, and only when a covering screen comes over a game that runs.
          expect(sent).toEqual(asked !== first && covers(asked) && running ? [{ type: 'pause' }] : []);
        } else {
          expect(shell.shown()).toBe(first);
          expect(hash).toBe(firstHash);
          expect(sent).toEqual([]);
          expect(liveRegion?.textContent).toBe(before);
        }
        // The hash always names the screen shown.
        expect(hash).toBe(`#${hashOf(shell.shown())}`);
      });
    }
  }
});

const one = (root: FakeElement, selector: string): FakeElement => {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`nothing matches ${selector}`);
  return node;
};
const inside = (node: FakeElement | null): boolean => node !== null && node.contains(fakeDocument.activeElement);
const screenNode = (host: FakeElement, name: string): FakeElement | null => host.querySelector(`.shell-side[data-screen="${name}"], .design-screen[data-screen="${name}"]`);
/** Reads the commission to its end (the panel's own button), so that the play screen is free. */
async function readCommission(host: FakeElement): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const next = host.querySelector('.rt-overlay [data-focus="commission-next"], .rt-overlay [data-focus="panel-close"]');
    if (!next) break;
    next.click();
    await settle();
  }
}

describe('a status that changes under a covering screen', () => {
  for (const asked of ['design', 'skills', 'notes', 'menu', 'options', 'restore'] as const) {
    it(`${asked}: the failure that comes under it leaves what the status allows, the hash follows, and resuming opens nothing`, async () => {
      const h = harness({ testCampaignOverStoredText: carried('stage_end') });
      const controller = await started(h);
      await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_material: 'any_wood' } });
      const { shell } = mount(recorded(controller));
      await settle();
      shell.open(asked);
      await settle();
      expect(shell.shown()).toBe(asked);
      // The next tick finds the hull not as commanded (the hook steps while the screen covers the game).
      await stepThrough(controller, 1);
      await settle();
      expect(controller.status().kind).toBe('failed');
      const after = rtScreenFor('failed', asked);
      expect(shell.shown()).toBe(after);
      expect(hash).toBe(`#${hashOf(after)}`);
      // The player resumes: the screen refused is not opened over the game that runs, and the shown one stays.
      sent = [];
      await controller.dispatch({ type: 'resume' });
      await settle();
      expect(controller.status().kind).toBe('playing');
      expect(shell.shown()).toBe(after);
      expect(hash).toBe(`#${hashOf(after)}`);
    });
  }

  it('the reviewer’s case: while the game has failed, "Choose a skill" is not offered and #skills opens nothing, also after Resume', async () => {
    const h = harness({ testCampaignOverStoredText: carried('stage_end') });
    const controller = await started(h);
    await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_material: 'any_wood' } });
    const { shell, host } = mount(recorded(controller));
    await settle();
    await readCommission(host);
    // Before the failure, the notice that no skill is in focus offers the skills.
    const focusNotice = (): FakeElement | null => host.querySelector('.rt-notice[data-notice="focus"]');
    const choose = (): FakeElement | undefined => focusNotice()?.querySelectorAll('button').find((b) => b.textContent === t('ui.rt.notice.open_skills'));
    expect(choose() !== undefined).toBe(true);
    await stepThrough(controller, 1);
    await settle();
    expect(controller.status().kind).toBe('failed');
    // The notice stands, without the button for a screen the status refuses.
    expect(focusNotice() !== null).toBe(true);
    expect(choose() !== undefined).toBe(false);
    const liveRegion = one(host, '[data-live="shell"]');
    const said = liveRegion.textContent;
    sent = [];
    shell.open('skills');
    typeHash('#skills');
    await settle();
    expect(shell.shown()).toBe('play');
    expect(hash).toBe('#play');
    expect(liveRegion.textContent).toBe(said);
    expect(sent).toEqual([]);
    await controller.dispatch({ type: 'resume' });
    await settle();
    expect(controller.clock().running).toBe(true);
    expect(shell.shown()).toBe('play');
    expect(hash).toBe('#play');
    // (The test resumed the controller itself: the shell sent nothing, and opened nothing.)
    expect(sent).toEqual([]);
    // Playing again, the skills are offered again.
    expect(choose() !== undefined).toBe(true);
  });

  it('a refused request does not lead anywhere else: the title over a loaded game, and the menu after a failure, stay where they are', async () => {
    const first = harness();
    const before = await started(first, 12);
    await stepThrough(before, 3);
    await before.flush();
    before.dispose();
    const loaded = mount(recorded(await started(harness({ campaignText: first.campaign.peek() }), 99)), { titleFirst: true });
    await settle();
    expect(loaded.shell.shown()).toBe('menu');
    // The closing is no screen of a game that is played: the title stays, with its Continue.
    loaded.shell.open('complete');
    await settle();
    expect(loaded.shell.shown()).toBe('menu');
    expect(hash).toBe('#menu');
    expect(loaded.host.querySelector('[data-role="continue"]') !== null).toBe(true);
    for (const s of live.splice(0)) s.dispose();
    // After a failure the skills are no screen: the menu stays.
    const made = await inStatus('failed');
    const { shell } = mount(recorded(made.controller));
    await settle();
    shell.open('menu');
    await settle();
    shell.open('skills');
    await settle();
    expect(shell.shown()).toBe('menu');
    expect(hash).toBe('#menu');
  });

  it('a hash that names no screen, or one there is none for (#design without a game), gives way to the screen shown', async () => {
    const h = harness();
    const controller = await createRtController(h.deps);
    const { shell } = mount(recorded(controller));
    await settle();
    expect(shell.shown()).toBe('menu');
    expect(hash).toBe('#menu');
    typeHash('#design');
    await settle();
    expect(shell.shown()).toBe('menu');
    expect(hash).toBe('#menu');
    typeHash('#nothing');
    await settle();
    expect(hash).toBe('#menu');
  });
});

describe('the focus, Escape and the live region', () => {
  for (const [button, screen] of [['design', 'design'], ['skills', 'skills'], ['notes', 'notes'], ['years', 'restore'], ['menu', 'menu']] as const) {
    it(`${screen}, opened from the strip, takes the focus; Escape closes it from wherever the focus is, and the focus is back on its button`, async () => {
      const h = harness();
      const controller = await started(h, 12);
      const { shell, host } = mount(recorded(controller));
      await settle();
      await readCommission(host);
      const opener = one(host, `.hud-buttons [data-focus="${button}"]`);
      opener.focus();
      opener.click();
      await settle();
      expect(shell.shown()).toBe(screen);
      expect(inside(screenNode(host, screen))).toBe(true);
      // The focus on nothing in particular: Escape still closes the screen.
      fakeDocument.activeElement = fakeDocument.body;
      pressKey('Escape');
      await settle();
      expect(shell.shown()).toBe('play');
      expect(fakeDocument.activeElement === one(host, `.hud-buttons [data-focus="${button}"]`)).toBe(true);
      expect(one(host, '[data-live="shell"]').textContent).toBe(t('ui.rt.shell.play'));
    });
  }

  it('the design opened from the failure’s "Correct the design" takes the focus on its way back, and Escape closes it', async () => {
    const h = harness({ testCampaignOverStoredText: carried('stage_end') });
    const controller = await started(h);
    await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_material: 'any_wood' } });
    const { shell, host } = mount(recorded(controller));
    await settle();
    await readCommission(host);
    await stepThrough(controller, 1);
    await settle();
    one(host, '.rt-overlay [data-focus="restore:stay"]').click();
    await settle();
    expect(shell.shown()).toBe('design');
    expect(fakeDocument.activeElement === one(host, '.design-screen .step-back')).toBe(true);
    expect(fakeDocument.documentElement.classList.contains('design-page')).toBe(true);
    pressKey('Escape');
    await settle();
    expect(shell.shown()).toBe('play');
    // The design's page class goes with it.
    expect(fakeDocument.documentElement.classList.contains('design-page')).toBe(false);
  });

  it('the options go back to the menu with the focus on "Options"; the notes opened from the title go back to the title, on "Notes"', async () => {
    const h = harness();
    const controller = await started(h, 12);
    const { shell, host } = mount(recorded(controller));
    await settle();
    await readCommission(host);
    shell.open('menu');
    await settle();
    // (A press focuses the button it presses, as in the browser.)
    one(host, '[data-role="options"]').focus();
    one(host, '[data-role="options"]').click();
    await settle();
    expect(shell.shown()).toBe('options');
    expect(inside(screenNode(host, 'options'))).toBe(true);
    one(host, '.aside-options [data-role="back"]').click();
    await settle();
    expect(shell.shown()).toBe('menu');
    expect(fakeDocument.activeElement === one(host, '[data-role="options"]')).toBe(true);
    // The earlier years from the menu, cancelled: back on the menu's button.
    one(host, '[data-role="restore"]').focus();
    one(host, '[data-role="restore"]').click();
    await settle();
    expect(shell.shown()).toBe('restore');
    one(host, '.aside-restore [data-role="back"]').click();
    await settle();
    expect(shell.shown()).toBe('menu');
    expect(fakeDocument.activeElement === one(host, '[data-role="restore"]')).toBe(true);
    // The notes from the title of a game loaded: back to the title.
    for (const s of live.splice(0)) s.dispose();
    const loaded = mount(recorded(await started(harness({ campaignText: h.campaign.peek() }), 99)), { titleFirst: true });
    await settle();
    expect(loaded.shell.shown()).toBe('menu');
    // The title is said by the game's title, not as the game menu.
    one(loaded.host, '[data-role="notes"]').focus();
    one(loaded.host, '[data-role="notes"]').click();
    await settle();
    expect(loaded.shell.shown()).toBe('notes');
    expect(one(loaded.host, '[data-live="shell"]').textContent).toBe(t('ui.notes.heading'));
    pressKey('Escape');
    await settle();
    expect(loaded.shell.shown()).toBe('menu');
    expect(fakeDocument.activeElement === one(loaded.host, '[data-role="notes"]')).toBe(true);
    expect(one(loaded.host, '[data-live="shell"]').textContent).toBe(t('ui.game_title'));
    // Escape on the title of a game not yet entered goes nowhere.
    pressKey('Escape');
    await settle();
    expect(loaded.shell.shown()).toBe('menu');
  });

  it('the live region says a screen once when it changes, not when the status changes under the same screen', async () => {
    const h = harness({ testCampaignOverStoredText: carried('stage_end') });
    const controller = await started(h);
    await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_material: 'any_wood' } });
    const { host } = mount(recorded(controller));
    await settle();
    const liveRegion = one(host, '[data-live="shell"]');
    // When the page opens, nothing is said by the shell.
    expect(liveRegion.textContent).toBe('');
    await stepThrough(controller, 1);
    await settle();
    expect(controller.status().kind).toBe('failed');
    expect(liveRegion.textContent).toBe('');
  });

  it('"Continue" on the title over a complete game that was loaded opens its closing (step 32c: before, the button did nothing)', async () => {
    const loaded = mount(recorded(await started(harness({ campaignText: fixtureRecord('complete') }))), { titleFirst: true });
    await settle();
    expect(loaded.shell.shown()).toBe('menu');
    one(loaded.host, '[data-role="continue"]').click();
    await settle();
    expect(loaded.shell.shown()).toBe('complete');
    expect(one(loaded.host, '[data-page]').dataset['page']).toBe('event');
  });

  it('back from the menu opened by "To the title" reopens the closing on its second panel with the focus on "To the title" (step 32b, phase 7)', async () => {
    const h = harness({ testCampaignOverStoredText: carried('complete') });
    const controller = await started(h);
    const { shell, host } = mount(recorded(controller));
    await settle();
    expect(shell.shown()).toBe('complete');
    expect(one(host, '[data-page]').dataset['page']).toBe('event');
    one(host, '[data-role="next"]').click();
    expect(one(host, '[data-page]').dataset['page']).toBe('did_so');
    one(host, '[data-role="title"]').focus();
    one(host, '[data-role="title"]').click();
    await settle();
    expect(shell.shown()).toBe('menu');
    pressKey('Escape');
    await settle();
    expect(shell.shown()).toBe('complete');
    expect(one(host, '[data-page]').dataset['page']).toBe('did_so');
    expect(fakeDocument.activeElement === one(host, '[data-role="title"]')).toBe(true);
  });

  it('under the closing the play screen’s keys do nothing: "3" sets no speed, Space does not resume', async () => {
    const h = harness({ testCampaignOverStoredText: carried('complete') });
    const controller = await started(h);
    const { shell } = mount(recorded(controller));
    await settle();
    expect(shell.shown()).toBe('complete');
    sent = [];
    fakeDocument.activeElement = fakeDocument.body;
    pressKey('3');
    pressKey(' ');
    await settle();
    expect(sent).toEqual([]);
    expect(controller.clock().speed).toBe(1);
  });
});

describe('the play screen of a game, and the language', () => {
  it('a new game from the menu brings a new play screen: the old one’s dismissed notice is back', async () => {
    const h = harness();
    const controller = await started(h, 12);
    const { shell, host } = mount(recorded(controller));
    await settle();
    await readCommission(host);
    const focusNotice = (): FakeElement | null => host.querySelector('.rt-notice[data-notice="focus"]');
    focusNotice()?.querySelectorAll('button').find((b) => b.textContent === t('ui.hud.dismiss'))?.click();
    await settle();
    expect(focusNotice() !== null).toBe(false);
    const old = shell.play();
    shell.open('menu');
    await settle();
    one(host, '[data-role="new_game"]').click();
    await settle();
    one(host, '[data-role="confirm_new"]').click();
    await settle();
    expect(shell.shown()).toBe('play');
    expect(shell.play() === old).toBe(false);
    await readCommission(host);
    expect(focusNotice() !== null).toBe(true);
  });

  it('after a change of language every part of the play screen is in the new language', async () => {
    const h = harness();
    const controller = await started(h, 12);
    const { shell, host } = mount(recorded(controller));
    await settle();
    await readCommission(host);
    const parts = (): string[] => [
      one(host, '.rt-member[data-member="noah_wife"] .rt-name').textContent,
      one(host, '.hud-buttons [data-focus="design"]').getAttribute('aria-label') ?? '',
      one(host, '.rt-pause').textContent,
      one(host, '.rt-notice[data-notice="focus"]').textContent,
    ];
    const english = parts();
    shell.open('options');
    await settle();
    one(host, '[data-role="lang-de"]').click();
    await settle();
    one(host, '.aside-options [data-role="back"]').click();
    await settle();
    expect(shell.shown()).toBe('play');
    const german = parts();
    expect(german).toEqual([t('member.noah_wife'), t('ui.bar.design'), expect.stringContaining(t('ui.rt.time.resume')), expect.stringContaining(t('ui.rt.notice.open_skills'))]);
    for (let i = 0; i < english.length; i++) expect(german[i]).not.toBe(english[i]);
  });
});

describe('the earlier years offer the start of this season (rules section 13)', () => {
  it('the season’s row comes first; choosing it asks, No sends nothing, Yes sends return_to the season and the game stands at its start, paused', async () => {
    const h = harness();
    const controller = await started(h, 12);
    await stepThrough(controller, rt.SEASON_TICKS + 40);
    await controller.dispatch({ type: 'pause' });
    const view = controller.view();
    expect(view?.season).toBe('growing');
    const { shell, host } = mount(recorded(controller));
    await settle();
    shell.open('restore');
    await settle();
    const restore = one(host, '.aside-restore');
    const row = one(restore, '[data-role="season"]');
    expect(row.textContent).toBe(t('ui.rt.restore.season', { season: t('season.growing'), year: 1 }));
    // First among the rows, and it has the focus.
    expect(fakeDocument.activeElement === row).toBe(true);
    sent = [];
    row.click();
    await settle();
    expect(one(restore, '.restore-warning').textContent).toBe(t('ui.rt.restore.season_warning', { season: t('season.growing'), year: 1 }));
    one(restore, '[data-role="cancel"]').click();
    await settle();
    expect(sent).toEqual([]);
    expect(fakeDocument.activeElement === one(restore, '[data-role="season"]')).toBe(true);
    one(restore, '[data-role="season"]').click();
    await settle();
    one(restore, '[data-role="confirm"]').click();
    await settle();
    expect(sent).toEqual([{ type: 'return_to', point: { kind: 'season' }, token: undefined }]);
    expect(controller.view()?.tick).toBe(rt.SEASON_TICKS);
    expect(controller.clock().running).toBe(false);
    expect(shell.shown()).toBe('play');
  });

  it('the completed campaign’s return to the season carries the stored game’s token', async () => {
    const h = harness({ testCampaignOverStoredText: carried('complete') });
    const controller = await started(h);
    await controller.flush();
    const stored = controller.stored();
    const { shell, host } = mount(recorded(controller));
    await settle();
    shell.open('restore');
    await settle();
    one(host, '[data-role="season"]').click();
    await settle();
    sent = [];
    one(host, '[data-role="confirm"]').click();
    await settle();
    expect(sent).toEqual([{ type: 'return_to', point: { kind: 'season' }, token: stored.state === 'present' ? stored.token : 'none' }]);
  });
});
