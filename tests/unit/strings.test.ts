import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fingerprint } from '../../src/i18n/fingerprint.ts';
import { checkStrings, recordFingerprints } from '../../tools/strings/check.ts';
import { makeRepo, removeRepo } from './helpers.ts';

const roots: string[] = [];
function repo(files: Record<string, string>): string {
  const root = makeRepo(files);
  roots.push(root);
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});

const en = (lines: Record<string, string>) => JSON.stringify(lines);
const de = (lines: Record<string, [string, string]>) => JSON.stringify(lines);
const code = "import { t } from '../i18n/index.ts';\nt('ui.hello');\nt('ui.bye');\n";

function good(): Record<string, string> {
  return {
    'src/lang/en/ui.json': en({ 'ui.hello': 'Hello', 'ui.bye': 'Bye' }),
    'src/lang/de/ui.json': de({ 'ui.hello': ['Hallo', fingerprint('Hello')], 'ui.bye': ['Tschüss', fingerprint('Bye')] }),
    'src/app/main.ts': code,
  };
}

describe('string check', () => {
  it('passes when everything agrees', () => {
    expect(checkStrings(repo(good())).problems).toEqual([]);
  });

  it('fails on a key missing in German', () => {
    const files = good();
    files['src/lang/de/ui.json'] = de({ 'ui.hello': ['Hallo', fingerprint('Hello')] });
    expect(checkStrings(repo(files)).problems).toEqual(['Missing in German: "ui.bye".']);
  });

  it('fails on a German entry whose English line is gone', () => {
    const files = good();
    files['src/lang/en/ui.json'] = en({ 'ui.hello': 'Hello' });
    files['src/app/main.ts'] = "t('ui.hello');";
    expect(checkStrings(repo(files)).problems).toEqual(['Orphan German entry: "ui.bye" has no English line.']);
  });

  it('fails on a stale German entry and lists it', () => {
    const files = good();
    files['src/lang/en/ui.json'] = en({ 'ui.hello': 'Hello there', 'ui.bye': 'Bye' });
    const report = checkStrings(repo(files));
    expect(report.stale).toEqual(['ui.hello']);
    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]).toContain('Stale German entry: "ui.hello"');
  });

  it('fails on a key no code references', () => {
    const files = good();
    files['src/app/main.ts'] = "t('ui.hello');";
    expect(checkStrings(repo(files)).problems).toEqual(['Unused key: "ui.bye" is not referenced by any code.']);
  });

  it('counts a key written as a plain literal (for example in the content index) as referenced', () => {
    const files = good();
    files['src/app/main.ts'] = "t('ui.hello');";
    files['src/content/items.ts'] = "export const x = { textKeys: ['ui.bye'] };";
    expect(checkStrings(repo(files)).problems).toEqual([]);
  });

  it('fails on t() with a key that has no text', () => {
    const files = good();
    files['src/app/main.ts'] = code + "t('ui.nowhere');\n";
    expect(checkStrings(repo(files)).problems).toEqual(['src/app/main.ts: t("ui.nowhere") has no English text.']);
  });

  it('fails on a badly formed key and on a German entry of the wrong shape', () => {
    const files = good();
    files['src/lang/en/ui.json'] = en({ 'ui.hello': 'Hello', 'ui.bye': 'Bye', 'Ui-Bad': 'x' });
    files['src/lang/de/ui.json'] = JSON.stringify({ 'ui.hello': 'Hallo', 'ui.bye': ['Tschüss', fingerprint('Bye')] });
    const problems = checkStrings(repo(files)).problems.join('\n');
    expect(problems).toContain('Bad key "Ui-Bad"');
    expect(problems).toContain('"ui.hello" must be [text, fingerprint]');
  });

  it('records the fingerprint of a checked translation', () => {
    const files = good();
    files['src/lang/en/ui.json'] = en({ 'ui.hello': 'Hello there', 'ui.bye': 'Bye' });
    const root = repo(files);
    expect(recordFingerprints(root, ['ui.hello'])).toEqual([]);
    expect(checkStrings(root).problems).toEqual([]);
    const written = JSON.parse(readFileSync(join(root, 'src/lang/de/ui.json'), 'utf8')) as Record<string, string[]>;
    expect(written['ui.hello']).toEqual(['Hallo', fingerprint('Hello there')]);
    expect(recordFingerprints(root, ['ui.unknown'])).toEqual(['"ui.unknown" has no German entry.']);
  });
});
