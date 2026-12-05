import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** Folders that hold no source of this checkout: other checkouts, dependencies, build and test output. */
const SKIP = new Set(['node_modules', '.git', '.claude', 'dist', 'dist-e2e', 'test-results', 'playwright-report', 'coverage']);

export function filesOf(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...filesOf(path));
    else found.push(path);
  }
  return found;
}

/** Extensions that the type check, the layer rule and the string check do not know; `src/` holds `.ts` only. */
const FORBIDDEN_IN_SRC = /\.(?:mts|cts|tsx|jsx)$/i;

/**
 * Files that must not be in the repository:
 *  - under `src/`, a file with the extension .mts, .cts, .tsx or .jsx (the TypeScript project, the layer rule
 *    and the string check read .ts only);
 *  - a `.env` file anywhere: Vite would read it into `import.meta.env` and make the browser tests' build and the
 *    published build differ in more than the one flag (tests/unit/two-builds.test.ts).
 */
export function forbiddenFiles(root: string): string[] {
  const problems: string[] = [];
  for (const file of filesOf(root)) {
    const rel = relative(root, file);
    const name = rel.split('/').pop() ?? rel;
    if (/^\.env(?:\..*)?$/.test(name)) problems.push(`${rel}: an .env file; Vite reads it into import.meta.env. Do not add one.`);
    if (rel.startsWith('src/') && FORBIDDEN_IN_SRC.test(name)) problems.push(`${rel}: files under src/ are .ts (other extensions escape the checks).`);
  }
  return problems;
}
