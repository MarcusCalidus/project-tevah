import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { tokenOf } from '../../../src/app/controller/slot.ts';
import type { RtController, RtControllerAction } from '../../../src/app/rt-interface.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import { rt } from '../../../src/sim/index.ts';
import type { SectionId } from '../../../src/sim/index.ts';
import { SAVE_3, carried, harness, started, stepThrough } from '../app/rt/helpers.ts';
import type { Harness } from '../app/rt/helpers.ts';
import { fakeDocument, installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The parts of step 29c on a stand-in document (fake-dom.ts), driven by the real controller on its test harness: the strip's round buttons
 * and the notices open the other screens through the shell's seam (`openScreen`), the failure of a design that does not match opens the
 * design at its section, the options' switches and the switch in the notice of a carried-over game show the same state at every moment
 * and only the player's press changes it, and the menu deletes a kept game of the turn-based version only after its question, with its
 * token. The modules are type-checked with the DOM's types (tsconfig.app.json) and loaded here from a computed address (as rt-screen.test.ts).
 */
type OpenScreen = (screen: string, section?: SectionId) => void;
interface Modules {
  screen: { mountRtScreen(host: unknown, deps: { controller: RtController; size: () => { width: number; height: number }; openScreen?: OpenScreen }): { root: FakeElement; dispose(): void } };
  options: { mountOptions(host: unknown, deps: { controller: RtController; sound: boolean; onSound(on: boolean): void; onLanguage(l: string): void; onBack(): void }): { dispose(): void } };
  menu: { buildMenuExtra(deps: { controller: RtController; onOptions(): void; onDone(action: RtControllerAction): void }): { node: FakeElement; dispose(): void } };
}
const load = async <K extends keyof Modules>(path: string): Promise<Modules[K]> => (await import(/* @vite-ignore */ path)) as Modules[K];
let modules: Modules;
beforeAll(async () => {
  installFakeDom();
  modules = {
    screen: await load<'screen'>('../../../src/ui/rt/screen.ts'),
    options: await load<'options'>('../../../src/ui/rt/options.ts'),
    menu: await load<'menu'>('../../../src/ui/rt/menu.ts'),
  };
});

let h: Harness;
let controller: RtController;
let opened: [string, SectionId | undefined][];
const disposers: (() => void)[] = [];

beforeEach(() => {
  installFakeDom();
  setLanguage('en');
  opened = [];
});
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  controller.dispose();
  removeFakeDom();
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
function host(): FakeElement {
  const node = fakeDocument.createElement('div');
  fakeDocument.body.append(node);
  return node;
}
function mountScreen(size = { width: 1440, height: 900 }): FakeElement {
  const { root, dispose } = modules.screen.mountRtScreen(host(), { controller, size: () => size, openScreen: (screen, section) => opened.push([screen, section]) });
  disposers.push(dispose);
  return root;
}
const one = (root: FakeElement, selector: string): FakeElement => {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`nothing matches ${selector}`);
  return node;
};
/** The panel's own button, until no panel stands (the commission is read to its end). */
async function closePanels(root: FakeElement): Promise<void> {
  for (let i = 0; i < 12 && root.dataset['panel']; i++) {
    one(root, '.rt-overlay [data-focus="panel-close"], .rt-overlay [data-focus="commission-next"]').click();
    await settle();
  }
}

describe('the strip and the notices open the other screens', () => {
  it('the round buttons open the design, the skills, the notes, the earlier years and the menu, and a narrow window has them in its "more" card', async () => {
    h = harness();
    controller = await started(h, 12);
    const root = mountScreen();
    await closePanels(root);
    for (const [focus, screen] of [['design', 'design'], ['skills', 'skills'], ['notes', 'notes'], ['years', 'restore'], ['menu', 'menu']] as const) {
      one(root, `.hud-buttons [data-focus="${focus}"]`).click();
      expect(opened.at(-1)).toEqual([screen, undefined]);
    }
    for (const dispose of disposers.splice(0)) dispose();
    const narrow = mountScreen({ width: 500, height: 800 });
    await closePanels(narrow);
    expect(narrow.querySelectorAll('.hud-buttons .hud-round').map((b) => b.dataset['focus'])).toEqual(['design', 'more']);
    one(narrow, '.hud-buttons [data-focus="more"]').click();
    await settle();
    expect(narrow.querySelectorAll('.more-row').map((b) => b.dataset['focus'])).toEqual(['more-skills', 'more-notes', 'more-years', 'more-menu']);
    one(narrow, '[data-focus="more-skills"]').click();
    expect(opened.at(-1)).toEqual(['skills', undefined]);
  });

  it('the notice that a part of the design is needed opens the design at that part, and "no skill in focus" opens the skills', async () => {
    h = harness();
    controller = await started(h, 12);
    const root = mountScreen();
    await closePanels(root);
    const design = one(root, '.rt-notice[data-notice="design:hull"]');
    const openDesign = design.querySelectorAll('button').find((b) => b.textContent === t('ui.plan.open_design'));
    openDesign?.click();
    expect(opened).toEqual([['design', 'hull']]);
    const skills = one(root, '.rt-notice[data-notice="focus"]');
    skills.querySelectorAll('button').find((b) => b.textContent === t('ui.rt.notice.open_skills'))?.click();
    expect(opened.at(-1)).toEqual(['skills', undefined]);
  });

  it('after a design that does not match, "Correct the design" opens the design at that section, and so does the notice that stands', async () => {
    // A frame two beams from done (the fixture `stage_end` carried over), with the hull's wood changed: the next tick finds the mismatch.
    h = harness({ testCampaignOverStoredText: carried('stage_end') });
    controller = await started(h);
    expect((await controller.dispatch({ type: 'set_design', section: 'hull', values: { hull_material: 'any_wood' } })).ok).toBe(true);
    const root = mountScreen();
    await closePanels(root);
    await stepThrough(controller, 1);
    await settle();
    expect(controller.failure()?.failure).toEqual({ id: 'design_mismatch', params: { section: 'hull' } });
    expect(root.dataset['panel']).toBe('failure');
    const correct = one(root, '.rt-overlay [data-focus="restore:stay"]');
    expect(correct.textContent).toBe(t('ui.rt.failure.to_design'));
    correct.click();
    await settle();
    expect(opened).toEqual([['design', 'hull']]);
    // The panel is closed, the game stays where it went back to, paused, and the notice leads to the design again.
    expect(root.dataset['panel']).toBe('');
    expect(controller.clock().running).toBe(false);
    one(root, '.rt-notice[data-notice="design_fix:hull"] button').click();
    expect(opened.at(-1)).toEqual(['design', 'hull']);
  });
});

