import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/*
 * Step 32d's review (item 5): the page loads a fixture's record on demand (`fixtureText` in src/sim/fixture-records.ts,
 * a dynamic import per record), never at its start. src/sim/fixtures.ts imports all eight records statically (about
 * 1 MB) for the tests and the checkpoint tool; while src/sim/index.ts re-exported it, the records stood in the page's
 * static import graph and stayed out of the main script only by tree-shaking. This test walks the static import graph
 * of src/app/main.ts (every relative import and re-export, type-only ones included; a dynamic import() is a chunk of
 * its own and is not followed) and fails when it reaches src/sim/fixtures.ts or a record.
 */

const ROOT = process.cwd();
const ENTRY = resolve(ROOT, 'src/app/main.ts');

/** The relative files a file imports or re-exports from statically. */
function staticImportsOf(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    const spec = node.moduleSpecifier;
    if (!spec || !ts.isStringLiteral(spec) || !spec.text.startsWith('.')) continue;
    // A path written without its extension names the same file (the review's trial: `from './fixtures'` passed lint, the type check and this walk).
    const target = resolve(dirname(file), spec.text);
    out.push([target, `${target}.ts`, resolve(target, 'index.ts')].find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? target);
  }
  return out;
}

/** Every file the entry reaches through static imports, relative to the root. */
function staticGraph(entry: string): string[] {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  for (let k = 0; k < queue.length; k++) {
    const file = queue[k] as string;
    // Only source files are read for their imports; a JSON file or a style sheet is a leaf.
    if (!file.endsWith('.ts')) continue;
    for (const next of staticImportsOf(file)) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen].map((f) => relative(ROOT, f)).sort();
}

describe('the page’s static import graph', () => {
  it('reaches the simulation, and the records only through the loader that imports them on demand', () => {
    const graph = staticGraph(ENTRY);
    expect(graph.length).toBeGreaterThan(50);
    // The walk sees what it should: the simulation's index and the loader of the records.
    expect(graph).toContain('src/sim/index.ts');
    expect(graph).toContain('src/sim/fixture-records.ts');
    // And never the file of the prepared states, nor a record.
    expect(graph).not.toContain('src/sim/fixtures.ts');
    expect(graph.filter((f) => f.startsWith('src/sim/fixture-records/'))).toEqual([]);
  });

  it('would see the records if a file of the page imported them statically', () => {
    // The walk itself, on the file that does import them: it finds all eight.
    const graph = staticGraph(resolve(ROOT, 'src/sim/fixtures.ts'));
    expect(graph.filter((f) => f.startsWith('src/sim/fixture-records/') && f.endsWith('.json'))).toHaveLength(8);
  });
});
