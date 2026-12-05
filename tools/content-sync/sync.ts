import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ContentItem } from '../../src/content/items.ts';
import { fingerprint } from '../../src/i18n/fingerprint.ts';
import { englishLines, germanLines, loadCatalog } from '../lib/catalog.ts';

export const PLACEHOLDER = 'No content items yet. The first ones are added when the event and text ids exist.';

const ITEM_LINE = /^- \[( |x)\] `([^`]+)` · (.*)$/;

export interface SyncResult {
  readonly problems: readonly string[];
  /** What was or would be written. */
  readonly checklist: string;
  readonly status: string;
  readonly changed: boolean;
}

interface ParsedItem {
  readonly checked: boolean;
  readonly kind: string;
  readonly references: string;
  readonly en: string;
  readonly de: string;
}

function parseItem(line: string): { id: string; item: ParsedItem } | undefined {
  const match = ITEM_LINE.exec(line);
  if (!match || !match[2] || match[3] === undefined) return undefined;
  const parts = match[3].split(' · ');
  const [kind, references, en, de] = parts;
  if (parts.length !== 4 || !kind || !references || !en?.startsWith('en:') || !de?.startsWith('de:')) return undefined;
  return {
    id: match[2],
    item: { checked: match[1] === 'x', kind, references, en: en.slice(3), de: de.slice(3) },
  };
}

function formatItem(id: string, item: ParsedItem): string {
  return `- [${item.checked ? 'x' : ' '}] \`${id}\` · ${item.kind} · ${item.references} · en:${item.en} · de:${item.de}`;
}

/**
 * A line that looks like a checklist line, however it is written: indented, in a blockquote, behind an
 * invisible character, with another bullet (also an en dash or a bullet sign) or as a numbered list item,
 * or with no bullet at all.
 */
const LOOSE_ITEM = /^(?:>\s*)*\s*(?:(?:[-*+•‣◦–—−]|\d+[.)])\s*)?\[[ xX]?\]/;
/** Characters that show nothing: formatting characters, control characters, fillers and variation selectors. */
const INVISIBLE = /\p{Cf}|\p{Cc}|\p{Variation_Selector}|\u034f|\u115f|\u1160|\u17b4|\u17b5|\u3164|\uffa0/gu;

/** Trailing white space is not a change. */
const withoutTrailingSpace = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n');

/** Reads the lines of the "## Items" section: the checklist lines by id, and everything else. */
function readItems(section: readonly string[], problems: string[]): { existing: Map<string, ParsedItem>; other: string[] } {
  const existing = new Map<string, ParsedItem>();
  const other: string[] = [];
  for (const raw of section) {
    const line = raw.trimEnd();
    if (line.startsWith('- [')) {
      const parsed = parseItem(line);
      if (!parsed) problems.push(`Cannot read the checklist line: ${line}`);
      else if (existing.has(parsed.id)) problems.push(`Item "${parsed.id}" is listed twice.`);
      else existing.set(parsed.id, parsed.item);
    } else if (LOOSE_ITEM.test(line.replace(INVISIBLE, ''))) {
      problems.push(`A checklist line must start with "- [ ]" or "- [x]" at the beginning of the line, with no indent, no quote mark, no invisible character and no other bullet or number: ${line}`);
    } else if (line.trim() !== '' && line.trim() !== PLACEHOLDER) {
      other.push(raw);
    }
  }
  return { existing, other };
}

/** Computes the new checklist and status from the content index and the translation files. Writes nothing. */
export function computeSync(root: string, items: readonly ContentItem[]): SyncResult {
  const problems: string[] = [];
  const checklistPath = join(root, 'docs', 'content-check.md');
  const original = existsSync(checklistPath) ? readFileSync(checklistPath, 'utf8') : '';
  const statusPath = join(root, 'src', 'content', 'status.json');
  const originalStatus = existsSync(statusPath) ? readFileSync(statusPath, 'utf8') : '';

  const lines = original.split('\n');
  const start = lines.findIndex((line) => line.trim() === '## Items');
  if (start < 0) {
    return { problems: ['docs/content-check.md has no "## Items" section.'], checklist: original, status: originalStatus, changed: false };
  }
  let end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  if (end < 0) end = lines.length;

  const { existing, other } = readItems(lines.slice(start + 1, end), problems);

  const catalog = loadCatalog(root);
  problems.push(...catalog.problems);
  const en = englishLines(catalog);
  const de = germanLines(catalog);

  const ids = new Set<string>();
  const out: string[] = [];
  const checkedIds: string[] = [];
  for (const item of items) {
    if (ids.has(item.id)) problems.push(`Content id "${item.id}" is used twice in the index.`);
    ids.add(item.id);
    const enParts: string[] = [];
    const deParts: string[] = [];
    for (const key of item.textKeys) {
      const english = en.get(key);
      const german = de.get(key);
      if (english === undefined) problems.push(`Item "${item.id}": key "${key}" has no English text.`);
      if (german === undefined) problems.push(`Item "${item.id}": key "${key}" has no German text.`);
      enParts.push(english ?? '');
      deParts.push(german?.[0] ?? '');
    }
    const current: ParsedItem = {
      checked: false,
      kind: item.kind,
      references: item.references.length > 0 ? item.references.join('; ') : '-',
      en: fingerprint(enParts.join('\n')),
      de: fingerprint(deParts.join('\n')),
    };
    const before = existing.get(item.id);
    const unchanged =
      before !== undefined &&
      before.en === current.en &&
      before.de === current.de &&
      before.kind === current.kind &&
      before.references === current.references;
    const next: ParsedItem = { ...current, checked: before?.checked === true && unchanged };
    if (next.checked) checkedIds.push(item.id);
    out.push(formatItem(item.id, next));
  }
  for (const id of existing.keys()) {
    if (!ids.has(id)) problems.push(`The checklist has "${id}", which is not in the content index. Remove the line by hand if the item is gone.`);
  }

  const body = [...other, ...(other.length > 0 && out.length > 0 ? [''] : []), ...(out.length > 0 ? out : [PLACEHOLDER])];
  const rebuilt = [...lines.slice(0, start + 1), '', ...body, '', ...lines.slice(end)];
  const checklist = rebuilt.join('\n');
  const status = `${JSON.stringify({ checked: checkedIds.sort() }, null, 2)}\n`;
  return { problems, checklist, status, changed: withoutTrailingSpace(checklist) !== withoutTrailingSpace(original) || status !== originalStatus };
}

/**
 * Every item whose line in docs/content-check.md is `[x]`, with its fingerprints, exactly as the file has them.
 * A reviewer compares this output with the one of the previous commit to see what was cleared.
 */
export function clearedItems(root: string): { problems: string[]; lines: string[] } {
  const problems: string[] = [];
  const path = join(root, 'docs', 'content-check.md');
  const lines = (existsSync(path) ? readFileSync(path, 'utf8') : '').split('\n');
  const start = lines.findIndex((line) => line.trim() === '## Items');
  if (start < 0) return { problems: ['docs/content-check.md has no "## Items" section.'], lines: [] };
  let end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  if (end < 0) end = lines.length;
  const { existing } = readItems(lines.slice(start + 1, end), problems);
  const cleared = [...existing]
    .filter(([, item]) => item.checked)
    .map(([id, item]) => `${id} · ${item.kind} · ${item.references} · en:${item.en} · de:${item.de}`);
  return { problems, lines: cleared };
}

export function writeSync(root: string, result: SyncResult): void {
  writeFileSync(join(root, 'docs', 'content-check.md'), result.checklist);
  writeFileSync(join(root, 'src', 'content', 'status.json'), result.status);
}
