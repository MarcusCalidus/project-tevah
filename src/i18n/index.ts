/// <reference types="vite/client" />
import { english, german } from './catalog.ts';
import type { TextKey } from './catalog.ts';

export type { TextKey } from './catalog.ts';

/** `xx` is the pseudo-language for tests: English, every looked-up string wrapped in markers. */
export type Language = 'en' | 'de' | 'xx';

/**
 * The markers are private to this file on purpose: code outside it must not be able to produce them (the lint
 * rule `tevah/no-marker-characters` also refuses the four characters in any literal in `src/` elsewhere).
 */
/** In the pseudo-language, round the literal parts of a looked-up template, and round a text that came from `t()` as a whole. */
const MARK_OPEN = '⟦';
const MARK_CLOSE = '⟧';

/** Whether a text is marked as the pseudo-language marks it (for code outside this file that must leave such a text alone). */
export const isMarked = (text: string): boolean => text.includes(MARK_OPEN);
/** In the pseudo-language, round a number that the i18n layer formatted for a template parameter. */
const NUM_OPEN = '⟪';
const NUM_CLOSE = '⟫';

export const DEFAULT_LANGUAGE: Language = 'en';

export type Params = Readonly<Record<string, string | number>>;

/**
 * `?lang=xx` is for tests only. It works in development (`vite`) and in the build that the browser
 * tests use (`vite build --mode e2e`); in the published build the check is false at build time, so
 * `xx` is not accepted. Read at call time so that a unit test can change the environment.
 */
export function pseudoEnabled(): boolean {
  return import.meta.env.DEV || import.meta.env.MODE === 'e2e';
}

export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'de' || value === 'xx';
}

/** Reads a language code such as `de`, `de-AT` or `en_US`; returns undefined when it is not supported. */
export function parseLanguage(value: string | null | undefined, allowPseudo = pseudoEnabled()): Language | undefined {
  if (!value) return undefined;
  const base = value.toLowerCase().split(/[-_]/)[0];
  if (base === 'xx') return allowPseudo ? 'xx' : undefined;
  return base === 'en' || base === 'de' ? base : undefined;
}

export interface LanguageSources {
  /** Value of `?lang=`. */
  readonly query?: string | null | undefined;
  /** The language saved in the options. */
  readonly saved?: string | null | undefined;
  /** The browser's languages, most preferred first. */
  readonly browser?: readonly string[] | undefined;
}

/** `?lang=`, then the saved option, then the browser language, then English. */
export function resolveLanguage(sources: LanguageSources): Language {
  const fromQuery = parseLanguage(sources.query);
  if (fromQuery) return fromQuery;
  const fromSaved = parseLanguage(sources.saved, false);
  if (fromSaved) return fromSaved;
  for (const candidate of sources.browser ?? []) {
    const found = parseLanguage(candidate, false);
    if (found) return found;
  }
  return DEFAULT_LANGUAGE;
}

let current: Language = DEFAULT_LANGUAGE;

export function setLanguage(language: Language): void {
  current = language;
}

export function getLanguage(): Language {
  return current;
}

const PLACEHOLDER = /\{([a-z0-9_]+)\}/g;

const numberFormats = new Map<Language, Intl.NumberFormat>();

/** The number in the current language's own format: German "1.234,5", English "1,234.5". */
function format(value: number): string {
  let format = numberFormats.get(current);
  if (!format) {
    format = new Intl.NumberFormat(current === 'de' ? 'de-DE' : 'en-US', { maximumFractionDigits: 6 });
    numberFormats.set(current, format);
  }
  return format.format(value);
}

/**
 * A number in the current language's own format, for a number that stands alone (a count in its own element).
 * It is plain text in every language, also in the pseudo-language: only a number that is filled into a template
 * inside `t()` is marked there. A line put together in code from `t()` and `formatNumber()` therefore shows
 * bare digits next to a translated word, which the browser test refuses.
 */
export function formatNumber(value: number): string {
  return format(value);
}

/**
 * Fills the named placeholders. In the pseudo-language only the literal parts of the template are wrapped
 * in the markers; a filled-in value stays as it is. So a value that came from `t()` is a marked segment
 * of its own, a number is a number in number markers, and a string that code wrote itself stays unmarked,
 * where the browser test finds it. Whitespace between the parts is left outside the markers.
 */
function fill(template: string, params: Params | undefined): string {
  const pseudo = current === 'xx';
  const wrap = (literal: string): string => (pseudo && literal.trim() !== '' ? `${MARK_OPEN}${literal}${MARK_CLOSE}` : literal);
  let out = '';
  let literal = '';
  let last = 0;
  for (const match of template.matchAll(PLACEHOLDER)) {
    const value = params?.[match[1] as string];
    literal += template.slice(last, match.index);
    last = (match.index ?? 0) + match[0].length;
    if (value === undefined) {
      literal += match[0];
      continue;
    }
    out += wrap(literal);
    literal = '';
    out += typeof value === 'number' ? (pseudo ? `${NUM_OPEN}${format(value)}${NUM_CLOSE}` : format(value)) : value;
  }
  return out + wrap(literal + template.slice(last));
}

/** Looks a key up in the current language and fills its named placeholders. */
export function t(key: TextKey, params?: Params): string {
  const text = current === 'de' ? (german[key] ?? english[key]) : english[key];
  return fill(text, params);
}

declare const writtenBrand: unique symbol;

/**
 * A name, a title, a licence's name or a version that is shown as it is written, in every language: the name of a third-party
 * work and its maker, as the asset manifest and the package lock record them. Such a text is data of a module that a tool
 * generates from those files (`src/ui/credits/data.ts`, written by `npm run assets:doc`), never a literal in code: only the
 * generated module and the tests may cast to this type or to the credits' data types. Everywhere else the lint rule
 * `tevah/as-written` (tools/eslint-rules/as-written.ts) refuses such a cast, an argument of `asWritten()` that is not a plain read
 * of a field or holds any type assertion, `asWritten` handed on as a value, and a type that names the brand through another name.
 */
export type AsWritten = string & { readonly [writtenBrand]: true };

/**
 * Shows a text of a generated catalog as it is written (see `AsWritten`). In the pseudo-language it is marked as a looked-up
 * line is, since it comes from a catalog of data as a line comes from the translation files; a string that code wrote itself
 * cannot reach it without that type, so the browser test still finds every one.
 */
export function asWritten(value: AsWritten): string {
  return current === 'xx' ? `${MARK_OPEN}${value}${MARK_CLOSE}` : value;
}

/**
 * A shown text in the pieces a narrow line may break it between: each piece ends after the underscores it holds. It is for a work's
 * title that is a file name ("zurna_0001_[turkish]_4_shots_mono.flac"), which is one long word and fits no narrow line whole. Put
 * together again the pieces are the text, character for character. A text that is marked in the pseudo-language gives marked pieces;
 * an unmarked one gives unmarked pieces, so a string that code wrote itself is still found.
 */
export function afterUnderscores(shown: string): string[] {
  const marked = shown.length >= MARK_OPEN.length + MARK_CLOSE.length && shown.startsWith(MARK_OPEN) && shown.endsWith(MARK_CLOSE);
  const inner = marked ? shown.slice(MARK_OPEN.length, shown.length - MARK_CLOSE.length) : shown;
  const pieces = inner.match(/[^_]*_+|[^_]+$/g) ?? [inner];
  return marked ? pieces.map((piece) => `${MARK_OPEN}${piece}${MARK_CLOSE}`) : pieces;
}
