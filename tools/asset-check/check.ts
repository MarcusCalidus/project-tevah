import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { CREDITS_MODULE_PATH, checkCreditLinks, checkCreditRecords, checkCredits, checkCreditsModule, isCcBy } from '../assets/credits.ts';
import { MASTER_FILE } from '../music/pieces.ts';

/**
 * The asset policy (CONTRIBUTING section 4, decisions 36 to 38, docs/development.md "Assets").
 *
 * Models, textures, fonts and recorded sound may ship, but only from `assets/`, and each one is on record in `assets/manifest.json`.
 * Sound is of four kinds only (CONTRIBUTING section 4, decisions 72, 98, 110, 229 to 231): `sample` (a recorded note or stroke of an
 * instrument or a choir), `ambience` (an ambient recording), `narration` (a pre-made speech clip) and `music` (the maintainer's own
 * recording of one of the game's pieces, from his album, made into the game's file by `tools/music/import.ts`). Any other audio file,
 * and any asset outside `assets/`, never ship. `docs/checkpoints/**` holds screenshots for the maintainer:
 * images are allowed there, and must not reach the build.
 */

export const ASSETS_DIR = 'assets';
export const MANIFEST_PATH = 'assets/manifest.json';
/**
 * The two size limits (CONTRIBUTING section 4). Each counts the files it names and nothing else; the manifest, licence texts and
 * `.gitkeep` count in neither (they are excluded before any sum, as they always were: a licence text that lies under
 * `assets/audio/` is a few kilobytes of text that must travel with its files and needs no entry).
 *
 * - `ASSET_BUDGET_BYTES`: 32 MiB (decision 133) for every counted file under `assets/` that is not under `assets/audio/`: models, textures, fonts.
 * - `AUDIO_BUDGET_BYTES`: 64 MiB (decision 121, raised for the album's recordings by decision 228) for every counted file under
 *   `assets/audio/`, the music index included. A file there that is no sound file is refused, the music index alone excepted.
 */
const LIMITS = JSON.parse(readFileSync(join(import.meta.dirname, 'limits.json'), 'utf8')) as { assetBytes: number; audioBytes: number };
export const ASSET_BUDGET_BYTES: number = LIMITS.assetBytes; // 32 MiB; the same file is read by tools/blender/build.py
export const AUDIO_BUDGET_BYTES: number = LIMITS.audioBytes; // 64 MiB
export const AUDIO_DIR = `${ASSETS_DIR}/audio/`;

export const TEXTURE_EXTENSIONS: readonly string[] = [
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'apng', 'cur', 'jxl', 'psd', 'jfif', 'jp2', 'ktx', 'ktx2', 'basis', 'dds', 'hdr', 'exr', 'tga', 'xcf', 'kra',
];
export const MODEL_EXTENSIONS: readonly string[] = ['glb', 'gltf', 'bin', 'obj', 'mtl', 'fbx', 'stl', 'dae', 'usdz', 'usd', 'usda', 'usdc', '3ds', 'blend', 'blend1', 'ply', 'drc', 'abc', 'vrm'];
export const FONT_EXTENSIONS: readonly string[] = ['woff', 'woff2', 'ttf', 'otf', 'eot', 'ttc'];
export const VIDEO_EXTENSIONS: readonly string[] = ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'];
/** Sound files. Allowed only under `assets/audio/`, on record, as one of the AUDIO_KINDS; a score file (`mid`, `midi`) never. */
export const AUDIO_EXTENSIONS: readonly string[] = ['mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'aac', 'm4a', 'aif', 'aiff', 'mid', 'midi', 'weba', 'wma', 'amr',
  // Added after the review: what a browser, a phone or an editor also writes.
  'caf', 'wv', 'au', 'snd', 'mka', 'ape', 'ac3', 'eac3', 'ec3', 'dts', 'dtshd', 'dsf', 'dff', 'ra', 'ram', '3gp', '3g2', 'spx', 'tta', 'mp1', 'mp2', 'mpa', 'mpga', 'm4b', 'm4p', 'm4r', 'aifc', 'adts', 'mpc', 'tak', 'oma', 'mogg', 'ogx', 'voc', '8svx', 'gsm', 'vox', 'aa', 'aax', 'qcp', 'rmi', 'kar', 'sf2', 'ofr', 'wve'];
/** Manifests that name icons and so pull in image files. Never allowed. */
const ICON_MANIFESTS: readonly string[] = ['webmanifest'];

export type AudioKind = 'sample' | 'ambience' | 'narration' | 'music';
export type AssetKind = 'model' | 'texture' | 'font' | AudioKind;
export const AUDIO_KINDS: readonly AudioKind[] = ['sample', 'ambience', 'narration', 'music'];
export const KINDS: readonly AssetKind[] = ['model', 'texture', 'font', ...AUDIO_KINDS];
/** Where each audio kind lives: one folder per instrument, ambience or language below it. */
export const AUDIO_DIRS: Readonly<Record<AudioKind, string>> = {
  sample: 'assets/audio/samples/',
  ambience: 'assets/audio/ambience/',
  narration: 'assets/audio/narration/',
  music: 'assets/audio/music/',
};
/**
 * The music index (`tools/music/music-index.ts`): the one file under `assets/audio/` that is no sound file, allowed at this path and
 * nowhere else. It names every recording of the music, with its checksum; the check holds it against the manifest.
 */
export const MUSIC_INDEX_PATH = 'assets/audio/music/index.json';
/** The script that makes every music file from its master (decisions 229 to 231): the `source` of every `music` entry. */
export const MUSIC_SCRIPT = 'tools/music/import.ts';
/** The licences of a recorded sample and of an ambient recording (decisions 98, 110). No decision lifts this. */
export const RECORDING_LICENCES: readonly string[] = ['CC0-1.0', 'CC-BY-4.0'];
/** A model of one of these is allowed under CC BY (any version), credited (decision 100). */
export const CREDITED_SUBJECTS: readonly string[] = ['animal', 'person'];
const isAudioKind = (kind: unknown): kind is AudioKind => (AUDIO_KINDS as readonly unknown[]).includes(kind);

/** Every extension that counts as an asset file. */
export const ASSET_EXTENSIONS: readonly string[] = [...TEXTURE_EXTENSIONS, ...MODEL_EXTENSIONS, ...FONT_EXTENSIONS, ...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS, ...ICON_MANIFESTS];

const ext = (file: string): string => extname(file).slice(1).toLowerCase();
export const isAudio = (file: string): boolean => AUDIO_EXTENSIONS.includes(ext(file));
/** A score file is audio by extension but is never a recording: scores are written in code. */
const isScoreFile = (file: string): boolean => ['mid', 'midi'].includes(ext(file));
export const isAssetFile = (file: string): boolean => ASSET_EXTENSIONS.includes(ext(file));
const posix = (path: string): string => path.split(sep).join('/');

/** The kind of an asset file by its extension, or undefined (video, icon manifest, audio, unknown). */
export function kindOfFile(file: string): AssetKind | undefined {
  const e = ext(file);
  if (MODEL_EXTENSIONS.includes(e)) return 'model';
  if (TEXTURE_EXTENSIONS.includes(e)) return 'texture';
  if (FONT_EXTENSIONS.includes(e)) return 'font';
  return undefined;
}

