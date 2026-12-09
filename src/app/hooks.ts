import { parseLanguage } from '../i18n/index.ts';
import { FIXTURES } from '../sim/index.ts';
import type { Language } from '../i18n/index.ts';

/** The side screens that `?screen=` can mount alone (the same names as `PREVIEW_SCREENS` in `src/ui/preview.ts`). */
export const PREVIEW_NAMES = ['title', 'credits', 'menu', 'notes', 'skills', 'failure', 'complete', 'restore'] as const;
export type PreviewName = (typeof PREVIEW_NAMES)[number];
const isPreviewName = (name: string | null): name is PreviewName => (PREVIEW_NAMES as readonly string[]).includes(name ?? '');

/** The test hooks of the page (`docs/development.md`, "Test hooks in the page"). */
export interface Hooks {
  readonly lang: Language | undefined;
  readonly seed: number | undefined;
  readonly fixture: string | undefined;
  /** With a fixture: `design` opens the build-design screen first; one of the side screens (`title`, `credits`, `menu`, `notes`, `skills`, `failure`, `complete`, `restore`) mounts that piece alone (`src/ui/preview.ts`). */
  readonly screen: 'design' | PreviewName | undefined;
  readonly nosave: boolean;
  /** `failure=design_mismatch` with a fixture: the play screen opens on a failed season of that kind (`forced-failure.ts`). */
  readonly failure: 'design_mismatch' | undefined;
  /** `refuse=save_conflict` with a fixture: every action is refused with that refusal (`forced-failure.ts`), to test the notice of a refusal. */
  readonly refuse: 'save_conflict' | undefined;
  /** `panel=none` with a fixture: the play screen with the plan closed and no start texts; for the finished ark, the state "Look at the ark". */
  readonly panel: 'none' | undefined;
  /** `content=unchecked` with a known fixture or `nosave=1`: every content item counts as not yet checked (`forceChecked`), to test the marks and the title's long notice in a browser. A player can turn it on with `nosave=1` (it is ignored with an unknown fixture name and with neither); it only adds marks and never hides one. */
  readonly content: 'unchecked' | undefined;
  /**
   * `rt=1`: the game in real time (docs/rtwp-plan.md, steps 28 to 31): the page builds the controller of `src/app/rt/`
   * and a bare screen instead of the turn-based game. Undefined (off) by default, as the other hooks that are not given; it stands until step 32 makes it the game.
   */
  readonly rt: true | undefined;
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
    screen: params.get('screen') === 'design' ? 'design' : isPreviewName(params.get('screen')) ? (params.get('screen') as PreviewName) : undefined,
    nosave: params.get('nosave') === '1',
    panel: params.get('panel') === 'none' ? 'none' : undefined,
    failure: params.get('failure') === 'design_mismatch' ? 'design_mismatch' : undefined,
    content: params.get('content') === 'unchecked' && (isKnownFixture(fixtureText) || params.get('nosave') === '1') ? 'unchecked' : undefined,
    refuse: params.get('refuse') === 'save_conflict' ? 'save_conflict' : undefined,
    rt: params.get('rt') === '1' ? true : undefined,
  };
}
