import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkPackage } from './check.ts';
import { makeZip, type ZipEntry } from './zip.ts';

/**
 * `npm run package:itch [-- --site <folder>] [--out <file>] [--label <text>]`: writes the built site as one ZIP for itch.io
 * (docs/itch.md). Defaults: the folder `dist/`, the file `out/itch/<package name>-<short commit>.zip`. It uploads nothing.
 */
function filesOf(root: string, dir = ''): ZipEntry[] {
  const found: ZipEntry[] = [];
  for (const name of readdirSync(join(root, dir)).sort()) {
    const path = dir === '' ? name : `${dir}/${name}`;
    if (statSync(join(root, path)).isDirectory()) found.push(...filesOf(root, path));
    else found.push({ path, data: readFileSync(join(root, path)) });
  }
  return found;
}

function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
}

function shortCommit(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'local';
  }
}

const args = process.argv.slice(2);
const site = option(args, '--site') ?? 'dist';
let entries: ZipEntry[];
try {
  entries = filesOf(site);
} catch {
  console.error(`package:itch: the folder ${site} cannot be read. Run npm run build first, or name the folder with --site.`);
  process.exit(1);
}
const problems = checkPackage(entries);
if (problems.length > 0) {
  for (const problem of problems) console.error(`package:itch: ${problem}`);
  console.error(`package:itch: ${problems.length} problem(s); no ZIP written.`);
  process.exit(1);
}
const name = (JSON.parse(readFileSync('package.json', 'utf8')) as { name: string }).name;
const label = option(args, '--label') ?? shortCommit();
const out = option(args, '--out') ?? `out/itch/${name}-${label}.zip`;
const zip = makeZip(entries);
mkdirSync(join(out, '..'), { recursive: true });
writeFileSync(out, zip);
console.log(`package:itch: ${out}: ${entries.length} files, ${(zip.length / 1048576).toFixed(2)} MiB, sha256 ${createHash('sha256').update(zip).digest('hex')}`);
