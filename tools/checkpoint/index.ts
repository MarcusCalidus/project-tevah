import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { PORT_OFFSETS, portBase } from '../lib/ports.ts';

/**
 * npm run checkpoint -- <step> [--fixture <name>] [--name <label>] [--query "seed=1"]...
 * Builds the game (the published build, without the pseudo-language), serves dist/, and shoots every
 * viewport in English and German into docs/checkpoints/<YYYY-MM-DD>-<step>/, plus one shot of a phone held
 * upright (the rotate screen) per language. These PNG files are test output kept in docs/ and never reach
 * dist/ (the one allowed exception to "no image files").
 *
 * One folder can hold several screens: run the command again with the same <step>, another --fixture and
 * --name. File names start with the label (default: the fixture name). An existing README.md is never
 * overwritten.
 */

const PHONE_UPRIGHT = { name: 'phone-portrait', width: 390, height: 844, touch: true } as const;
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
let fixture: string | undefined;
let label: string | undefined;
for (let i = 0; i < args.length; i++) {
  const arg = args[i] as string;
  if (arg === '--query') {
    const value = args[++i];
    if (value === undefined) fail('--query needs a value.');
    queries.push(value.replace(/^\?/, ''));
  } else if (arg === '--fixture') {
    fixture = args[++i];
    if (fixture === undefined || !/^[a-z0-9_]+$/.test(fixture)) fail('--fixture needs a name of lowercase letters, digits and "_".');
  } else if (arg === '--name') {
    label = args[++i];
    if (label === undefined || !/^[a-z0-9][a-z0-9_-]*$/i.test(label)) fail('--name needs a label of letters, digits, "-" and "_".');
  } else if (arg.startsWith('--')) {
    fail(`unknown option ${arg}`);
  } else if (step === undefined) {
    step = arg;
  } else {
    fail(`unexpected argument ${arg}`);
  }
}
if (!step || !/^[a-z0-9][a-z0-9_-]*$/i.test(step)) {
  fail('usage: npm run checkpoint -- <step> [--fixture <name>] [--name <label>] [--query "<page query string>"]...  (step: letters, digits, "-", "_")');
}
if (queries.length === 0) queries.push('');
if (fixture !== undefined) {
  for (let i = 0; i < queries.length; i++) queries[i] = [queries[i], `fixture=${fixture}`].filter(Boolean).join('&');
}
const prefix = label ?? fixture;

function slug(query: string): string {
  return query
    .replace(/(^|&)(lang|nosave|fixture)=[^&]*/g, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

const now = new Date();
const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
// TEVAH_CHECKPOINT_DIR moves the checkpoints folder; the unit test of this script uses it.
const outDir = join(process.env['TEVAH_CHECKPOINT_DIR'] ?? join(process.cwd(), 'docs', 'checkpoints'), `${date}-${step}`);

const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit' });
if (build.status !== 0) fail('the build failed.');

mkdirSync(outDir, { recursive: true });
// TEVAH_CHECKPOINT_PORT is for the unit test of this script, which must not meet the browser tests or another checkout.
const fixedPort = process.env['TEVAH_CHECKPOINT_PORT'];
const server = await preview({
  preview: { host: '127.0.0.1', port: Number(fixedPort ?? portBase() + PORT_OFFSETS.checkpoint), strictPort: fixedPort !== undefined, open: false },
});
const baseUrl = server.resolvedUrls?.local[0] ?? fail('the preview server did not start.');
const browser = await chromium.launch();
const files: string[] = [];

async function shoot(viewport: { name: string; width: number; height: number; touch: boolean }, shotQueries: readonly string[]): Promise<void> {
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
  for (const query of shotQueries) {
    for (const lang of LANGUAGES) {
      const page = await context.newPage();
      const params = [`lang=${lang}`, 'nosave=1', query].filter(Boolean).join('&');
      await page.goto(`${baseUrl}?${params}`);
      await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
      await page.evaluate('document.fonts.ready');
      const name = [prefix, viewport.name, lang, slug(query)].filter(Boolean).join('-') + '.png';
      await page.screenshot({ path: join(outDir, name) });
      files.push(name);
      await page.close();
    }
  }
  await context.close();
}

try {
  for (const viewport of VIEWPORTS) await shoot(viewport, queries);
  // The phone held upright shows the rotate screen whatever the query; one shot per language is enough.
  await shoot(PHONE_UPRIGHT, [queries[0] ?? '']);
} finally {
  await browser.close();
  await server.close();
}

const readmePath = join(outDir, 'README.md');
if (existsSync(readmePath)) {
  console.log(`checkpoint: ${readmePath} exists and was left as it is. New files:\n${files.map((file) => `  ${file}`).join('\n')}`);
  console.log(`checkpoint: ${files.length} screenshots in ${outDir}`);
  process.exit(0);
}
const readme = [
  `# Checkpoint: ${step}`,
  '',
  `Date: ${date}`,
  '',
  'Screenshots of the built game at 1440×900 (desktop), 1180×820 (tablet) and 844×390 (landscape phone), in English and German, and of a phone held upright (390×844, the rotate screen) in each language.',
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
writeFileSync(readmePath, readme);
console.log(`checkpoint: ${files.length} screenshots in ${outDir}`);
