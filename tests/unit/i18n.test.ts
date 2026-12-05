import { beforeEach, describe, expect, it } from 'vitest';
import { fingerprint } from '../../src/i18n/fingerprint.ts';
import {
  MARK_CLOSE,
  MARK_OPEN,
  getLanguage,
  parseLanguage,
  resolveLanguage,
  setLanguage,
  t,
} from '../../src/i18n/index.ts';
import { english, german } from '../../src/i18n/catalog.ts';
import deUi from '../../src/lang/de/ui.json' with { type: 'json' };
import { parseHooks } from '../../src/app/hooks.ts';

describe('t()', () => {
  beforeEach(() => setLanguage('en'));

  it('looks a key up in English and in German', () => {
    expect(t('ui.not_checked_mark')).toBe('not yet checked');
    setLanguage('de');
    expect(t('ui.not_checked_mark')).toBe('noch nicht geprüft');
  });

  it('wraps every looked-up string in the pseudo-language', () => {
    setLanguage('xx');
    expect(t('ui.not_checked_mark')).toBe(`${MARK_OPEN}not yet checked${MARK_CLOSE}`);
    expect(MARK_OPEN).toBe('⟦');
    expect(MARK_CLOSE).toBe('⟧');
  });

  it('has German text for every English key', () => {
    expect(Object.keys(german).sort()).toEqual(Object.keys(english).sort());
  });
});

describe('placeholders', () => {
  it('are replaced by name, in any order, numbers included', async () => {
    // A throw-away catalog entry is not possible (keys are typed), so test the template rule with a real key via a cast.
    const mod = await import('../../src/i18n/index.ts');
    const catalog = await import('../../src/i18n/catalog.ts');
    const lines = catalog.english as Record<string, string>;
    const original = lines['ui.rotate_device'];
    lines['ui.rotate_device'] = '{b} after {a}, {a} again, {missing}, {n}';
    try {
      mod.setLanguage('en');
      expect(mod.t('ui.rotate_device', { a: 'x', b: 'y', n: 3 })).toBe('y after x, x again, {missing}, 3');
      mod.setLanguage('xx');
      expect(mod.t('ui.rotate_device', { a: 'x', b: 'y', n: 3 })).toBe('⟦y after x, x again, {missing}, 3⟧');
    } finally {
      lines['ui.rotate_device'] = original as string;
      mod.setLanguage('en');
    }
  });
});

describe('language choice', () => {
  it('parses codes', () => {
    expect(parseLanguage('de-AT')).toBe('de');
    expect(parseLanguage('EN_us')).toBe('en');
    expect(parseLanguage('xx')).toBe('xx');
    expect(parseLanguage('xx', false)).toBeUndefined();
    expect(parseLanguage('fr')).toBeUndefined();
    expect(parseLanguage(null)).toBeUndefined();
  });

  it('prefers ?lang=, then the saved option, then the browser, then English', () => {
    expect(resolveLanguage({ query: 'de', saved: 'en', browser: ['en-US'] })).toBe('de');
    expect(resolveLanguage({ query: 'xx' })).toBe('xx');
    expect(resolveLanguage({ query: 'fr', saved: 'de', browser: ['en'] })).toBe('de');
    expect(resolveLanguage({ saved: 'xx', browser: ['de-DE', 'en'] })).toBe('de');
    expect(resolveLanguage({ browser: ['fr-FR', 'de'] })).toBe('de');
    expect(resolveLanguage({ browser: ['fr-FR'] })).toBe('en');
    expect(resolveLanguage({})).toBe('en');
  });

  it('keeps the current language', () => {
    setLanguage('de');
    expect(getLanguage()).toBe('de');
    setLanguage('en');
  });
});

describe('fingerprint', () => {
  it('is 8 hex digits and stable', () => {
    expect(fingerprint('')).toBe('811c9dc5');
    expect(fingerprint('abc')).toMatch(/^[0-9a-f]{8}$/);
    expect(fingerprint('abc')).toBe(fingerprint('abc'));
  });

  it('ignores white space differences and tells different text apart', () => {
    expect(fingerprint('  a   b\n c ')).toBe(fingerprint('a b c'));
    expect(fingerprint('a b')).not.toBe(fingerprint('a c'));
  });

  it('is recorded for every German entry of the repository', () => {
    for (const [key, [, recorded]] of Object.entries(deUi)) {
      expect(recorded, key).toBe(fingerprint((english as Record<string, string>)[key] ?? ''));
    }
  });
});

describe('test hooks', () => {
  it('parses lang, seed, fixture and nosave', () => {
    expect(parseHooks('?lang=de&seed=42&fixture=midgame&nosave=1')).toEqual({
      lang: 'de',
      seed: 42,
      fixture: 'midgame',
      nosave: true,
    });
    expect(parseHooks('?lang=xx').lang).toBe('xx');
  });

  it('ignores bad values', () => {
    expect(parseHooks('?lang=fr&seed=abc&fixture=../x&nosave=0')).toEqual({
      lang: undefined,
      seed: undefined,
      fixture: undefined,
      nosave: false,
    });
    expect(parseHooks('')).toEqual({ lang: undefined, seed: undefined, fixture: undefined, nosave: false });
  });
});