/**
 * Folders, from the repository root only, that are not the repository's own files. `tools/out` is the output of the tools
 * (git-ignored); `local` holds what is imported for a local playtest only, never committed and never in a build that is
 * checked (git-ignored: the album's recordings of step 33, until the maintainer decides they go into the repository).
 */
const SKIP_PATHS = new Set(['node_modules', '.git', 'dist', 'dist-e2e', 'coverage', 'playwright-report', 'test-results', '.claude', 'tools/out', 'local']);
const skipFolder = (root: string) => (path: string): boolean => SKIP_PATHS.has(posix(relative(root, path)));

/** Files that are never looked at: editor litter. */
const LITTER = new Set(['.DS_Store']);

function walk(dir: string, skip: (path: string) => boolean = () => false): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!skip(path)) found.push(...walk(path, skip));
    } else if (!LITTER.has(name)) found.push(path);
  }
  return found;
}

/** Source files of the assets: the game loads `.glb`; sources belong to the scripts in `tools/blender/`. */
export const SOURCE_FILE_EXTENSIONS: readonly string[] = ['blend', 'blend1', 'psd', 'xcf', 'kra', 'fbx', 'obj'];
const isSourceFile = (file: string): boolean => SOURCE_FILE_EXTENSIONS.includes(ext(file));
/** Licence and credit texts that travel with an asset; they need no manifest entry. */
const LICENCE_FILE = /^(?:OFL[^/]*\.txt|LICEN[CS]E[^/]*|COPYING[^/]*|[^/]*\.licen[cs]e\.txt|CREDITS\.md)$/i;
/** What a licence text's extension may be: none, `.txt` or `.md` (today's: `OFL.txt`, `LICENSE.md`). Any other extension makes it a file like any other. */
const LICENCE_EXTENSIONS: readonly string[] = ['', 'txt', 'md'];
export const isLicenceFile = (file: string): boolean => LICENCE_FILE.test(basename(file)) && LICENCE_EXTENSIONS.includes(ext(file));

// ---------------------------------------------------------------- what a file's first bytes say

/** A licence text is small: well above the largest one in assets/ today (4,579 bytes) and above the full GPL (35 KB). */
export const LICENCE_TEXT_MAX_BYTES = 64 * 1024;
/** How much of a file's start is read: two MPEG frames fit. */
const HEAD_BYTES = 4096;

const MPEG_BITRATES: Record<string, readonly number[]> = {
  v1l1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  v1l2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  v1l3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2l1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  v2l23: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MPEG_RATES: Record<number, readonly number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** An MPEG audio frame header at `at`: its length in bytes, or undefined when the bytes are not a valid header (reserved bit combinations ruled out). */
function mpegFrame(b: Buffer, at: number): number | undefined {
  if (b.length < at + 4 || b[at] !== 0xff || ((b[at + 1] ?? 0) & 0xe0) !== 0xe0) return undefined;
  const b1 = b[at + 1] ?? 0;
  const b2 = b[at + 2] ?? 0;
  const version = (b1 >> 3) & 3;
  const layer = (b1 >> 1) & 3;
  const bitrateIndex = b2 >> 4;
  const rateIndex = (b2 >> 2) & 3;
  const padding = (b2 >> 1) & 1;
  if (version === 1 || layer === 0 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return undefined;
  const key = version === 3 ? `v1l${4 - layer}` : layer === 3 ? 'v2l1' : 'v2l23';
  const bitrate = (MPEG_BITRATES[key]?.[bitrateIndex] ?? 0) * 1000;
  const rate = MPEG_RATES[version]?.[rateIndex] ?? 0;
  if (bitrate === 0 || rate === 0) return undefined;
  if (layer === 3) return (Math.floor((12 * bitrate) / rate) + padding) * 4;
  return Math.floor(((layer === 1 && version !== 3 ? 72 : 144) * bitrate) / rate) + padding;
}

/** An ADTS (AAC) frame header at `at`: its length, or undefined. */
function adtsFrame(b: Buffer, at: number): number | undefined {
  if (b.length < at + 7 || b[at] !== 0xff || ((b[at + 1] ?? 0) & 0xf6) !== 0xf0) return undefined;
  if ((((b[at + 2] ?? 0) >> 2) & 15) >= 13) return undefined;
  const length = (((b[at + 3] ?? 0) & 3) << 11) | ((b[at + 4] ?? 0) << 3) | ((b[at + 5] ?? 0) >> 5);
  return length >= 7 ? length : undefined;
}

/** Two frame headers one frame apart: a single `FF Ex` at the start of a binary buffer is not enough. */
function twoFrames(b: Buffer, frame: (b: Buffer, at: number) => number | undefined): boolean {
  const first = frame(b, 0);
  return first !== undefined && frame(b, first) !== undefined;
}

/**
 * The audio container a file begins with, or undefined: RIFF/WAVE, OggS, fLaC, ID3, two MPEG or ADTS frames, `ftyp` of an audio brand,
 * FORM/AIFF, EBML (Matroska and WebM, `.weba` and `.mka`), ASF (`.wma`), AMR and a few more. A renamed file does not pass by its name.
 */
export function audioContainer(head: Buffer): string | undefined {
  const text = (from: number, to: number): string => head.subarray(from, to).toString('latin1');
  if (head.length >= 12 && text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return 'wav';
  if (head.length >= 12 && text(0, 4) === 'FORM' && ['AIFF', 'AIFC'].includes(text(8, 12))) return 'aiff';
  if (head.length >= 12 && text(4, 8) === 'ftyp' && ['M4A ', 'M4B ', 'M4P ', 'M4R ', 'F4A ', 'F4B ', '3ga '].includes(text(8, 12))) return 'mp4';
  const tag = text(0, 4);
  const byTag: Record<string, string> = { OggS: 'ogg', fLaC: 'flac', caff: 'caf', wvpk: 'wavpack', 'MAC ': 'ape', TTA1: 'tta', MThd: 'midi', '.snd': 'au', 'dns.': 'au', FRM8: 'dsdiff', MPCK: 'musepack', 'DSD ': 'dsf' };
  if (byTag[tag] !== undefined) return byTag[tag];
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'ebml';
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11]))) return 'asf';
  if (text(0, 5) === '#!AMR') return 'amr';
  if (head.length >= 5 && text(0, 3) === 'ID3' && [2, 3, 4].includes(head[3] ?? 0) && head[4] === 0) return 'mpeg';
  if (twoFrames(head, mpegFrame)) return 'mpeg';
  if (twoFrames(head, adtsFrame)) return 'adts';
  return undefined;
}
export const looksLikeAudio = (head: Buffer): boolean => audioContainer(head) !== undefined;

/** The containers an extension names. An extension that is not here accepts any audio container. */
const EXTENSION_CONTAINERS: Record<string, readonly string[]> = {
  ogg: ['ogg'], oga: ['ogg'], opus: ['ogg'], spx: ['ogg'], ogx: ['ogg'], mogg: ['ogg'],
  mp3: ['mpeg'], mp2: ['mpeg'], mp1: ['mpeg'], mpa: ['mpeg'], mpga: ['mpeg'],
  wav: ['wav'], flac: ['flac'], aif: ['aiff'], aiff: ['aiff'], aifc: ['aiff'],
  m4a: ['mp4'], m4b: ['mp4'], m4p: ['mp4'], m4r: ['mp4'], '3gp': ['mp4'], '3g2': ['mp4'], aac: ['adts', 'mp4'], adts: ['adts'],
  weba: ['ebml'], mka: ['ebml'], wma: ['asf'], amr: ['amr'], caf: ['caf'], wv: ['wavpack'], ape: ['ape'], tta: ['tta'], au: ['au'], snd: ['au'], dsf: ['dsf'],
};

