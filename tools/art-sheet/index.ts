import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createServer } from 'vite';

/**
 * npm run art:sheet [-- --timing [--rate <cpu slowdown, default 4>]]
 * Serves tools/art-sheet/sheet.html with Vite and, in headless Chromium, paints the pictures of
 * src/art/sheet.ts (ground colour, height, roughness, planning view and tree places of the real map;
 * the sheet of fields, overlays and marks) and a chunk-seam check; saves PNG files to tools/out/
 * (git-ignored), some also enlarged with hard pixel edges. With --timing it also measures the
 * painters with the CPU slowed down four times.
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
    console.log(JSON.stringify({ cpuSlowdown: rate, timing: t['timing'] }, null, 2));
  }

  await run(page, 'pictures');
  const seam = await run(page, 'seam');
  console.log(JSON.stringify({ seam: { differingBytes: seam['differing'] } }));
  if (errors.length > 0) throw new Error(`art-sheet: page errors: ${errors.join(' | ')}`);
} finally {
  await browser.close();
  await server.close();
}
