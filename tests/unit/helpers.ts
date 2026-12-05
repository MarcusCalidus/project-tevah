import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** Makes a small repository on disk from a map of path to content, and returns its root. */
export function makeRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'tevah-'));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

export function removeRepo(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

/** Lints a piece of code as if it were the file at `path` (relative to the repository), with the real configuration. */
export async function lintAs(path: string, code: string, cwd = process.cwd()): Promise<string[]> {
  const { ESLint } = await import('eslint');
  const eslint = new ESLint({ cwd });
  const [result] = await eslint.lintText(code, { filePath: join(process.cwd(), path) });
  return (result?.messages ?? []).map((m) => `${m.ruleId}: ${m.message}`);
}
