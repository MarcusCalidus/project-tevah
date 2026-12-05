import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createServer } from 'vite';

/**
 * npm run art:sheet [-- --timing [--rate <cpu slowdown, default 4>]]
 * Serves tools/art-sheet/sheet.html with Vite and, in headless Chromium, paints the art sheet
 * (src/art/sheet.ts), samples of the real map, and a chunk-seam check; saves PNG files to
 * tools/out/ (git-ignored), each also enlarged with hard pixel edges for looking at single pixels.
 * With --timing it also measures the terrain painter with the CPU slowed down four times.
 * These PNG files are never part of the game.
 */

const root = join(import.meta.dirname, '..', '..');
const out = join(root, 'tools', 'out');
mkdirSync(out, { recursive: true });
const withTiming = process.argv.includes('--timing');
/** CPU slowdown for --timing (default 4). */
const rateArg = process.argv.indexOf('--rate');
const rate = rateArg >= 0 ? Number(process.argv[rateArg + 1]) : 4;

interface Result {
  readonly files: readonly { name: string; data: string }[];
  readonly [key: string]: unknown;
}

const server = await createServer({ root, logLevel: 'error', server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local[0];
if (!base) throw new Error('art-sheet: the Vite server did not start.');
const browser = await chromium.launch();

async function run(page: Page, view: string, opts: Record<string, unknown> = {}): Promise<Result> {
  const result = (await page.evaluate(([v, o]) => (globalThis as unknown as { __run(v: string, o: unknown): Promise<unknown> }).__run(v as string, o), [view, opts] as const)) as Result;
  for (const f of result.files) {
    const file = join(out, `art-${f.name}.png`);
    writeFileSync(file, Buffer.from(f.data, 'base64'));
    console.log(file);
  }
  return result;
}

try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}tools/art-sheet/sheet.html`);
  await page.waitForFunction(() => (globalThis as { __ready?: boolean }).__ready === true, undefined, { timeout: 60_000 }).catch(() => {
    throw new Error(`art-sheet: the page did not load. ${errors.join(' | ')}`);
  });

  if (withTiming) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const t = await run(page, 'timing');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    console.log(JSON.stringify({ cpuSlowdown: rate, timing: t['timing'], memory: t['memory'] }, null, 2));
  }

  await run(page, 'sheet');
  // About 12 by 8 hexes round home (col 9, row 8), reaching east to the river.
  const sample = { width: 44, detail: 'normal', cols: [4, 17], rows: [4, 12], fog: false, regionStates: Object.fromEntries(['home_valley', 'western_woods', 'northern_hills', 'southern_hills', 'upper_river', 'lower_river', 'river_bend', 'eastern_plain', 'far_uplands'].map((r) => [r, 'safe'])) };
  await run(page, 'map', { ...sample, name: 'map-44', enlarge: 3 });
  await run(page, 'map', { ...sample, name: 'map-44-fog-regions', fog: true, regionStates: { ...sample.regionStates, upper_river: 'threatened', western_woods: 'unsafe' }, enlarge: 3 });
  await run(page, 'map', { width: 24, detail: 'planning', cols: [0, 23], rows: [0, 15], fog: false, name: 'map-full-24-planning', enlarge: 3 });
  await run(page, 'map', { width: 44, detail: 'normal', cols: [0, 23], rows: [0, 15], fog: false, name: 'map-full-44', enlarge: 1 });
  await run(page, 'map', { width: 88, detail: 'close', cols: [6, 12], rows: [5, 10], fog: false, name: 'map-88-close', enlarge: 1 });
  await run(page, 'map', { width: 176, detail: 'close', cols: [8, 11], rows: [7, 9], fog: false, name: 'map-176-close', enlarge: 1 });
  // Chunks of 211 px: boundaries fall at odd places through hexes, rivers and houses.
  const seam = await run(page, 'seam', { ...sample, name: 'seam-44', seamChunk: 211, crop: { x: 150, y: 150, w: 130, h: 130 } });
  console.log(JSON.stringify({ seam: { differingPixels: seam['differing'], maxChannelDifference: seam['maxDiff'], pixels: seam['pixels'] } }));
  if (errors.length > 0) throw new Error(`art-sheet: page errors: ${errors.join(' | ')}`);
} finally {
  await browser.close();
  await server.close();
}
