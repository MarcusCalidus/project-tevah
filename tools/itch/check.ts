import type { ZipEntry } from './zip.ts';

/**
 * What itch.io refuses or breaks in an HTML5 game, as its page for creators states it (read by the lead on 2026-12-19):
 * https://itch.io/docs/creators/html5 . All limits are for the content after extraction. Their support can lift them; this
 * check does not.
 */
export const MAX_FILES = 1000;
/** A file name with its path. */
export const MAX_PATH_LENGTH = 240;
/** The page says "MB"; the check reads it as 10^6 bytes, the smaller reading. */
export const MAX_FILE_BYTES = 200 * 1000 * 1000;
export const MAX_TOTAL_BYTES = 500 * 1000 * 1000;

/** Attributes whose value is a file of the game, in `index.html`. An anchor (`<a href>`) is a link out and is no file of the game. */
const TAG = /<(?!a[\s>])([a-z][a-z0-9-]*)\b[^>]*>/gi;
const ATTRIBUTE = /\b(?:src|href|poster|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;
const CSS_IMPORT = /@import\s+(?:"([^"]*)"|'([^']*)')/gi;

/** Why an address does not work when the game is served from a folder of another origin, or null where it does. */
function badAddress(address: string): string | null {
  const value = address.trim();
  if (value === '' || value.startsWith('#') || /^(?:data|blob|about|javascript):/i.test(value)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return 'an absolute address (http://localhost, the GitHub Pages address or another)';
  if (value.startsWith('/')) return 'an address that starts at the root of the server';
  return null;
}

function addressesIn(text: string, isHtml: boolean): string[] {
  const found: string[] = [];
  const collect = (pattern: RegExp, source: string): void => {
    for (const match of source.matchAll(pattern)) found.push(match[1] ?? match[2] ?? match[3] ?? '');
  };
  if (isHtml) {
    for (const tag of text.matchAll(TAG)) collect(ATTRIBUTE, tag[0]);
  }
  collect(CSS_URL, text);
  collect(CSS_IMPORT, text);
  return found;
}

/** Everything itch.io would refuse or break in this package, as plain sentences. Empty for a good one. */
export function checkPackage(entries: readonly ZipEntry[]): string[] {
  const problems: string[] = [];
  if (!entries.some((entry) => entry.path === 'index.html')) problems.push('There is no index.html at the top of the package: itch.io starts the game from it.');
  if (entries.length > MAX_FILES) problems.push(`The package has ${entries.length} files; itch.io takes at most ${MAX_FILES}.`);
  let total = 0;
  const lower = new Map<string, string>();
  for (const entry of entries) {
    total += entry.data.length;
    if (entry.path.length > MAX_PATH_LENGTH) problems.push(`The path of ${entry.path.slice(0, 60)}... is ${entry.path.length} characters long; itch.io takes at most ${MAX_PATH_LENGTH}.`);
    if (entry.data.length > MAX_FILE_BYTES) problems.push(`${entry.path} is ${entry.data.length} bytes; itch.io takes at most ${MAX_FILE_BYTES} for one file.`);
    if (/\.(?:gz|br)$/i.test(entry.path)) problems.push(`${entry.path} is already compressed: itch.io compresses by itself and would serve it wrongly. Ship the plain file.`);
    const key = entry.path.toLowerCase();
    const other = lower.get(key);
    if (other !== undefined && other !== entry.path) problems.push(`${other} and ${entry.path} differ only in upper and lower case; itch.io's names are case sensitive and a system that is not would mix them up.`);
    lower.set(key, entry.path);
    if (/(?:^|\/)\.\.?(?:\/|$)/.test(entry.path) || entry.path.startsWith('/') || entry.path.includes('\\')) problems.push(`${entry.path} is not a plain relative path with "/".`);
    const html = entry.path === 'index.html';
    if (html || entry.path.endsWith('.css')) {
      for (const address of addressesIn(entry.data.toString('utf8'), html)) {
        const why = badAddress(address);
        if (why !== null) problems.push(`${entry.path} names a file of the game by ${why}: "${address}". Only relative addresses work, because itch.io serves the game from a sub-folder of another origin.`);
      }
    }
  }
  if (total > MAX_TOTAL_BYTES) problems.push(`The package holds ${total} bytes unpacked; itch.io takes at most ${MAX_TOTAL_BYTES}.`);
  return problems;
}