/** What else a file may begin as: an image, a model, a font or an archive (a USDZ is one). */
export function otherContainer(head: Buffer): 'image' | 'model' | 'font' | 'archive' | undefined {
  const text = (from: number, to: number): string => head.subarray(from, to).toString('latin1');
  const t4 = text(0, 4);
  if (t4 === '\x89PNG' || t4 === 'GIF8' || t4 === 'II*\0' || t4 === 'MM\0*' || (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) return 'image';
  if (head.length >= 12 && t4 === 'RIFF' && text(8, 12) === 'WEBP') return 'image';
  if (head.length >= 4 && head[0] === 0 && head[1] === 0 && head[2] === 1 && head[3] === 0) return 'image';
  if (head.length >= 12 && text(4, 8) === 'ftyp' && ['avif', 'avis', 'heic', 'heix', 'mif1', 'msf1'].includes(text(8, 12))) return 'image';
  if (head[0] === 0xff && head[1] === 0x0a) return 'image';
  if (t4 === 'glTF' || t4 === 'FBX ' || text(0, 7) === 'Kaydara' || t4 === 'DRAC' || text(0, 7) === 'BLENDER' || text(0, 8) === 'PXR-USDC') return 'model';
  if (t4 === 'PK\x03\x04') return 'archive';
  if (t4 === 'wOFF' || t4 === 'wOF2' || t4 === 'OTTO' || t4 === 'true' || t4 === 'ttcf' || (head[0] === 0 && head[1] === 1 && head[2] === 0 && head[3] === 0)) return 'font';
  return undefined;
}

const describeHead = (head: Buffer): string => {
  const audio = audioContainer(head);
  if (audio) return `an audio container (${audio})`;
  const other = otherContainer(head);
  return other ? `a${other === 'image' || other === 'archive' ? 'n' : ''} ${other}` : 'no audio signature';
};

function readHead(path: string): Buffer {
  try {
    const fd = openSync(path, 'r');
    try {
      const head = Buffer.alloc(HEAD_BYTES);
      return head.subarray(0, readSync(fd, head, 0, HEAD_BYTES, 0));
    } finally {
      closeSync(fd);
    }
  } catch {
    return Buffer.alloc(0);
  }
}

/** The first bytes of a file say it is audio, whatever its name says. */
export const isAudioByContent = (path: string): boolean => audioContainer(readHead(path)) !== undefined;

/**
 * Why a file with a licence name is not a licence text, or undefined when it is one. A licence text is text: no larger than
 * `LICENCE_TEXT_MAX_BYTES`, valid UTF-8, no NUL byte, and not beginning as audio, an image, a model, a font or an archive.
 */
export function licenceTextProblem(path: string): string | undefined {
  const size = statSync(path).size;
  if (size > LICENCE_TEXT_MAX_BYTES) return `is ${size} bytes, above ${LICENCE_TEXT_MAX_BYTES}`;
  const bytes = readFileSync(path);
  const head = bytes.subarray(0, HEAD_BYTES);
  if (audioContainer(head)) return 'begins as an audio container';
  const other = otherContainer(head);
  if (other) return `begins as ${other === 'image' || other === 'archive' ? 'an' : 'a'} ${other}`;
  if (bytes.includes(0)) return 'holds a NUL byte';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return 'is not valid UTF-8';
  }
  return undefined;
}

const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');

// ---------------------------------------------------------------- the manifest

const REQUIRED = ['path', 'kind', 'title', 'source', 'author', 'licence', 'date', 'sha256'] as const;
/**
 * `licencePage`: the address of the licence page read on the day of download (required for every entry whose licence is not `own`,
 * forbidden for `own`). `conversion`: how an original was converted, free text (for example the `cwebp` command).
 * `changed` (true or false): whether the file differs from the source's original; required for a CC BY file, which must be credited
 * with author, title, link to the source, link to the licence and this. `subject` ("animal" or "person"): what a model shows; a CC BY
 * model is allowed only for those two (decision 100). `master` (kind `music` only, and required there): the file name of the
 * maintainer's master the recording was made from, as `tools/music/pieces.ts` names masters (`01-title-theme.wav`), never a path.
 */
const OPTIONAL = ['decision', 'note', 'licencePage', 'conversion', 'builtOn', 'changed', 'subject', 'master'] as const;
/** The fields of each item of `builtOn`: a third-party source a file is built on. */
export const BUILT_ON_FIELDS = ['name', 'author', 'page', 'licence', 'licencePage'] as const;
/** Third-party data the build reads, kept outside `assets/`: every file here is on record under `buildInputs`. */
export const BUILD_INPUT_DIR = 'tools/blender/base';
const BUILD_INPUT_FIELDS = ['path', 'title', 'source', 'author', 'licence', 'licencePage', 'date', 'note', 'sha256'] as const;

/** Problems with a `builtOn` list: every item an object with all five fields, the two addresses https. */
export function checkBuiltOn(value: unknown, name: string): string[] {
  const problems: string[] = [];
  const fail = (text: string) => problems.push(`${MANIFEST_PATH}: ${name}: ${text}`);
  if (!Array.isArray(value) || value.length === 0) return [`${MANIFEST_PATH}: ${name}: "builtOn" must be a non-empty list`];
  value.forEach((item, i) => {
    if (!isObject(item)) {
      fail(`builtOn[${i}] is not an object`);
      return;
    }
    for (const key of Object.keys(item)) if (!(BUILT_ON_FIELDS as readonly string[]).includes(key)) fail(`builtOn[${i}]: unknown key "${key}"`);
    for (const key of BUILT_ON_FIELDS) {
      const v = item[key];
      if (typeof v !== 'string' || v.trim() === '') fail(`builtOn[${i}]: missing field "${key}"`);
    }
    if (typeof item.page === 'string' && item.page.trim() !== '' && !isPageAddress(item.page)) fail(`builtOn[${i}]: "page" must be an https address of the source's own page`);
    if (typeof item.licencePage === 'string' && item.licencePage.trim() !== '' && !isHttpsAddress(item.licencePage)) fail(`builtOn[${i}]: "licencePage" is not an https address`);
  });
  return problems;
}

/** Problems with the build inputs: each entry complete, its file present with the recorded checksum, and every file under
 * tools/blender/base/ on record. */
