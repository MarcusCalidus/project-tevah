/**
 * Writes `docs/assets.md` from `assets/manifest.json` (decision 63): who made every asset from a third party, with a link to
 * its page at the source and to its licence. The page is generated, so it cannot fall behind; `npm run assets` fails when it
 * differs from what this generator produces now.
 *
 *   npm run assets:doc            write docs/assets.md
 *   npm run assets:doc -- --check change nothing, fail if the page is out of date
 *
 * Local files only. No network request, also not to see whether a link answers. The output has no date of generation.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const CREDITS_PATH = 'docs/assets.md';
/** The script that makes the music's files (tools/asset-check/check.ts `MUSIC_SCRIPT`, which a unit test holds equal). */
export const MUSIC_SCRIPT_PATH = 'tools/music/import.ts';

interface Entry {
  path: string;
  kind: string;
  title: string;
  source: string;
  author: string;
  licence: string;
  licencePage?: string;
  date: string;
  conversion?: string;
  note?: string;
  changed?: boolean;
  builtOn?: { name: string; author: string; page: string; licence: string; licencePage: string }[];
  /** A music file only: the file name of the master it was made from. */
  master?: string;
}

interface BuildInput {
  path: string;
  title: string;
  source: string;
  author: string;
  licence: string;
  licencePage: string;
  date: string;
  note: string;
}

const KIND_ORDER = ['model', 'texture', 'font', 'sample', 'ambience', 'narration', 'music'];
const PLURALS: Record<string, string> = { model: 'models', texture: 'textures', font: 'fonts', sample: 'instrument samples', ambience: 'ambient recordings', narration: 'narration clips', music: 'music' };
const plural = (kind: string): string => PLURALS[kind] ?? `${kind}s`;

/** A licence that asks for credit: Creative Commons Attribution, with no other condition (`CC-BY-4.0`, `CC-BY-3.0`). */
export const isCcBy = (licence: string): boolean => /^CC-BY-\d\.\d$/.test(licence.trim());
const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const unique = (values: string[]): string[] => [...new Set(values)];
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sortKinds = (kinds: string[]): string[] => [...kinds].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b) || byText(a, b));
const dirOf = (path: string): string => path.slice(0, path.lastIndexOf('/') + 1);

