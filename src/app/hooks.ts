import { parseLanguage } from '../i18n/index.ts';
import type { Language } from '../i18n/index.ts';

/** The test hooks of the page (`docs/development.md`, "Test hooks in the page"). */
export interface Hooks {
  readonly lang: Language | undefined;
  readonly seed: number | undefined;
  readonly fixture: string | undefined;
  /** `screen=design` with a fixture: the build-design screen instead of the map. */
  readonly screen: 'design' | undefined;
  readonly nosave: boolean;
}

export function parseHooks(search: string): Hooks {
  const params = new URLSearchParams(search);
  const seedText = params.get('seed');
  const seed = seedText !== null && /^-?\d+$/.test(seedText) ? Number(seedText) : undefined;
  const fixtureText = params.get('fixture');
  return {
    lang: parseLanguage(params.get('lang')),
    seed,
    fixture: fixtureText && /^[a-z0-9_]+$/.test(fixtureText) ? fixtureText : undefined,
    screen: params.get('screen') === 'design' ? 'design' : undefined,
    nosave: params.get('nosave') === '1',
  };
}
