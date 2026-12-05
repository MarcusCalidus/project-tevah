import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

/**
 * npm run spike:3d:shoot
 * Screenshots of the 3D look study in the three viewports, each from three camera positions,
 * into tools/out/spike-3d/ (git-ignored), and the renderer's numbers into stats.json there.
 * Headless Chromium draws WebGL in software: good for pictures, says nothing about speed.
 */

const root = resolve(import.meta.dirname);
const repo = resolve(root, '..', '..');
const outDir = join(repo, 'tools', 'out', 'spike-3d');
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, touch: false, scale: 1 },
  { name: 'tablet', width: 1180, height: 820, touch: true, scale: 1 },
  { name: 'phone-landscape', width: 844, height: 390, touch: true, scale: 2 },
] as const;
const VIEWS = [
  { name: 'whole', query: 'view=whole' },
  { name: 'middle', query: 'view=middle&select=12,9' },
  { name: 'forest', query: 'view=forest' },
] as const;

// npm run spike:3d:shoot -- [viewport names] [--at col,row,d ...]: extra close views for checking details.
const args = process.argv.slice(2);
const only = args.filter((a) => !a.includes(',') && !a.startsWith('--'));
const extra = args.filter((a) => a.includes(',')).map((a) => {
  const [c, r, d, extraQuery] = a.split(',');
  return { name: `at-${c}-${r}-${d ?? '1.5'}${extraQuery ? '-' + extraQuery.replace(/[^a-z0-9]/gi, '') : ''}`, query: `view=at&hex=${c},${r}&d=${d ?? '1.5'}${extraQuery ? '&' + extraQuery : ''}` };
});
const views = extra.length ? extra : VIEWS;
mkdirSync(outDir, { recursive: true });
const server = await createServer({
  root,
  configFile: false,
  logLevel: 'warn',
  server: { host: '127.0.0.1', port: 5199, strictPort: false, fs: { allow: [repo] } },
});
await server.listen();
const base = server.resolvedUrls?.local[0];
if (!base) throw new Error('spike-3d: the dev server did not start');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const stats: Record<string, unknown> = {};
try {
  for (const vp of VIEWPORTS) {
    if (only.length && !only.includes(vp.name)) continue;
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.touch,
      isMobile: vp.name.startsWith('phone'),
      deviceScaleFactor: vp.scale,
      reducedMotion: 'reduce',
    });
    for (const v of views) {
      const page = await context.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') console.log(`[${vp.name}/${v.name}] ${m.text()}`);
      });
      page.on('pageerror', (e) => console.log(`[${vp.name}/${v.name}] ${e.message}`));
      await page.goto(`${base}?${v.query}&still=1`, { timeout: 180_000 });
      await page.locator('body[data-ready="1"]').waitFor({ state: 'attached', timeout: 180_000 });
      // Two frames: one for the shaders to compile, one settled.
      await page.waitForFunction('Number(document.body.dataset.frames || 0) >= 1', undefined, { timeout: 180_000 });
      await page.waitForTimeout(500);
      const file = join(outDir, `${vp.name}-${v.name}.png`);
      await page.screenshot({ path: file });
      console.log(`spike-3d: ${file}`);
      // Render on demand: with reduced motion nothing moves, so no frame may be drawn while idle.
      const before = Number(await page.evaluate('document.body.dataset.frames'));
      await page.waitForTimeout(1500);
      const after = Number(await page.evaluate('document.body.dataset.frames'));
      console.log(`spike-3d: idle frames in 1.5 s: ${after - before}`);
      if (v.name === 'whole' || vp.name === 'desktop') {
        stats[`${vp.name}-${v.name}`] = await page.evaluate('window.__spike.stats()');
      }
      await page.close();
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
writeFileSync(join(outDir, 'stats.json'), JSON.stringify(stats, null, 2));
console.log(JSON.stringify(stats, null, 2));