/** The set's common name: the title up to its first colon (the colon says which map or detail of the set a file is). */
export function shortTitle(title: string): string {
  const colon = title.indexOf(': ');
  if (colon > 0) return title.slice(0, colon).trim();
  const cut = title.search(/ \(|, | for /);
  return (cut > 0 ? title.slice(0, cut) : title).trim();
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

function readManifest(root: string): { files: Entry[]; buildInputs: BuildInput[] } {
  const file = join(root, 'assets', 'manifest.json');
  if (!existsSync(file)) return { files: [], buildInputs: [] };
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { files?: Entry[]; buildInputs?: BuildInput[] };
  return { files: Array.isArray(parsed.files) ? parsed.files : [], buildInputs: Array.isArray(parsed.buildInputs) ? parsed.buildInputs : [] };
}

function readEntries(root: string): Entry[] {
  return readManifest(root).files;
}

/** Every address the manifest names: each file's source and licence page, each source a file is built on with its licence's
 * page, and each build input's source and licence page. The page must carry every one of them as a link. */
export function manifestLinks(root: string): string[] {
  const { files, buildInputs } = readManifest(root);
  const links: string[] = [];
  for (const e of files) {
    // A file of our own is built on third-party works too (the music's instrument recordings): those are linked as well.
    for (const b of e.builtOn ?? []) links.push(b.page, b.licencePage);
    if (e.licence === 'own') continue;
    links.push(e.source);
    if (e.licencePage) links.push(e.licencePage);
  }
  for (const b of buildInputs) links.push(b.source, b.licencePage);
  return unique(links.filter((l) => typeof l === 'string' && l !== ''));
}

/** Problems: an address the manifest names that docs/assets.md does not carry as a link. */
export function checkCreditLinks(root: string): string[] {
  const file = join(root, CREDITS_PATH);
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8');
  return manifestLinks(root)
    .filter((link) => !text.includes(`](${link})`))
    .map((link) => `${CREDITS_PATH}: no link to ${link}, which assets/manifest.json names; run npm run assets:doc.`);
}

/** The sources of a group, each with its link and its licence's link: the list it is built on, or the entry's own source. */
function sourcesText(group: Entry[], source: string): string {
  const built = group.flatMap((e) => e.builtOn ?? []);
  if (built.length === 0) return `[${cell(source.replace(/^https:\/\//, ''))}](${source})`;
  const seen = new Set<string>();
  const items: string[] = [];
  for (const b of built) {
    if (seen.has(b.page)) continue;
    seen.add(b.page);
    items.push(`${cell(b.name)} by ${cell(b.author)}: [${cell(b.page.replace(/^https:\/\//, ''))}](${b.page}), [${cell(b.licence)}](${b.licencePage})`);
  }
  return items.join('<br>');
}

function sizeOf(root: string, path: string): number {
  const full = join(root, path);
  return existsSync(full) ? statSync(full).size : 0;
}

function conversionText(group: Entry[]): string {
  const all = unique(group.map((e) => e.conversion ?? '').filter((c) => c !== ''));
  if (all.length === 0) return 'none';
  if (all.length === 1) return cell(all[0] ?? '');
  const tools = unique(all.map((c) => c.split(/\s+/)[0] ?? ''));
  return `${cell(tools.join(', '))} (settings for each file in assets/manifest.json)`;
}

function filesText(group: Entry[]): string {
  const paths = group.map((e) => e.path).sort(byText);
  const list = paths.map((p) => `\`${p}\``);
  if (paths.length <= 3) return list.join('<br>');
  return `<details><summary>${paths.length} files</summary>${list.join('<br>')}</details>`;
}

/** The page, as text, for the repository at `root`. Same manifest and files, same bytes. */
export function renderCredits(root: string): string {
  const entries = readEntries(root);
  const own = entries.filter((e) => e.licence === 'own');
  const others = entries.filter((e) => e.licence !== 'own');
  const out: string[] = [];
  out.push('# Assets and their sources');
  out.push('');
  out.push(
    'This page lists the models, textures, fonts and recorded sound (instrument samples, ambient recordings, narration clips, music) that ship with the game. It is generated from `assets/manifest.json` by `npm run assets:doc` and must not be edited by hand: `npm run assets` fails when the page and the manifest differ. Everything that is not listed under "From others" was made by this project\'s own scripts.',
  );
  out.push('');
  out.push('## From others');
  out.push('');
  if (others.length === 0) {
    out.push('No asset from a third party is used.');
  } else {
    const groups = new Map<string, Entry[]>();
    for (const entry of others) groups.set(entry.source, [...(groups.get(entry.source) ?? []), entry]);
    out.push('| What it is | Kind | Author | Source page | Licence | Fetched | How it was changed | Files |');
    out.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const [source, group] of [...groups].sort((a, b) => byText(shortTitle(a[1][0]?.title ?? ''), shortTitle(b[1][0]?.title ?? '')) || byText(a[0], b[0]))) {
      const licences = unique([
        ...group.map((e) => (e.licencePage ? `[${cell(e.licence)}](${e.licencePage})` : cell(e.licence))),
        ...group.flatMap((e) => (e.builtOn ?? []).map((b) => `[${cell(b.licence)}](${b.licencePage})`)),
      ]);
      out.push(
        `| ${cell(unique(group.map((e) => shortTitle(e.title))).join('; '))} | ${sortKinds(unique(group.map((e) => e.kind))).join(', ')} | ${cell(unique(group.map((e) => e.author)).join('; '))} | ${sourcesText(group, source)} | ${licences.join(', ')} | ${unique(group.map((e) => e.date)).sort(byText).join(', ')} | ${conversionText(group)} | ${filesText(group)} |`,
      );
    }
  }
  const credited = others.filter((e) => isCcBy(e.licence));
  /** Works under CC BY that a file of our own is built on (the music's instrument recordings), by their page: the files that use them. */
  const ownCredited = new Map<string, { work: NonNullable<Entry['builtOn']>[number]; files: string[] }>();
  for (const e of own) {
    for (const b of e.builtOn ?? []) {
      if (!isCcBy(b.licence)) continue;
      const known = ownCredited.get(b.page) ?? { work: b, files: [] };
      known.files.push(e.path.slice(e.path.lastIndexOf('/') + 1));
      ownCredited.set(b.page, known);
    }
  }
  const music = own.filter((e) => e.kind === 'music');
  if (music.length > 0) {
    out.push('');
    out.push('## Music');
    out.push('');
    out.push(
      `Music: ${cell(unique(music.map((e) => /from the album (".+")$/.exec(e.title)?.[1] ?? '').filter((t) => t !== '')).join('; '))} by ${cell(unique(music.map((e) => e.author)).join('; '))}. The music is the maintainer's own: he recorded the game's scores for this album, and [\`${MUSIC_SCRIPT_PATH}\`](../${MUSIC_SCRIPT_PATH}) made each master into the game's file. It is under the project's own [LICENSE](../LICENSE), not under a free licence. Some pieces contain instrument recordings by others; those under Creative Commons Attribution are credited under "Credits" below.`,
    );
    out.push('');
    out.push('| What it is | Author | Made from the master | Contains recordings by others | Note | Made | File |');
    out.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const e of [...music].sort((a, b) => byText(a.master ?? '', b.master ?? '') || byText(a.path, b.path))) {
      const built = (e.builtOn ?? []).map((b) => `${cell(b.name)} by ${cell(b.author)}`).join('; ');
      out.push(`| ${cell(e.title)} | ${cell(e.author)} | \`${cell(e.master ?? '')}\` | ${built === '' ? 'none that asks for credit' : built} | ${cell(e.note ?? '')} | ${e.date} | \`${e.path}\` |`);
    }
  }
  out.push('');
  out.push('## Credits');
  out.push('');
  if (credited.length === 0 && ownCredited.size === 0) {
    out.push('No file under a licence that asks for credit (Creative Commons Attribution) is used.');
  } else {
    out.push(
      ownCredited.size === 0
        ? 'These files are used under Creative Commons Attribution licences, which ask that the author, the title, a link to the source, a link to the licence and whether the file was changed are given. The table above carries the same links for every file.'
        : 'These works are used under Creative Commons Attribution licences, which ask that the author, the title, a link to the source, a link to the licence and whether the work was changed are given: files from others (the table "From others" carries the same links), and the instrument recordings in the music (the table "Music" names the pieces they are in).',
    );
    out.push('');
    out.push('| Title | Author | Source | Licence | Changed |');
    out.push('| --- | --- | --- | --- | --- |');
    const groups = new Map<string, Entry[]>();
    for (const entry of credited) groups.set(entry.source, [...(groups.get(entry.source) ?? []), entry]);
    for (const [source, group] of [...groups].sort((a, b) => byText(shortTitle(a[1][0]?.title ?? ''), shortTitle(b[1][0]?.title ?? '')) || byText(a[0], b[0]))) {
      const licences = unique(group.map((e) => `[${cell(e.licence)}](${e.licencePage ?? ''})`));
      const changes = unique(group.filter((e) => e.changed === true).map((e) => cell(e.conversion ?? e.note ?? '')));
      const changed = changes.length === 0 ? 'no' : `yes: ${changes.join('; ')}`;
      out.push(`| ${cell(unique(group.map((e) => shortTitle(e.title))).join('; '))} | ${cell(unique(group.map((e) => e.author)).join('; '))} | [${cell(source.replace(/^https:\/\//, ''))}](${source}) | ${licences.join(', ')} | ${changed} |`);
    }
    for (const [page, { work, files }] of [...ownCredited].sort((a, b) => byText(a[1].work.name, b[1].work.name) || byText(a[0], b[0]))) {
      out.push(`| ${cell(work.name)} | ${cell(work.author)} | [${cell(page.replace(/^https:\/\//, ''))}](${page}) | [${cell(work.licence)}](${work.licencePage}) | yes, modified: an instrument recording played in the music, in ${unique(files).sort(byText).map((f) => `\`${f}\``).join(', ')} |`);
    }
  }
  const inputs = readManifest(root).buildInputs;
  if (inputs.length > 0) {
    out.push('');
    out.push('## Build inputs');
    out.push('');
    out.push('Third-party data that the build scripts read. It does not ship with the game; the files built from it are listed above.');
    out.push('');
    out.push('| What it is | Author | Source page | Licence | Fetched | How it was taken | File |');
    out.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const b of [...inputs].sort((x, y) => byText(x.path, y.path))) {
      out.push(
        `| ${cell(b.title)} | ${cell(b.author)} | [${cell(b.source.replace(/^https:\/\//, ''))}](${b.source}) | [${cell(b.licence)}](${b.licencePage}) | ${b.date} | ${cell(b.note)} | [\`${b.path}\`](../${b.path}) |`,
      );
    }
  }
  out.push('');
  out.push('## Our own');
  out.push('');
  if (own.length === 0) {
    out.push('No file made by this project\'s own scripts.');
  } else {
    const groups = new Map<string, Entry[]>();
    for (const entry of own) groups.set(entry.source, [...(groups.get(entry.source) ?? []), entry]);
    out.push('| Script | Files | Kinds | Folder |');
    out.push('| --- | --- | --- | --- |');
    for (const [source, group] of [...groups].sort((a, b) => byText(a[0], b[0]))) {
      const folders = unique(group.map((e) => dirOf(e.path))).sort(byText);
      out.push(`| [\`${source}\`](../${source}) | ${group.length} | ${sortKinds(unique(group.map((e) => e.kind))).join(', ')} | ${folders.map((f) => `\`${f}\``).join(', ')} |`);
    }
  }
  out.push('');
  out.push('## Totals');
  out.push('');
  out.push('| Kind | From others: files | From others: size | Our own: files | Our own: size |');
  out.push('| --- | --- | --- | --- | --- |');
  const tally = (list: Entry[], kind: string): { n: number; bytes: number } => {
    const of = list.filter((e) => e.kind === kind);
    return { n: of.length, bytes: of.reduce((sum, e) => sum + sizeOf(root, e.path), 0) };
  };
  let all = { oN: 0, oB: 0, wN: 0, wB: 0 };
  for (const kind of KIND_ORDER) {
    if (!['model', 'texture', 'font'].includes(kind) && !entries.some((e) => e.kind === kind)) continue;
    const a = tally(others, kind);
    const b = tally(own, kind);
    all = { oN: all.oN + a.n, oB: all.oB + a.bytes, wN: all.wN + b.n, wB: all.wB + b.bytes };
    out.push(`| ${plural(kind)} | ${a.n} | ${size(a.bytes)} | ${b.n} | ${size(b.bytes)} |`);
  }
  out.push(`| all | ${all.oN} | ${size(all.oB)} | ${all.wN} | ${size(all.wB)} |`);
  out.push('');
  return out.join('\n');
}

/** Problems: the page is missing or differs from what the generator makes now. */
export function checkCredits(root: string): string[] {
  const file = join(root, CREDITS_PATH);
  if (!existsSync(file)) return [`${CREDITS_PATH} is missing; run npm run assets:doc (it is generated from assets/manifest.json).`];
  if (readFileSync(file, 'utf8') !== renderCredits(root)) return [`${CREDITS_PATH} is out of date with assets/manifest.json; run npm run assets:doc.`];
  return [];
}

// ---------------------------------------------------------------- the credits screen's data

/** The module the game's credits screen reads (src/ui/credits/screen.ts): the third-party works and the libraries. */
export const CREDITS_MODULE_PATH = 'src/ui/credits/data.ts';

/** The kinds a third-party file can have (src/ui/credits/types.ts `CREDIT_KINDS`; a narration clip is always the project's own). */
const CREDIT_KINDS = ['model', 'texture', 'font', 'sample', 'ambience'];

/**
 * What the credits screen shows of one third-party work, recorded once for its source's page in the manifest's top-level `credits`
 * list: the work's own title as its source titles it (`work`), its maker's name as the maker writes it (`by`), and, where the licence
 * asks to keep one, a copyright notice (`notice`). Only names: what the work is, what the game uses it for and what was done to it
 * stay on docs/assets.md. One record per page, because the files of one source share it and the build scripts rewrite the files'
 * entries (and their `builtOn`) without knowing it.
 */
export interface CreditRecord {
  page: string;
  work: string;
  by: string;
  notice?: string;
}
export const CREDIT_RECORD_FIELDS = ['page', 'work', 'by', 'notice'] as const;

interface DataLicence {
  name: string;
  page: string;
}
export interface DataWork {
  kind: string;
  work: string;
  by: string;
  page: string;
  licences: DataLicence[];
  attribution: boolean;
  changed: boolean;
  notice: string | null;
}
export interface DataLibrary {
  name: string;
  version: string;
  licence: string;
  page: string;
  licenceText: string;
}
export interface CreditsModuleData {
  works: DataWork[];
  libraries: DataLibrary[];
}

const plain = (text: string): string => text.replace(/\s+/g, ' ').trim();
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function readRecords(root: string): unknown {
  const file = join(root, 'assets', 'manifest.json');
  if (!existsSync(file)) return [];
  return (JSON.parse(readFileSync(file, 'utf8')) as { credits?: unknown }).credits ?? [];
}

/** Every page that the credits must name: each third-party file's source, and each work any file (ours too) is built on. */
function creditedPages(entries: Entry[]): Map<string, { kinds: string[]; licences: DataLicence[]; changed: boolean; attribution: boolean }> {
  const pages = new Map<string, { kinds: string[]; licences: DataLicence[]; changed: boolean; attribution: boolean }>();
  const at = (page: string) => {
    const known = pages.get(page) ?? { kinds: [], licences: [], changed: false, attribution: false };
    pages.set(page, known);
    return known;
  };
  // One link per licence: where the manifest names two pages for one licence, the licence's own page wins over the work's page.
  const licence = (known: { licences: DataLicence[]; attribution: boolean }, name: string, page: string, workPage: string) => {
    const same = known.licences.find((l) => l.name === plain(name));
    if (!same) known.licences.push({ name: plain(name), page });
    else if (same.page === workPage && page !== workPage && page !== '') same.page = page;
    if (isCcBy(name)) known.attribution = true;
  };
  for (const e of entries) {
    if (e.licence !== 'own') {
      const known = at(e.source);
      known.kinds.push(e.kind);
      licence(known, e.licence, e.licencePage ?? '', e.source);
      if (e.changed === true) known.changed = true;
    }
    for (const b of e.builtOn ?? []) {
      const known = at(b.page);
      // What a piece of music is built on are recordings of instruments: on the credits screen they stand with the instrument samples.
      known.kinds.push(e.kind === 'music' ? 'sample' : e.kind);
      licence(known, b.licence, b.licencePage, b.page);
      // A work a file is built on is changed in that file.
      known.changed = true;
    }
  }
  return pages;
}

/**
 * Problems with the manifest's `credits`: a record that is not a plain object of its fields, a page recorded twice, a page the credits
 * must name with no record (a third-party file's source, or a work a file, ours too, is built on), and a record for a page that no file
 * names.
 */
export function checkCreditRecords(root: string): string[] {
  const problems: string[] = [];
  const raw = readRecords(root);
  const fail = (text: string) => problems.push(`assets/manifest.json: credits: ${text}`);
  if (!Array.isArray(raw)) return ['assets/manifest.json: "credits" must be a list'];
  const seen = new Set<string>();
  raw.forEach((item, i) => {
    if (!isObject(item)) return fail(`[${i}] is not an object`);
    for (const key of Object.keys(item)) if (!(CREDIT_RECORD_FIELDS as readonly string[]).includes(key)) fail(`[${i}]: unknown key "${key}"`);
    for (const key of ['page', 'work', 'by'] as const) if (typeof item[key] !== 'string' || (item[key] as string).trim() === '') fail(`[${i}]: missing field "${key}"`);
    if (item.notice !== undefined && (typeof item.notice !== 'string' || item.notice.trim() === '')) fail(`[${i}]: "notice" must be a text`);
    if (typeof item.page === 'string') {
      if (seen.has(item.page)) fail(`${item.page} is recorded twice`);
      seen.add(item.page);
    }
  });
  const pages = creditedPages(readEntries(root));
  for (const [page] of pages) {
    if (!seen.has(page)) fail(`${page} has no record: give the work's own title ("work") and its maker's name ("by") as the source writes them`);
  }
  for (const page of seen) if (!pages.has(page)) fail(`${page} is recorded, and no file of the manifest comes from it or is built on it`);
  return problems;
}

/**
 * The third-party works for the credits screen: one for every page the credits must name, with the names its record holds, and its
 * licences, from `assets/manifest.json` and nowhere else; by kind in the order of kinds, then by the work's title. Throws where a page
 * has no record (`checkCreditRecords` says so first).
 */
export function creditWorks(root: string): DataWork[] {
  const raw = readRecords(root);
  const records = new Map<string, CreditRecord>();
  for (const item of Array.isArray(raw) ? raw : []) if (isObject(item) && typeof item.page === 'string') records.set(item.page, item as unknown as CreditRecord);
  const works: DataWork[] = [];
  for (const [page, known] of creditedPages(readEntries(root))) {
    const record = records.get(page);
    if (!record || typeof record.work !== 'string' || typeof record.by !== 'string') throw new Error(`credits: ${page} has no record in the manifest's "credits"`);
    const kind = sortKinds(unique(known.kinds)).find((k) => CREDIT_KINDS.includes(k));
    if (!kind) throw new Error(`credits: ${page} is used only by files of a kind that has no place on the credits screen`);
    works.push({
      kind,
      work: plain(record.work),
      by: plain(record.by),
      page,
      licences: known.licences,
      attribution: known.attribution,
      changed: known.attribution && known.changed,
      notice: typeof record.notice === 'string' ? record.notice.trim() : null,
    });
  }
  const lower = (text: string): string => text.toLowerCase();
  return works.sort((a, b) => CREDIT_KINDS.indexOf(a.kind) - CREDIT_KINDS.indexOf(b.kind) || byText(lower(a.work), lower(b.work)) || byText(a.page, b.page));
}

interface LockPackage {
  version?: string;
  license?: string;
  dependencies?: Record<string, string>;
}

/** The names a package's licence file can have, in the order they are looked for. */
const LICENCE_FILES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'LICENCE.md', 'LICENCE.txt', 'license', 'license.md', 'COPYING'];

/** The licence text an installed package ships, as written (line ends made plain); throws where it has none. */
export function libraryLicenceText(root: string, name: string): string {
  for (const file of LICENCE_FILES) {
    const path = join(root, 'node_modules', name, file);
    if (existsSync(path) && statSync(path).isFile()) return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n').trim();
  }
  throw new Error(`credits: the library ${name} ships no licence file (${LICENCE_FILES.join(', ')}) in node_modules/${name}; its licence text must reach the game`);
}

/**
 * The code libraries that reach the build: the `dependencies` of `package.json` (not its `devDependencies`, which build and test
 * the game and do not ship with it), and what they depend on in turn, each with the version and the licence that
 * `package-lock.json` records for it, the page its own `package.json` names (`homepage`), and the text of its licence file.
 * With no `package.json`, none.
 */
export function creditLibraries(root: string): DataLibrary[] {
  const pkgFile = join(root, 'package.json');
  if (!existsSync(pkgFile)) return [];
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8')) as { dependencies?: Record<string, string> };
  const wanted = Object.keys(pkg.dependencies ?? {});
  if (wanted.length === 0) return [];
  const lockFile = join(root, 'package-lock.json');
  if (!existsSync(lockFile)) throw new Error('credits: package.json has dependencies and package-lock.json is missing; the licences are read from it');
  const lock = JSON.parse(readFileSync(lockFile, 'utf8')) as { packages?: Record<string, LockPackage> };
  const found = new Map<string, DataLibrary>();
  const queue = [...wanted];
  while (queue.length > 0) {
    const name = queue.shift() as string;
    if (found.has(name)) continue;
    const entry = lock.packages?.[`node_modules/${name}`];
    if (!entry?.version || !entry.license) throw new Error(`credits: package-lock.json records no version or licence for ${name}`);
    const own = join(root, 'node_modules', name, 'package.json');
    const homepage = existsSync(own) ? (JSON.parse(readFileSync(own, 'utf8')) as { homepage?: unknown }).homepage : undefined;
    const page = typeof homepage === 'string' && homepage.startsWith('https://') ? homepage : `https://www.npmjs.com/package/${name}`;
    found.set(name, { name, version: entry.version, licence: plain(entry.license), page, licenceText: libraryLicenceText(root, name) });
    queue.push(...Object.keys(entry.dependencies ?? {}));
  }
  return [...found.values()].sort((a, b) => byText(a.name, b.name));
}

export function creditsData(root: string): CreditsModuleData {
  return { works: creditWorks(root), libraries: creditLibraries(root) };
}

/** The module, as text. Same manifest, lock and packages, same bytes; no date in it. */
export function renderCreditsModule(root: string): string {
  return [
    '/*',
    " * The credits screen's data (src/ui/credits/screen.ts): every third-party work the game's files come from or are built on, with",
    " * the names the manifest's `credits` record for it, and the code libraries that reach the build with their licence texts. Generated",
    ' * by `npm run assets:doc` (tools/assets/credits.ts) from assets/manifest.json, package.json, package-lock.json and the installed',
    " * libraries' licence files; do not edit it by hand: `npm run assets` fails when it differs from what the tool makes. Its texts are",
    ' * names and legal texts, shown as they are written (`asWritten` in src/i18n/index.ts).',
    ' */',
    "import type { CreditsData } from './types.ts';",
    '',
    `export const CREDITS = ${JSON.stringify(creditsData(root), null, 2)} as unknown as CreditsData;`,
    '',
  ].join('\n');
}

/** Problems: the credits screen's module is missing or differs from what the generator makes now (the manifest, the lock or a licence file changed). */
export function checkCreditsModule(root: string): string[] {
  const file = join(root, CREDITS_MODULE_PATH);
  if (!existsSync(file)) return [`${CREDITS_MODULE_PATH} is missing; run npm run assets:doc (it is generated from assets/manifest.json and package-lock.json).`];
  let expected: string;
  try {
    expected = renderCreditsModule(root);
  } catch (error) {
    return [`${CREDITS_MODULE_PATH}: ${(error as Error).message}`];
  }
  if (readFileSync(file, 'utf8') !== expected) return [`${CREDITS_MODULE_PATH} is out of date with assets/manifest.json, package-lock.json or a library's licence file; run npm run assets:doc.`];
  return [];
}

function main(): void {
  const root = process.cwd();
  if (process.argv.includes('--check')) {
    const problems = [...checkCredits(root), ...checkCreditRecords(root), ...checkCreditsModule(root)];
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) process.exit(1);
    console.log('assets:doc: ok');
    return;
  }
  writeFileSync(join(root, CREDITS_PATH), renderCredits(root));
  console.log(`assets:doc: wrote ${CREDITS_PATH}`);
  const records = checkCreditRecords(root);
  for (const problem of records) console.error(problem);
  if (records.length > 0) process.exit(1);
  writeFileSync(join(root, CREDITS_MODULE_PATH), renderCreditsModule(root));
  console.log(`assets:doc: wrote ${CREDITS_MODULE_PATH}`);
}

if (import.meta.filename === process.argv[1]) main();