export function checkBuildInputs(root: string, value: unknown): string[] {
  const problems: string[] = [];
  const list = value === undefined ? [] : value;
  if (!Array.isArray(list)) return [`${MANIFEST_PATH}: "buildInputs" must be a list`];
  const recorded = new Set<string>();
  list.forEach((item, i) => {
    const name = isObject(item) && typeof item.path === 'string' && item.path !== '' ? item.path : `buildInputs[${i}]`;
    const fail = (text: string) => problems.push(`${MANIFEST_PATH}: ${name}: ${text}`);
    if (!isObject(item)) {
      fail('not an object');
      return;
    }
    for (const key of Object.keys(item)) if (!(BUILD_INPUT_FIELDS as readonly string[]).includes(key)) fail(`unknown key "${key}"`);
    for (const key of BUILD_INPUT_FIELDS) {
      const v = item[key];
      if (typeof v !== 'string' || v.trim() === '') fail(`missing field "${key}"`);
    }
    if (typeof item.source === 'string' && item.source !== '' && !isPageAddress(item.source)) fail('"source" must be an https address of the source\'s own page');
    if (typeof item.licencePage === 'string' && item.licencePage !== '' && !isHttpsAddress(item.licencePage)) fail('"licencePage" is not an https address');
    if (typeof item.licence === 'string' && item.licence !== '' && item.licence !== 'CC0-1.0') fail(`licence "${item.licence}" is not CC0-1.0`);
    if (typeof item.date === 'string' && item.date !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) fail(`date "${item.date}" is not YYYY-MM-DD`);
    if (typeof item.path === 'string' && item.path !== '') {
      recorded.add(item.path);
      if (!item.path.startsWith(`${BUILD_INPUT_DIR}/`)) fail(`a build input lives under ${BUILD_INPUT_DIR}/`);
      const full = join(root, item.path);
      if (!existsSync(full)) fail('is on record but the file does not exist');
      else if (typeof item.sha256 === 'string' && item.sha256 !== sha256(full)) fail('the checksum does not match the file');
    }
  });
  for (const file of walk(join(root, BUILD_INPUT_DIR))) {
    const rel = posix(relative(root, file));
    if (!recorded.has(rel)) problems.push(`${rel}: third-party data the build reads, with no entry in the "buildInputs" of ${MANIFEST_PATH}`);
  }
  return problems;
}

