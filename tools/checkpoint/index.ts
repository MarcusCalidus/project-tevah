import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { preview } from 'vite';
import { FIXTURES } from '../../src/sim/index.ts';
import type { FixtureName } from '../../src/sim/index.ts';
import { PORT_OFFSETS, portBase } from '../lib/ports.ts';
import { arkShots, homeShots, mapShots, titleShots } from './views.ts';
import type { MapShot } from './views.ts';

/**
 * npm run checkpoint -- <step> [--fixture <name>] [--name <label>] [--query "seed=1"]... [--map | --home | --ark | --title]
 * Builds the game (the published build, without the pseudo-language), serves dist/, and shoots every
 * viewport in English and German into docs/checkpoints/<YYYY-MM-DD>-<step>/, plus one shot of a phone held
 * upright (the rotate screen) per language. These PNG files are test output kept in docs/ and never reach
 * dist/ (the one allowed exception to "no image files").
 *
 * One folder can hold several screens: run the command again with the same <step>, another --fixture and
 * --name. File names start with the label (default: the fixture name). An existing README.md is never
 * overwritten.
 *
 * On a page with a fixture the script waits until the map has painted every picture and loaded its
 * model set (`data-painted`, `data-assets`; views.ts).
 *
 * The map checkpoint: `--map` with a fixture (the step `map` implies it), and no --query. Instead of one
 * screen per viewport it shoots the map's views of views.ts, at the high quality level and still: per
 * viewport the planning view, a middle zoom round home and a close view of home and the building ground,
 * and at the desktop size a settlement with tents and a smithy, a forest edge, and a threatened region
 * beside an unsafe one, and the home scene at the closest zoom. The map holds no words, so these are shot
 * in English only; the upright phone is shot in both languages as always.
 *
 * The home scene alone: `--home` with a fixture (the step `home` implies it): the closest zoom on the
 * home hex and the building ground beside it, with the family as the fixture's view places it.
 *
 * The ark alone: `--ark` with a fixture (the step `ark` implies it): the building ground at a middle
 * zoom, the closest zoom at the bay under work, and the home scene beside it (views.ts `arkShots`).
 *
 * The title and its credits: `--title` (the step `title` implies it), with no fixture and no --query: the title with nothing stored,
 * with a stored game and with the content as not yet checked, and the credits at their top and scrolled, in every viewport and both
 * languages (views.ts `titleShots`).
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
let mapViews = false;
let homeView = false;
let arkView = false;
let titleView = false;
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
  } else if (arg === '--map') {
    mapViews = true;
  } else if (arg === '--home') {
    homeView = true;
  } else if (arg === '--ark') {
    arkView = true;
  } else if (arg === '--title') {
    titleView = true;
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
if (step === 'map') mapViews = true;
if (step === 'home') homeView = true;
if (step === 'ark') arkView = true;
if (step === 'title') titleView = true;
if (titleView && (fixture !== undefined || queries.length > 0 || mapViews || homeView || arkView)) fail('--title (and the step "title") shoots its own views; leave out --fixture, --query, --map, --home and --ark.');
if ((mapViews || homeView || arkView) && (fixture === undefined || !(FIXTURES as readonly string[]).includes(fixture))) fail('--map, --home and --ark (and the steps "map", "home" and "ark") need --fixture with a known fixture.');
if ((mapViews || homeView || arkView) && queries.length > 0) fail('--map, --home and --ark shoot their own views; leave out --query.');
const shots: MapShot[] | null = mapViews ? mapShots(fixture as FixtureName) : homeView ? homeShots(fixture as FixtureName) : arkView ? [...arkShots(fixture as FixtureName), ...homeShots(fixture as FixtureName).filter((s) => s.name === 'home').map((s) => ({ ...s, everyViewport: false }))] : null;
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
// The map is drawn with WebGL: let the browser use the graphics chip where it can (Metal on macOS).
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });
const files: string[] = [];

/** With a fixture, the map's pictures are painted and its models loaded before the shot (or the wait gives up). */
async function waitForMap(page: Page): Promise<void> {
  const map = page.locator('.map-view');
  if ((await map.count()) === 0) return;
  try {
    await page.locator('.map-view[data-map-ready="1"][data-painted="1"][data-assets="1"]').waitFor({ state: 'attached', timeout: 180_000 });
  } catch {
    console.warn('checkpoint: the map did not report painted and loaded in time; shot as it was.');
  }
}

/**
 * On the title and its credits, the picture has arrived and has come up before the shot (or the wait gives up): it fades in over
 * 0.6 s once decoded, and the veil over it for the credits over 0.5 s (title.css). Without this wait a shot shows the bare ground.
 */
async function waitForPicture(page: Page): Promise<void> {
  if ((await page.locator('.title-backdrop').count()) === 0) return;
  try {
    await page.locator('.title-backdrop:not([data-picture="loading"])').waitFor({ state: 'attached', timeout: 30_000 });
    // As text: this script is checked without the browser's types, as the wait for the fonts is.
    await page.evaluate(
      'Promise.race([Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => undefined))), new Promise((done) => setTimeout(done, 3000))]).then(() => undefined)',
    );
  } catch {
    console.warn("checkpoint: the title's picture did not come up in time; shot as it was.");
  }
}

async function shoot(viewport: { name: string; width: number; height: number; touch: boolean }, shotQueries: readonly string[], languages: readonly string[] = LANGUAGES, names?: readonly string[], scrolls?: readonly (string | undefined)[]): Promise<void> {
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
  for (const [qi, query] of shotQueries.entries()) {
    for (const lang of languages) {
      const page = await context.newPage();
      const params = [`lang=${lang}`, 'nosave=1', query].filter(Boolean).join('&');
      await page.goto(`${baseUrl}?${params}`);
      await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
      await page.evaluate('document.fonts.ready');
      if (/(^|&)fixture=/.test(query)) await waitForMap(page);
      await waitForPicture(page);
      const scroll = scrolls?.[qi];
      if (scroll) await page.locator(`[data-scroll="${scroll}"]`).evaluate((node) => node.scrollTo({ top: (node.scrollHeight - node.clientHeight) / 2 }));
      const name = [prefix, names?.[qi], viewport.name, lang, names ? '' : slug(query)].filter(Boolean).join('-') + '.png';
      await page.screenshot({ path: join(outDir, name) });
      files.push(name);
      await page.close();
    }
  }
  await context.close();
}

try {
  if (titleView) {
    const views = titleShots();
    for (const viewport of VIEWPORTS) {
      await shoot(
        viewport,
        views.map((s) => s.query),
        LANGUAGES,
        views.map((s) => s.name),
        views.map((s) => s.scroll),
      );
    }
    await shoot(PHONE_UPRIGHT, ['']);
  } else if (shots) {
    for (const viewport of VIEWPORTS) {
      const mine = shots.filter((s) => s.everyViewport || viewport.name === 'desktop');
      await shoot(
        viewport,
        mine.map((s) => s.query),
        ['en'],
        mine.map((s) => s.name),
      );
    }
    await shoot(PHONE_UPRIGHT, [`fixture=${fixture}`]);
  } else {
    for (const viewport of VIEWPORTS) await shoot(viewport, queries);
    // The phone held upright shows the rotate screen whatever the query; one shot per language is enough.
    await shoot(PHONE_UPRIGHT, [queries[0] ?? '']);
  }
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
