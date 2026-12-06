import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Proof that no browser test disappeared: takes two outputs of `npx playwright test --list --reporter=json`
 * and reports every pair of project and test title that is in the first and not in the second.
 *
 *     node tools/e2e-compare/compare.ts <before.json> <after.json>
 *
 * Exit code 1 if a pair is missing, so that it can be used in a script; the lead decides whether each
 * missing pair is explained (moved to another spec, or not applicable for a reason that is written down).
 */

interface Suite {
  readonly title?: string;
  readonly suites?: readonly Suite[];
  readonly specs?: readonly { readonly title: string; readonly file: string; readonly tests: readonly { readonly projectName: string }[] }[];
}

export interface Pair {
  readonly project: string;
  readonly title: string;
  readonly file: string;
}

/** Every (project, title) of a Playwright JSON list, with the file it is in. */
export function pairsOf(report: { readonly suites?: readonly Suite[] }): Pair[] {
  const out: Pair[] = [];
  const walk = (suite: Suite): void => {
    for (const child of suite.suites ?? []) walk(child);
    for (const spec of suite.specs ?? []) for (const test of spec.tests) out.push({ project: test.projectName, title: spec.title, file: spec.file });
  };
  for (const suite of report.suites ?? []) walk(suite);
  return out;
}

/** The pairs of `before` that `after` does not have, in the order of `before`. */
export function missing(before: { readonly suites?: readonly Suite[] }, after: { readonly suites?: readonly Suite[] }): Pair[] {
  const key = (pair: Pair): string => `${pair.project}\u0000${pair.title}`;
  const there = new Set(pairsOf(after).map(key));
  return pairsOf(before).filter((pair) => !there.has(key(pair)));
}

function main(): number {
  const [beforePath, afterPath] = process.argv.slice(2);
  if (beforePath === undefined || afterPath === undefined) {
    console.error('usage: node tools/e2e-compare/compare.ts <before.json> <after.json>');
    return 2;
  }
  const read = (path: string): { suites?: Suite[] } => JSON.parse(readFileSync(path, 'utf8')) as { suites?: Suite[] };
  const gone = missing(read(beforePath), read(afterPath));
  for (const pair of gone) console.log(`${pair.project} | ${pair.file} | ${pair.title}`);
  console.log(`${gone.length} pair(s) of project and title in the first list and not in the second`);
  return gone.length === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
