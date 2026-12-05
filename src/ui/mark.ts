import { isChecked } from '../content/index.ts';
import { t } from '../i18n/index.ts';

/** The small "not yet checked" mark for a content item, or null once the maintainer has cleared it. */
export function createCheckMark(contentId: string): HTMLElement | null {
  if (isChecked(contentId)) return null;
  const mark = document.createElement('small');
  mark.className = 'check-mark';
  mark.textContent = t('ui.not_checked_mark');
  return mark;
}