/** An `https` address with a host and a path beyond the site's root: a link to the asset's own page, not to a home page. */
export function isPageAddress(value: string): boolean {
  if (!isHttpsAddress(value)) return false;
  return new URL(value).pathname.replace(/\//g, '') !== '';
}

/** An `https` address with a host and no spaces. */
export function isHttpsAddress(value: string): boolean {
  if (/\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname !== '';
  } catch {
    return false;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The decisions in docs/decisions.md: number to the text of its table row (the first cell is the number). */
export function decisionRows(root: string): Map<number, string> {
  const file = join(root, 'docs', 'decisions.md');
  const rows = new Map<number, string>();
  if (!existsSync(file)) return rows;
  for (const match of readFileSync(file, 'utf8').matchAll(/^\|\s*(\d+)\s*\|.*$/gm)) rows.set(Number(match[1]), match[0]);
  return rows;
}

function decisionOf(entry: Record<string, unknown>): number | undefined {
  const value = entry.decision;
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

/** Problems with one entry on its own: shape, fields, licence. Checks against the files are done by the caller. */
function checkEntry(entry: unknown, index: number, root: string, decisions: Map<number, string>): string[] {
  const where = `entry ${index}`;
  if (!isObject(entry)) return [`${MANIFEST_PATH}: ${where}: not an object`];
  const name = typeof entry.path === 'string' && entry.path !== '' ? entry.path : where;
  const problems: string[] = [];
  const fail = (text: string) => problems.push(`${MANIFEST_PATH}: ${name}: ${text}`);
  for (const key of Object.keys(entry)) {
    if (!(REQUIRED as readonly string[]).includes(key) && !(OPTIONAL as readonly string[]).includes(key)) fail(`unknown key "${key}"`);
  }
  for (const key of REQUIRED) {
    const value = entry[key];
    if (value === undefined) fail(`missing field "${key}"`);
    else if (typeof value !== 'string') fail(`field "${key}" is not a string`);
    else if (value.trim() === '') fail(`field "${key}" is empty`);
  }
  if (entry.note !== undefined && (typeof entry.note !== 'string' || entry.note.trim() === '')) fail('field "note" is empty or not a string');
  if (entry.conversion !== undefined && (typeof entry.conversion !== 'string' || entry.conversion.trim() === '')) fail('field "conversion" is empty or not a string');
  if (entry.decision !== undefined && decisionOf(entry) === undefined) fail('field "decision" is not a decision number');
  if (entry.builtOn !== undefined) problems.push(...checkBuiltOn(entry.builtOn, name));
  if (entry.changed !== undefined && typeof entry.changed !== 'boolean') fail('field "changed" must be true or false');
  if (entry.subject !== undefined && !(typeof entry.subject === 'string' && CREDITED_SUBJECTS.includes(entry.subject))) fail(`field "subject" must be one of ${CREDITED_SUBJECTS.join(', ')}`);
  if (typeof entry.kind === 'string' && entry.kind.trim() !== '' && !(KINDS as readonly string[]).includes(entry.kind)) fail(`kind "${entry.kind}" is not one of ${KINDS.join(', ')}`);
  if (typeof entry.date === 'string' && entry.date.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) fail(`date "${entry.date}" is not YYYY-MM-DD`);
  if (typeof entry.sha256 === 'string' && entry.sha256.trim() !== '' && !/^[0-9a-f]{64}$/.test(entry.sha256)) fail('sha256 is not 64 lower-case hex digits');
  if (typeof entry.path === 'string' && entry.path.trim() !== '') {
    const p = entry.path;
    const parts = p.split('/');
    if (p.includes('\\') || p.startsWith('/') || parts.includes('..') || parts.includes('.') || !p.startsWith(`${ASSETS_DIR}/`) || p === MANIFEST_PATH) {
      fail(`path must be a relative path under ${ASSETS_DIR}/ with forward slashes (and not the manifest itself)`);
    }
  }

  // The licence.
  const licence = typeof entry.licence === 'string' ? entry.licence.trim() : '';
  if (licence === 'own') {
    if (entry.licencePage !== undefined) fail('field "licencePage" is not allowed with licence "own" (the project\'s own files have no licence page)');
  } else if (licence !== '') {
    const page = entry.licencePage;
    const source = typeof entry.source === 'string' ? entry.source.trim() : '';
    if (source !== '' && !isPageAddress(source)) fail(`"source" of a third-party file must be an https address of the asset's own page (a path beyond the site's root), got "${source}"`);
    if (page === undefined) fail('missing field "licencePage": a third-party file needs the address of the licence page that was read on the day of download');
    else if (typeof page !== 'string' || !isHttpsAddress(page.trim())) fail('field "licencePage" is not an https address');
  }
  const kind = entry.kind;
  if (licence === 'own' && kind === 'font') fail('a font is never "own": it comes from an open-licensed project, with the licence OFL-1.1 (CONTRIBUTING section 4)');

  // A file under CC BY must be credited as the licence asks: author, title, link to the source, link to the licence, and whether it was changed.
  if (isCcBy(licence)) {
    const version = /^CC-BY-(\d\.\d)$/.exec(licence)?.[1] ?? '';
    if (entry.changed === undefined) fail(`a CC BY file must be credited as the licence asks: field "changed" (true or false: whether the file differs from the original) is missing`);
    else if (entry.changed === true && !['conversion', 'note'].some((key) => typeof entry[key] === 'string' && (entry[key] as string).trim() !== '')) fail('"changed" is true: say what was changed in "conversion" or "note"');
    const page = typeof entry.licencePage === 'string' ? entry.licencePage.trim() : '';
    // The forms that exist: with or without the trailing slash, with or without /legalcode. Nothing after the version.
    if (page !== '' && !new RegExp(`^https://creativecommons\\.org/licenses/by/${version.replace('.', '\\.')}(?:/legalcode)?/?$`).test(page)) fail(`a CC BY file's "licencePage" must be the licence's page, https://creativecommons.org/licenses/by/${version}/ (or without the slash, or with /legalcode)`);
  }
  if (entry.master !== undefined && kind !== 'music') fail('field "master" belongs to a music file only');
  if (isAudioKind(kind)) {
    const dir = AUDIO_DIRS[kind];
    if (typeof entry.path === 'string' && entry.path.trim() !== '' && !entry.path.startsWith(dir)) fail(`a ${kind} file lives under ${dir} (CONTRIBUTING section 4)`);
    if (kind === 'music') {
      problems.push(...checkMusicEntry(entry, root).map((text) => `${MANIFEST_PATH}: ${name}: ${text}`));
    } else if (kind === 'narration') {
      // A narration clip is made by our own script from a cleared text with a text-to-speech model (decision 72): the model is on record as the source it is built on.
      if (licence !== 'own') fail('a narration clip is made by this project\'s own script: licence "own", with the model it was made with under "builtOn" (decision 72)');
      else {
        if (entry.builtOn === undefined) fail('a narration clip needs "builtOn": the text-to-speech model it was made with, with its licence page (decision 72)');
        const source = typeof entry.source === 'string' ? entry.source.trim() : '';
        const full = resolve(root, source);
        const rel = relative(root, full);
        if (source === '' || isAbsolute(source) || /^[a-z][a-z0-9+.-]*:/i.test(source) || rel.startsWith('..') || rel === '' || !existsSync(full)) fail(`licence "own" needs "source" to be a path inside the repository that exists (got "${source}")`);
      }
    } else if (licence !== '' && !RECORDING_LICENCES.includes(licence)) {
      fail(`licence "${licence}" is not allowed for ${kind === 'sample' ? 'an instrument sample' : 'an ambient recording'}: recordings need ${RECORDING_LICENCES.join(' or ')}, and no decision lifts that (CONTRIBUTING section 4, decisions 98 and 110)`);
    }
    return problems;
  }
  if (licence !== '' && (kind === 'model' || kind === 'texture' || kind === 'font')) {
    if (licence === 'own') {
      if (kind === 'font') {
        // reported above
        return problems;
      }
      const source = typeof entry.source === 'string' ? entry.source.trim() : '';
      const full = resolve(root, source);
      const rel = relative(root, full);
      const inside = source !== '' && !isAbsolute(source) && !/^[a-z][a-z0-9+.-]*:/i.test(source) && !rel.startsWith('..') && rel !== '';
      if (!inside || !existsSync(full)) fail(`licence "own" needs "source" to be a path inside the repository that exists (got "${source}")`);
    } else {
      const standard = kind === 'font' ? 'OFL-1.1' : 'CC0-1.0';
      const creditedModel = kind === 'model' && isCcBy(licence) && typeof entry.subject === 'string' && CREDITED_SUBJECTS.includes(entry.subject);
      if (licence !== standard && !creditedModel) {
        const decision = decisionOf(entry);
        const row = decision === undefined ? undefined : decisions.get(decision);
        const path = typeof entry.path === 'string' ? entry.path.trim() : '';
        const source = typeof entry.source === 'string' ? entry.source.trim() : '';
        if (row === undefined) {
          fail(`licence "${licence}" is not allowed for a ${kind} (allowed: ${standard}${kind === 'model' ? ', CC BY for a model with "subject" animal or person (decision 100)' : ''}, or "own"); another licence needs "decision" naming a decision in docs/decisions.md`);
        } else if (!(path !== '' && row.includes(path)) && !(source !== '' && row.includes(source))) {
          fail(`decision ${decision} does not name this asset: its row in docs/decisions.md must contain the path "${path}" or the source "${source}"`);
        }
      }
    }
  }
  return problems;
}

/**
 * Problems with a `music` entry (decisions 229 to 231): the maintainer's own recording of a piece of the game, so licence "own"
 * (the project's LICENSE; no third-party file may carry it as a music file), made by `MUSIC_SCRIPT` from the master that `master`
 * names by its file name alone. The sources it is built on, if any, are recordings of instruments that a sound library used,
 * each under CC0 or CC BY 4.0, as for an instrument sample (decision 110).
 */
function checkMusicEntry(entry: Record<string, unknown>, root: string): string[] {
  const problems: string[] = [];
  const licence = typeof entry.licence === 'string' ? entry.licence.trim() : '';
  if (licence !== 'own') problems.push(`a music file is the maintainer's own recording of the game's own score: licence "own", the project's LICENSE (got "${licence}"); a third-party recording of music never ships (CONTRIBUTING section 4)`);
  const source = typeof entry.source === 'string' ? entry.source.trim() : '';
  if (source !== MUSIC_SCRIPT || !existsSync(join(root, MUSIC_SCRIPT))) problems.push(`a music file's "source" is the script that made it, ${MUSIC_SCRIPT} (got "${source}")`);
  const master = entry.master;
  if (master === undefined) problems.push('a music file needs "master": the file name of the master it was made from (such as 01-title-theme.wav), without a path');
  else if (typeof master !== 'string' || master.includes('/') || master.includes('\\') || !MASTER_FILE.test(master)) problems.push(`"master" must be a master's file name alone, NN-slug.wav (tools/music/pieces.ts), with no path (got ${JSON.stringify(master)})`);
  if (Array.isArray(entry.builtOn)) {
    entry.builtOn.forEach((item, i) => {
      const used = isObject(item) && typeof item.licence === 'string' ? item.licence.trim() : '';
      if (!RECORDING_LICENCES.includes(used)) problems.push(`builtOn[${i}]: licence "${used}" is not allowed for a recording in the music: ${RECORDING_LICENCES.join(' or ')} (decision 110)`);
      const page = isObject(item) && typeof item.licencePage === 'string' ? item.licencePage.trim() : '';
      const version = /^CC-BY-(\d\.\d)$/.exec(used)?.[1];
      if (version !== undefined && !new RegExp(`^https://creativecommons\\.org/licenses/by/${version.replace('.', '\\.')}(?:/legalcode)?/?$`).test(page)) problems.push(`builtOn[${i}]: a CC BY recording's "licencePage" must be the licence's page, https://creativecommons.org/licenses/by/${version}/`);
    });
  }
  return problems;
}

/**
 * Problems with the music index (`MUSIC_INDEX_PATH`) against the manifest: JSON of format 2 whose pieces each name a file beside it,
 * every such file a `music` entry with the checksum the index gives, and every `music` entry named by the index (its whole recording
 * or its loop cut). Music files with no index, or an index with no music, fail too.
 */
export function checkMusicIndex(root: string, listed: ReadonlyMap<string, Record<string, unknown>>): string[] {
  const problems: string[] = [];
  const dir = AUDIO_DIRS.music;
  const music = [...listed.values()].filter((entry) => entry.kind === 'music' && typeof entry.path === 'string').map((entry) => entry.path as string);
  const full = join(root, MUSIC_INDEX_PATH);
  if (!existsSync(full)) {
    if (music.length > 0) problems.push(`${MUSIC_INDEX_PATH}: missing, and ${MANIFEST_PATH} lists ${music.length} music file(s); the game finds its recordings only through it`);
    return problems;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(full, 'utf8'));
  } catch (error) {
    return [`${MUSIC_INDEX_PATH}: not valid JSON: ${(error as Error).message}`];
  }
  if (!isObject(parsed) || parsed.format !== 2 || !isObject(parsed.pieces)) return [`${MUSIC_INDEX_PATH}: not a music index of format 2 (tools/music/music-index.ts)`];
  const named = new Set<string>();
  for (const [id, piece] of Object.entries(parsed.pieces)) {
    if (!isObject(piece)) {
      problems.push(`${MUSIC_INDEX_PATH}: ${id} is not an object`);
      continue;
    }
    const files: { file: unknown; sha: unknown }[] = [{ file: piece.file, sha: piece.sha256 }];
    if (isObject(piece.loop)) files.push({ file: piece.loop.file, sha: piece.loop.sha256 });
    for (const { file, sha } of files) {
      if (typeof file !== 'string' || !/^[a-z0-9_]+(?:\.loop)?\.aac$/.test(file)) {
        problems.push(`${MUSIC_INDEX_PATH}: ${id} names ${JSON.stringify(file)}, not a plain file name beside the index`);
        continue;
      }
      const path = `${dir}${file}`;
      named.add(path);
      const entry = listed.get(path);
      if (!entry) problems.push(`${MUSIC_INDEX_PATH}: ${id} names ${path}, which ${MANIFEST_PATH} does not list`);
      else if (entry.kind !== 'music') problems.push(`${MUSIC_INDEX_PATH}: ${id} names ${path}, which ${MANIFEST_PATH} lists as "${String(entry.kind)}", not as music`);
      else if (entry.sha256 !== sha) problems.push(`${MUSIC_INDEX_PATH}: ${id}: the checksum of ${file} differs from ${MANIFEST_PATH}`);
    }
  }
  for (const path of music) if (!named.has(path)) problems.push(`${path}: a music file that ${MUSIC_INDEX_PATH} does not name; the game would never play it`);
  return problems;
}

/** The files under `assets/` that count: not the manifest, not `.gitkeep`, not a licence text (a text by its name and its bytes). */
function countedFiles(root: string): string[] {
  const dir = join(root, ASSETS_DIR);
  return walk(dir)
    .map((file) => posix(relative(root, file)))
    .filter((file) => file !== MANIFEST_PATH && !file.endsWith('/.gitkeep') && !(isLicenceFile(file) && licenceTextProblem(join(root, file)) === undefined));
}

/** The two sums the limits are checked against, in bytes: files under `assets/audio/`, and every other counted file under `assets/`. */
export function assetSizes(root: string): { audio: number; other: number } {
  const sizes = { audio: 0, other: 0 };
  for (const file of countedFiles(root)) sizes[file.startsWith(AUDIO_DIR) ? 'audio' : 'other'] += statSync(join(root, file)).size;
  return sizes;
}

const mib = (bytes: number): string => `${(bytes / 1048576).toFixed(2)} MiB (${bytes} bytes)`;

/** Problems with `assets/` and its manifest. With no `assets/` folder there are none. */
export function checkManifest(root: string): string[] {
  const dir = join(root, ASSETS_DIR);
  if (!existsSync(dir)) return [];
  const problems: string[] = [];
  const manifestFile = join(root, MANIFEST_PATH);
  const files = countedFiles(root);

  let entries: unknown[] = [];
  if (!existsSync(manifestFile)) {
    if (files.length > 0) problems.push(`${MANIFEST_PATH} is missing, and ${ASSETS_DIR}/ holds ${files.length} file(s).`);
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(manifestFile, 'utf8'));
    } catch (error) {
      return [`${MANIFEST_PATH} is not valid JSON: ${(error as Error).message}`];
    }
    if (!isObject(parsed) || !Array.isArray(parsed.files)) return [`${MANIFEST_PATH} must be an object with a "files" array.`];
    for (const key of Object.keys(parsed)) if (key !== 'files' && key !== 'buildInputs' && key !== 'credits') problems.push(`${MANIFEST_PATH}: unknown top-level key "${key}"`);
    entries = parsed.files;
    problems.push(...checkBuildInputs(root, parsed.buildInputs));
  }

  const decisions = decisionRows(root);
  const listed = new Map<string, Record<string, unknown>>();
  entries.forEach((entry, index) => {
    problems.push(...checkEntry(entry, index, root, decisions));
    if (isObject(entry) && typeof entry.path === 'string') {
      if (listed.has(entry.path)) problems.push(`${MANIFEST_PATH}: ${entry.path}: listed twice`);
      listed.set(entry.path, entry);
    }
  });

  problems.push(...checkMusicIndex(root, listed));
  for (const file of files) {
    // The music index: judged against the manifest above, and allowed at this one place only.
    if (file === MUSIC_INDEX_PATH) continue;
    if (file.startsWith(AUDIO_DIR) && !isAudio(file) && !isAudioByContent(join(root, file))) {
      problems.push(`${file}: ${AUDIO_DIR} holds sound files only (instrument samples, ambient recordings, narration clips, music), and the one music index ${MUSIC_INDEX_PATH}; a model, texture or font goes elsewhere under ${ASSETS_DIR}/ and counts against its own limit (CONTRIBUTING section 4).`);
    }
    if (isLicenceFile(file)) {
      problems.push(`${file}: named like a licence text but ${licenceTextProblem(join(root, file))}; a licence text is a small text (at most ${LICENCE_TEXT_MAX_BYTES} bytes, valid UTF-8, no NUL byte, not beginning as audio, an image, a model, a font or an archive), and anything else needs an entry (CONTRIBUTING section 4).`);
      continue;
    }
    if (isAudio(file) || isAudioByContent(join(root, file))) {
      if (!isAudio(file)) {
        problems.push(`${file}: its first bytes are an audio container but its name says otherwise; audio is allowed only with an audio extension, on record (CONTRIBUTING section 4).`);
        continue;
      }
      if (isScoreFile(file)) {
        problems.push(`${file}: a MIDI file is not a recording; scores are written in code. Audio is allowed only as an instrument sample, an ambient recording or a narration clip, under ${ASSETS_DIR}/audio/ and on record (CONTRIBUTING section 4).`);
        continue;
      }
      const sound = listed.get(file);
      if (!sound) {
        problems.push(`${file}: an audio file with no entry in ${MANIFEST_PATH}; audio is allowed only on record, as one of ${AUDIO_KINDS.join(', ')} (CONTRIBUTING section 4, decisions 72, 110).`);
        continue;
      }
      const head = readHead(join(root, file));
      const container = audioContainer(head);
      const named = EXTENSION_CONTAINERS[ext(file)];
      if (container === undefined) problems.push(`${file}: listed as audio but it begins as ${describeHead(head)}; a file must begin as the audio its extension names (CONTRIBUTING section 4).`);
      else if (named !== undefined && !named.includes(container)) problems.push(`${file}: begins as ${container} audio, which the extension .${ext(file)} does not name (${named.join(', ')}).`);
      if (typeof sound.kind === 'string' && (KINDS as readonly string[]).includes(sound.kind) && !isAudioKind(sound.kind)) {
        problems.push(`${file}: an audio file listed as "${sound.kind}"; audio must be kind ${AUDIO_KINDS.join(', ')} (CONTRIBUTING section 4).`);
      }
      if (typeof sound.sha256 === 'string' && /^[0-9a-f]{64}$/.test(sound.sha256) && sound.sha256 !== sha256(join(root, file))) {
        problems.push(`${file}: the checksum in ${MANIFEST_PATH} does not match the file.`);
      }
      continue;
    }
    if (isSourceFile(file)) {
      problems.push(`${file}: a source file does not ship; the game loads .glb, and sources belong to the scripts in tools/blender/ (not in ${ASSETS_DIR}/).`);
      continue;
    }
    if (kindOfFile(file) === undefined) problems.push(`${file}: not a model, texture or font file, a sound file on record, or a licence or credit text; ${ASSETS_DIR}/ holds those only.`);
    const entry = listed.get(file);
    if (!entry) {
      problems.push(`${file}: has no entry in ${MANIFEST_PATH}.`);
      continue;
    }
    const expected = kindOfFile(file);
    if (expected !== undefined && typeof entry.kind === 'string' && (KINDS as readonly string[]).includes(entry.kind) && entry.kind !== expected) {
      problems.push(`${file}: listed as "${entry.kind}" but the extension says "${expected}".`);
    }
    if (typeof entry.sha256 === 'string' && /^[0-9a-f]{64}$/.test(entry.sha256) && entry.sha256 !== sha256(join(root, file))) {
      problems.push(`${file}: the checksum in ${MANIFEST_PATH} does not match the file.`);
    }
  }
  for (const path of listed.keys()) {
    if (!existsSync(join(root, path))) problems.push(`${path}: is in ${MANIFEST_PATH} but the file does not exist.`);
  }
  const sizes = assetSizes(root);
  if (sizes.other > ASSET_BUDGET_BYTES) {
    problems.push(`${ASSETS_DIR}/ outside ${AUDIO_DIR} (models, textures, fonts) is ${mib(sizes.other)}, over the budget of ${mib(ASSET_BUDGET_BYTES)} (ASSET_BUDGET_BYTES in tools/asset-check/check.ts; decision 133, CONTRIBUTING section 4).`);
  }
  if (sizes.audio > AUDIO_BUDGET_BYTES) {
    problems.push(`${AUDIO_DIR} (sound) is ${mib(sizes.audio)}, over the budget of ${mib(AUDIO_BUDGET_BYTES)} (AUDIO_BUDGET_BYTES in tools/asset-check/check.ts; decision 121, raised by decision 228; CONTRIBUTING section 4).`);
  }
  return problems;
}

// ---------------------------------------------------------------- the licence text beside a font

/**
 * The SIL Open Font License asks that the licence text travels with the font. Every font on record needs, in its own folder,
 * a licence file (OFL*.txt, LICENSE*, COPYING*) that holds the text of the SIL Open Font License.
 */
export function checkFontLicences(root: string): string[] {
  const manifestFile = join(root, MANIFEST_PATH);
  if (!existsSync(manifestFile)) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestFile, 'utf8'));
  } catch {
    return []; // checkManifest reports it
  }
  if (!isObject(parsed) || !Array.isArray(parsed.files)) return [];
  const problems: string[] = [];
  const folders = new Set<string>();
  for (const entry of parsed.files) {
    if (isObject(entry) && entry.kind === 'font' && typeof entry.path === 'string') folders.add(posix(entry.path.slice(0, Math.max(0, entry.path.lastIndexOf('/')))));
  }
  for (const folder of folders) {
    const full = join(root, folder);
    const texts = existsSync(full) ? readdirSync(full).filter((name) => isLicenceFile(name)).map((name) => readFileSync(join(full, name), 'utf8')) : [];
    if (!texts.some((text) => /SIL OPEN FONT LICENSE/i.test(text))) problems.push(`${folder}/: a font's folder must hold the text of the SIL Open Font License (OFL.txt or LICENSE.md) beside the font.`);
  }
  return problems;
}

