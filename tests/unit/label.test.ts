import { beforeEach, describe, expect, it } from 'vitest';
import { setLanguage, t } from '../../src/i18n/index.ts';
import { CLOSE as MARK_CLOSE, OPEN as MARK_OPEN } from '../e2e/text-rules.ts';
import { label } from '../../src/render/label.ts';

describe('src/render/label.ts', () => {
  beforeEach(() => setLanguage('en'));

  it('returns the looked-up text of a key, in the current language', () => {
    expect(label('ui.not_checked_mark')).toBe('not yet checked');
    setLanguage('de');
    expect(label('ui.not_checked_mark')).toBe('noch nicht geprüft');
  });

  it('is wrapped in the markers in the pseudo-language', () => {
    setLanguage('xx');
    expect(label('ui.not_checked_mark')).toBe(`${MARK_OPEN}not yet checked${MARK_CLOSE}`);
  });

  it('fills parameters the same way as t(): only the template is marked', async () => {
    const lines = (await import('../../src/i18n/catalog.ts')).english as Record<string, string>;
    const original = lines['ui.rotate_device'];
    lines['ui.rotate_device'] = 'Felled {n} by {who}';
    try {
      setLanguage('xx');
      expect(label('ui.rotate_device', { n: 3, who: 'Shem' })).toBe(t('ui.rotate_device', { n: 3, who: 'Shem' }));
      expect(label('ui.rotate_device', { n: 3, who: 'Shem' })).toBe('⟦Felled ⟧⟪3⟫⟦ by ⟧Shem');
    } finally {
      lines['ui.rotate_device'] = original as string;
    }
  });
});
