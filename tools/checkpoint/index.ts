import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { preview } from 'vite';
import { FIXTURES } from '../../src/sim/index.ts';
import type { FixtureName } from '../../src/sim/index.ts';
import { PORT_OFFSETS, portBase } from '../lib/ports.ts';
import { arkShots, directionLabel, homeShots, mapShots, ROUND_SCENES, roundOutRoot, roundPlan, RoundError, titleShots } from './views.ts';
import type { RoundOptions } from './views.ts';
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
 * From all round: `npm run checkpoint -- round [--fixture a,b] [--scene a,b] [--yaw 0,90] [--at <hex> [--zoom <0 to 1>] [--query "<hooks>"]]
 * [--plain] [--single]` (the flag `--round`, or the step `round`; step 26a, docs/rtwp-plan.md section 5). It shoots nothing else, and none of
 * --map, --home, --ark, --title. With no filter: for the fixtures midgame, late and complete, at 1440×900 in English, every scene of the map
 * checkpoint and the market and the Nephilim (the twelve of views.ts `ROUND_SCENES`), each from eight directions (the page's
 * `yaw=<degrees>`: 0, 45, ... 315; since step 26k no other hook), joined into one sheet of four pictures across and two down with each labelled with its
 * direction (a page laid out by the script and shot by the browser, no other tool); and, for the tablet and the phone held sideways, the
 * planning view and the middle zoom from the north and from the east as plain pictures. The pictures of a sheet are set at SHEET_PICTURE
 * of width, at least 960 pixels. Every query asks, as the ordinary shots do, for `still=1&quality=high` and `panel=none` (the scene
 * `player` is the screen as the player gets it, without `panel=none`), then `yaw=<degrees>`.
 *
 * The filters (all repeatable or comma-separated, each narrowing the run; views.ts `roundPlan` holds the rules and the refusals):
 *   --fixture <name>   any known fixture, not only the three; in the order given.
 *   --scene <name>     one or more of the twelve scenes; they stay in the order of the list.
 *   --yaw <degrees>    one or more directions, whole or fractional, wrapped into 0 to 360 as the page's hook wraps them; with fewer than
 *                      eight the sheet is laid out with what there is, captions as ever; a sheet with all eight is `<fixture>-<scene>-round.png`,
 *                      one with a choice is `<fixture>-<scene>-round-yaw090-yaw135.png`.
 *   --at <hex id>      a thirteenth, ad hoc scene `at-<hex>`: that hex looked at from the directions asked, to get a closer look at a smithy,
 *                      a fence, a pen or a herd. It needs --fixture. With no --scene it is the only scene. --zoom is the page's zoom hook
 *                      (0 closest to 1 the planning view; default 0.06, as the people scenes); --query "<hooks>" adds page hooks to it.
 *   --plain            the plain tablet and phone pictures too (a filtered run has none; an unfiltered run has them anyway).
 *   --single           also write each picture of a sheet as a file of its own at full size, `<fixture>-<scene>-yaw135.png`, for looking
 *                      at enlarged.
 *   --query "<hooks>" may not carry a hook the round mode sets itself (lang, nosave, fixture, still, quality, hex, zoom, panel, yaw): it is refused with the key named.
 *                      Any other hook gets through (for example `content=unchecked`, which changes the title); the README's "Asked for" line says so.
 * The run prints each sheet's file and the seconds it took, and the total at the end.
 *
 * Where the round mode writes: never under docs/. Without TEVAH_CHECKPOINT_DIR it writes to tools/out/checkpoint-round/<date>-<step>/ (ignored by git)
 * and says so in its first line; a TEVAH_CHECKPOINT_DIR inside docs/ is refused. Its README is written anew on every run and lists this run's
 * files only (pictures of earlier runs in the folder are left alone; the README says that the folder may hold them). The ordinary modes keep
 * writing to docs/checkpoints/ and keep an existing README.
 *
 * The title and its credits: `--title` (the step `title` implies it), with no fixture and no --query: the title with nothing stored,
 * with a stored game (played on the page's own slot by the script) and with the content as not yet checked, and the credits at their top and scrolled, in every viewport and both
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
let roundView = false;
// What the round mode is asked for (the options of views.ts `RoundOptions`, made writable while the arguments are read).
const round: { -readonly [K in keyof RoundOptions]: RoundOptions[K] } & { fixtures?: string[]; scenes?: string[]; yaws?: number[] } = {};
let single = false;
let fixtureHadComma = false;
let roundOptionGiven: string | undefined;
for (let i = 0; i < args.length; i++) {
  const arg = args[i] as string;
  if (arg === '--query') {
    const value = args[++i];
    if (value === undefined) fail('--query needs a value.');
    queries.push(value.replace(/^\?/, ''));
  } else if (arg === '--fixture') {
    fixture = args[++i];
    if (fixture === undefined || !/^[a-z0-9_,]+$/.test(fixture)) fail('--fixture needs a name of lowercase letters, digits and "_".');
    if (fixture.includes(',')) fixtureHadComma = true;
    round.fixtures = [...(round.fixtures ?? []), ...fixture.split(',').filter(Boolean)];
    fixture = round.fixtures.at(-1);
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
  } else if (arg === '--round') {
    roundView = true;
  } else if (arg === '--scene') {
    const value = args[++i];
    if (value === undefined || !/^[a-z-]+(,[a-z-]+)*$/.test(value)) fail(`--scene needs one or more names, comma-separated (${ROUND_SCENES.join(', ')}).`);
    round.scenes = [...(round.scenes ?? []), ...value.split(',')];
    roundOptionGiven = arg;
  } else if (arg === '--yaw') {
    const value = args[++i];
    if (value === undefined || !/^-?\d{1,5}(\.\d{1,4})?(,-?\d{1,5}(\.\d{1,4})?)*$/.test(value)) fail('--yaw needs one or more directions in degrees, comma-separated (for example 0,90 or 22.5).');
    round.yaws = [...(round.yaws ?? []), ...value.split(',').map(Number)];
    roundOptionGiven = arg;
  } else if (arg === '--at') {
    const value = args[++i];
    if (value === undefined || !/^\d{1,4}$/.test(value)) fail('--at needs a hex id (a whole number).');
    round.at = Number(value);
    roundOptionGiven = arg;
  } else if (arg === '--zoom') {
    const value = args[++i];
    if (value === undefined || !/^(0|1|0?\.\d{1,4})$/.test(value)) fail('--zoom needs a number from 0 (closest) to 1 (the planning view), at most four decimals.');
    round.zoom = Number(value);
    roundOptionGiven = arg;
  } else if (arg === '--plain') {
    round.plain = true;
    roundOptionGiven = arg;
  } else if (arg === '--single') {
    single = true;
    roundOptionGiven = arg;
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
if (step === 'round') roundView = true;
if (roundView && (mapViews || homeView || arkView || titleView)) fail('--round (and the step "round") shoots its own views; leave out --map, --home, --ark and --title.');
if (!roundView && roundOptionGiven !== undefined) fail(`${roundOptionGiven} belongs to --round (the step "round").`);
if (!roundView && fixtureHadComma) fail('--fixture needs a name of lowercase letters, digits and "_".');
if (roundView) {
  // The aimed scene takes the extra hooks; elsewhere --query has nothing to add to.
  if (queries.length > 1) fail('--round takes one --query, for the aimed scene (--at).');
  if (queries[0] !== undefined) round.query = queries[0];
  try {
    roundPlan(round);
  } catch (error) {
    if (error instanceof RoundError) fail(error.message);
    throw error;
  }
}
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
// The round mode never writes under docs/ (its sheets of a full run are ~190 MiB): its default is tools/out/checkpoint-round/, and a variable that points into docs/ is refused.
let outRoot = process.env['TEVAH_CHECKPOINT_DIR'] ?? join(process.cwd(), 'docs', 'checkpoints');
if (roundView) {
  try {
    const where = roundOutRoot(process.env['TEVAH_CHECKPOINT_DIR'], process.cwd());
    outRoot = where.root;
    console.log(`checkpoint: the round mode writes to ${join(outRoot, `${date}-${step}`)}${where.fromDefault ? ' (its default; it never writes under docs/)' : ' (TEVAH_CHECKPOINT_DIR)'}.`);
  } catch (error) {
    if (error instanceof RoundError) fail(error.message);
    throw error;
  }
}
const outDir = join(outRoot, `${date}-${step}`);

// The published build, also when the tool is started from a test runner: Vite takes NODE_ENV over its own mode, and NODE_ENV=test (what
// Vitest sets for tests/unit/checkpoint.test.ts) makes a development build, with the test-only pseudo-language on, in dist/.
const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit', env: { ...process.env, NODE_ENV: 'production' } });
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

/**
 * Leaves a stored game behind and shows the title over it, as a player's visit would: "New game" on the title, a few ticks through the
 * page's test hook, the save written (`data-rt-saving="ok"`), the page loaded again. A context that holds a game from an earlier shot
 * (the other language) shows "Continue" at once and plays nothing. Strings, as the rest of this script, because it is checked without
 * the browser's types.
 */
async function storeGame(page: Page): Promise<void> {
  const title = page.locator('.aside-screen[data-screen="title"]');
  await title.waitFor({ state: 'visible' });
  if ((await title.locator('[data-role="continue"]').count()) === 0) {
    await title.locator('[data-role="new_game"]').click();
    await page.locator('.rt-screen[data-rt-tick="0"]').waitFor({ state: 'attached', timeout: 120_000 });
    await page.evaluate('window.__tevahRt.step(40).then(() => window.__tevahRt.flush())');
    await page.locator('.rt-screen[data-rt-saving="ok"]').waitFor({ state: 'attached', timeout: 30_000 });
    await page.reload();
    await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
    await page.evaluate('document.fonts.ready');
  }
  await page.locator('.aside-screen[data-screen="title"] [data-role="continue"]').waitFor({ state: 'visible' });
}

async function shoot(viewport: { name: string; width: number; height: number; touch: boolean }, shotQueries: readonly string[], languages: readonly string[] = LANGUAGES, names?: readonly string[], scrolls?: readonly (string | undefined)[], befores?: readonly (MapShot['before'])[]): Promise<void> {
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
      const before = befores?.[qi];
      // A title over a stored game reads the page's own save slot, so this view alone does not ask for `nosave=1`.
      const params = [`lang=${lang}`, ...(before === 'stored' ? ['seed=12', 'still=1', 'quality=low'] : ['nosave=1']), query].filter(Boolean).join('&');
      await page.goto(`${baseUrl}?${params}`);
      await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
      await page.evaluate('document.fonts.ready');
      if (before === 'stored') await storeGame(page);
      if (before === 'credits') {
        await page.locator('.aside-screen[data-screen="title"] [data-role="credits"]').click();
        await page.locator('.aside-title[data-credits]').waitFor({ state: 'visible' });
      }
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

/** The width of one picture in a sheet, CSS pixels: the lead looks at sheets enlarged, and no picture goes under 960. */
const SHEET_PICTURE = 960;
const SHEET_GAP = 8;
const SHEET_CAPTION = 30;
const SHEET_TITLE = 40;

async function newContext(viewport: { width: number; height: number; touch: boolean; name: string }) {
  return browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch,
    isMobile: viewport.name.startsWith('phone'),
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
}

/** One picture of the map page in English: opened, waited for until the map has painted and loaded, shot, closed. */
async function pictureOf(context: Awaited<ReturnType<typeof newContext>>, query: string): Promise<Buffer> {
  const page = await context.newPage();
  try {
    await page.goto(`${baseUrl}?${['lang=en', 'nosave=1', query].join('&')}`);
    await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
    await page.evaluate('document.fonts.ready');
    await waitForMap(page);
    return await page.screenshot({ type: 'png' });
  } finally {
    await page.close();
  }
}

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Eight pictures joined into one sheet, four across and two down, each under a caption with its direction: a page that lays them out, shot by the browser. */
async function sheetOf(title: string, pictures: readonly { label: string; png: Buffer }[], size: { width: number; height: number }): Promise<Buffer> {
  const cell = { w: SHEET_PICTURE, h: Math.round((SHEET_PICTURE * size.height) / size.width) };
  const across = Math.min(4, pictures.length);
  const down = Math.ceil(pictures.length / across);
  const width = across * cell.w + (across + 1) * SHEET_GAP;
  const height = SHEET_TITLE + down * (SHEET_CAPTION + cell.h) + (down + 1) * SHEET_GAP;
  const cells = pictures
    .map(
      (p) =>
        `<figure><figcaption>${escapeHtml(p.label)}</figcaption><img width="${cell.w}" height="${cell.h}" src="data:image/png;base64,${p.png.toString('base64')}"></figure>`,
    )
    .join('');
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:#262626;color:#f2f2f2;font:600 20px/1 system-ui,-apple-system,sans-serif}
    h1{margin:0;height:${SHEET_TITLE}px;line-height:${SHEET_TITLE}px;padding:0 ${SHEET_GAP}px;font-size:20px;font-weight:600}
    main{display:grid;grid-template-columns:repeat(${across},${cell.w}px);gap:${SHEET_GAP}px;padding:${SHEET_GAP}px}
    figure{margin:0}
    figcaption{height:${SHEET_CAPTION}px;line-height:${SHEET_CAPTION}px;background:#000;padding-left:10px}
    img{display:block}
  </style><h1>${escapeHtml(title)}</h1><main>${cells}</main>`;
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })).newPage();
  try {
    await page.setContent(html, { waitUntil: 'load' });
    // As text: this script is checked without the browser's types.
    await page.evaluate('Promise.all(Array.from(document.images).map((image) => image.decode()))');
    return await page.screenshot({ type: 'png', fullPage: true });
  } finally {
    await page.context().close();
  }
}

try {
  if (roundView) {
    const desktop = VIEWPORTS[0];
    const plan = roundPlan(round);
    const started = Date.now();
    const seconds = (since: number): string => ((Date.now() - since) / 1000).toFixed(1);
    // One browser context per fixture, as before: the sheets of a fixture are shot in turn.
    for (const name of [...new Set(plan.sheets.map((s) => s.fixture))]) {
      const context = await newContext(desktop);
      for (const sheet of plan.sheets.filter((s) => s.fixture === name)) {
        const since = Date.now();
        const pictures: { label: string; png: Buffer }[] = [];
        for (const p of sheet.pictures) {
          const png = await pictureOf(context, p.query);
          pictures.push({ label: directionLabel(p.yaw), png });
          if (single) {
            writeFileSync(join(outDir, p.single), png);
            files.push(p.single);
          }
        }
        const png = await sheetOf(`${name} · ${sheet.scene} · ${desktop.width}×${desktop.height} · English · the camera faces, left to right and top to bottom`, pictures, desktop);
        writeFileSync(join(outDir, sheet.file), png);
        files.push(sheet.file);
        console.log(`checkpoint: ${sheet.file} (${(png.length / 1048576).toFixed(2)} MiB) in ${seconds(since)} s`);
      }
      await context.close();
    }
    for (const viewport of VIEWPORTS.slice(1)) {
      const mine = plan.plain.filter((s) => s.viewport === viewport.name);
      if (mine.length === 0) continue;
      const small = await newContext(viewport);
      for (const s of mine) {
        const since = Date.now();
        writeFileSync(join(outDir, s.file), await pictureOf(small, s.query));
        files.push(s.file);
        console.log(`checkpoint: ${s.file} in ${seconds(since)} s`);
      }
      await small.close();
    }
    console.log(`checkpoint: ${plan.sheets.length} sheets${plan.plain.length > 0 ? ` and ${plan.plain.length} plain pictures` : ''} in ${seconds(started)} s`);
  } else if (titleView) {
    const views = titleShots();
    for (const viewport of VIEWPORTS) {
      await shoot(
        viewport,
        views.map((s) => s.query),
        LANGUAGES,
        views.map((s) => s.name),
        views.map((s) => s.scroll),
        views.map((s) => s.before),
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
// The round mode writes its README anew on every run (its pictures are for looking at, not the maintainer's checkpoints); the ordinary modes keep theirs.
if (!roundView && existsSync(readmePath)) {
  console.log(`checkpoint: ${readmePath} exists and was left as it is. New files:\n${files.map((file) => `  ${file}`).join('\n')}`);
  console.log(`checkpoint: ${files.length} screenshots in ${outDir}`);
  process.exit(0);
}
const sheetFiles = files.filter((file) => /-round(-yaw[\d.]+)*\.png$/.test(file));
const singleFiles = files.filter((file) => /-yaw[\d.]+\.png$/.test(file) && !sheetFiles.includes(file) && !/-(tablet|phone-landscape)-yaw/.test(file));
const readme = roundView
  ? [
      `# Checkpoint: ${step}`,
      '',
      `Date: ${date}`,
      '',
      'This README lists this run only; the folder may hold pictures of earlier runs.',
      '',
      'The map from all round, with the page opened as `?yaw=<degrees>` (yaw 0 north, 45 north-east, ... 315 north-west; the yaw is the way the camera looks). Each sheet holds one scene of one fixture from the directions asked for (all eight unless `--yaw` chose), four pictures across and two down, each under its direction, at 1440×900 in English; each picture in a sheet is shown at 960 pixels wide.',
      '',
      `Asked for: ${[
        round.fixtures ? `fixtures ${[...new Set(round.fixtures)].join(', ')}` : 'the fixtures midgame, late and complete',
        round.scenes ? `scenes ${round.scenes.join(', ')}` : round.at !== undefined ? '' : 'every scene',
        round.at !== undefined ? `the aimed scene at-${round.at} (hex ${round.at}, zoom ${round.zoom ?? 'of the people scenes'}${round.query ? `, extra hooks ${round.query}` : ''})` : '',
        round.yaws ? `directions ${round.yaws.join(', ')}` : 'eight directions',
        single ? 'with each picture also as a file of its own at full size' : '',
      ]
        .filter(Boolean)
        .join('; ')}.`,
      '',
      '## Sheets (desktop, 1440×900)',
      '',
      ...sheetFiles.map((file) => `- \`${file}\``),
      ...(singleFiles.length > 0 ? ['', '## Single pictures (full size, 1440×900)', '', ...singleFiles.map((file) => `- \`${file}\``)] : []),
      ...(files.some((file) => /-(tablet|phone-landscape)-yaw/.test(file))
        ? ['', '## Plain pictures (tablet 1180×820 and phone held sideways 844×390: the planning view and the middle zoom, from the north and from the east)', '', ...files.filter((file) => /-(tablet|phone-landscape)-yaw/.test(file)).map((file) => `- \`${file}\``)]
        : []),
      '',
      '## What changed',
      '',
      '',
      '## What to look at',
      '',
      '',
    ]
  : [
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
    ];
const readmeText = readme.join('\n');
writeFileSync(readmePath, readmeText);
console.log(`checkpoint: ${files.length} screenshots in ${outDir}`);
