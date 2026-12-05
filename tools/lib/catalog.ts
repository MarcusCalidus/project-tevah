import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type EnglishFile = Record<string, string>;
export type GermanFile = Record<string, [string, string]>;

export interface LangFile<T> {
  readonly path: string;
  readonly entries: T;
}

export interface Catalog {
  readonly en: readonly LangFile<EnglishFile>[];
  readonly de: readonly LangFile<GermanFile>[];
  /** Problems found while reading (bad JSON, wrong entry shape). */
  readonly problems: readonly string[];
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => join(dir, name));
}

export function loadCatalog(root: string): Catalog {
  const problems: string[] = [];
  const en: LangFile<EnglishFile>[] = [];
  const de: LangFile<GermanFile>[] = [];

  for (const path of jsonFiles(join(root, 'src', 'lang', 'en'))) {
    const parsed = parse(path, problems);
    const entries: EnglishFile = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') entries[key] = value;
      else problems.push(`${path}: "${key}" must be a string.`);
    }
    en.push({ path, entries });
  }
  for (const path of jsonFiles(join(root, 'src', 'lang', 'de'))) {
    const parsed = parse(path, problems);
    const entries: GermanFile = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'string') {
        entries[key] = [value[0], value[1]];
      } else {
        problems.push(`${path}: "${key}" must be [text, fingerprint].`);
      }
    }
    de.push({ path, entries });
  }
  return { en, de, problems };
}

function parse(path: string, problems: string[]): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
    problems.push(`${path}: must be a JSON object.`);
  } catch (error) {
    problems.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return {};
}

/** All English lines of every file, by key. */
export function englishLines(catalog: Catalog): Map<string, string> {
  const lines = new Map<string, string>();
  for (const file of catalog.en) for (const [key, text] of Object.entries(file.entries)) lines.set(key, text);
  return lines;
}

/** All German entries of every file, by key. */
export function germanLines(catalog: Catalog): Map<string, [string, string]> {
  const lines = new Map<string, [string, string]>();
  for (const file of catalog.de) for (const [key, entry] of Object.entries(file.entries)) lines.set(key, entry);
  return lines;
}

/** One entry per line, so a change shows as one line in a diff. */
export function formatGermanFile(entries: GermanFile): string {
  const lines = Object.entries(entries).map(([key, [text, fp]]) => `  ${JSON.stringify(key)}: [${JSON.stringify(text)}, ${JSON.stringify(fp)}]`);
  return `{\n${lines.join(',\n')}\n}\n`;
}

export function writeGermanFile(path: string, entries: GermanFile): void {
  writeFileSync(path, formatGermanFile(entries));
}
