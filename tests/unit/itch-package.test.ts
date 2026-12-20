import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { checkPackage, MAX_FILE_BYTES, MAX_FILES, MAX_PATH_LENGTH, MAX_TOTAL_BYTES } from '../../tools/itch/check.ts';
import { makeZip, type ZipEntry } from '../../tools/itch/zip.ts';

/** A small reader of the ZIP the tool writes: through the central directory, as unzip does. */
function readZip(zip: Buffer): Map<string, Buffer> {
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const path = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(start, start + size);
    out.set(path, method === 8 ? inflateRawSync(body) : Buffer.from(body));
    at += 46 + nameLength;
  }
  return out;
}

const text = (path: string, body: string): ZipEntry => ({ path, data: Buffer.from(body) });
const GOOD: ZipEntry[] = [
  text('index.html', '<!doctype html><script type="module" src="./assets/a.js"></script><link rel="stylesheet" href="./assets/a.css"><a href="https://example.org/x">out</a>'),
  text('assets/a.js', 'x'.repeat(5000)),
  text('assets/a.css', '@font-face{src:url(../fonts/f.woff2)} .a{background:url("data:image/png;base64,AAAA")}'),
  { path: 'fonts/f.woff2', data: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]) },
  text('über/ü.txt', 'utf8'),
];

describe('the itch.io package', () => {
  it('has the same bytes for the same files, in whatever order they come', () => {
    const a = makeZip(GOOD);
    expect(makeZip([...GOOD].reverse()).equals(a)).toBe(true);
    expect(makeZip(GOOD.map((e) => ({ ...e, data: Buffer.from(e.data) }))).equals(a)).toBe(true);
  });

  it('reads back with every file, UTF-8 names and `/` paths, and index.html at the top', () => {
    const files = readZip(makeZip(GOOD));
    expect([...files.keys()].sort()).toEqual(GOOD.map((e) => e.path).sort());
    for (const entry of GOOD) expect(files.get(entry.path)?.equals(entry.data), entry.path).toBe(true);
    expect(files.has('index.html')).toBe(true);
  });

  it('reads back with unzip where it exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'itch-unit-'));
    cleanup.push(dir);
    writeFileSync(join(dir, 'a.zip'), makeZip(GOOD));
    const test = spawnSync('unzip', ['-tq', join(dir, 'a.zip')], { encoding: 'utf8' });
    if (test.error) return; // no unzip on this machine
    expect(test.status, test.stdout + test.stderr).toBe(0);
  });

  it('stores what is compressed already and deflates the rest', () => {
    const zip = makeZip([text('a.txt', 'y'.repeat(10000)), { path: 'b.woff2', data: Buffer.from('y'.repeat(10000)) }]);
    expect(zip.length).toBeLessThan(10300);
    expect(zip.length).toBeGreaterThan(10000);
  });

  it('takes a good package', () => {
    expect(checkPackage(GOOD)).toEqual([]);
  });

  it('has the limits of itch.io\'s page for HTML5 games as constants', () => {
    expect([MAX_FILES, MAX_PATH_LENGTH, MAX_FILE_BYTES, MAX_TOTAL_BYTES]).toEqual([1000, 240, 200_000_000, 500_000_000]);
  });

  const refused = (entries: ZipEntry[], pattern: RegExp): void => {
    expect(checkPackage(entries).join('\n')).toMatch(pattern);
  };
  it('refuses a package without index.html at the top', () => {
    refused([text('game/index.html', '<p>')], /no index\.html/);
  });
  it('refuses more than 1,000 files', () => {
    refused([text('index.html', '<p>'), ...Array.from({ length: MAX_FILES }, (_, i) => text(`f/${i}.txt`, ''))], /1001 files/);
    expect(checkPackage([text('index.html', '<p>'), ...Array.from({ length: MAX_FILES - 1 }, (_, i) => text(`f/${i}.txt`, ''))])).toEqual([]);
  });
  it('refuses a path longer than 240 characters', () => {
    refused([text('index.html', '<p>'), text(`${'d/'.repeat(100)}${'x'.repeat(41)}`, '')], /241 characters/);
  });
  it('refuses a file over 200 MB and more than 500 MB, without holding them in memory', () => {
    const big = (size: number): Buffer => ({ length: size, toString: () => '' }) as unknown as Buffer;
    refused([text('index.html', '<p>'), { path: 'a.bin', data: big(MAX_FILE_BYTES + 1) }], /at most 200000000 for one file/);
    expect(checkPackage([text('index.html', '<p>'), { path: 'a.bin', data: big(MAX_FILE_BYTES) }])).toEqual([]);
    refused([text('index.html', '<p>'), ...[1, 2, 3].map((i) => ({ path: `${i}.bin`, data: big(MAX_FILE_BYTES) }))], /unpacked/);
  });
  it('refuses a root-relative or absolute address of a file of the game, in index.html and in the CSS', () => {
    for (const bad of ['<script src="/assets/a.js"></script>', '<link href="http://localhost:4173/a.css">', '<img src="https://someone.github.io/game/a.png">', "<script src='//cdn.example/a.js'>", '<link href=/a.css>']) refused([text('index.html', bad)], /index\.html names a file/);
    refused([text('index.html', '<p>'), text('assets/a.css', '.a{background:url(/img/a.png)}')], /a\.css names a file/);
    refused([text('index.html', '<p>'), text('assets/a.css', '@import "https://fonts.example/a.css";')], /a\.css names a file/);
  });
  it('refuses two paths that differ only in case, and a pre-compressed file', () => {
    refused([text('index.html', '<p>'), text('a/B.png', ''), text('a/b.png', '')], /upper and lower case/);
    refused([text('index.html', '<p>'), text('a.js.br', '')], /already compressed/);
    refused([text('index.html', '<p>'), text('a.js.gz', '')], /already compressed/);
  });
});

describe('npm run package:itch', () => {
  const root = resolve(import.meta.dirname, '../..');
  it('writes one ZIP of a site folder, the same bytes twice, and refuses a bad one with a message and a failing exit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'itch-cli-'));
    cleanup.push(dir);
    const site = join(dir, 'site');
    mkdirSync(join(site, 'assets'), { recursive: true });
    writeFileSync(join(site, 'index.html'), '<script src="./assets/a.js"></script>');
    writeFileSync(join(site, 'assets/a.js'), 'let a = 1;');
    const run = (out: string): string => execFileSync('node', [join(root, 'tools/itch/index.ts'), '--site', site, '--out', out, '--label', 'x'], { cwd: root, encoding: 'utf8' });
    expect(run(join(dir, 'one.zip'))).toMatch(/2 files/);
    run(join(dir, 'two.zip'));
    expect(readFileSync(join(dir, 'one.zip')).equals(readFileSync(join(dir, 'two.zip')))).toBe(true);
    expect([...readZip(readFileSync(join(dir, 'one.zip'))).keys()]).toEqual(['assets/a.js', 'index.html']);
    writeFileSync(join(site, 'index.html'), '<script src="/assets/a.js"></script>');
    const bad = spawnSync('node', [join(root, 'tools/itch/index.ts'), '--site', site, '--out', join(dir, 'bad.zip')], { cwd: root, encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toMatch(/starts at the root/);
  });
});

const cleanup: string[] = [];
afterAll(() => {
  for (const dir of cleanup) rmSync(dir, { recursive: true, force: true });
});
