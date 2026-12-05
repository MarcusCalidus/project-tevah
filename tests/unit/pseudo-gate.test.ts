import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHooks } from '../../src/app/hooks.ts';
import { parseLanguage, pseudoEnabled, resolveLanguage } from '../../src/i18n/index.ts';

afterEach(() => vi.unstubAllEnvs());

/** The published build has DEV false and MODE "production"; the browser tests build with MODE "e2e". */
const publish = () => {
  vi.stubEnv('DEV', false);
  vi.stubEnv('PROD', true);
  vi.stubEnv('MODE', 'production');
};

describe('the pseudo-language is not reachable in the published build (step 1b, point 9)', () => {
  it('is on in development and in the e2e build', () => {
    vi.stubEnv('DEV', true);
    expect(pseudoEnabled()).toBe(true);
    publish();
    vi.stubEnv('MODE', 'e2e');
    expect(pseudoEnabled()).toBe(true);
    expect(parseLanguage('xx')).toBe('xx');
  });

  it('is off in the published build, for every way of asking', () => {
    publish();
    expect(pseudoEnabled()).toBe(false);
    expect(parseLanguage('xx')).toBeUndefined();
    expect(parseLanguage('XX-test')).toBeUndefined();
    expect(resolveLanguage({ query: 'xx', browser: ['de-DE'] })).toBe('de');
    expect(resolveLanguage({ query: 'xx' })).toBe('en');
    expect(parseHooks('?lang=xx').lang).toBeUndefined();
  });

  it('still reads the real languages in the published build', () => {
    publish();
    expect(parseLanguage('de')).toBe('de');
    expect(parseHooks('?lang=en').lang).toBe('en');
  });
});
