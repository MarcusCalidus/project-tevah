import { describe, expect, it } from 'vitest';
import { setLanguage, t } from '../../src/i18n/index.ts';
import { refusalAnnouncement } from '../../src/i18n/keys.ts';

describe('what a screen reader hears when a refusal appears', () => {
  setLanguage('en');

  it('says the notice\'s title and then its line, from the same keys the notice shows', () => {
    expect(refusalAnnouncement('Not now.')).toBe(`${t('ui.hud.notice_refused')}. Not now.`);
  });

  it('says nothing when there is no refusal, so that the region empties with the notice', () => {
    expect(refusalAnnouncement(null)).toBe('');
  });
});
