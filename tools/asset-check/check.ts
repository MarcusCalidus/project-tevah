import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

/** No image, audio or font file ships with the game (CONTRIBUTING section 4). */
export const FORBIDDEN_EXTENSIONS: readonly string[] = [
  // images
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp', 'tif', 'tiff', 'heic', 'apng', 'cur',
  // audio and video
  'mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'aac', 'm4a', 'aif', 'aiff', 'mid', 'midi', 'weba', 'mp4', 'webm', 'mov',
  // fonts
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'ttc',
];

const EXT = FORBIDDEN_EXTENSIONS.join('|');

const SOURCE_PATTERNS: readonly { pattern: RegExp; what: string }[] = [
  { pattern: new RegExp(`(?:https?:)?//[^\\s'"\`)<>]+\\.(?:${EXT})(?![a-z0-9])`, 'gi'), what: 'remote image, audio or font file' },
  { pattern: /url\(\s*['"]?(?:https?:)?\/\//gi, what: 'remote url() in a stylesheet' },
  { pattern: /@import\s+(?:url\(\s*)?['"]?(?:https?:)?\/\//gi, what: 'remote @import' },
  { pattern: /<link\b[^>]*\bhref\s*=\s*['"](?:https?:)?\/\//gi, what: 'remote <link>' },
  { pattern: /<(?:img|audio|video|source|script)\b[^>]*\bsrc\s*=\s*['"](?:https?:)?\/\//gi, what: 'remote src' },
  { pattern: /fonts\.(?:googleapis|gstatic)\.com|use\.typekit\.net|use\.fontawesome\.com/gi, what: 'remote font host' },
  { pattern: /data:(?:image|audio|video|font|application\/(?:font|x-font|vnd\.ms-fontobject))[^,;]*[;,]/gi, what: 'embedded image, audio or font data' },
];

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
  }
  const stray = walk(join(root, 'src')).filter((file) => FORBIDDEN_EXTENSIONS.includes(extname(file).slice(1).toLowerCase()));
  for (const file of stray) problems.push(`Source contains an image, audio or font file: ${relative(root, file)}`);
  return problems;
}

export function checkAssets(root: string): string[] {
  return [...checkBuild(join(root, 'dist')), ...checkSource(root)];
}
