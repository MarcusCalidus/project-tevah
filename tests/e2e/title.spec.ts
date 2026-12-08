import { PICTURE_PARTS, PICTURE_SIZE } from '../../src/ui/title/layout.ts';
import { readFileSync } from 'node:fs';
import { expect, expectFontsFromOwnOrigin, expectOnlyTranslatedText, languages, markCount, noticeKey, openGame, pseudoUrl, test, text } from './fixtures.ts';

for (const lang of languages) {
  test(`title and prototype notice are shown in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text(lang, 'ui.game_title'));
    await expect(page.getByText(text(lang, noticeKey()), { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(text(lang, 'ui.game_title'));
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
  });
}

for (const lang of languages) {
  test(`with the content unchecked the title shows the long notice in ${lang}, and with the status as recorded the one it asks for`, async ({ page }) => {
    await openGame(page, `lang=${lang}&content=unchecked`);
    await expect(page.locator('.prototype-notice')).toHaveText(text(lang, 'ui.prototype_notice'));
    await openGame(page, `lang=${lang}`);
    await expect(page.locator('.prototype-notice')).toHaveText(text(lang, noticeKey()));
    expect(markCount()).toBe(noticeKey() === 'ui.prototype_notice' ? 1 : 0);
  });
}

test('the language switch changes the language and is remembered', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: text('de', 'ui.language_name_de') }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  // A fresh visit without ?lang= uses the saved option.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  await page.getByRole('button', { name: text('en', 'ui.language_name_en') }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
});

test('?lang= wins over the saved option and nosave=1 does not save', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: text('de', 'ui.language_name_de') }).click();
  await page.goto('/?lang=en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
  await page.goto('/?lang=en&nosave=1');
  await page.getByRole('button', { name: text('en', 'ui.language_name_en') }).click();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
});

test.describe('browser language', () => {
  test.use({ locale: 'de-DE' });
  test('German browser starts in German', async ({ page }) => {
    await page.goto('/?nosave=1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('de', 'ui.game_title'));
  });
});

test("the title loads its two typefaces from the game's own address and no request leaves it", async ({ page }) => {
  await expectFontsFromOwnOrigin(page, 'lang=en', ['Literata', 'Source Sans 3'], async () => {
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

/** The title's picture: its address, its parts and its size, as `src/ui/title/layout.ts` has them. */
const PICTURE = '/textures/title/title_backdrop.webp';

test("the title stands on its picture from the game's own address, which is only a picture, and has the sound switch", async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await openGame(page, 'lang=en');
  const picture = page.locator('.title-backdrop');
  await expect(picture).toHaveAttribute('aria-hidden', 'true');
  const image = picture.locator('img.title-backdrop-image');
  await expect(image).toHaveAttribute('alt', '');
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth)).toBe(PICTURE_SIZE.width);
  expect(await image.evaluate((node: HTMLImageElement) => node.naturalHeight)).toBe(PICTURE_SIZE.height);
  await expect(picture).toHaveAttribute('data-picture', /^(ready|shown)$/);
  await expect.poll(() => image.evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
  // From the game's own address, asked for once; no request leaves the game's address.
  const origin = new URL(page.url()).origin;
  expect(asked.filter((url) => url.endsWith(PICTURE))).toEqual([`${origin}${PICTURE}`]);
  expect(asked.filter((url) => !url.startsWith(origin) && !url.startsWith('data:'))).toEqual([]);
  // Only a picture: no text, caption or figure of the interface's own in it.
  await expect(picture.locator('p, span, h1, h2, figcaption, text')).toHaveCount(0);
  expect((await picture.textContent())?.trim()).toBe('');
  await expect(page.locator('[data-role="sound"]')).toBeVisible();
});

test('the plaque and the switches cover nothing of the ark, its entrance, the family, the home or the sheep, and the near end stays in view', async ({ page }) => {
  for (const lang of languages) {
    for (const query of [`lang=${lang}`, `lang=${lang}&content=unchecked`]) {
      await openGame(page, query);
      const found = await page.evaluate(
        ({ parts, size }) => {
          const out: string[] = [];
          const image = document.querySelector<HTMLImageElement>('.title-backdrop-image');
          if (!image) return ['no picture'];
          const box = image.getBoundingClientRect();
          const scale = Math.max(box.width / size.width, box.height / size.height);
          const [x, y] = getComputedStyle(image).objectPosition.split(' ').map((v) => parseFloat(v));
          const at = (fx: number, fy: number): [number, number] => [box.left + (x ?? 0) + fx * size.width * scale, box.top + (y ?? 0) + fy * size.height * scale];
          const covers: DOMRect[] = [...document.querySelectorAll<HTMLElement>('.title-plaque, .title-switches > *')].map((n) => n.getBoundingClientRect());
          for (const [name, part] of Object.entries(parts)) {
            const [left, top] = at(part.left, part.top);
            const [right, bottom] = at(part.right, part.bottom);
            // Only the part of it that is in view can be covered.
            const seen = { left: Math.max(left, box.left), top: Math.max(top, box.top), right: Math.min(right, box.right), bottom: Math.min(bottom, box.bottom) };
            if (seen.right <= seen.left || seen.bottom <= seen.top) continue;
            for (const c of covers) {
              if (c.left < seen.right - 0.5 && seen.left < c.right - 0.5 && c.top < seen.bottom - 0.5 && seen.top < c.bottom - 0.5) out.push(`${name} lies under a box at ${Math.round(c.left)},${Math.round(c.top)}`);
            }
          }
          // The entrance whole, and the ark's near end (its corner at 0.72), are in view.
          const [el, et] = at(parts.entrance.left, parts.entrance.top);
          const [er, eb] = at(parts.entrance.right, parts.entrance.bottom);
          if (el < box.left || er > box.right || et < box.top || eb > box.bottom) out.push('the entrance is cut');
          if (at(0.73, 0)[0] > box.right + 0.5) out.push('the near end is cut');
          return out;
        },
        { parts: PICTURE_PARTS, size: PICTURE_SIZE },
      );
      expect(found, query).toEqual([]);
    }
  }
});

test('the title shows the picture drawn in code when the picture cannot be loaded', async ({ page }) => {
  await page.route(`**${PICTURE}`, (route) => route.abort());
  await openGame(page, 'lang=en');
  const picture = page.locator('.title-backdrop');
  await expect(picture).toHaveAttribute('data-picture', 'drawn');
  await expect(picture.locator('img')).toHaveCount(0);
  const art = picture.locator('svg.title-picture-art');
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute('aria-hidden', 'true');
  // It fills the picture's box as the picture would, and holds no text and no image.
  const [frame, drawn] = [await picture.boundingBox(), await art.boundingBox()];
  expect(Math.abs((drawn?.width ?? 0) - (frame?.width ?? 1))).toBeLessThan(1);
  expect(Math.abs((drawn?.height ?? 0) - (frame?.height ?? 1))).toBeLessThan(1);
  await expect(art.locator('text, image')).toHaveCount(0);
  // The title is whole without it.
  await expect(page.locator('[data-role="new_game"]')).toBeVisible();
  await expect(page.locator('[data-role="credits"]')).toBeVisible();
});

test('the sound switch says what is so: on for a new player, and it turns off and on', async ({ page }) => {
  await openGame(page, 'lang=en');
  const sound = page.locator('[data-role="sound"]');
  await expect(sound).toBeVisible();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await expect(sound).toHaveText(text('en', 'ui.title.sound_on'));
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await expect(sound).toHaveText(text('en', 'ui.title.sound_off'));
});

for (const lang of languages) {
  test(`the title's plaque ends inside the window, once scrolled to its end, with its lower edge in view, in ${lang}`, async ({ page }) => {
    await openGame(page, `lang=${lang}`);
    await page.locator('.title-plaque .aside-body').evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    const found = await page.evaluate(() => {
      const out: string[] = [];
      const root = document.documentElement;
      if (root.scrollHeight > root.clientHeight) out.push('the page scrolls');
      for (const card of document.querySelectorAll<HTMLElement>('.title-plaque, .title-switches')) {
        const r = card.getBoundingClientRect();
        if (r.bottom > window.innerHeight + 0.5) out.push(`${card.className} ends at ${Math.round(r.bottom)}, below the window (${window.innerHeight})`);
        if (r.right > window.innerWidth + 0.5 || r.left < -0.5) out.push(`${card.className} is outside the window sideways`);
      }
      // Each line of text on the plaque is wholly inside its scrolling body, sideways too; the switches' labels inside their pills.
      const body = document.querySelector<HTMLElement>('.title-plaque .aside-body')?.getBoundingClientRect();
      for (const node of document.querySelectorAll<HTMLElement>('.title-plaque p, .title-plaque h1, .title-plaque h2, .title-plaque button, .title-plaque a')) {
        const n = node.getBoundingClientRect();
        if (body && n.width > 0 && (n.right > body.right + 0.5 || n.left < body.left - 0.5)) out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 20)}" sticks out of the plaque sideways`);
        if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 20)}" is cut`);
      }
      const last = [...document.querySelectorAll<HTMLElement>('.title-plaque .aside-body > *')].pop()?.getBoundingClientRect();
      if (body && last && last.bottom > body.bottom + 0.5) out.push('the plaque\'s last line is not in view once scrolled');
      return out;
    });
    expect(found).toEqual([]);
  });
}

