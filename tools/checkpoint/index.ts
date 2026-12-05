import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

/**
 * npm run checkpoint -- <step> [--query "fixture=midgame&seed=1"]...
 * Builds the game, serves dist/, and shoots every viewport in English and German into
 * docs/checkpoints/<YYYY-MM-DD>-<step>/. These PNG files are test output kept in docs/ and
 * never reach dist/ (the one allowed exception to "no image files").
 */

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, touch: false },
  { name: 'tablet', width: 1180, height: 820, touch: true },
  { name: 'phone-landscape', width: 844, height: 390, touch: true },
] as const;
const LANGUAGES = ['en', 'de'] as const;

function fail(message: string): never {
  console.error(`checkpoint: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const queries: string[] = [];
let step: string | undefined;
for (let i = 0; i < args.length; i++) {
  const arg = args[i] as string;
  if (arg === '--query') {
    const value = args[++i];
    if (value === undefined) fail('--query needs a value.');
    queries.push(value.replace(/^\?/, ''));
  } else if (arg.startsWith('--')) {
    fail(`unknown option ${arg}`);
  } else if (step === undefined) {
    step = arg;
  } else {
    fail(`unexpected argument ${arg}`);
  }
}
if (!step || !/^[a-z0-9][a-z0-9_-]*$/i.test(step)) {
  fail('usage: npm run checkpoint -- <step> [--query "<page query string>"]...  (step: letters, digits, "-", "_")');
}
if (queries.length === 0) queries.push('');

function slug(query: string): string {
  return query
    .replace(/(^|&)(lang|nosave)=[^&]*/g, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

const now = new Date();
const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
const outDir = join(process.cwd(), 'docs', 'checkpoints', `${date}-${step}`);

const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit' });
if (build.status !== 0) fail('the build failed.');

mkdirSync(outDir, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 4180, strictPort: false, open: false } });
const baseUrl = server.resolvedUrls?.local[0] ?? fail('the preview server did not start.');
const browser = await chromium.launch();
const files: string[] = [];

try {
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      hasTouch: viewport.touch,
      isMobile: viewport.name.startsWith('phone'),
      deviceScaleFactor: 1,
      locale: 'en-US',
      timezoneId: 'UTC',
      colorScheme: 'light',
      reducedMotion: 'reduce',
    });
    for (const query of queries) {
      for (const lang of LANGUAGES) {
        const page = await context.newPage();
        const params = [`lang=${lang}`, 'nosave=1', query].filter(Boolean).join('&');
        await page.goto(`${baseUrl}?${params}`);
        await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
        await page.evaluate('document.fonts.ready');
        const name = [viewport.name, lang, slug(query)].filter(Boolean).join('-') + '.png';
        await page.screenshot({ path: join(outDir, name) });
        files.push(name);
        await page.close();
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}

const readme = [
  `# Checkpoint: ${step}`,
  '',
  `Date: ${date}`,
  '',
  'Screenshots of the built game at 1440×900 (desktop), 1180×820 (tablet) and 844×390 (landscape phone), in English and German.',
  '',
  '## Files',
  '',
  ...files.map((file) => `- \`${file}\``),
  '',
  '## What changed',
  '',
  '',
  '## What to look at',
  '',
  '',
].join('\n');
writeFileSync(join(outDir, 'README.md'), readme);
console.log(`checkpoint: ${files.length} screenshots in ${outDir}`);
