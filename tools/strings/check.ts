import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fingerprint } from '../../src/i18n/fingerprint.ts';
import { englishLines, germanLines, loadCatalog, writeGermanFile } from '../lib/catalog.ts';

const KEY_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*(\.[a-z0-9]+(_[a-z0-9]+)*)+$/;

/** Texts that are the same in English and German on purpose (names of languages, loan words). */
export interface AllowSame {
  readonly texts: readonly string[];
  readonly keys: readonly string[];
}

const ALLOW_SAME_FILE = join(import.meta.dirname, 'allow-same.json');

export function loadAllowSame(path = ALLOW_SAME_FILE): AllowSame {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<Record<'texts' | 'keys', unknown>>;
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
  return { texts: list(parsed.texts), keys: list(parsed.keys) };
}

/**
 * A text counts as filled only if it has at least one letter or digit outside its placeholders. White space,
 * zero-width and other formatting characters, punctuation, symbols and a text that is only `{placeholders}`
 * show the player nothing that a translator wrote.
 */
function isBlank(text: string): boolean {
  return !/[\p{L}\p{N}]/u.test(text.replace(/\{[a-z0-9_]+\}/g, ''));
}

const normal = (text: string): string => text.normalize('NFC').replace(/\s+/g, ' ').trim();

export interface Report {
  readonly problems: readonly string[];
  /** Things worth a look that do not fail the check, such as a German line identical to the English one. */
  readonly warnings: readonly string[];
  /** Keys whose German fingerprint differs from the current English line. */
  readonly stale: readonly string[];
}

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path));
    else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) found.push(path);
  }
  return found;
}

/** Quoted strings in the code that look like keys, and the literal keys passed to `t(...)`. */
export function scanCode(root: string): { referenced: Set<string>; calls: { key: string; file: string }[] } {
  const referenced = new Set<string>();
  const calls: { key: string; file: string }[] = [];
  const langDir = join(root, 'src', 'lang');
  for (const file of sourceFiles(join(root, 'src'))) {
    if (file.startsWith(langDir + sep)) continue;
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/(["'`])([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)\1/g)) {
      if (match[2]) referenced.add(match[2]);
    }
    for (const match of text.matchAll(/(?<![\w.])t\(\s*(["'`])([^"'`]+)\1/g)) {
      if (match[2]) calls.push({ key: match[2], file: relative(root, file) });
    }
  }
  return { referenced, calls };
}

export function checkStrings(root: string, allowSame: AllowSame = loadAllowSame()): Report {
  const catalog = loadCatalog(root);
  const problems: string[] = [...catalog.problems];
  const stale: string[] = [];
  const warnings: string[] = [];
  const en = englishLines(catalog);
  const de = germanLines(catalog);

  for (const key of en.keys()) {
    if (!KEY_PATTERN.test(key)) problems.push(`Bad key "${key}": use lowercase words joined by "_" inside a dotted namespace.`);
  }
  for (const key of en.keys()) {
    if (!de.has(key)) problems.push(`Missing in German: "${key}".`);
  }
  for (const [key, text] of en) {
    if (isBlank(text)) problems.push(`Empty English text: "${key}".`);
  }
  for (const [key, [text]] of de) {
    if (isBlank(text)) problems.push(`Empty German text: "${key}".`);
  }
  for (const [key, [text]] of de) {
    const english = en.get(key);
    if (english === undefined || isBlank(text) || isBlank(english)) continue;
    if (!/\p{L}/u.test(english.replace(/\{[a-z0-9_]+\}/g, '')) || allowSame.keys.includes(key) || allowSame.texts.includes(english)) continue;
    if (normal(text) === normal(english)) {
      warnings.push(`Warning: German text of "${key}" is identical to the English one; translate it, or add it to tools/strings/allow-same.json.`);
    }
  }
  for (const [key, [, fp]] of de) {
    const english = en.get(key);
    if (english === undefined) {
      problems.push(`Orphan German entry: "${key}" has no English line.`);
    } else if (fp !== fingerprint(english)) {
      stale.push(key);
      problems.push(`Stale German entry: "${key}" was made from an English line that has since changed.`);
    }
  }

  const { referenced, calls } = scanCode(root);
  for (const { key, file } of calls) {
    if (!en.has(key)) problems.push(`${file}: t("${key}") has no English text.`);
  }
  for (const key of en.keys()) {
    if (!referenced.has(key)) problems.push(`Unused key: "${key}" is not referenced by any code.`);
  }
  return { problems, warnings, stale };
}

/** Writes the current English fingerprint into the named German entries, after the translation has been checked. */
export function recordFingerprints(root: string, keys: readonly string[]): string[] {
  const catalog = loadCatalog(root);
  const en = englishLines(catalog);
  const errors: string[] = [];
  const pending = new Set(keys);
  for (const file of catalog.de) {
    let changed = false;
    for (const key of Object.keys(file.entries)) {
      if (!pending.has(key)) continue;
      pending.delete(key);
      const english = en.get(key);
      const entry = file.entries[key];
      if (english === undefined || entry === undefined) {
        errors.push(`"${key}" has no English line.`);
        continue;
      }
      entry[1] = fingerprint(english);
      changed = true;
    }
    if (changed) writeGermanFile(file.path, file.entries);
  }
  for (const key of pending) errors.push(`"${key}" has no German entry.`);
  return errors;
}
