/**
 * Keeps `assets/manifest.json` in step with the files under `assets/`.
 *
 *   npm run assets:manifest            add or update the checksum of every file, fail on a file without an entry
 *   npm run assets:manifest -- --check change nothing, fail if any checksum is out of date
 *
 * The manifest's format, kept simple on purpose (decision 38, asset policy point 2):
 *
 *   {
 *     "assets": [
 *       {
 *         "path": "assets/models/conifer_pine_a.glb",   repository path, forward slashes
 *         "kind": "model",                              "model" | "texture" | "font"
 *         "description": "Broad pine-like conifer ...", what it is
 *         "source": "tools/blender/models_trees.py",    our script's path, or the page address of a third-party file
 *         "author": "...",                              who made it
 *         "licence": "CC0-1.0",                         for third-party files: "CC0-1.0" or "OFL-1.1"; ours name the project's licence
 *         "licencePage": "https://...",                 third-party files only: the licence page read on the day
 *         "date": "2026-12-05",                         day of download, or of the last change for our own files
 *         "conversion": "cwebp -q 82 ...",              optional: how an original was converted
 *         "sha256": "..."                               hex SHA-256 of the file as committed
 *       }
 *     ]
 *   }
 *
 * Entries are sorted by path. The manifest itself has no entry. For our own files (a source under
 * `tools/`) the date moves to today when the checksum changes; third-party dates stay the download day.
 * This script makes no network request.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export type AssetKind = 'model' | 'texture' | 'font';

export interface AssetEntry {
  path: string;
  kind: AssetKind;
  description: string;
  source: string;
  author: string;
  licence: string;
  licencePage?: string;
  date: string;
  conversion?: string;
  sha256: string;
}

export interface Manifest {
  assets: AssetEntry[];
}

const KINDS: readonly string[] = ['model', 'texture', 'font'];
const REQUIRED = ['path', 'kind', 'description', 'source', 'author', 'licence', 'date'] as const;

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === '.DS_Store') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

export function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Brings the manifest up to date. Returns the problems found and whether anything changed. */
export function updateManifest(root: string, manifest: Manifest, today: string, check: boolean): { problems: string[]; changed: boolean } {
  const problems: string[] = [];
  let changed = false;
  const byPath = new Map(manifest.assets.map((entry) => [entry.path, entry]));
  const files = walk(join(root, 'assets'))
    .map((file) => relative(root, file).split(sep).join('/'))
    .filter((path) => path !== 'assets/manifest.json');
  for (const path of files) {
    const entry = byPath.get(path);
    if (!entry) {
      problems.push(`${path}: no entry in assets/manifest.json`);
      continue;
    }
    const sum = sha256(join(root, path));
    if (entry.sha256 !== sum) {
      if (check) {
        problems.push(`${path}: checksum in the manifest is out of date (run npm run assets:manifest)`);
        continue;
      }
      if (entry.sha256 && entry.source.startsWith('tools/')) entry.date = today;
      entry.sha256 = sum;
      changed = true;
    }
  }
  const present = new Set(files);
  for (const entry of manifest.assets) {
    if (!present.has(entry.path)) problems.push(`${entry.path}: entry without a file`);
    for (const field of REQUIRED) {
      if (typeof entry[field] !== 'string' || entry[field] === '') problems.push(`${entry.path}: field "${field}" is missing`);
    }
    if (!KINDS.includes(entry.kind)) problems.push(`${entry.path}: kind "${entry.kind}" is not one of ${KINDS.join(', ')}`);
    if (!entry.source.startsWith('tools/') && !entry.licencePage) problems.push(`${entry.path}: a third-party file needs "licencePage"`);
  }
  const sorted = [...manifest.assets].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (sorted.some((entry, i) => entry !== manifest.assets[i])) {
    manifest.assets = sorted;
    changed = true;
  }
  return { problems, changed };
}

function main(): void {
  const root = process.cwd();
  const check = process.argv.includes('--check');
  const file = join(root, 'assets', 'manifest.json');
  const manifest: Manifest = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Manifest) : { assets: [] };
  const today = new Date().toISOString().slice(0, 10);
  const { problems, changed } = updateManifest(root, manifest, today, check);
  if (changed && !check) writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(`assets:manifest: ${problems.length} problem(s)`);
    process.exit(1);
  }
  console.log(`assets:manifest: ${manifest.assets.length} entries ok${changed && !check ? ' (updated)' : ''}`);
}

if (import.meta.filename === process.argv[1]) main();
