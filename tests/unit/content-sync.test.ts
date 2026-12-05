import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ContentItem } from '../../src/content/items.ts';
import { fingerprint } from '../../src/i18n/fingerprint.ts';
import { PLACEHOLDER, clearedItems, computeSync, writeSync } from '../../tools/content-sync/sync.ts';
import { makeRepo, removeRepo } from './helpers.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});

const header = '# Content check\n\nIntro stays.\n\n## Open questions for Marco\n\n- A question.\n\n## Items\n\n';
const footer = '\n\n## Looked up\n\nNotes stay.\n';

function repo(itemLines: string, english = 'Lamech died.', german = 'Lamech starb.'): string {
  const root = makeRepo({
    'docs/content-check.md': header + itemLines + footer,
    'src/content/status.json': '{\n  "checked": []\n}\n',
    'src/lang/en/event.json': JSON.stringify({ 'event.lamech_death.body': english }),
    'src/lang/de/event.json': JSON.stringify({ 'event.lamech_death.body': [german, fingerprint(english)] }),
  });
  roots.push(root);
  return root;
}

const item: ContentItem = {
  id: 'event.lamech_death',
  kind: 'event',
  textKeys: ['event.lamech_death.body'],
  references: ['Genesis 5:28-31'],
};

const line = (mark: ' ' | 'x', en: string, de: string) =>
  `- [${mark}] \`event.lamech_death\` · event · Genesis 5:28-31 · en:${fingerprint(en)} · de:${fingerprint(de)}`;

describe('content sync', () => {
  it('passes with an empty index and leaves the file as it is', () => {
    const root = repo(PLACEHOLDER);
    const result = computeSync(root, []);
    expect(result.problems).toEqual([]);
    expect(result.changed).toBe(false);
  });

  it('adds a missing item as unchecked and keeps the rest of the file', () => {
    const root = repo(PLACEHOLDER);
    const result = computeSync(root, [item]);
    expect(result.problems).toEqual([]);
    expect(result.changed).toBe(true);
    expect(result.checklist).toBe(header + line(' ', 'Lamech died.', 'Lamech starb.') + footer);
    expect(JSON.parse(result.status)).toEqual({ checked: [] });
  });

  it('keeps a cleared item cleared and lists it in the status', () => {
    const root = repo(line('x', 'Lamech died.', 'Lamech starb.'));
    const result = computeSync(root, [item]);
    expect(result.changed).toBe(true); // only the status file's content differs
    expect(result.checklist).toContain('- [x] `event.lamech_death`');
    expect(JSON.parse(result.status)).toEqual({ checked: ['event.lamech_death'] });
    writeSync(root, result);
    expect(computeSync(root, [item]).changed).toBe(false);
  });

  it('sets an item back to unchecked when the English or the German text changed', () => {
    const cleared = line('x', 'Lamech died.', 'Lamech starb.');
    const english = computeSync(repo(cleared, 'Lamech passed away.', 'Lamech starb.'), [item]);
    expect(english.checklist).toContain('- [ ] `event.lamech_death`');
    expect(english.checklist).toContain(`en:${fingerprint('Lamech passed away.')}`);
    const german = computeSync(repo(cleared, 'Lamech died.', 'Lamech ist gestorben.'), [item]);
    expect(german.checklist).toContain('- [ ] `event.lamech_death`');
    expect(JSON.parse(german.status)).toEqual({ checked: [] });
  });

  it('reports a text key without text, and a checklist line that is not in the index', () => {
    const root = repo(line(' ', 'Lamech died.', 'Lamech starb.'));
    const broken = computeSync(root, [{ ...item, textKeys: ['event.nowhere'] }]);
    expect(broken.problems.join('\n')).toContain('key "event.nowhere" has no English text');
    const orphan = computeSync(root, []);
    expect(orphan.problems.join('\n')).toContain('"event.lamech_death", which is not in the content index');
  });

  it('writes the files', () => {
    const root = repo(PLACEHOLDER);
    writeSync(root, computeSync(root, [item]));
    expect(readFileSync(join(root, 'docs/content-check.md'), 'utf8')).toContain('`event.lamech_death`');
  });
});

describe('content sync, step 1b (point 8)', () => {
  const cleared = line('x', 'Lamech died.', 'Lamech starb.');

  it.each([
    ['an indented line', `  ${cleared}`],
    ['a line with a tab', `\t${cleared}`],
    ['a line starting with "*"', cleared.replace(/^- /, '* ')],
    ['a line starting with "+"', cleared.replace(/^- /, '+ ')],
    ['a line without the bullet space', cleared.replace(/^- /, '-')],
    ['a numbered list item', cleared.replace(/^- /, '1. ')],
    ['a numbered list item with a bracket', cleared.replace(/^- /, '2) ')],
    ['an en dash as the bullet', cleared.replace(/^- /, '– ')],
    ['an em dash as the bullet', cleared.replace(/^- /, '— ')],
    ['a bullet sign', cleared.replace(/^- /, '• ')],
    ['a blockquote', `> ${cleared}`],
    ['a nested blockquote', `> > ${cleared}`],
    ['a blockquote without a space', `>${cleared}`],
    ['a zero-width space in front', `\u200b${cleared}`],
    ['a byte order mark in front', `\ufeff${cleared}`],
    ['a no-break space in front', `\u00a0${cleared}`],
    ['a zero-width joiner after the bullet', cleared.replace(/^- /, '-\u200d ')],
    ['a line with no bullet', cleared.replace(/^- /, '')],
  ])('reports %s as a problem, so that the item is not silently re-added unchecked', (_name, text) => {
    const result = computeSync(repo(`${text}\n${cleared.replace('[x]', '[ ]')}`), [item]);
    expect(result.problems.join('\n')).toContain('A checklist line must start with');
    const alone = computeSync(repo(text), [item]);
    expect(alone.problems.length).toBeGreaterThan(0);
  });

  it('ignores trailing white space: a cleared item stays cleared and nothing counts as changed', () => {
    const root = repo(`${cleared}   \t`);
    const result = computeSync(root, [item]);
    expect(result.problems).toEqual([]);
    expect(result.checklist).toContain('- [x] `event.lamech_death`');
    expect(JSON.parse(result.status)).toEqual({ checked: ['event.lamech_death'] });
    writeSync(root, result);
    expect(computeSync(root, [item]).changed).toBe(false);
    // A file that differs from the rebuilt one only by trailing white space is in sync.
    const padded = repo(`${line(' ', 'Lamech died.', 'Lamech starb.')}  `);
    expect(computeSync(padded, [item]).changed).toBe(false);
  });

  it('lists the cleared items with their fingerprints and leaves out the others', () => {
    const other = '- [ ] `event.other` · event · - · en:11111111 · de:22222222';
    const root = repo(`${cleared}\n${other}`);
    const report = clearedItems(root);
    expect(report.problems).toEqual([]);
    expect(report.lines).toEqual([
      `event.lamech_death · event · Genesis 5:28-31 · en:${fingerprint('Lamech died.')} · de:${fingerprint('Lamech starb.')}`,
    ]);
    expect(clearedItems(repo(PLACEHOLDER)).lines).toEqual([]);
  });
});

describe('the real repository', () => {
  it('is in sync', async () => {
    const { contentItems } = await import('../../src/content/items.ts');
    const result = computeSync(process.cwd(), contentItems);
    expect(result.problems).toEqual([]);
    expect(result.changed).toBe(false);
  });
});