test('the title\'s picture drawn in code: the tree and the logs stand on the bank, clear of the river, and the ark has its light gap under the roof', async ({ page }) => {
  // It stands in for the rendered picture when that cannot be loaded (backdrop.ts), at every size.
  await page.route(`**${PICTURE}`, (route) => route.abort());
  await openGame(page, 'lang=en');
  const art = page.locator('.title-picture-art');
  await expect(art).toBeVisible();
  const boxes = await art.evaluate((node) => {
    const box = (selector: string): { top: number; bottom: number; left: number; right: number }[] =>
      [...node.querySelectorAll<SVGGraphicsElement>(selector)].map((n) => {
        const b = n.getBBox();
        return { top: b.y, bottom: b.y + b.height, left: b.x, right: b.x + b.width };
      });
    return { river: box('[data-part="river"]'), trunk: box('[data-part="trunk"]'), log: box('[data-part="log"]'), gap: box('[data-part="window-gap"]'), roof: box('[data-part="roof"]') };
  });
  expect(boxes.river.length).toBe(1);
  expect(boxes.trunk.length, 'a tree stands in the picture').toBeGreaterThan(0);
  expect(boxes.log.length, 'logs lie in the picture').toBeGreaterThan(0);
  // The river's top edge at its highest point; nothing that stands or lies on the bank reaches down into the river's band.
  const river = boxes.river[0]!;
  for (const trunk of boxes.trunk) expect(trunk.bottom, 'a trunk does not run down across the river').toBeLessThan(river.top);
  for (const log of boxes.log) expect(log.bottom, 'a log does not lie in the water').toBeLessThanOrEqual(river.top);
  // The light gap: one band along the whole top of the walls, directly under the roof's edge.
  expect(boxes.gap.length).toBe(1);
  expect(boxes.roof.length).toBe(1);
  expect(boxes.gap[0]!.top).toBeCloseTo(boxes.roof[0]!.bottom, 0);
  expect(boxes.gap[0]!.right - boxes.gap[0]!.left).toBeGreaterThan((boxes.roof[0]!.right - boxes.roof[0]!.left) * 0.95);
});

