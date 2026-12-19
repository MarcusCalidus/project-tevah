import { beforeEach, describe, expect, it } from 'vitest';
import type { t as tFunction } from '../../src/i18n/index.ts';
import { fingerprint } from '../../src/i18n/fingerprint.ts';
import { CLOSE as MARK_CLOSE, NUM_CLOSE, NUM_OPEN, OPEN as MARK_OPEN } from '../e2e/text-rules.ts';
import {
  afterUnderscores,
  formatNumber,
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

describe('afterUnderscores()', () => {
  it('gives a text in pieces that each end after their underscores, and that are the text when put together', () => {
    expect(afterUnderscores('zurna_0001_[turkish]_4_shots_mono.flac')).toEqual(['zurna_', '0001_', '[turkish]_', '4_', 'shots_', 'mono.flac']);
    expect(afterUnderscores('Scale of Huzzam Makam')).toEqual(['Scale of Huzzam Makam']);
    expect(afterUnderscores('a__b_')).toEqual(['a__', 'b_']);
    expect(afterUnderscores('_a')).toEqual(['_', 'a']);
    expect(afterUnderscores('')).toEqual(['']);
    for (const text of ['zurna_0001_[turkish]_4_shots_mono.flac', 'ney.wav', '_', 'a _ b', '']) expect(afterUnderscores(text).join('')).toBe(text);
  });

  it('gives marked pieces of a marked text, and unmarked pieces of an unmarked one', () => {
    expect(afterUnderscores(`${MARK_OPEN}ney_one.wav${MARK_CLOSE}`)).toEqual([`${MARK_OPEN}ney_${MARK_CLOSE}`, `${MARK_OPEN}one.wav${MARK_CLOSE}`]);
    expect(afterUnderscores(`${MARK_OPEN}ney.wav${MARK_CLOSE}`)).toEqual([`${MARK_OPEN}ney.wav${MARK_CLOSE}`]);
    // A string that code wrote itself has no marks and gets none: the pseudo-language still shows it up.
    expect(afterUnderscores('our_own')).toEqual(['our_', 'own']);
    expect(afterUnderscores(`${MARK_OPEN}half_marked`)).toEqual([`${MARK_OPEN}half_`, 'marked']);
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
      // Only the literal parts of the template are marked. A string that code passed in stays bare, a number is a number.
      expect(mod.t('ui.rotate_device', { a: 'x', b: 'y', n: 3 })).toBe('y⟦ after ⟧x⟦, ⟧x⟦ again, {missing}, ⟧⟪3⟫');
    } finally {
      lines['ui.rotate_device'] = original as string;
      mod.setLanguage('en');
    }
  });
});

describe('a value filled into a template keeps what it is (step 1c, point 1)', () => {
  const withTemplate = async (template: string, run: (t: typeof tFunction) => void) => {
    const mod = await import('../../src/i18n/index.ts');
    const lines = (await import('../../src/i18n/catalog.ts')).english as Record<string, string>;
    const original = lines['ui.rotate_device'];
    lines['ui.rotate_device'] = template;
    try {
      mod.setLanguage('xx');
      run(mod.t);
    } finally {
      lines['ui.rotate_device'] = original as string;
      mod.setLanguage('en');
    }
  };

  it('shows a value that came from t() as a marked segment of its own', async () => {
    await withTemplate('Cost: {what}', (tt) => {
      expect(tt('ui.rotate_device', { what: tt('ui.not_checked_mark') })).toBe('⟦Cost: ⟧⟦not yet checked⟧');
    });
  });

  it('leaves a raw string unmarked, also when the template is only the placeholder', async () => {
    await withTemplate('{what}', (tt) => {
      expect(tt('ui.rotate_device', { what: 'Gold' })).toBe('Gold');
    });
  });

  it('does not wrap white space between two values', async () => {
    await withTemplate('{a} {b}', (tt) => {
      expect(tt('ui.rotate_device', { a: 'x', b: 'y' })).toBe('x y');
    });
  });
});

describe('formatNumber (step 1c, point 2)', () => {
  beforeEach(() => setLanguage('en'));

  it('uses the language\'s own format', () => {
    expect(formatNumber(1234567.5)).toBe('1,234,567.5');
    setLanguage('de');
    expect(formatNumber(1234567.5)).toBe('1.234.567,5');
    expect(formatNumber(0.25)).toBe('0,25');
    expect(formatNumber(-3)).toBe('-3');
  });

  it('is plain in the pseudo-language: only a number filled into a template inside t() is marked', async () => {
    setLanguage('xx');
    expect(formatNumber(1234)).toBe('1,234');
    const lines = (await import('../../src/i18n/catalog.ts')).english as Record<string, string>;
    const original = lines['ui.rotate_device'];
    lines['ui.rotate_device'] = 'Felled {n}';
    try {
      expect(t('ui.rotate_device', { n: 1234 })).toBe(`${MARK_OPEN}Felled ${MARK_CLOSE}${NUM_OPEN}1,234${NUM_CLOSE}`);
    } finally {
      lines['ui.rotate_device'] = original as string;
    }
  });

  it('does not export the markers: code cannot produce them', async () => {
    const mod = (await import('../../src/i18n/index.ts')) as Record<string, unknown>;
    for (const name of ['MARK_OPEN', 'MARK_CLOSE', 'NUM_OPEN', 'NUM_CLOSE']) expect(mod[name], name).toBeUndefined();
  });

  it('is what a numeric template parameter gets', async () => {
    const lines = (await import('../../src/i18n/catalog.ts')).english as Record<string, string>;
    const germanLines = (await import('../../src/i18n/catalog.ts')).german as Record<string, string>;
    const original = lines['ui.rotate_device'];
    const originalGerman = germanLines['ui.rotate_device'];
    lines['ui.rotate_device'] = '{n} logs';
    germanLines['ui.rotate_device'] = '{n} Stämme';
    try {
      setLanguage('de');
      expect(t('ui.rotate_device', { n: 1234.5 })).toBe('1.234,5 Stämme');
      setLanguage('en');
      expect(t('ui.rotate_device', { n: 1234.5 })).toBe('1,234.5 logs');
    } finally {
      lines['ui.rotate_device'] = original as string;
      germanLines['ui.rotate_device'] = originalGerman as string;
      setLanguage('en');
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
