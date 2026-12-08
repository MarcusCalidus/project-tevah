import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RtController } from '../../../src/app/rt-interface.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import { unityKey } from '../../../src/i18n/keys.ts';
import { harness, started } from '../app/rt/helpers.ts';
import type { Harness } from '../app/rt/helpers.ts';
import { fakeDocument, installFakeDom, pressKey, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The play screen of the game in real time (src/ui/rt/screen.ts) on a stand-in document (fake-dom.ts), driven by the real controller on
 * the controller's test harness: built once, updated in place while time runs, so that the focus, a scrolled card and an open panel
 * survive every tick. screen.ts is type-checked with the DOM's types (tsconfig.app.json); the unit tests' project has none, so the module
 * is loaded from a computed address and typed here by hand.
 */
interface ScreenModule {
  mountRtScreen(host: unknown, deps: { controller: RtController; size: () => { width: number; height: number } }): { root: FakeElement; dispose(): void };
}
const MODULE = '../../../src/ui/rt/screen.ts';
let mountRtScreen: ScreenModule['mountRtScreen'];
beforeAll(async () => {
  installFakeDom();
  ({ mountRtScreen } = (await import(/* @vite-ignore */ MODULE)) as ScreenModule);
});

let h: Harness;
let controller: RtController;
let root: FakeElement;
let dispose: () => void;

beforeEach(async () => {
  installFakeDom();
  setLanguage('en');
  h = harness();
  controller = await started(h, 12);
  const host = fakeDocument.createElement('div');
  fakeDocument.body.append(host);
  ({ root, dispose } = mountRtScreen(host, { controller, size: () => ({ width: 1440, height: 900 }) }));
});

afterEach(() => {
  dispose();
  controller.dispose();
  removeFakeDom();
});

const q = (selector: string): FakeElement => {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`nothing matches ${selector}`);
  return node;
};
/** Lets the promises of a click (an action sent to the controller) settle. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
/** Closes the panel that stands with its own button, until none stands. */
async function closePanels(): Promise<void> {
  for (let i = 0; i < 10 && root.dataset['panel']; i++) {
    q('.rt-overlay .sheet-foot .btn-primary').click();
    await settle();
  }
  expect(root.dataset['panel']).toBe('');
}

describe('at tick 0', () => {
  it('shows the commission over the screen, the family, unity as a word and why the game is paused', () => {
    expect(root.dataset['panel']).toBe('commission');
    expect(root.querySelectorAll('.rt-member')).toHaveLength(8);
    const unity = q('.hud-unity b').textContent;
    expect(unity).toBe(t(unityKey(controller.view()!.unity)));
    // Unity is a word: no number anywhere in its button or in the card it opens.
    q('.hud-unity').click();
    expect(q('.hud-unity').textContent).not.toMatch(/\d/);
    expect(q('.hud-popover-host').textContent).not.toMatch(/\d/);
    expect(q('.rt-why').textContent).toBe(t('ui.rt.paused.start'));
    expect(controller.clock().running).toBe(false);
  });
});

describe('updates in place', () => {
  it('keeps every node, the focus, an open panel and its scroll place through 600 ticks of time', async () => {
    await closePanels();
    await controller.step(1);
    await settle();
    await closePanels();
    // Shem's panel, scrolled down, with the focus on one of its buttons.
    q('.rt-member[data-member="shem"]').click();
    await settle();
    const body = q('.rt-side .rt-side-body');
    body.scrollTop = 120;
    const button = q('.rt-side [data-focus="role:feller"]');
    button.focus();
    const before = new Set(root.all());
    await controller.dispatch({ type: 'set_speed', speed: 4 });
    await controller.dispatch({ type: 'resume' });
    await settle();
    const started = controller.view()?.tick ?? 0;
    let frames = 0;
    let timeCalls = 0;
    const stop = controller.subscribeTime(() => timeCalls++);
    while ((controller.view()?.tick ?? 0) < started + 600 && frames < 5000) {
      h.advance(100);
      frames++;
    }
    stop();
    expect((controller.view()?.tick ?? 0) - started).toBeGreaterThanOrEqual(600);
    expect(controller.clock().running).toBe(true);
    expect(timeCalls).toBeGreaterThan(100);
    // No node of the screen was built again: each that stood before still stands where it stood (notices may have come beside them).
    const gone = [...before].filter((node) => !root.contains(node));
    expect(gone.map((node) => node.className)).toEqual([]);
    expect(fakeDocument.activeElement).toBe(button);
    expect(body.scrollTop).toBe(120);
    expect(q('.rt-side').hidden).toBe(false);
    expect(q('.rt-member[data-member="shem"]').getAttribute('aria-pressed')).toBe('true');
    // The time bar says the time in words that changed in place.
    expect(q('.rt-calendar .visually-hidden').textContent).toContain(t('ui.hud.year', { year: 1 }).split(' ')[0] ?? '');
  });
});

describe('the keyboard', () => {
  it('Space pauses and resumes with the focus on no control, 1 to 3 choose a speed, and Escape closes and gives the focus back', async () => {
    await closePanels();
    await controller.step(1);
    await settle();
    await closePanels();
    fakeDocument.activeElement = fakeDocument.body;
    pressKey('3');
    await settle();
    expect(controller.clock().speed).toBe(4);
    expect(controller.clock().running).toBe(false);
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(true);
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(false);
    expect(controller.clock().pausedBy.map((p) => p.cause)).toEqual(['player']);
    // Space on a button is the button's.
    const tile = q('.rt-member[data-member="ham"]');
    tile.focus();
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(false);
    tile.click();
    await settle();
    expect(q('.rt-side').hidden).toBe(false);
    expect(root.dataset['side']).toBe('member');
    pressKey('Escape');
    await settle();
    expect(root.dataset['side']).toBe('');
    expect(fakeDocument.activeElement).toBe(tile);
  });
});

describe('the season in a few lines', () => {
  it('stands when the game paused at a season\'s end, holds no count, and closing it does not start time', async () => {
    await closePanels();
    await controller.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    let left = 400;
    while (left > 0 && !controller.clock().pausedBy.some((p) => p.cause === 'season_end')) {
      const result = await controller.step(left);
      left -= result.ran;
      if (result.ran === 0) break;
    }
    await settle();
    // The event's panel of the first tick stands first; then the season's.
    for (let i = 0; i < 5 && root.dataset['panel'] === 'event'; i++) {
      q('.rt-overlay .sheet-foot .btn-primary').click();
      await settle();
    }
    expect(root.dataset['panel']).toBe('season');
    const lines = root.querySelectorAll('.rt-season-lines li').map((li) => li.textContent);
    expect(lines.length).toBeGreaterThan(0);
    expect(new Set(lines).size).toBe(lines.length);
    for (const line of lines) expect(line).not.toMatch(/\d/);
    q('.rt-overlay .sheet-foot .btn-primary').click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    expect(controller.clock().running).toBe(false);
  });
});
