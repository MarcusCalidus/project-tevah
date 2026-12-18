import { parseLanguage } from '../i18n/index.ts';
import { FIXTURES } from '../sim/index.ts';
import type { Language } from '../i18n/index.ts';

/**
 * The test hooks of the page (`docs/development.md`, "Test hooks in the page"). Since step 32c the page is the game in real time and
 * reads `lang`, `seed`, `fixture`, `nosave`, `panel` and `content` of these; `screen`, `failure` and `refuse` were the turn-based page's
 * and went with its code in step 32d. `rt=1` is no hook any more: the parameter is ignored.
 */
export interface Hooks {
  readonly lang: Language | undefined;
  readonly seed: number | undefined;
  readonly fixture: string | undefined;
  readonly nosave: boolean;
  /** `panel=none` with a fixture: the play screen with the plan closed and no start texts; for the finished ark, the state "Look at the ark". */
  readonly panel: 'none' | undefined;
  /** `content=unchecked` with a known fixture or `nosave=1`: every content item counts as not yet checked (`forceChecked`), to test the marks and the title's long notice in a browser. A player can turn it on with `nosave=1` (it is ignored with an unknown fixture name and with neither); it only adds marks and never hides one. */
  readonly content: 'unchecked' | undefined;
}

const isKnownFixture = (name: string | null): boolean => (FIXTURES as readonly string[]).includes(name ?? '');

export function parseHooks(search: string): Hooks {
  const params = new URLSearchParams(search);
  const seedText = params.get('seed');
  const seed = seedText !== null && /^-?\d+$/.test(seedText) ? Number(seedText) : undefined;
  const fixtureText = params.get('fixture');
  return {
    lang: parseLanguage(params.get('lang')),
    seed,
    fixture: fixtureText && /^[a-z0-9_]+$/.test(fixtureText) ? fixtureText : undefined,
    nosave: params.get('nosave') === '1',
    panel: params.get('panel') === 'none' ? 'none' : undefined,
    content: params.get('content') === 'unchecked' && (isKnownFixture(fixtureText) || params.get('nosave') === '1') ? 'unchecked' : undefined,
  };
}
