import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RtController, ShortSound } from '../../../src/app/rt-interface.ts';
import { setLanguage } from '../../../src/i18n/index.ts';
import { harness, started } from '../app/rt/helpers.ts';
import { fakeDocument, installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The short sounds and the narration's switch of the game in real time (step 30) on the stand-in document (fake-dom.ts), driven by the
 * real controller on its test harness: the stroke for an order given by its button on the play screen, and the narration's switch in the
 * options with its line. The modules are loaded from a computed address, as rt-screen.test.ts does.
 */
interface Modules {
  screen: { mountRtScreen(host: unknown, deps: { controller: RtController; size: () => { width: number; height: number }; sound?: (id: ShortSound) => void }): { root: FakeElement; dispose(): void } };
  options: {
    mountOptions(host: unknown, deps: { controller: RtController; sound: boolean; onSound(on: boolean): void; narration?: boolean; onNarration?(on: boolean): void; onLanguage(l: string): void; onBack(): void }): { dispose(): void };
  };
}
let modules: Modules;
beforeAll(async () => {
  installFakeDom();
  const load = async <K extends keyof Modules>(path: string): Promise<Modules[K]> => (await import(/* @vite-ignore */ path)) as Modules[K];
  modules = { screen: await load<'screen'>('../../../src/ui/rt/screen.ts'), options: await load<'options'>('../../../src/ui/rt/options.ts') };
});

let controller: RtController;
const disposers: (() => void)[] = [];
beforeEach(async () => {
  installFakeDom();
  setLanguage('en');
  controller = await started(harness(), 12);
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
const one = (root: FakeElement, selector: string): FakeElement => {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`nothing matches ${selector}`);
  return node;
};

describe('the stroke for an order, given by its button', () => {
  it('sounds once for a role given, and none where the button only opens the list of places (the same role again)', async () => {
    const strokes: ShortSound[] = [];
    const { root, dispose } = modules.screen.mountRtScreen(host(), { controller, size: () => ({ width: 1440, height: 900 }), sound: (id) => strokes.push(id) });
    disposers.push(dispose);
    for (let i = 0; i < 12 && root.dataset['panel']; i++) {
      one(root, '.rt-overlay [data-focus="panel-close"], .rt-overlay [data-focus="commission-next"]').click();
      await settle();
    }
    one(root, '.rt-member[data-member="noah"]').click();
    await settle();
    one(root, '.rt-side [data-focus="role:farmer"]').click();
    await settle();
    expect(controller.view()?.members.find((m) => m.id === 'noah')?.role).toBe('farmer');
    expect(strokes).toEqual(['sound.order_given']);
    one(root, '.rt-side [data-focus="role:farmer"]').click();
    await settle();
    expect(strokes).toEqual(['sound.order_given']);
  });
});

describe('the narration\'s switch in the options', () => {
  it('stands only where the shell hands it in, with its line, and its state word hidden from a screen reader (aria-checked carries it)', async () => {
    const without = host();
    disposers.push(modules.options.mountOptions(without, { controller, sound: true, onSound: () => undefined, onLanguage: () => undefined, onBack: () => undefined }).dispose);
    expect(without.querySelector('[data-option="narration"]')).toBeNull();
    const turned: boolean[] = [];
    const withIt = host();
    disposers.push(modules.options.mountOptions(withIt, { controller, sound: true, onSound: () => undefined, narration: true, onNarration: (on) => turned.push(on), onLanguage: () => undefined, onBack: () => undefined }).dispose);
    const panel = one(withIt, '[data-option="narration"]');
    const toggle = one(panel, '[data-role="option-narration"]');
    const line = one(panel, '.rt-option-line');
    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.getAttribute('aria-describedby')).toBe(line.id);
    expect(line.textContent).toBe('A voice reads the opening and the story scenes aloud. The instructions for the ark are only shown, never read aloud.');
    expect(one(toggle, '.rt-switch-state').getAttribute('aria-hidden')).toBe('true');
    toggle.click();
    await settle();
    expect(turned).toEqual([false]);
    expect(one(withIt, '[data-role="option-narration"]').getAttribute('aria-checked')).toBe('false');
  });
});
