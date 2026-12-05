/// <reference types="vite/client" />
import { english, german } from './catalog.ts';
import type { TextKey } from './catalog.ts';

export type { TextKey } from './catalog.ts';

/** `xx` is the pseudo-language for tests: English, every looked-up string wrapped in markers. */
export type Language = 'en' | 'de' | 'xx';

export const MARK_OPEN = '⟦';
export const MARK_CLOSE = '⟧';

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

function fill(template: string, params: Params | undefined): string {
  if (!params) return template;
  return template.replace(/\{([a-z0-9_]+)\}/g, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : String(value);
  });
}

/** Looks a key up in the current language and fills its named placeholders. */
export function t(key: TextKey, params?: Params): string {
  const text = current === 'de' ? (german[key] ?? english[key]) : english[key];
  const filled = fill(text, params);
  return current === 'xx' ? `${MARK_OPEN}${filled}${MARK_CLOSE}` : filled;
}