describe('the pause at a season’s end in the options and in the notice of a carried-over game', () => {
  it('shows the same state in both at every moment, and only the player’s press changes it', async () => {
    h = harness({ campaignText: SAVE_3 });
    controller = await started(h);
    const root = mountScreen();
    const optionsHost = host();
    disposers.push(modules.options.mountOptions(optionsHost, { controller, sound: true, onSound: () => undefined, onLanguage: () => undefined, onBack: () => undefined }).dispose);
    await settle();
    const inNotice = (): string | null => one(root, '.rt-notice[data-notice="carried"] [aria-pressed]').getAttribute('aria-pressed');
    const inOptions = (): string | null => one(optionsHost, '[data-role="option-pause_at_season_end"]').getAttribute('aria-checked');
    const same = (on: boolean): void => {
      expect(controller.options().pause_at_season_end).toBe(on);
      expect(inNotice()).toBe(String(on));
      expect(inOptions()).toBe(String(on));
    };
    // Off for a new player (decision 200): nothing switched it on, not the carry-over, not the notice.
    same(false);
    expect(h.options.pauseAtSeasonEnd).toBeUndefined();
    // The notice's switch: both show it on.
    one(root, '.rt-notice[data-notice="carried"] [aria-pressed]').click();
    await settle();
    same(true);
    // The options' switch: both show it off again.
    one(optionsHost, '[data-role="option-pause_at_season_end"]').click();
    await settle();
    same(false);
    // Nothing else switches it on: reading on, pausing, resuming, dismissing the notice, a season's end, the other switch.
    await closePanels(root);
    await controller.dispatch({ type: 'resume' });
    await controller.dispatch({ type: 'pause' });
    one(optionsHost, '[data-role="option-pause_on_alert"]').click();
    await settle();
    await stepThrough(controller, 400);
    await settle();
    expect(controller.options().pause_at_season_end).toBe(false);
    expect(inOptions()).toBe('false');
    expect(inNotice()).toBe('false');
    expect(controller.options().pause_on_alert).toBe(false);
    one(root, '.rt-notice[data-notice="carried"] .btn-primary').click();
    await settle();
    expect(controller.rtNotice()).toBeNull();
    expect(controller.options().pause_at_season_end).toBe(false);
    expect(inOptions()).toBe('false');
  });
});

