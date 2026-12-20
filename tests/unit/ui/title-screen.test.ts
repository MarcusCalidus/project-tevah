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
  resume?: boolean;
  waitsForMap?(): boolean;
  onWait?(waiting: boolean): void;
  subscribe?(listener: () => void): () => void;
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
          expect(roles()).toEqual(['new_game', 'how_to_play', 'notes', 'credits']);
        } else {
          expect(text('.title-stored')).toBe(t('ui.title.stored_game', { year: 2, season: t('season.sowing') }));
          expect(roles()).toEqual(['continue', 'new_game', 'how_to_play', 'notes', 'credits']);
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
    expect(roles()).toEqual(['new_game', 'how_to_play', 'notes', 'credits']);
  });

  it('the menu over a game has the same plaque on the calm ground, and no picture', () => {
    mount({ mode: 'menu', onBack: () => undefined });
    expect(root.querySelector('.title-backdrop')).toBeNull();
    expect(root.dataset['layout']).toBe('menu');
    expect(roles()).toEqual(['back', 'new_game', 'how_to_play', 'notes', 'credits']);
  });
});

describe('"How to play"', () => {
  it('opens from the title and closes back to it, with the focus on the button that opened it', () => {
    mount();
    (root.querySelector('[data-role="how_to_play"]') as FakeElement).click();
    expect(root.dataset['howto']).toBe('open');
    expect(root.querySelector('.title-stage')?.hidden).toBe(true);
    expect(root.querySelector('.title-howto')?.getAttribute('aria-labelledby')).toBe('howto-title');
    expect(text('.howto-head h1')).toBe(t('ui.howto.heading'));
    expect(fakeDocument.activeElement.dataset['role']).toBe('howto_back');
    // The link to the full guide is the project's own page, in the language of the screen, and opens outside the game.
    const link = root.querySelector('.howto-guide') as FakeElement;
    expect(link.href).toBe('https://github.com/MarcusCalidus/project-tevah/blob/main/docs/how-to-play.md');
    expect(link.target).toBe('_blank');
    (root.querySelector('[data-role="howto_back"]') as FakeElement).click();
    expect(root.querySelector('.title-howto')).toBeNull();
    expect(root.dataset['howto']).toBeUndefined();
    expect(root.querySelector('.title-stage')?.hidden).toBe(false);
    expect(fakeDocument.activeElement.dataset['role']).toBe('how_to_play');
  });

  it('links the German guide in German', () => {
    setLanguage('de');
    mount();
    (root.querySelector('[data-role="how_to_play"]') as FakeElement).click();
    expect((root.querySelector('.howto-guide') as FakeElement).href).toBe('https://github.com/MarcusCalidus/project-tevah/blob/main/docs/how-to-play.de.md');
    expect(text('.howto-head h1')).toBe(t('ui.howto.heading'));
  });

  it('close with Escape in the menu, which then does nothing else; a second Escape is the menu\'s own', () => {
    let back = 0;
    mount({ mode: 'menu', onBack: () => (back += 1) });
    (root.querySelector('[data-role="how_to_play"]') as FakeElement).click();
    fakeDocument.activeElement.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(root.querySelector('.title-howto')).toBeNull();
    expect(back).toBe(0);
    expect(fakeDocument.activeElement.dataset['role']).toBe('how_to_play');
    fakeDocument.activeElement.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(back).toBe(1);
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
    expect(roles()).toEqual(['new_game', 'how_to_play', 'notes', 'credits']);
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

describe('the wait for the map (step 33)', () => {
  /** Whether the node or one of its ancestors is inert (what takes it out of the accessibility tree). */
  const inertAbove = (node: FakeElement | null): boolean => {
    for (let at: FakeElement | null = node; at; at = at.parentNode) if (at.inert) return true;
    return false;
  };
  const press = (role: string): void => (root.querySelector(`[data-role="${role}"]`) as FakeElement).click();
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  };

  /** Mounts a title and keeps its handle (the shell's view of it). */
  function mountWaiting(over: Partial<TitleDeps> = {}) {
    const marks: boolean[] = [];
    const host = fakeDocument.createElement('div');
    fakeDocument.body.append(host);
    played = 0;
    const handle = mountTitle(host, {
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
      waitsForMap: () => true,
      onWait: (on: boolean) => void marks.push(on),
      ...over,
    }) as { dispose(): void; waiting(): boolean; release(): void };
    dispose = handle.dispose;
    root = host.querySelector('.aside-title') as FakeElement;
    return { handle, marks };
  }

  it('changes the label of "New game" to the line at once, before the action is sent, and keeps everything else as it was', async () => {
    const sent: unknown[] = [];
    const { handle, marks } = mountWaiting({ dispatch: (action: unknown) => (sent.push(action), Promise.resolve({ ok: true })) });
    const plaque = root.querySelector('.title-plaque') as FakeElement;
    const before = roles();
    const heights = root.querySelectorAll('.title-plaque *').length;
    press('new_game');
    expect(sent).toHaveLength(1);
    expect(text('[data-role="new_game"]')).toBe(t('ui.title.preparing_map'));
    expect(text('[data-role="new_game"]')).toBe('Preparing the map…');
    expect(handle.waiting()).toBe(true);
    expect(marks).toEqual([true]);
    expect(roles()).toEqual(before);
    expect(root.querySelectorAll('.title-plaque *')).toHaveLength(heights);
    await flush();
    // The shell is told to go on; the plaque is still the one that was drawn.
    expect(played).toBe(1);
    expect(root.querySelector('.title-plaque')).toBe(plaque);
    expect(text('[data-role="new_game"]')).toBe(t('ui.title.preparing_map'));
  });

  it('can be pressed no more while it waits: the title is inert, nothing has the focus, and a second press sends nothing', async () => {
    const sent: unknown[] = [];
    const { handle } = mountWaiting({ dispatch: (action: unknown) => (sent.push(action), Promise.resolve({ ok: true })) });
    expect(inertAbove(root.querySelector('.title-stage'))).toBe(false);
    press('new_game');
    // The plaque and the switches are inert; the root is not (the live region stands in it).
    expect(root.querySelector('.title-stage')?.inert).toBe(true);
    expect(root.querySelector('.title-switches')?.inert).toBe(true);
    expect(root.inert).toBe(false);
    expect(root.contains(fakeDocument.activeElement)).toBe(false);
    press('new_game');
    press('notes');
    press('credits');
    press('language_de');
    press('sound');
    await flush();
    expect(sent).toHaveLength(1);
    expect(root.dataset['credits']).toBeUndefined();
    expect(handle.waiting()).toBe(true);
  });

  it('says the line once, politely, in a live region of its own, and not on the button', () => {
    mountWaiting();
    const region = root.querySelector('.visually-hidden[role="status"]') as FakeElement;
    expect(region.textContent).toBe('');
    expect(region.getAttribute('aria-live')).toBe('polite');
    // Where the line is written the region is in no inert subtree (an inert one is out of the accessibility tree and says nothing).
    const written: boolean[] = [];
    let held = region.textContent;
    Object.defineProperty(region, 'textContent', {
      get: () => held,
      set: (value: string) => {
        held = value;
        if (value !== '') written.push(inertAbove(region));
      },
    });
    press('new_game');
    expect(written).toEqual([false]);
    expect(inertAbove(region)).toBe(false);
    expect(region.textContent).toBe(t('ui.title.preparing_map'));
    expect(root.querySelector('[data-role="new_game"]')?.getAttribute('role')).toBeNull();
    expect(root.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  it('draws nothing new while it waits, whatever the controller\'s state does (no "Continue" under the wait)', async () => {
    let stored: Stored = empty;
    let tell = (): void => undefined;
    const { handle } = mountWaiting({
      stored: () => stored,
      subscribe: (listener: () => void) => {
        tell = listener;
        return () => undefined;
      },
    } as Partial<TitleDeps>);
    press('new_game');
    await flush();
    stored = saved;
    tell();
    expect(handle.waiting()).toBe(true);
    expect(roles()).toEqual(['new_game', 'how_to_play', 'notes', 'credits']);
    expect(text('.title-stored')).toBe(t('ui.title.stored_none'));
    expect(text('[data-role="new_game"]')).toBe(t('ui.title.preparing_map'));
  });

  it('leads to the game by "Continue" of a loaded game directly, by the "Yes" of the question and by "take the stored game"', async () => {
    // Continue of a loaded game: no action is sent, and the shell is asked to go on at once.
    {
      const { handle, marks } = mountWaiting({ resume: true, current: (() => ({ year: 1, season: 'sowing' })) as unknown as () => null, stored: () => saved });
      press('continue');
      expect(text('[data-role="continue"]')).toBe(t('ui.title.preparing_map'));
      expect(played).toBe(1);
      expect(handle.waiting()).toBe(true);
      expect(marks).toEqual([true]);
      dispose();
    }
    // The "Yes" of the new-game question over a stored game.
    {
      const { handle } = mountWaiting({ stored: () => saved });
      press('new_game');
      expect(handle.waiting()).toBe(false);
      press('confirm_new');
      expect(text('[data-role="confirm_new"]')).toBe(t('ui.title.preparing_map'));
      expect(handle.waiting()).toBe(true);
      await flush();
      expect(played).toBe(1);
      dispose();
    }
    // "Take the stored game" of the conflict panel: a game is played and another, readable one is stored; the action asks for the stored one.
    {
      const sent: unknown[] = [];
      const { handle, marks } = mountWaiting({
        current: (() => ({ year: 1, season: 'sowing' })) as unknown as () => null,
        stored: () => saved,
        dispatch: (action: unknown) => (sent.push(action), Promise.resolve({ ok: true })),
      });
      expect(root.querySelector('[data-role="take_stored"]')).not.toBeNull();
      press('take_stored');
      expect(sent).toEqual([{ type: 'load_save', replace: true }]);
      expect(text('[data-role="take_stored"]')).toBe(t('ui.title.preparing_map'));
      expect(handle.waiting()).toBe(true);
      expect(marks).toEqual([true]);
      await flush();
      expect(played).toBe(1);
      dispose();
    }
  });

  it('is as before the press, with the refusal\'s message, when the action is refused', async () => {
    const { handle, marks } = mountWaiting({ dispatch: () => Promise.resolve({ ok: false, refusal: 'save_unreachable' }) } as unknown as Partial<TitleDeps>);
    press('new_game');
    expect(handle.waiting()).toBe(true);
    await flush();
    expect(handle.waiting()).toBe(false);
    expect(played).toBe(0);
    expect(marks).toEqual([true, false]);
    expect(inertAbove(root.querySelector('.title-stage'))).toBe(false);
    expect(inertAbove(root.querySelector('.title-switches'))).toBe(false);
    expect(text('[data-role="new_game"]')).toBe(t('ui.title.new_game'));
    expect(root.querySelector('.is-refusal')).not.toBeNull();
    expect(root.querySelector('.visually-hidden[role="status"]')?.textContent).toBe('');
    expect(fakeDocument.activeElement.dataset['role']).toBe('new_game');
    // Pressed again, it waits again.
    press('new_game');
    expect(handle.waiting()).toBe(true);
  });

  it('is put back by `release` when the shell could not go on', async () => {
    const { handle, marks } = mountWaiting();
    press('new_game');
    await flush();
    expect(handle.waiting()).toBe(true);
    handle.release();
    expect(handle.waiting()).toBe(false);
    expect(marks).toEqual([true, false]);
    expect(inertAbove(root.querySelector('.title-stage'))).toBe(false);
    expect(inertAbove(root.querySelector('.title-switches'))).toBe(false);
    expect(text('[data-role="new_game"]')).toBe(t('ui.title.new_game'));
    expect(roles()).toEqual(['new_game', 'how_to_play', 'notes', 'credits']);
  });

  it('has no wait where the map is whole or there is none (nothing to wait for) and never in the menu over a game', async () => {
    for (const over of [{ waitsForMap: () => false }, { waitsForMap: undefined }, { mode: 'menu' as const, onBack: () => undefined }]) {
      const { handle, marks } = mountWaiting(over as Partial<TitleDeps>);
      press('new_game');
      await flush();
      expect(handle.waiting()).toBe(false);
      expect(marks).toEqual([]);
      expect(inertAbove(root.querySelector('.title-stage'))).toBe(false);
      expect(played).toBe(1);
      expect(text('[data-role="new_game"]')).not.toBe(t('ui.title.preparing_map'));
      dispose();
    }
  });

  it('says the line in German, in one line of the title\'s own', () => {
    setLanguage('de');
    mountWaiting();
    press('new_game');
    expect(text('[data-role="new_game"]')).toBe('Karte wird vorbereitet\u00a0…');
  });
});
