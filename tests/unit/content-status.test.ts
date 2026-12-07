import { afterEach, describe, expect, it } from 'vitest';
import { parseHooks } from '../../src/app/hooks.ts';
import { allChecked, contentItems, forceChecked, isChecked } from '../../src/content/index.ts';
import status from '../../src/content/status.json' with { type: 'json' };

describe('the content status in both states', () => {
  afterEach(() => forceChecked('recorded'));

  it('follows the recorded status: allChecked is true exactly when no item is missing from it', () => {
    const recorded = new Set<string>(status.checked);
    expect(allChecked()).toBe(contentItems.every((item) => recorded.has(item.id)));
    for (const item of contentItems) expect(isChecked(item.id)).toBe(recorded.has(item.id));
  });

  it('with every item forced unchecked: no item is checked and allChecked is false', () => {
    forceChecked('none');
    expect(allChecked()).toBe(false);
    for (const item of contentItems) expect(isChecked(item.id)).toBe(false);
  });

  it('goes back to the recorded status', () => {
    const before = allChecked();
    forceChecked('none');
    forceChecked('recorded');
    expect(allChecked()).toBe(before);
  });
});

describe('the test hook content=unchecked', () => {
  it('is on with a known fixture or with nosave=1, and off with an unknown fixture or with neither', () => {
    expect(parseHooks('?fixture=start&content=unchecked').content).toBe('unchecked');
    expect(parseHooks('?nosave=1&content=unchecked').content).toBe('unchecked');
    expect(parseHooks('?fixture=zzz&content=unchecked').content).toBeUndefined();
    expect(parseHooks('?content=unchecked').content).toBeUndefined();
    expect(parseHooks('?fixture=start&content=other').content).toBeUndefined();
    expect(parseHooks('?fixture=start').content).toBeUndefined();
  });
});
