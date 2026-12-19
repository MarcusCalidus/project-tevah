/**
 * Keeps `assets/manifest.json` in step with the files under `assets/`.
 *
 *   npm run assets:manifest            add or update the checksum of every file, fail on a file without an entry
 *   npm run assets:manifest -- --check change nothing, fail if any checksum is out of date
 *
 * The manifest's format (the shape the gate's checker in tools/asset-check/check.ts reads):
 *
 *   {
 *     "files": [
 *       {
 *         "path": "assets/models/conifer_pine_a.glb",   repository path, forward slashes
 *         "kind": "model",                              "model" | "texture" | "font"
 *         "title": "Pine-like conifer a: ...",          what it is
 *         "source": "tools/blender/models_conifers.py", our script's path, or the page address of a third-party file
 *         "author": "...",                              who made it
 *         "licence": "own",                             "own" for files our scripts made; "CC0-1.0" (models,
 *                                                       textures) or "OFL-1.1" (fonts) for third-party files
 *         "licencePage": "https://...",                 third-party files only: the licence page read on the day
 *         "date": "2026-12-05",                         day of download, or of the last change for our own files
 *         "conversion": "cwebp -q 82 ...",              optional: how an original was converted
 *         "builtOn": [ { "name", "author", "page",       optional: every third-party source a file is built on,
 *                        "licence", "licencePage" } ],   each with its page and its licence's page (all five fields)
 *         "sha256": "..."                               hex SHA-256 of the file as committed
 *       }
 *     ],
 *     "buildInputs": [                                  third-party data the build reads, kept outside assets/
 *       { "path": "tools/blender/base/...", "title", "source", "author", "licence", "licencePage",
 *         "date", "note", "sha256" }                    every file under tools/blender/base/ is listed here
 *     ],
 *     "credits": [                                      what the credits screen shows of each third-party work, once per
 *       { "page", "work", "by", optional "notice" }     page: every third-party source and every page a file is built on
 *     ]                                                 (tools/assets/credits.ts, checked by npm run assets)
 *   }
 *
 * Entries are sorted by path. The manifest itself has no entry. For our own files the date moves to
 * today when the checksum changes; third-party dates stay the download day. This script makes no
 * network request.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { isLicenceFile, MUSIC_INDEX_PATH } from '../asset-check/check.ts';
import { CREDITS_PATH, renderCredits } from './credits.ts';

export type AssetKind = 'model' | 'texture' | 'font' | 'sample' | 'ambience' | 'narration' | 'music';

export interface AssetEntry {
  path: string;
  kind: AssetKind;
  title: string;
  source: string;
  author: string;
  licence: string;
  licencePage?: string;
  date: string;
  conversion?: string;
  changed?: boolean;
  subject?: string;
  decision?: number | string;
  builtOn?: BuiltOn[];
  /** A music file only: the file name of the master it was made from. */
  master?: string;
  sha256: string;
}

export interface BuiltOn {
  name: string;
  author: string;
  page: string;
  licence: string;
  licencePage: string;
}

export interface BuildInput {
  path: string;
  title: string;
  source: string;
  author: string;
  licence: string;
  licencePage: string;
  date: string;
  note: string;
  sha256: string;
}

export interface Manifest {
  files: AssetEntry[];
  buildInputs?: BuildInput[];
  /** What the credits screen shows of each third-party work (tools/assets/credits.ts `CreditRecord`); kept as it is. */
  credits?: { page: string; work: string; by: string; notice?: string }[];
}

/** The folder of third-party data that the build reads (it never ships). */
export const BUILD_INPUT_DIR = 'tools/blender/base';

const KINDS: readonly string[] = ['model', 'texture', 'font', 'sample', 'ambience', 'narration', 'music'];
const REQUIRED = ['path', 'kind', 'title', 'source', 'author', 'licence', 'date'] as const;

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
  const byPath = new Map(manifest.files.map((entry) => [entry.path, entry]));
  const files = walk(join(root, 'assets'))
    .map((file) => relative(root, file).split(sep).join('/'))
    // The music index is no asset of its own: the asset check holds it against the music files' entries.
    .filter((path) => path !== 'assets/manifest.json' && path !== MUSIC_INDEX_PATH && !isLicenceFile(path));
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
      if (entry.sha256 && entry.licence === 'own') entry.date = today;
      entry.sha256 = sum;
      changed = true;
    }
  }
  const present = new Set(files);
  for (const entry of manifest.files) {
    if (!present.has(entry.path)) problems.push(`${entry.path}: entry without a file`);
    for (const field of REQUIRED) {
      if (typeof entry[field] !== 'string' || entry[field] === '') problems.push(`${entry.path}: field "${field}" is missing`);
    }
    if (!KINDS.includes(entry.kind)) problems.push(`${entry.path}: kind "${entry.kind}" is not one of ${KINDS.join(', ')}`);
    if (entry.licence === 'own') {
      if (!existsSync(join(root, entry.source))) problems.push(`${entry.path}: licence "own" needs "source" to be a script in the repository`);
    } else {
      const standard = entry.kind === 'font' ? 'OFL-1.1' : 'CC0-1.0';
      // The asset check (tools/asset-check/check.ts) judges the licence of every kind; here only what it lets through is not a problem.
      const recording = (entry.kind === 'sample' || entry.kind === 'ambience') && (entry.licence === 'CC-BY-4.0' || entry.licence === 'CC0-1.0');
      const credited = entry.kind === 'model' && /^CC-BY-\d\.\d$/.test(entry.licence) && (entry.subject === 'animal' || entry.subject === 'person');
      if (entry.licence !== standard && !recording && !credited && entry.decision === undefined) problems.push(`${entry.path}: licence "${entry.licence}" is not "own" or ${standard}`);
      if (!entry.licencePage) problems.push(`${entry.path}: a third-party file needs "licencePage"`);
    }
  }
  // the build inputs: every file under tools/blender/base/ on record, with its checksum
  const inputs = manifest.buildInputs ?? [];
  const inputPaths = new Set(inputs.map((input) => input.path));
  for (const path of walk(join(root, BUILD_INPUT_DIR)).map((file) => relative(root, file).split(sep).join('/'))) {
    if (!inputPaths.has(path)) problems.push(`${path}: no entry in the "buildInputs" of assets/manifest.json`);
  }
  for (const input of inputs) {
    const full = join(root, input.path);
    if (!existsSync(full)) {
      problems.push(`${input.path}: build input without a file`);
      continue;
    }
    const sum = sha256(full);
    if (input.sha256 !== sum) {
      if (check) problems.push(`${input.path}: checksum in the manifest is out of date (run npm run assets:manifest)`);
      else {
        input.sha256 = sum;
        changed = true;
      }
    }
  }
  const sorted = [...manifest.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (sorted.some((entry, i) => entry !== manifest.files[i])) {
    manifest.files = sorted;
    changed = true;
  }
  return { problems, changed };
}

function main(): void {
  const root = process.cwd();
  const check = process.argv.includes('--check');
  const file = join(root, 'assets', 'manifest.json');
  const manifest: Manifest = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Manifest) : { files: [] };
  const today = new Date().toISOString().slice(0, 10);
  const { problems, changed } = updateManifest(root, manifest, today, check);
  if (changed && !check) writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(`assets:manifest: ${problems.length} problem(s)`);
    process.exit(1);
  }
  if (!check) writeFileSync(join(root, CREDITS_PATH), renderCredits(root));
  console.log(`assets:manifest: ${manifest.files.length} entries ok${changed && !check ? ' (updated)' : ''}`);
}

if (import.meta.filename === process.argv[1]) main();