test.describe('under reduced motion nothing brightens at once (CONTRIBUTING section 4)', () => {
  test.use({ reducedMotion: 'reduce' });

  /** Samples an opacity on every frame for `ms` after `start` holds, as [milliseconds since it held, opacity]. */
  const SAMPLE = `(async ({ start, read, ms }) => {
    const startFn = new Function('return ' + start);
    const readFn = new Function('return ' + read);
    while (!startFn()) await new Promise((r) => requestAnimationFrame(r));
    const t0 = performance.now();
    const out = [];
    while (performance.now() - t0 < ms) {
      out.push([performance.now() - t0, Number(readFn())]);
      await new Promise((r) => requestAnimationFrame(r));
    }
    return out;
  })`;

  test('the picture comes up over at least 0.4 s when it arrives after the title is drawn', async ({ page }) => {
    // The picture arrives a second after the page, so that the title stands on its plain ground first, as on a slow first visit.
    await page.route(`**${PICTURE}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    await openGame(page, 'lang=en');
    const image = page.locator('.title-backdrop-image');
    await expect(page.locator('.title-backdrop')).toHaveAttribute('data-picture', 'loading');
    expect(await image.evaluate((node) => parseFloat(getComputedStyle(node).opacity))).toBe(0);
    const samples = (await page.evaluate(`${SAMPLE}({ start: "document.querySelector('.title-backdrop')?.dataset.picture === 'shown'", read: "getComputedStyle(document.querySelector('.title-backdrop-image')).opacity", ms: 900 })`)) as [number, number][];
    const duration = await image.evaluate((node) => parseFloat(getComputedStyle(node).transitionDuration));
    expect(duration).toBeGreaterThanOrEqual(0.4);
    expect(samples.length).toBeGreaterThan(5);
    for (const [at, opacity] of samples) if (at < 400) expect(opacity, `full brightness at ${Math.round(at)} ms`).toBeLessThan(0.98);
    expect(samples.at(-1)?.[1]).toBe(1);
  });

  test('closing the credits lifts the veil over at least 0.4 s', async ({ page }) => {
    await openGame(page, 'lang=en');
    const picture = page.locator('.title-backdrop');
    await expect(picture).toHaveAttribute('data-picture', /^(ready|shown)$/);
    await page.locator('[data-role="credits"]').click();
    const veil = () => picture.evaluate((node) => parseFloat(getComputedStyle(node, '::after').opacity));
    await expect.poll(veil).toBe(1);
    expect(await picture.evaluate((node) => parseFloat(getComputedStyle(node, '::after').transitionDuration))).toBeGreaterThanOrEqual(0.4);
    const sampling = page.evaluate(`${SAMPLE}({ start: "!document.querySelector('.aside-title').hasAttribute('data-credits')", read: "getComputedStyle(document.querySelector('.title-backdrop'), '::after').opacity", ms: 800 })`) as Promise<[number, number][]>;
    await page.locator('[data-role="credits_back"]').click();
    const samples = await sampling;
    expect(samples.length).toBeGreaterThan(5);
    // The veil darkens the picture: while it is still there, the picture has not come back to its full brightness.
    for (const [at, opacity] of samples) if (at < 400) expect(opacity, `veil gone at ${Math.round(at)} ms`).toBeGreaterThan(0.02);
    expect(samples.at(-1)?.[1]).toBe(0);
  });
});

test.describe('the credits', () => {
  test('open from the title by pointer and close back to it, with the focus on the button that opened them', async ({ page }) => {
    await openGame(page, 'lang=en');
    const opener = page.locator('[data-role="credits"]');
    await opener.click();
    const credits = page.getByRole('region', { name: text('en', 'ui.credits.heading') });
    await expect(credits).toBeVisible();
    await expect(page.locator('.title-plaque')).toBeHidden();
    await expect(page.locator('[data-role="credits_back"]')).toBeFocused();
    await expect(credits.locator('.credits-notice p')).toHaveText(text('en', 'ui.credits.independent'));
    await page.locator('[data-role="credits_back"]').click();
    await expect(credits).toHaveCount(0);
    await expect(page.locator('.title-plaque')).toBeVisible();
    await expect(opener).toBeFocused();
  });

  test('open and close by keyboard: Enter opens them, Escape closes them', async ({ page }) => {
    await openGame(page, 'lang=de');
    const opener = page.locator('[data-role="credits"]');
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.title-credits')).toBeVisible();
    await expect(page.locator('[data-role="credits_back"]')).toBeFocused();
    await expect(page.locator('.credits-head h1')).toHaveText(text('de', 'ui.credits.heading'));
    await page.keyboard.press('Escape');
    await expect(page.locator('.title-credits')).toHaveCount(0);
    await expect(opener).toBeFocused();
    // Space opens them as well, and "Back" closes them by Enter.
    await page.keyboard.press(' ');
    await expect(page.locator('[data-role="credits_back"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(opener).toBeFocused();
  });

  test('every link opens outside the game, as externalLink makes it, and opening them asks nothing of another address', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (request) => asked.push(request.url()));
    await openGame(page, 'lang=en&screen=credits&fixture=start');
    const links = page.locator('.title-credits a');
    expect(await links.count()).toBeGreaterThan(20);
    const attributes = await links.evaluateAll((nodes) => nodes.map((n) => [n.getAttribute('href'), n.getAttribute('target'), n.getAttribute('rel')]));
    for (const [href, target, rel] of attributes) {
      expect(href).toMatch(/^https:\/\//);
      expect(target).toBe('_blank');
      expect(rel).toBe('noopener noreferrer');
    }
    await expect(page.locator('.title-credits img, .title-credits svg')).toHaveCount(0);
    const origin = new URL(page.url()).origin;
    expect(asked.filter((url) => !url.startsWith(origin) && !url.startsWith('data:'))).toEqual([]);
  });

  for (const lang of languages) {
    test(`nothing in the credits is clipped and they scroll inside their own sheet, in ${lang}`, async ({ page }) => {
      await openGame(page, `lang=${lang}&screen=credits&fixture=start`);
      const sheet = page.locator('.credits-scroll');
      await expect(sheet).toBeVisible();
      const check = async (): Promise<string[]> =>
        page.evaluate(() => {
          const out: string[] = [];
          const root = document.documentElement;
          if (root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth) out.push('the page scrolls');
          const scroll = document.querySelector<HTMLElement>('.credits-scroll');
          if (!scroll) return ['no sheet'];
          if (scroll.scrollWidth > scroll.clientWidth + 1) out.push('the sheet scrolls sideways');
          for (const box of document.querySelectorAll<HTMLElement>('.credits-head, .credits-scroll')) {
            const r = box.getBoundingClientRect();
            if (r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5) out.push(`${box.className} is outside the window`);
          }
          for (const node of document.querySelectorAll<HTMLElement>('.title-credits p, .title-credits h1, .title-credits h2, .title-credits a, .title-credits button')) {
            const n = node.getBoundingClientRect();
            const row = (node.closest('.credits-row, .credits-notice, .credits-foot, .credits-head, .credits-section') ?? scroll).getBoundingClientRect();
            if (n.width > 0 && (n.right > row.right + 0.5 || n.left < row.left - 0.5)) out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 24)}" sticks out sideways`);
            if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible') out.push(`${node.tagName} "${(node.textContent ?? '').slice(0, 24)}" is cut`);
          }
          return out;
        });
      expect(await check()).toEqual([]);
      // It scrolls inside itself, to its last line.
      await sheet.evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
      expect(await sheet.evaluate((node) => node.scrollTop > 0)).toBe(true);
      const last = await page.locator('.credits-foot').boundingBox();
      const frame = await sheet.boundingBox();
      expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual((frame?.y ?? 0) + (frame?.height ?? 0) + 0.5);
      expect(await check()).toEqual([]);
    });
  }

  test('opened by the page\'s hook (?screen=credits) they hold the focus on "Back", and "Back" gives it to the title\'s credits button (M5)', async ({ page }) => {
    await openGame(page, 'lang=en&screen=credits&fixture=start');
    await expect(page.locator('.title-credits')).toBeVisible();
    await expect(page.locator('[data-role="credits_back"]')).toBeFocused();
    // The next stop is inside the credits, not behind them.
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('.title-credits') !== null)).toBe(true);
    await page.locator('[data-role="credits_back"]').click();
    await expect(page.locator('.title-plaque')).toBeVisible();
    await expect(page.locator('[data-role="credits"]')).toBeFocused();
  });

  test('each library\'s licence text stands behind a disclosure: closed at first, reached and opened by keyboard, a 44 px target (F4)', async ({ page }) => {
    await openGame(page, 'lang=de&screen=credits&fixture=start');
    const details = page.locator('.title-credits details.credits-licence-text');
    expect(await details.count()).toBeGreaterThan(0);
    const first = details.first();
    await expect(first).not.toHaveAttribute('open', '');
    await expect(first.locator('pre')).toBeHidden();
    const summary = first.locator('summary');
    await expect(summary).toHaveText(text('de', 'ui.credits.licence_text'));
    const box = await summary.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    // By keyboard: Tab reaches it from "Back", Enter opens and closes it.
    await page.locator('[data-role="credits_back"]').focus();
    for (let i = 0; i < 80 && !(await summary.evaluate((node) => node === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(summary).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('open', '');
    await expect(first.locator('pre')).toBeVisible();
    expect(await first.locator('pre').innerText()).toMatch(/Copyright/);
    await page.keyboard.press('Enter');
    await expect(first).not.toHaveAttribute('open', '');
  });

  test('the German credits hold no English line of ours and none of the manifest\'s own descriptions (B2)', async ({ page }) => {
    await openGame(page, 'lang=de&screen=credits&fixture=start');
    await expect(page.locator('.title-credits')).toBeVisible();
    // Every disclosure open, so that the whole screen is read.
    await page.locator('.title-credits details').evaluateAll((nodes) => nodes.forEach((node) => node.setAttribute('open', '')));
    const shown = await page.locator('.title-credits').innerText();
    const english = JSON.parse(readFileSync('src/lang/en/ui.json', 'utf8')) as Record<string, string>;
    const german = JSON.parse(readFileSync('src/lang/de/ui.json', 'utf8')) as Record<string, [string, string]>;
    // A line of ours whose German differs: its English must not stand on the German screen (the literal parts of a template too).
    for (const [key, line] of Object.entries(english)) {
      if (german[key]?.[0] === line) continue;
      for (const part of line.split(/\{[a-z_]+\}/)) if (part.trim().length >= 12) expect(shown, `${key}: "${part.trim()}"`).not.toContain(part.trim());
    }
    // What the manifest says of a file in our words (its title, what was done to it, a note) stays on docs/assets.md.
    const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as { files: Record<string, unknown>[] };
    for (const entry of manifest.files) {
      for (const field of ['title', 'conversion', 'change', 'note', 'usedFor']) {
        const value = entry[field];
        if (typeof value === 'string' && value.length >= 12) expect(shown, `${String(entry['path'])}: ${field}`).not.toContain(value);
      }
    }
  });
});

test.describe('the credits in the pseudo-language', () => {
  test.use({ baseURL: pseudoUrl });
  test('every text of the whole screen is translated or shown as written, every licence text and every row included', async ({ page }) => {
    await openGame(page, 'lang=xx&screen=credits&fixture=start');
    await expect(page.locator('.title-credits')).toBeVisible();
    await page.locator('.title-credits details').evaluateAll((nodes) => nodes.forEach((node) => node.setAttribute('open', '')));
    await expect(page.locator('.title-credits details pre').first()).toBeVisible();
    // The notice, the lines of our own, every row, the libraries and the foot: all of it is on the page, scrolled or not.
    await expect(page.locator('.title-credits .credits-notice p')).toHaveCount(1);
    await expectOnlyTranslatedText(page, 'credits, every disclosure open');
  });
});
