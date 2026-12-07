import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allChecked, contentItems, forceChecked, isChecked } from '../../src/content/index.ts';
import { setLanguage } from '../../src/i18n/index.ts';
import { createCheckMark } from '../../src/ui/mark.ts';
import status from '../../src/content/status.json' with { type: 'json' };

describe('the content status in both states', () => {
  // No DOM in the unit tests: a stand-in that makes the one element the mark needs.
  beforeEach(() => vi.stubGlobal('document', { createElement: () => ({ className: '', textContent: '' }) }));
  afterEach(() => {
    vi.unstubAllGlobals();
    forceChecked('recorded');
    setLanguage('en');
  });

  it('follows the recorded status: allChecked is true exactly when no item is missing from it', () => {
    const recorded = new Set<string>(status.checked);
    expect(allChecked()).toBe(contentItems.every((item) => recorded.has(item.id)));
    for (const item of contentItems) expect(isChecked(item.id)).toBe(recorded.has(item.id));
  });

  it('shows the mark exactly for an unchecked item', () => {
    for (const item of contentItems) expect(createCheckMark(item.id) === null).toBe(isChecked(item.id));
  });

  it('with every item forced unchecked: no item is checked, allChecked is false and every item has its mark', () => {
    forceChecked('none');
    expect(allChecked()).toBe(false);
    for (const item of contentItems) {
      expect(isChecked(item.id)).toBe(false);
      expect(createCheckMark(item.id)?.textContent).toBe('not yet checked');
    }
    setLanguage('de');
    expect(createCheckMark(contentItems[0]?.id ?? '')?.textContent).toBe('noch nicht geprüft');
  });

  it('goes back to the recorded status', () => {
    const before = allChecked();
    forceChecked('none');
    forceChecked('recorded');
    expect(allChecked()).toBe(before);
  });
});
