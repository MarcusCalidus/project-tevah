/**
 * The same keys in German. Fails until the translator has written German for every new English line;
 * `npm run strings` fails for the same reason.
 */
import { describe, expect, it } from 'vitest';
import { english, german } from '../../../src/i18n/catalog.ts';
import type { Line } from '../../../src/i18n/keys.ts';
import { designOptionCases, inLanguage, keyCases, paramCases } from './cases.ts';

const placeholders = (text: string): string[] => [...new Set([...text.matchAll(/\{([a-z0-9_]+)\}/g)].map((m) => m[1] as string))].sort();

function expectGerman(name: string, line: Line): void {
  const text = german[line.key];
  expect(text, `${name}: no German line for "${line.key}"`).toBeTypeOf('string');
  expect(placeholders(text ?? ''), `${name}: placeholders of "${line.key}" in German`).toEqual(placeholders(english[line.key]));
}

describe('keys for the simulation ids (German)', () => {
  it('has a German line for every id, with the same placeholders as the English line', () => {
    for (const { name, line } of keyCases()) expectGerman(name, line);
    for (const { name, line } of designOptionCases()) expectGerman(name, line);
    for (const { name, line } of inLanguage('de', paramCases)) expectGerman(name, line);
  });

  it('has German text for every English key', () => {
    const missing = Object.keys(english).filter((key) => german[key as keyof typeof german] === undefined);
    expect(missing).toEqual([]);
  });
});
