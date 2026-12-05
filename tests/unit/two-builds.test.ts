import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The browser tests run the game built with `vite build --mode e2e` (`dist-e2e/`); the published game is
 * `vite build` (`dist/`). The tests are only worth something if the two are the same game. They differ in one
 * compile-time flag: whether `?lang=xx` is accepted (`pseudoEnabled()` in src/i18n/index.ts, the only file
 * that may read `import.meta.env`, enforced by the lint rule `tevah/no-import-meta-env`). This test builds
 * both, with the same configuration and the same npm scripts' options, into temporary folders (so that it
 * neither disturbs nor depends on `dist/`), and proves that nothing else differs.
 */

const vite = join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
let base = '';
const out = (name: string) => join(base, name);

function build(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [vite, 'build', '--emptyOutDir', ...args], { stdio: 'pipe', env: { ...process.env, NODE_ENV: 'production' } });
    let log = '';
    child.stdout.on('data', (chunk: Buffer) => (log += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (log += chunk.toString()));
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`vite build failed (${code}):\n${log}`))));
  });
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'tevah-builds-'));
  await Promise.all([build(['--outDir', out('dist')]), build(['--mode', 'e2e', '--outDir', out('dist-e2e')])]);
}, 120_000);
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** File names with the content hash taken out: index-AbCd1234.js becomes index-HASH.js. */
const unhash = (text: string): string => text.replace(/-[A-Za-z0-9_-]{8}\.(js|css)\b/g, '-HASH.$1');
const files = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort();
const read = (dir: string, pattern: RegExp): string => {
  const name = files(dir).find((file) => pattern.test(file));
  if (!name) throw new Error(`no ${String(pattern)} in ${dir}`);
  return readFileSync(join(dir, name), 'utf8');
};

describe('dist/ and dist-e2e/ (step 1c, point 8)', () => {
  it('hold the same files, and the same page apart from the hashes in the names', () => {
    expect(files(out('dist-e2e')).map(unhash).sort()).toEqual(files(out('dist')).map(unhash).sort());
    expect(unhash(readFileSync(join(out('dist-e2e'), 'index.html'), 'utf8'))).toBe(unhash(readFileSync(join(out('dist'), 'index.html'), 'utf8')));
  });

  it('have the same stylesheet, byte for byte', () => {
    expect(read(out('dist-e2e'), /\.css$/)).toBe(read(out('dist'), /\.css$/));
  });

  it('have scripts that differ in one flag only', () => {
    const published = read(out('dist'), /\.js$/);
    const e2e = read(out('dist-e2e'), /\.js$/);
    expect(e2e).not.toBe(published);
    // Trim what the two share at the start and at the end; what is left in the middle is every difference.
    let start = 0;
    while (start < published.length && start < e2e.length && published[start] === e2e[start]) start++;
    let end = 0;
    while (end < published.length - start && end < e2e.length - start && published[published.length - 1 - end] === e2e[e2e.length - 1 - end]) end++;
    const a = published.slice(start, published.length - end);
    const b = e2e.slice(start, e2e.length - end);
    // One constant folded from false to true: a few characters in one place, not code that only one build has.
    expect(a.length, `published: ${a}`).toBeLessThanOrEqual(4);
    expect(b.length, `e2e: ${b}`).toBeLessThanOrEqual(4);
    expect(Math.abs(published.length - e2e.length)).toBeLessThanOrEqual(1);
  });

  it('differ in the flag that switches the pseudo-language on, and in that only', () => {
    // The published script cannot be asked for ?lang=xx: pseudoEnabled() is a constant false there, true in the e2e build.
    expect(read(out('dist'), /\.js$/)).toMatch(/return!1\}/);
    expect(read(out('dist-e2e'), /\.js$/)).toMatch(/return!0\}/);
  });
});