describe('the menu', () => {
  it('deletes a kept game of the turn-based version only after its question, with the token of exactly that text', async () => {
    const other = SAVE_3.replace('"seed":5', '"seed":7');
    h = harness({ campaignText: SAVE_3 });
    h.kept.texts[0] = other;
    h.kept.texts[1] = SAVE_3;
    controller = await started(h);
    await controller.flush();
    const sent: RtControllerAction[] = [];
    const extra = modules.menu.buildMenuExtra({ controller, onOptions: () => undefined, onDone: (action) => sent.push(action) });
    disposers.push(extra.dispose);
    host().append(extra.node);
    await settle();
    const lines = extra.node.querySelectorAll('.rt-kept-game p').map((p) => p.textContent);
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).toMatch(/^Kept game: year \d+, \w+\.$/);
    // The first press only asks.
    one(extra.node, '[data-role="delete_kept-1"]').click();
    await settle();
    expect(h.kept.texts.filter((text) => text !== null)).toHaveLength(2);
    expect(one(extra.node, '.rt-menu-ask h2').textContent).toBe(t('ui.rt.kept.ask_heading'));
    // No: nothing is deleted.
    one(extra.node, '[data-role="delete_kept-1-cancel"]').click();
    await settle();
    expect(extra.node.querySelector('.rt-menu-ask')).toBeNull();
    expect(sent).toEqual([]);
    // Yes: exactly the second kept text is deleted, by its token.
    one(extra.node, '[data-role="delete_kept-1"]').click();
    await settle();
    one(extra.node, '[data-role="delete_kept-1-confirm"]').click();
    await settle();
    expect(sent).toEqual([{ type: 'delete_kept', token: tokenOf(SAVE_3) }]);
    expect(h.kept.texts.filter((text) => text !== null)).toEqual([other]);
    expect(extra.node.querySelectorAll('.rt-kept-game')).toHaveLength(1);
  });

  it('deletes the saved game only after its question, with its token, and says that the game being played ends with it', async () => {
    h = harness();
    controller = await started(h, 12);
    await controller.flush();
    const sent: RtControllerAction[] = [];
    const extra = modules.menu.buildMenuExtra({ controller, onOptions: () => undefined, onDone: (action) => sent.push(action) });
    disposers.push(extra.dispose);
    host().append(extra.node);
    // No kept games: no list.
    expect(extra.node.querySelector('.rt-kept')).toBeNull();
    one(extra.node, '[data-role="delete_saved"]').click();
    await settle();
    const ask = one(extra.node, '.rt-menu-ask');
    expect(ask.querySelectorAll('p').map((p) => p.textContent)).toEqual([t('ui.title.stored_game', { year: 1, season: t('season.sowing') }), t('ui.rt.menu.delete_ends'), t('ui.rt.menu.delete_warning')]);
    expect(controller.view()).not.toBeNull();
    one(extra.node, '[data-role="delete_saved-confirm"]').click();
    await settle();
    const stored = h.campaign.peek();
    expect(stored).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.type).toBe('delete_save');
    expect(controller.status().kind).toBe('no_campaign');
  });
});

describe('step 29c’s cures on the stand-in document', () => {
  it('a panel that holds the game closes the strip’s "more" card, which would stand under it and take no click', async () => {
    h = harness();
    controller = await started(h, 12);
    const narrow = mountScreen({ width: 500, height: 800 });
    await closePanels(narrow);
    one(narrow, '.hud-buttons [data-focus="more"]').click();
    await settle();
    expect(narrow.dataset['popover']).toBe('true');
    expect(narrow.querySelectorAll('.more-row')).toHaveLength(4);
    // The first tick tells that the hull's design is needed: its panel holds the game.
    await stepThrough(controller, 1);
    await settle();
    expect(narrow.dataset['panel']).toBe('event');
    expect(narrow.dataset['popover']).toBe('false');
    expect(narrow.querySelectorAll('.more-row')).toHaveLength(0);
    expect(one(narrow, '.hud-buttons [data-focus="more"]').getAttribute('aria-expanded')).toBe('false');
  });

  it('a switch of the options is named by its name only: the state word is hidden, aria-checked carries the state', async () => {
    h = harness();
    controller = await started(h, 12);
    const optionsHost = host();
    disposers.push(modules.options.mountOptions(optionsHost, { controller, sound: true, onSound: () => undefined, onLanguage: () => undefined, onBack: () => undefined }).dispose);
    for (const option of ['pause_on_alert', 'pause_at_season_end']) {
      const toggle = one(optionsHost, `[data-role="option-${option}"]`);
      expect(toggle.getAttribute('role')).toBe('switch');
      expect(one(toggle, '.rt-switch-state').getAttribute('aria-hidden')).toBe('true');
      expect(one(toggle, '.rt-switch-name').getAttribute('aria-hidden')).toBeNull();
    }
  });

  it('the question before deleting the saved game falls when the stored game changes under it, so that Yes never deletes another text', async () => {
    h = harness();
    controller = await started(h, 12);
    await controller.flush();
    const sent: RtControllerAction[] = [];
    const extra = modules.menu.buildMenuExtra({ controller, onOptions: () => undefined, onDone: (action) => sent.push(action) });
    disposers.push(extra.dispose);
    host().append(extra.node);
    const before = controller.stored();
    one(extra.node, '[data-role="delete_saved"]').click();
    await settle();
    expect(extra.node.querySelector('[data-role="delete_saved-confirm"]') !== null).toBe(true);
    // The game runs on to the next season's start, a save moment: another text is stored.
    await stepThrough(controller, 2 * rt.SEASON_TICKS);
    await controller.flush();
    // Anything that has the menu drawn again (here a switch of the options).
    await controller.dispatch({ type: 'set_option', option: 'pause_on_alert', on: false });
    await settle();
    const after = controller.stored();
    expect(after.state === 'present' && before.state === 'present' && after.token !== before.token).toBe(true);
    expect(extra.node.querySelector('[data-role="delete_saved-confirm"]') !== null).toBe(false);
    expect(extra.node.querySelector('[data-role="delete_saved"]') !== null).toBe(true);
    expect(sent).toEqual([]);
  });
});
