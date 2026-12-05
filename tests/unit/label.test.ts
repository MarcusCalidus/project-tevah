import { beforeEach, describe, expect, it } from 'vitest';
import { MARK_CLOSE, MARK_OPEN, setLanguage } from '../../src/i18n/index.ts';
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
});
