import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

/**
 * npm run spike:3d:check
 * Drives the camera of the look study in headless Chromium and prints what happened: a tap selects
 * without moving, the wheel zooms towards the cursor, a drag carries the ground with the pointer,
 * two fingers zoom towards their midpoint, and no frame is drawn while nothing moves.
 */

const root = resolve(import.meta.dirname);
const repo = resolve(root, '..', '..');
const server = await createServer({ root, configFile: false, logLevel: 'warn', server: { host: '127.0.0.1', port: 5198, strictPort: false, fs: { allow: [repo] } } });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? '';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failures = 0;
const check = (name: string, ok: boolean, detail: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
};
try {
  for (const reduced of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(`${base}?view=middle`, { timeout: 180_000 });
    await page.locator('body[data-ready="1"]').waitFor({ state: 'attached', timeout: 180_000 });
    await page.waitForTimeout(1000);
    const frames = async (): Promise<number> => Number(await page.evaluate('document.body.dataset.frames'));
    const f0 = await frames();
    await page.waitForTimeout(2000);
    const idle = (await frames()) - f0;
    if (reduced) check('reduced motion: no frames while idle', idle === 0, `${idle} frames in 2 s`);
    else console.log(`info shimmer on: ${idle} frames in 2 s`);
    if (!reduced) {
      await page.close();
      continue;
    }
    const hexUnder = async (x: number, y: number): Promise<string> => {
      await page.mouse.click(x, y);
      await page.waitForTimeout(120);
      return String(await page.evaluate('document.body.dataset.selected'));
    };
    const camera = async (): Promise<string> => String(await page.evaluate('JSON.stringify(window.__spike.camera())'));
    const c0 = await camera();
    const tapped = await hexUnder(600, 400);
    check('tap selects and does not pan', (await camera()) === c0 && tapped !== 'undefined', `selected ${tapped}`);
    const before = await hexUnder(300, 300);
    await page.mouse.move(300, 300);
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -120);
    await page.waitForTimeout(200);
    const after = await hexUnder(300, 300);
    check('wheel zooms towards the cursor', before === after && (await camera()) !== c0, `${before} -> ${after}`);
    const start = await hexUnder(500, 500);
    await page.mouse.move(500, 500);
    await page.mouse.down();
    await page.mouse.move(640, 430, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const end = await hexUnder(640, 430);
    check('drag carries the ground with the pointer', start === end, `${start} -> ${end}`);
    const mid0 = await hexUnder(700, 400);
    const cBefore = await camera();
    await page.evaluate(`(() => {
      const c = document.getElementById('map');
      const ev = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, pointerType: 'touch', isPrimary: id === 11 }));
      ev('pointerdown', 11, 660, 400); ev('pointerdown', 12, 740, 400);
      for (let i = 1; i <= 10; i++) { ev('pointermove', 11, 660 - i * 8, 400); ev('pointermove', 12, 740 + i * 8, 400); }
      ev('pointerup', 11, 580, 400); ev('pointerup', 12, 820, 400);
    })()`);
    await page.waitForTimeout(150);
    const mid1 = await hexUnder(700, 400);
    check('two-finger pinch zooms towards the midpoint', mid0 === mid1 && (await camera()) !== cBefore, `${mid0} -> ${mid1}`);
    const k0 = await camera();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('-');
    await page.waitForTimeout(200);
    check('arrow and minus keys move the camera', (await camera()) !== k0, 'moved');
    const zoomBefore = await page.evaluate('window.visualViewport.scale');
    await page.mouse.move(400, 400);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -200);
    await page.keyboard.up('Control');
    await page.waitForTimeout(150);
    check('ctrl+wheel (trackpad pinch) does not zoom the page', (await page.evaluate('window.visualViewport.scale')) === zoomBefore, String(zoomBefore));
    const f1 = await frames();
    await page.waitForTimeout(1500);
    check('no frames after the selection fade has ended', (await frames()) === f1, `${(await frames()) - f1}`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failures ? 1 : 0);
