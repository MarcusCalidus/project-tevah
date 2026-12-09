import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { allChecked, forceChecked } from '../../../src/content/index.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import type { Stored } from '../../../src/app/controller-interface.ts';
import { FakeEvent, fakeDocument, installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The title screen (src/ui/title/screen.ts) and its credits (src/ui/credits/screen.ts) on a stand-in document (fake-dom.ts): the plaque
 * with both forms of the prototype notice (decision 151), with and without a saved game; the picture, and the picture drawn in code when
 * the file cannot be loaded; the credits opened and closed by pointer and by Escape, with the focus back on the button that opened them.
 * The modules are type-checked with the DOM's types (tsconfig.app.json); the unit tests' project has none, so they are loaded from a
 * computed address and typed here by hand. How the picture and the plaque share a window is tested in title-backdrop.test.ts.
 */
interface TitleDeps {
  mode: 'start' | 'menu';
  current(): null;
  stored(): Stored;
  notice(): null;
  saving(): 'ok' | 'unavailable';
  sound: boolean;
  onSound(on: boolean): void;
  onLanguage(language: 'en' | 'de'): void;
  dispatch(action: unknown): Promise<{ ok: true }>;
  onPlay(): void;
  onBack?(): void;
  onNotes(): void;
  credits?: boolean;
}
interface TitleModule {
  mountTitle(host: unknown, deps: TitleDeps): { dispose(): void };
}
interface BackdropModule {
  resetTitleBackdrop(): void;
  TITLE_PICTURE_URL: string;
}
const TITLE = '../../../src/ui/title/screen.ts';
const BACKDROP = '../../../src/ui/title/backdrop.ts';
let mountTitle: TitleModule['mountTitle'];
let backdrop: BackdropModule;

beforeAll(async () => {
  installFakeDom();
  ({ mountTitle } = (await import(/* @vite-ignore */ TITLE)) as TitleModule);
  backdrop = (await import(/* @vite-ignore */ BACKDROP)) as BackdropModule;
});
afterAll(() => removeFakeDom());

const empty: Stored = { state: 'empty' };
const saved: Stored = { state: 'present', token: 'T', kind: 'readable', turn: 4, year: 2 } as Stored;

let root: FakeElement;
let dispose: () => void;
let played = 0;

function mount(over: Partial<TitleDeps> = {}): void {
  const host = fakeDocument.createElement('div');
  fakeDocument.body.append(host);
  played = 0;
  ({ dispose } = mountTitle(host, {
    mode: 'start',
    current: () => null,
    stored: () => empty,
    notice: () => null,
    saving: () => 'ok',
    sound: true,
    onSound: () => undefined,
    onLanguage: () => undefined,
    dispatch: () => Promise.resolve({ ok: true }),
    onPlay: () => (played += 1),
    onNotes: () => undefined,
    ...over,
  }));
  root = host.querySelector('.aside-title') as FakeElement;
}

const text = (selector: string): string | undefined => root.querySelector(selector)?.textContent;
const roles = (): string[] => root.querySelectorAll('.title-plaque button').map((b) => b.dataset['role'] ?? '');

beforeEach(() => {
  installFakeDom();
  backdrop.resetTitleBackdrop();
  setLanguage('en');
});
afterEach(() => {
  dispose();
  forceChecked('recorded');
  setLanguage('en');
});

describe('the title on its picture', () => {
  for (const form of ['unchecked', 'checked'] as const) {
    it(`shows the prototype notice in its ${form} form (decision 151), with and without a saved game`, () => {
      if (form === 'unchecked') forceChecked('none');
      // The short form needs every item cleared; with one still open in the recorded status, this test has nothing to show.
      if (form === 'checked' && !allChecked()) return void mount();
      const key = form === 'unchecked' ? 'ui.prototype_notice' : 'ui.prototype_notice_checked';
      for (const stored of [empty, saved]) {
        mount({ stored: () => stored });
        expect(text('.prototype-notice')).toBe(t(key));
        expect(root.querySelectorAll('.title-plaque .prototype-notice')).toHaveLength(1);
        if (stored === empty) {
          expect(text('.title-stored')).toBe(t('ui.title.stored_none'));
          expect(roles()).toEqual(['new_game', 'notes', 'credits']);
        } else {
          expect(text('.title-stored')).toBe(t('ui.title.stored_game', { year: 2, season: t('season.sowing') }));
          expect(roles()).toEqual(['continue', 'new_game', 'notes', 'credits']);
        }
        dispose();
      }
      mount();
    });
  }

  it('holds the name, the project link and the switches; the main choice has the focus', () => {
    mount();
    expect(text('.title-intro h1')).toBe(t('ui.game_title'));
    expect(root.querySelector('.title-intro h1')?.id).toBe('title-heading');
    expect(root.getAttribute('aria-labelledby')).toBe('title-heading');
    const link = root.querySelector('.title-foot a') as FakeElement;
    expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer']);
    expect(root.querySelectorAll('.title-switches button').map((b) => b.dataset['role'])).toEqual(['language_en', 'language_de', 'sound']);
    expect(root.querySelector('[data-role="language_en"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(fakeDocument.activeElement.dataset['role']).toBe('new_game');
  });

  it('stands on the picture from the game\'s own address, with the plaque\'s room set for the window', () => {
    mount();
    const picture = root.querySelector('.title-backdrop') as FakeElement;
    expect(picture.getAttribute('aria-hidden')).toBe('true');
    const image = picture.querySelector('img.title-backdrop-image') as FakeElement;
    expect(image.src).toBe(backdrop.TITLE_PICTURE_URL);
    expect(image.src.startsWith('./')).toBe(true);
    expect(image.alt).toBe('');
    expect(picture.dataset['picture']).toBe('loading');
    expect(root.dataset['layout']).toBe('side');
    for (const name of ['--room-left', '--room-top', '--room-width', '--room-height']) expect(root.style.props.get(name)).toMatch(/^\d+px$/);
    // It comes up once it is decoded.
    for (const fn of image.listeners.get('load') ?? []) fn(new FakeEvent('load'));
    expect(picture.dataset['picture']).toBe('shown');
  });

  it('shows the picture drawn in code when the file cannot be loaded', () => {
    mount();
    const picture = root.querySelector('.title-backdrop') as FakeElement;
    const image = picture.querySelector('img') as FakeElement;
    for (const fn of image.listeners.get('error') ?? []) fn(new FakeEvent('error'));
    expect(picture.dataset['picture']).toBe('drawn');
    expect(picture.querySelector('img')).toBeNull();
    expect(picture.querySelector('svg')).not.toBeNull();
    // The plaque and its choices are all still there.
    expect(roles()).toEqual(['new_game', 'notes', 'credits']);
  });

  it('the menu over a game has the same plaque on the calm ground, and no picture', () => {
    mount({ mode: 'menu', onBack: () => undefined });
    expect(root.querySelector('.title-backdrop')).toBeNull();
    expect(root.dataset['layout']).toBe('menu');
    expect(roles()).toEqual(['back', 'new_game', 'notes', 'credits']);
  });
});

describe('the credits', () => {
  it('open from the title and close back to it, with the focus on the button that opened them', () => {
    mount();
    (root.querySelector('[data-role="credits"]') as FakeElement).click();
    expect(root.dataset['credits']).toBe('open');
    expect(root.querySelector('.title-stage')?.hidden).toBe(true);
    expect(root.querySelector('.title-switches')?.hidden).toBe(true);
    const credits = root.querySelector('.title-credits') as FakeElement;
    expect(credits.getAttribute('aria-labelledby')).toBe('credits-title');
    expect(fakeDocument.activeElement.dataset['role']).toBe('credits_back');
    (root.querySelector('[data-role="credits_back"]') as FakeElement).click();
    expect(root.querySelector('.title-credits')).toBeNull();
    expect(root.dataset['credits']).toBeUndefined();
    expect(root.querySelector('.title-stage')?.hidden).toBe(false);
    expect(fakeDocument.activeElement.dataset['role']).toBe('credits');
  });

  it('close with Escape, which then does nothing else', () => {
    let back = 0;
    mount({ mode: 'menu', onBack: () => (back += 1) });
    (root.querySelector('[data-role="credits"]') as FakeElement).click();
    fakeDocument.activeElement.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(root.querySelector('.title-credits')).toBeNull();
    expect(back).toBe(0);
    expect(fakeDocument.activeElement.dataset['role']).toBe('credits');
    // A second Escape is the menu's own: back to the game.
    fakeDocument.activeElement.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(back).toBe(1);
  });

  it('open first with the hook screen=credits, and Back shows the title', () => {
    mount({ credits: true });
    expect(root.querySelector('.title-credits')).not.toBeNull();
    (root.querySelector('[data-role="credits_back"]') as FakeElement).click();
    expect(roles()).toEqual(['new_game', 'notes', 'credits']);
  });

  it('say first that the project is independent, in the README\'s own sentence', () => {
    mount({ credits: true });
    const notice = root.querySelector('.credits-notice p') as FakeElement;
    expect(notice.textContent).toBe(t('ui.credits.independent'));
    const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
    const sentence = readme.split('\n').find((line) => line.startsWith('This is an independent, non-commercial project.'));
    expect(sentence?.trim()).toBe(t('ui.credits.independent'));
    // The notice is the first thing on the sheet.
    expect(root.querySelector('.credits-sheet')?.firstElementChild?.classList.contains('credits-notice')).toBe(true);
  });

  it('open every link outside the game, and show no picture or icon', () => {
    mount({ credits: true });
    const links = root.querySelectorAll('.title-credits a');
    expect(links.length).toBeGreaterThan(10);
    for (const link of links) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
      expect(link.href).toMatch(/^https:\/\//);
    }
    expect(root.querySelectorAll('.title-credits img, .title-credits svg')).toHaveLength(0);
  });

  it('are worded in German with the same rows', () => {
    setLanguage('de');
    mount({ credits: true });
    expect(text('.credits-head h1')).toBe(t('ui.credits.heading'));
    expect(text('.credits-notice p')).toBe(t('ui.credits.independent'));
    expect(text('[data-role="credits_back"]')).toBe('Zurück');
  });
});