// ---------------------------------------------------------------- files outside assets/

const IMAGE_SIGNATURES: Record<string, (head: Buffer) => boolean> = {
  png: (h) => h.subarray(0, 4).toString('latin1') === '\x89PNG',
  jpg: (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff,
  jpeg: (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff,
  gif: (h) => h.subarray(0, 4).toString('latin1') === 'GIF8',
  webp: (h) => h.subarray(0, 4).toString('latin1') === 'RIFF' && h.subarray(8, 12).toString('latin1') === 'WEBP',
};

/** Why a screenshot under docs/checkpoints/ is not the image its extension names, or undefined. */
function screenshotProblem(path: string): string | undefined {
  const head = readHead(path);
  const check = IMAGE_SIGNATURES[ext(path)];
  if (check) return check(head) ? undefined : `its first bytes are ${describeHead(head)}, not a .${ext(path)} image`;
  const audio = audioContainer(head);
  if (audio) return `its first bytes are an audio container (${audio})`;
  const other = otherContainer(head);
  return other === 'model' || other === 'font' ? `its first bytes are a${other === 'model' ? ' model' : ' font'}` : undefined;
}

/** An asset file anywhere but `assets/` fails (screenshots under docs/checkpoints are the one exception); that includes every audio file: sound lives under `assets/audio/` only. */
export function checkStray(root: string): string[] {
  const problems: string[] = [];
  for (const file of walk(root, skipFolder(root))) {
    const rel = posix(relative(root, file));
    if (!isAssetFile(file)) {
      // A renamed file does not pass: audio outside assets/ is found by its first bytes too.
      if (!rel.startsWith(`${ASSETS_DIR}/`) && isAudioByContent(file)) problems.push(`${rel}: its first bytes are an audio container; an audio file outside ${ASSETS_DIR}/ (audio is allowed only under ${ASSETS_DIR}/audio/, on record in ${MANIFEST_PATH}).`);
      continue;
    }
    if (rel.startsWith(`${ASSETS_DIR}/`)) continue; // judged by checkManifest, audio included
    else if (isAudio(file)) problems.push(`${rel}: an audio file outside ${ASSETS_DIR}/; audio is allowed only under ${ASSETS_DIR}/audio/, on record in ${MANIFEST_PATH} (CONTRIBUTING section 4).`);
    else if (rel.startsWith('docs/checkpoints/') && kindOfFile(file) === 'texture') {
      const wrong = screenshotProblem(file);
      if (wrong) problems.push(`${rel}: ${wrong}; a file under docs/checkpoints/ must begin as the image its extension names.`);
    }
    else problems.push(`${rel}: an image, model, font or video file outside ${ASSETS_DIR}/ (only ${ASSETS_DIR}/ may hold one, and docs/checkpoints/ images).`);
  }
  return problems;
}

// ---------------------------------------------------------------- the build output

/** Problems in a build output: an asset that is not in the manifest or differs from it, and any audio file. */
export function checkBuild(distDir: string, root: string = resolve(distDir, '..')): string[] {
  if (!existsSync(distDir)) return [`${distDir} does not exist; run the build first.`];
  const manifestFile = join(root, MANIFEST_PATH);
  const listed = new Map<string, { sha: string; kind: string }>();
  if (existsSync(manifestFile)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(manifestFile, 'utf8'));
      if (isObject(parsed) && Array.isArray(parsed.files)) {
        for (const entry of parsed.files) if (isObject(entry) && typeof entry.path === 'string') listed.set(entry.path, { sha: typeof entry.sha256 === 'string' ? entry.sha256 : '', kind: typeof entry.kind === 'string' ? entry.kind : '' });
      }
    } catch {
      // checkManifest reports it
    }
  }
  const problems: string[] = [];
  const name = basename(distDir);
  for (const file of walk(distDir)) {
    const rel = posix(relative(distDir, file));
    if (!isAssetFile(file)) {
      if (isAudioByContent(file)) problems.push(`${name}/${rel}: an audio file in the build output (its first bytes are an audio container, whatever its name says).`);
      continue;
    }
    const manifestPath = `${ASSETS_DIR}/${rel}`;
    const on = listed.get(manifestPath);
    if (isAudio(file) && (isScoreFile(file) || !on)) problems.push(`${name}/${rel}: an audio file in the build output that ${MANIFEST_PATH} does not carry (audio reaches the build from ${ASSETS_DIR}/audio/ only, on record).`);
    else if (isAudio(file) && !isAudioKind(on?.kind)) problems.push(`${name}/${rel}: an audio file in the build output that ${MANIFEST_PATH} lists as "${on?.kind}", not as ${AUDIO_KINDS.join(', ')}.`);
    else if (!listed.has(manifestPath)) problems.push(`${name}/${rel}: an asset in the build output that is not in ${MANIFEST_PATH} (assets reach the build from ${ASSETS_DIR}/ only).`);
    else if (on?.sha !== sha256(file)) problems.push(`${name}/${rel}: differs from the checksum in ${MANIFEST_PATH}.`);
  }
  return problems;
}

