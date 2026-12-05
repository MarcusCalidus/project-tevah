import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

/** No image, audio or font file ships with the game (CONTRIBUTING section 4). */
export const FORBIDDEN_EXTENSIONS: readonly string[] = [
  // images
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'apng', 'cur', 'jxl', 'psd', 'jfif', 'jp2',
  // audio and video
  'mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'aac', 'm4a', 'aif', 'aiff', 'mid', 'midi', 'weba', 'mp4', 'webm', 'mov',
  // fonts
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'ttc',
  // manifests that name icons and so pull in image files
  'webmanifest',
];

const EXT = FORBIDDEN_EXTENSIONS.join('|');

const SOURCE_PATTERNS: readonly { pattern: RegExp; what: string }[] = [
  { pattern: new RegExp(`(?:[a-z][a-z0-9+.-]*:)?//[^\\s'"\`)<>]+\\.(?:${EXT})(?![a-z0-9])`, 'gi'), what: 'remote image, audio or font file' },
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
  { pattern: /data:(?:image|audio|video|font|application\/(?:font|x-font|vnd\.ms-fontobject))[^,;]*[;,]/gi, what: 'embedded image, audio or font data' },
];

const ENDS_WITH_ASSET = new RegExp(`\\.(?:${EXT})(?:[?#][^'"\`]*)?$`, 'i');
const STRING_LITERAL = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs']);

/**
 * A statement that holds a literal with "://" (or starting "//") and a literal that ends in an
 * asset extension builds a remote asset address from parts: `'https://cdn.example/' + 'a.png'`,
 * `['https://x/', 'a.png'].join('')`. A statement is the text between two semicolons.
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

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else found.push(path);
  }
  return found;
}

/** Problems in the build output: any file with a forbidden extension. */
export function checkBuild(distDir: string): string[] {
  if (!existsSync(distDir)) return [`${distDir} does not exist; run the build first.`];
  return walk(distDir)
    .filter((file) => FORBIDDEN_EXTENSIONS.includes(extname(file).slice(1).toLowerCase()))
    .map((file) => `Build output contains an image, audio or font file: ${relative(distDir, file)}`);
}

/** Problems in the source: references to remote or embedded images, audio and fonts. */
export function checkSource(root: string): string[] {
  const problems: string[] = [];
  const files = [join(root, 'index.html'), ...walk(join(root, 'src'))].filter(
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
      for (const hit of joinedRemoteAssets(text)) {
        const line = text.slice(0, hit.index).split('\n').length;
        problems.push(`${relative(root, file)}:${line}: remote asset address built from parts: ${hit.text}`);
      }
    }
  }
  const stray = walk(join(root, 'src')).filter((file) => FORBIDDEN_EXTENSIONS.includes(extname(file).slice(1).toLowerCase()));
  for (const file of stray) problems.push(`Source contains an image, audio or font file: ${relative(root, file)}`);
  return problems;
}

export function checkAssets(root: string): string[] {
  // The browser tests' own build (dist-e2e) holds the same files; check it too when it exists.
  const e2e = join(root, 'dist-e2e');
  return [...checkBuild(join(root, 'dist')), ...(existsSync(e2e) ? checkBuild(e2e) : []), ...checkSource(root)];
}
