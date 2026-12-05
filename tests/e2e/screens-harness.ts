import type { Page } from '@playwright/test';
import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';

/**
 * Serves the side screens (`src/ui/preview.ts`) on a page of its own at `/screens-test`, with a bundle that this
 * file builds from `screens-entry.ts` (in the e2e mode, so that `?lang=xx` works). The page needs nothing from
 * `src/app/main.ts`. The bundle is cached in the temporary folder, keyed by the newest change in `src/`.
 */
function newest(dir: string): number {
  let time = 0;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    time = Math.max(time, name.isDirectory() ? newest(path) : statSync(path).mtimeMs);
  }
  return time;
}

async function bundle(): Promise<string> {
  const stamp = Math.round(Math.max(newest(resolve('src')), statSync(resolve('tests/e2e/screens-entry.ts')).mtimeMs));
  const dir = join(tmpdir(), 'tevah-screens-bundle');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${stamp}.html`);
  if (existsSync(file)) return readFileSync(file, 'utf8');
  const result = await build({
    configFile: false,
    mode: 'e2e',
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false,
      target: 'es2023',
      cssCodeSplit: false,
      lib: { entry: resolve('tests/e2e/screens-entry.ts'), formats: ['iife'], name: 'ScreensTest', fileName: 'screens' },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
  let js = '';
  let css = '';
  for (const out of outputs) {
    if (out.type === 'chunk') js += out.code;
    else if (out.fileName.endsWith('.css')) css += String(out.source);
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>${css}.rotate-screen{display:none;margin:auto;text-align:center;font-size:1.25rem}@media (orientation: portrait) and (pointer: coarse) and (hover: none) and (max-device-width: 599px){.rotate-screen{display:block}}</style></head><body><div id="app"></div><script>${js.replaceAll('</script', '<\\/script')}</script></body></html>`;
  const temp = `${file}.${process.pid}`;
  writeFileSync(temp, html);
  renameSync(temp, file);
  return html;
}

let cached: Promise<string> | undefined;

/** Opens a side screen in a language and waits until it is drawn. */
export async function openScreen(page: Page, screen: string, fixture: string, lang = 'en'): Promise<void> {
  cached ??= bundle();
  const html = await cached;
  await page.route('**/screens-test*', (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(`/screens-test?lang=${lang}&fixture=${fixture}&screen=${screen}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
}
