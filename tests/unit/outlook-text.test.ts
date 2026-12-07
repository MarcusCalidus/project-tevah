import { describe, expect, it } from 'vitest';
import { setLanguage } from '../../src/i18n/index.ts';
import { outlookLimitKey, outlookText } from '../../src/i18n/keys.ts';
import { OUTLOOK_LIMITS, OUTLOOK_RESOURCES } from '../../src/sim/index.ts';
import type { OutlookAmount } from '../../src/sim/index.ts';
import { english } from '../../src/i18n/catalog.ts';

const amount = (resource: OutlookAmount['resource'], exact = true): OutlookAmount => ({
  resource,
  amount: 2.46,
  exact,
  hex: null,
  stage: resource === 'stage' ? 'deck_1' : null,
  skill: resource === 'skill_points' ? 'carpentry' : null,
  set: resource === 'tools_repaired' ? 'felling' : null,
});

describe('the words for what an order gives and takes', () => {
  it('has a phrase for every resource of an outlook, with its number rounded to one decimal and no placeholder left', () => {
    setLanguage('en');
    for (const resource of OUTLOOK_RESOURCES) {
      const text = outlookText(amount(resource));
      expect(text, resource).not.toMatch(/[{}]/);
      expect(text.trim().length, resource).toBeGreaterThan(3);
      if (resource !== 'tools_repaired') expect(text, resource).toContain('2.5');
    }
  });

  it('says "about" only where the amount is not exact', () => {
    setLanguage('en');
    expect(outlookText(amount('logs', true))).not.toMatch(/about/);
    expect(outlookText(amount('logs', false))).toMatch(/about/);
  });

  it('has a sentence for every limit', () => {
    for (const limit of OUTLOOK_LIMITS) expect(english[outlookLimitKey(limit)].length, limit).toBeGreaterThan(10);
  });

  it('counts no worship, prayer or warning, and names the stocks without an article', () => {
    setLanguage('en');
    for (const resource of OUTLOOK_RESOURCES) expect(outlookText(amount(resource))).not.toMatch(/worship|prayer|warn/i);
    for (const resource of ['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores', 'timber'] as const) expect(outlookText(amount(resource))).not.toMatch(/\b(the|a|an)\b/i);
  });
});