// ---------------------------------------------------------------- remote references in the source

const EXT = ASSET_EXTENSIONS.join('|');

const SOURCE_PATTERNS: readonly { pattern: RegExp; what: string }[] = [
  { pattern: new RegExp(`(?:[a-z][a-z0-9+.-]*:)?//[^\\s'"\`)<>]+\\.(?:${EXT})(?![a-z0-9])`, 'gi'), what: 'remote image, model, font or audio file' },
  { pattern: /url\(\s*['"]?(?:https?:)?\/\//gi, what: 'remote url() in a stylesheet' },
  { pattern: /@import\s+(?:url\(\s*)?['"]?(?:https?:)?\/\//gi, what: 'remote @import' },
  { pattern: /<link\b[^>]*\bhref\s*=\s*['"](?:https?:)?\/\//gi, what: 'remote <link>' },
  // The page asks the browser to fetch something ahead of time: the game makes no request of its own (CONTRIBUTING section 4).
  {
    pattern: /<link\b[^>]*\brel\s*=\s*['"]?[^'">]*\b(?:prefetch|preload|preconnect|dns-prefetch|prerender|modulepreload)\b/gi,
    what: '<link rel="prefetch|preload|preconnect|dns-prefetch|prerender|modulepreload">',
  },
  { pattern: /<(?:img|audio|video|source|script)\b[^>]*\bsrc\s*=\s*['"](?:https?:)?\/\//gi, what: 'remote src' },
  { pattern: /fonts\.(?:googleapis|gstatic)\.com|use\.typekit\.net|use\.fontawesome\.com/gi, what: 'remote font host' },
  { pattern: /data:(?:image|audio|video|font|model|application\/(?:font|x-font|vnd\.ms-fontobject))[^,;]*[;,]/gi, what: 'embedded image, model, font or audio data' },
];

const ENDS_WITH_ASSET = new RegExp(`\\.(?:${EXT})(?:[?#][^'"\`]*)?$`, 'i');
const STRING_LITERAL = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs']);

/**
 * A statement that holds a literal with "://" (or starting "//") and a literal that ends in an
 * asset extension builds a remote asset address from parts: `'https://cdn.example/' + 'a.png'`,
 * `['https://x/', 'a.glb'].join('')`. A statement is the text between two semicolons.
 */
export function joinedRemoteAssets(text: string): { index: number; text: string }[] {
  const found: { index: number; text: string }[] = [];
  let offset = 0;
  for (const statement of text.split(';')) {
    const literals = [...statement.matchAll(STRING_LITERAL)].map((m) => m[2] ?? '');
    const remote = (value: string) => value.includes('://') || value.startsWith('//');
    const asset = literals.filter((value) => ENDS_WITH_ASSET.test(value));
    const wholeInOne = literals.some((value) => remote(value) && ENDS_WITH_ASSET.test(value));
    if (!wholeInOne && asset.length > 0 && (literals.some(remote) || literals.join('').includes('://'))) {
      found.push({ index: offset, text: statement.trim().slice(0, 80) });
    }
    offset += statement.length + 1;
  }
  return found;
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.css', '.html', '.json']);

/**
 * A work's own title in the credits screen's module (`CREDITS_MODULE_PATH`, generated from the manifest and held equal to it by
 * `checkCreditsModule`): a name as its source titles it, shown as text and never fetched. A recording on Freesound is often titled by
 * its file name ("ney.wav"), which beside the work's page reads to `joinedRemoteAssets` as an address built from parts. Only for that
 * one heuristic, in that one file, the value of a `"work"` key is blanked; every other literal there (the pages, the licences) is
 * judged as anywhere else, and every pattern of `SOURCE_PATTERNS` reads the file whole.
 */
const CREDIT_WORK_TITLE = /^(\s*)"work": "(?:\\.|[^"\\\n])*"/gm;
export const withoutCreditTitles = (text: string): string => text.replace(CREDIT_WORK_TITLE, '$1"work": ""');

/** Problems in the source: references to remote or embedded assets (in `src/`, `index.html` and the style sheets). */
export function checkSource(root: string): string[] {
  const problems: string[] = [];
  const sheets = walk(root, (path) => skipFolder(root)(path) || ['docs', 'tests', 'tools'].includes(posix(relative(root, path)))).filter((file) => extname(file).toLowerCase() === '.css');
  const files = [...new Set([join(root, 'index.html'), ...walk(join(root, 'src')), ...sheets])].filter(
    (file) => existsSync(file) && SOURCE_EXTENSIONS.has(extname(file).toLowerCase()),
  );
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const { pattern, what } of SOURCE_PATTERNS) {
      for (const match of text.matchAll(pattern)) {
        const line = text.slice(0, match.index).split('\n').length;
        problems.push(`${relative(root, file)}:${line}: ${what}: ${match[0].slice(0, 80)}`);
      }
    }
    if (CODE_EXTENSIONS.has(extname(file).toLowerCase())) {
      const code = posix(relative(root, file)) === CREDITS_MODULE_PATH ? withoutCreditTitles(text) : text;
      for (const hit of joinedRemoteAssets(code)) {
        const line = code.slice(0, hit.index).split('\n').length;
        problems.push(`${relative(root, file)}:${line}: remote asset address built from parts: ${hit.text}`);
      }
    }
  }
  return problems;
}

export function checkAssets(root: string): string[] {
  // The browser tests' own build (dist-e2e) holds the same files; check it too when it exists.
  const e2e = join(root, 'dist-e2e');
  return [
    ...checkManifest(root),
    ...checkFontLicences(root),
    ...checkStray(root),
    ...checkBuild(join(root, 'dist'), root),
    ...(existsSync(e2e) ? checkBuild(e2e, root) : []),
    ...checkSource(root),
    ...checkCredits(root),
    ...checkCreditRecords(root),
    ...checkCreditsModule(root),
    ...checkCreditLinks(root),
  ];
}
