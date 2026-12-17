import type { Locator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, openGame, test, withWideFont } from './fixtures.ts';

/**
 * What the specs of the play screen share: opening a fixture, closing the start texts, tapping the map, the tiles and rows of
 * the interface laid over the map, and the layout check that must hold at every moment.
 */
export type Lang = 'en' | 'de';

/** The line of a key in a language: interface lines are in ui.json, the rest in content.json. */
export function text(key: string, lang: Lang = 'en'): string {
  const file = key.startsWith('ui.') ? 'ui' : 'content';
  const entries = JSON.parse(readFileSync(resolve('src', 'lang', lang, `${file}.json`), 'utf8')) as Record<string, string | [string, string]>;
  const entry = entries[key];
  if (entry === undefined) throw new Error(`No ${lang} text for ${key}`);
  return typeof entry === 'string' ? entry : entry[0];
}

export const map = (page: Page): Locator => page.locator('.map-view');
export const dialog = (page: Page, kind: string): Locator => page.locator(`.dialog[data-kind="${kind}"]`);
/** The selection panel: the member who gets the orders, the hex, and the orders possible there. */
export const selection = (page: Page): Locator => page.locator('.hud-select');
/** The tile of a member in the family row. */
export const tile = (page: Page, member: string): Locator => page.locator(`.hud-family .tile[data-member="${member}"]`);
/** The order a member has, as the tile says it (its accessible label). */
export const tileOrder = async (page: Page, member: string): Promise<string> => (await tile(page, member).getAttribute('aria-label')) ?? '';

export async function openFixture(page: Page, fixture: string, lang: Lang | 'xx' = 'en', quality = 'low'): Promise<void> {
  await openGame(page, `lang=${lang}&fixture=${fixture}&quality=${quality}`);
  await expect(page.locator('.play-screen')).toBeVisible();
  await expect(map(page)).toHaveAttribute('data-map-ready', '1', { timeout: 30_000 });
}

/**
 * Ends the season by the round button. Whether the question about members without an order comes depends on the plan, so this waits
 * for the first of the states that can follow (the question, the report, the failure) and acts on the one that came; it never reads
 * the question's presence once and branches on it. Returns once the question is answered or the season has ended.
 */
export async function endSeason(page: Page): Promise<void> {
  await page.locator('.hud-end').click();
  const confirm = page.locator('.hud-confirm .btn-primary');
  await expect(confirm.or(page.locator('.overlay, .aside-failure')).first()).toBeVisible();
  if (await confirm.isVisible()) await confirm.click();
}

/** Closes the commission (or whatever must be read) so that the map can be reached. */
export async function readAndClose(page: Page): Promise<void> {
  const next = page.locator('.dialog .btn-primary');
  await expect(next).toBeVisible();
  // The start is a short sequence of texts: the intro, then the instruction panels.
  for (let step = 0; step < 12 && (await page.locator('.overlay').isVisible()); step++) {
    await next.click();
    await page.waitForTimeout(30);
  }
  await expect(page.locator('.overlay')).toBeHidden();
}

/** Taps the map where no part of the interface is, and waits for the selection panel to show the hex. */
export async function tapMapCentre(page: Page, at = 0.6): Promise<void> {
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  const x = box.x + box.width / 2;
  const y = box.y + box.height * at;
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(selection(page)).toBeVisible();
  await expect(selection(page).locator('.order-row').first()).toBeVisible();
}

/** The folded card "this season" opens by its round button where the window has no room for it open; elsewhere it stands open. */
export async function openSeason(page: Page): Promise<void> {
  if ((await page.locator('.hud-season').count()) > 0) return;
  const button = page.locator('[data-focus="season"]');
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(page.locator('.popover-season')).toBeVisible();
}

/** Opens the plan's lines (they stand open on a wide window, in the card "this season" elsewhere). */
export async function openPlanLines(page: Page): Promise<Locator> {
  await openSeason(page);
  return page.locator('.hud-plan');
}

/** Gives a member an order by choosing a place in the selection panel: the member's tile, the first suggested place, the first possible order. */
export async function orderByMember(page: Page, member: string): Promise<void> {
  await tile(page, member).click();
  await expect(selection(page)).toBeVisible();
  await selection(page).locator('.place-row').first().click();
  await selection(page).locator('.order-row[data-possible="true"]').first().click();
  await selection(page).locator('.hud-close').click();
  await expect(selection(page)).toBeHidden();
}

/**
 * Everything that must hold at every moment: no scrolling page, nothing cut off or outside the window, a hit target of 44 px,
 * the strip's children inside the strip, and the middle of the map free (the hex at the centre can be tapped).
 */
export async function expectLayout(page: Page, where: string): Promise<void> {
  const measure = (): Promise<string[]> =>
    page.evaluate(() => {
      const out: string[] = [];
      const root = document.documentElement;
      if (root.scrollWidth > root.clientWidth) out.push(`page scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`);
      if (root.scrollHeight > root.clientHeight) out.push(`page scrolls: ${root.scrollHeight} > ${root.clientHeight}`);
      const visible = (node: Element): boolean => {
        const r = node.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        for (let n: Element | null = node; n; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false;
        return true;
      };
      const boxes = '.hud-top, .hud-tracker, .frame, .dialog, .popover, .sheet-head, .sheet-body, .sheet-foot, .hud-notice, .tile, .hud-round, .hud-stock, .hud-unity, .hud-end, .hud-card, .btn, .select, .text-link, .hud-season-chip';
      for (const node of document.querySelectorAll<HTMLElement>(boxes)) {
        if (!visible(node)) continue;
        if (node.closest('.sr-only, .name')) continue;
        const r = node.getBoundingClientRect();
        const label = `${node.className} "${(node.textContent ?? '').slice(0, 24)}"`;
        const style = getComputedStyle(node);
        // The reed band of a frame reaches over the frame's thick clay rim (that is how a frame is drawn), so a frame may overflow by its own
        // rim; every other box gets the 1 px that main allowed. (The order's picture hangs over a tile's corner: tiles are not measured here.)
        const rim = node.matches('.frame') ? (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0) : 0;
        if (!node.matches('.tile') && node.scrollWidth > node.clientWidth + rim + 1 && style.display !== 'inline') out.push(`${label} is wider than its box: ${node.scrollWidth} > ${node.clientWidth}`);
        // A panel that scrolls inside itself may hold things that are out of sight; only the panel must be inside the window.
        let scrolls: Element | null = node.closest('[data-scroll], .sheet-body');
        // Only a panel that really scrolls (its overflow says so) may hold things out of sight.
        if (scrolls && !['auto', 'scroll'].includes(getComputedStyle(scrolls).overflowY)) scrolls = null;
        if ((r.right > window.innerWidth + 0.5 || r.left < -0.5 || r.bottom > window.innerHeight + 0.5 || r.top < -0.5) && (!scrolls || scrolls === node)) out.push(`${label} is outside the window`);
        if (node.matches('.btn, .select, .text-link, .hud-round, .hud-stock, .hud-unity, .hud-season-chip, .tile, .hud-card, .hud-notice, .hud-end .label') && (r.width < 43.5 || r.height < 43.5)) {
          out.push(`${label} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
        }
      }
      // Nothing lies over a notice, and the tracker holds all it has: no card is cut by it, and the family row stands below it.
      const covers = (a: DOMRect, b: DOMRect): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      for (const notice of document.querySelectorAll<HTMLElement>('.hud-notice')) {
        if (!visible(notice)) continue;
        const n = notice.getBoundingClientRect();
        for (const other of document.querySelectorAll<HTMLElement>('.hud-select, .hud-plan, .hud-season, .hud-confirm, .hud-end, .hud-card, .hud-top, .hud-family .tile, .popover, .hud-notice')) {
          if (other === notice || !visible(other)) continue;
          // What a card that scrolls inside itself holds out of sight (the plan's lines in the season card) is clipped by the card.
          let box = other.getBoundingClientRect();
          const card = other.closest('.popover');
          if (card && card !== other) {
            const c = card.getBoundingClientRect();
            box = new DOMRect(Math.max(box.left, c.left), Math.max(box.top, c.top), Math.max(0, Math.min(box.right, c.right) - Math.max(box.left, c.left)), Math.max(0, Math.min(box.bottom, c.bottom) - Math.max(box.top, c.top)));
          }
          if (covers(n, box)) out.push(`${other.className} lies over a notice`);
        }
      }
      const tracker = document.querySelector<HTMLElement>('.hud-tracker');
      if (tracker && visible(tracker)) {
        if (tracker.scrollHeight > tracker.clientHeight + 1) out.push(`the tracker is cut: ${tracker.scrollHeight} > ${tracker.clientHeight}`);
        const family = document.querySelector<HTMLElement>('.hud-family');
        if (family && visible(family) && covers(tracker.getBoundingClientRect(), family.getBoundingClientRect())) out.push('the tracker lies over the family row');
      }
      // In short lines (everything over the map: the strip, cards, notices, order rows, buttons, labels, the plan's list) no word is ever
      // broken, by a hyphen or without one: the box or the wording gives way. Long reading text (instruction panels, notes) may be.
      const reading = '.text-panel, .aside-failure .aside-panel p, .aside-complete .aside-panel p, .notes-entry p, .commission-body';
      // (The pseudo-language builds its "words" from brackets, which may break between each other: it is not measured for broken words.)
      for (const leaf of document.querySelectorAll<HTMLElement>('.hud *')) {
        // (Text that is only there for a screen reader is a clipped box a pixel wide: not a line that anyone reads.)
        if (!visible(leaf) || leaf.getBoundingClientRect().width < 6 || leaf.closest(reading) || leaf.closest('.sr-only, .name, .visually-hidden')) continue;
        if (getComputedStyle(leaf).hyphens === 'auto') out.push(`${leaf.className || leaf.tagName} hyphenates by itself`);
        for (const node of leaf.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE) continue;
          const text = node.textContent ?? '';
          if (text.includes('⟦')) continue;
          for (const word of text.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(node, word.index ?? 0);
            range.setEnd(node, (word.index ?? 0) + word[0].length);
            const lines = new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 3)));
            if (lines.size > 1) out.push(`the word "${word[0]}" of ${leaf.className || leaf.tagName} is broken over two lines`);
          }
        }
      }
      const top = document.querySelector('.hud-top');
      if (top) {
        const b = top.getBoundingClientRect();
        for (const child of top.querySelectorAll<HTMLElement>('.hud-stocks, .hud-time, .hud-season-chip, .hud-unity, .hud-buttons')) {
          if (!visible(child)) continue;
          const r = child.getBoundingClientRect();
          if (r.right > b.right + 0.5 || r.bottom > b.bottom + 0.5) out.push(`strip child ${child.className} sticks out`);
        }
      }
      return out;
    });
  expect(await measure(), where).toEqual([]);
  // The same with a wide font (Linux, Android and Windows have wider ones than a Mac's).
  expect(await withWideFont(page, measure), `${where}, wide font`).toEqual([]);
}

export const STOCK_IDS = ['logs', 'beams', 'raw_tar', 'pitch', 'larder', 'stores'] as const;

/**
 * The names of the six stocks in the strip: shown on the layouts `full`, `compact` and `mid` (desktop, tablet, a laptop's window and an upright tablet), each whole, in
 * its pebble and clear of its neighbour, in one row, also with a wide font and with large numbers; hidden on `narrow` and `phone`, where a
 * tap shows the name. A tap opens the hint, and the pebble says its name once.
 */
export async function expectStockNames(page: Page, lang: Lang): Promise<void> {
  const layout = await page.locator('.play-screen').getAttribute('data-layout');
  const names = STOCK_IDS.map((id) => text(`resource.${id}`, lang));
  const probe = (): Promise<string[]> =>
    page.evaluate(({ ids, names, layout }) => {
      const out: string[] = [];
      let previous = -Infinity;
      ids.forEach((id, i) => {
        const pebble = document.querySelector<HTMLElement>(`.hud-top .hud-stock[data-stock="${id}"]`);
        const name = pebble?.querySelector<HTMLElement>('.name');
        if (!pebble || !name) { out.push(`${id}: missing`); return; }
        const shown = name.getBoundingClientRect().width > 6 && getComputedStyle(name).visibility === 'visible';
        if (!shown) { out.push(`${id}: the name is not shown`); return; }
        if (name.textContent !== names[i]) out.push(`${id}: says "${name.textContent}", not "${names[i]}"`);
        const p = pebble.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(name);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0);
        if (new Set(rects.map((r) => Math.round(r.top / 3))).size > 1) out.push(`${id}: the name is on more than one line`);
        const r = range.getBoundingClientRect();
        if (r.left < p.left - 0.5 || r.right > p.right + 0.5 || r.top < p.top - 0.5 || r.bottom > p.bottom + 0.5) out.push(`${id}: the name is outside its pebble`);
        if (name.scrollWidth > name.clientWidth + 1 || getComputedStyle(name).textOverflow === 'ellipsis') out.push(`${id}: the name is cut`);
        if (p.left < previous - 6) out.push(`${id}: the pebble overlaps its neighbour by more than the overlap of the design`);
        if (i > 0) {
          const before = document.querySelector<HTMLElement>(`.hud-top .hud-stock[data-stock="${ids[i - 1]}"] .name`)!.getBoundingClientRect();
          if (r.left < before.right + 4) out.push(`${id}: the name stands against the name before`);
        }
        previous = p.right;
      });
      const top = document.querySelector('.hud-top')!;
      // On `full` and `compact` the whole strip is one row; on `mid` the stocks have a row of their own, and the six pebbles stand on one line.
      const parts = layout === 'full' || layout === 'compact' ? [...top.querySelectorAll('.hud-stocks, .hud-time')] : [...top.querySelectorAll('.hud-stock')];
      // Always: the six pebbles stand on one line (the strip itself may be two rows with a wide font under 1180 px).
      const centres = [...top.querySelectorAll('.hud-stock')].map((n) => n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2);
      if (Math.max(...centres) - Math.min(...centres) > 12) out.push('the six stocks are not on one row');
      const rows = new Set(parts.map((n) => Math.round((n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2) / 24))).size;
      if (rows !== 1) out.push(`the strip is on ${rows} rows`);
      if (top.scrollWidth > top.clientWidth) out.push('the strip is wider than its box');
      return out;
    }, { ids: [...STOCK_IDS], names, layout });
  if (layout === 'full' || layout === 'compact' || layout === 'mid') {
    expect(await probe(), `${layout}`).toEqual([]);
    // Under 1180 px a wide fallback font and the longest German names no longer leave room for one row (the time block then wraps inside itself): only the strip's row is relaxed there.
    const wide = (): Promise<string[]> => probe().then((found) => (layout === 'compact' && (page.viewportSize()?.width ?? 0) < 1180 ? found.filter((line) => !line.startsWith('the strip is on')) : found));
    expect(await withWideFont(page, wide), `${layout}, wide font`).toEqual([]);
    // The number of a pebble still fits with four digits and a decimal.
    await page.evaluate(() => { for (const n of document.querySelectorAll('.hud-top .hud-stock .hud-num')) n.textContent = '8888.8'; });
    expect(await probe(), `${layout}, large numbers`).toEqual([]);
    expect(await withWideFont(page, wide), `${layout}, large numbers, wide font`).toEqual([]);
  } else {
    for (const id of STOCK_IDS) {
      const box = await page.locator(`.hud-top .hud-stock[data-stock="${id}"] .name`).boundingBox();
      expect(box === null || box.width <= 2, `${id}: the name is hidden on the ${layout} layout`).toBe(true);
    }
  }
  // A tap on a stock still opens its hint, with its name; the pebble's accessible name is its name and its number, once.
  const first = page.locator('.hud-top .hud-stock[data-stock="logs"]');
  const label = await first.evaluate((n) => n.textContent ?? '');
  expect(label.split(names[0]!).length - 1, 'the name is said once').toBe(1);
  await first.click();
  await expect(page.locator('.popover-stock')).toContainText(names[0]!);
}

/**
 * The button of "this season" (where the card is folded away): with the card open and the button focused, its name stands on its plaster tag
 * (a background of its own, in every state), over the map where the button lies.
 */
export async function expectSeasonTag(page: Page, where: string): Promise<void> {
  const toggle = page.locator('.hud-season-btn');
  await toggle.click();
  await expect(page.locator('.popover-season')).toBeVisible();
  await toggle.focus();
  const name = page.locator('.hud-bottom .hud-btn:has(.hud-season-btn) .btn-name');
  await expect(name).toBeVisible();
  const found = await name.evaluate((node) => {
    const style = getComputedStyle(node);
    return { background: style.backgroundColor, shadow: style.boxShadow, position: style.position };
  });
  expect(found.background, `${where}: the name has a background of its own`).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
  expect(found.position, `${where}: the name stands under its button`).toBe('static');
  await toggle.click();
  await expect(page.locator('.popover-season')).toBeHidden();
}

/**
 * The card of "this season" by keyboard: Enter on its button puts the focus in the card's first control, Tab walks through every control of the
 * card in order and then goes back to the button, and Escape closes the card and returns the focus to the button.
 */
export async function expectSeasonCardKeyboard(page: Page, where: string): Promise<void> {
  const toggle = page.locator('.hud-season-btn');
  await toggle.focus();
  await page.keyboard.press('Enter');
  const card = page.locator('.popover-season');
  await expect(card).toBeVisible();
  const order = await card.evaluate((node) => [...node.querySelectorAll<HTMLElement>('button, select, a[href], input')].filter((n) => !n.hasAttribute('disabled') && n.getClientRects().length > 0).map((n) => n.dataset['focus'] ?? n.id ?? n.className));
  expect(order.length, `${where}: the card has controls`).toBeGreaterThan(2);
  const focused = (): Promise<string> => page.evaluate(() => { const n = document.activeElement as HTMLElement | null; return n?.closest('.popover-season') ? (n.dataset['focus'] ?? n.id ?? n.className) : n?.dataset['focus'] ?? `outside: ${n?.className}`; });
  expect(await focused(), `${where}: Enter puts the focus on the card's first control`).toBe(order[0]);
  for (let i = 1; i < order.length; i++) {
    await page.keyboard.press('Tab');
    expect(await focused(), `${where}: Tab to control ${i}`).toBe(order[i]);
  }
  await page.keyboard.press('Tab');
  await expect(toggle, `${where}: Tab from the last control goes back to the button`).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.hud-end'), `${where}: the button's next neighbour is the end button`).toBeFocused();
  // Shift+Tab from the first control also goes to the button; Escape closes the card and the focus is on the button.
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(toggle, `${where}: Shift+Tab from the first control goes to the button`).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(toggle, `${where}: Escape returns the focus to the button`).toBeFocused();
}

/** The element at the middle of the map is the map itself: no part of the interface lies there. */
export async function expectMiddleFree(page: Page, where: string): Promise<void> {
  const hit = await page.evaluate(() => {
    const map = document.querySelector('.map-view') as HTMLElement;
    const r = map.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return at === map || (at !== null && map.contains(at)) ? 'map' : `${at?.className ?? 'nothing'}`;
  });
  expect(hit, `${where}: the middle of the map`).toBe('map');
}

/** Scrolls a panel that scrolls inside itself to its end, and says whether it moved. */
export async function scrollToEnd(panel: Locator): Promise<{ scrollable: boolean; atEnd: boolean }> {
  return panel.evaluate((node) => {
    const scrollable = node.scrollHeight > node.clientHeight + 1;
    node.scrollTo({ top: node.scrollHeight });
    return { scrollable, atEnd: node.scrollTop + node.clientHeight >= node.scrollHeight - 1 };
  });
}

/**
 * No word of a short line is broken over two lines, by a hyphen or without one, anywhere under `root`; long reading text (the
 * instruction panels, the notes, the commission, the events) may be. Returns what it found.
 */
export async function brokenWordsUnder(page: Page, root: string, options: { afterHyphen?: boolean } = {}): Promise<string[]> {
  return page.evaluate(([rootSelector, afterHyphen]) => {
    const out: string[] = [];
    const reading = '.text-panel, .aside-failure .aside-panel p, .aside-complete .aside-panel p, .notes-entry p, .commission-body';
    for (const leaf of document.querySelectorAll<HTMLElement>(`${rootSelector} *`)) {
      if (leaf.getBoundingClientRect().width < 6 || leaf.closest(reading) || leaf.closest('.visually-hidden, .sr-only')) continue;
      if (getComputedStyle(leaf).hyphens === 'auto') out.push(`${leaf.className || leaf.tagName} hyphenates by itself`);
      for (const node of leaf.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        const text = node.textContent ?? '';
        if (text.includes('⟦')) continue;
        for (const word of text.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index ?? 0);
          range.setEnd(node, (word.index ?? 0) + word[0].length);
          const lines = (from: number, to: number): number => {
            range.setStart(node, from);
            range.setEnd(node, to);
            return new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 3))).size;
          };
          const start = word.index ?? 0;
          if (lines(start, start + word[0].length) <= 1) continue;
          // A text to read may break after a hyphen it holds itself ("non-commercial"), and nowhere else: each piece up to and
          // including a hyphen stays on one line.
          if (afterHyphen && word[0].includes('-')) {
            let from = start;
            const pieces = word[0].match(/[^-]*-+|[^-]+$/g) ?? [];
            const whole = pieces.every((piece) => {
              const one = lines(from, from + piece.length) <= 1;
              from += piece.length;
              return one;
            });
            if (whole) continue;
          }
          out.push(`the word "${word[0]}" of ${leaf.className || leaf.tagName} is broken over two lines`);
        }
      }
    }
    return out;
  }, [root, options.afterHyphen === true] as const);
}

/**
 * The chin (or the end of the beard) of each portrait, as a fraction of the picture's height, read off the picture by eye, pinned to
 * the picture's checksum: a portrait that is rendered again no longer matches, and the test fails until its chin is measured again.
 */
export const CHIN: Readonly<Record<string, { readonly y: number; readonly sha256: string }>> = {
  noah: { y: 0.74, sha256: '93673bf32f75bf3155c3c1e26133ac927bce5e10ab62e02dfc47867c9ccef796' },
  noah_wife: { y: 0.55, sha256: '321c8946395a9cb310aad423a077cc3123e7964f852f6dab993d9cbbc6cf79a3' },
  shem: { y: 0.74, sha256: '5b6bf32856b9378f068c5d0282002eee823170c72da132ca9e1fc05615698279' },
  shem_wife: { y: 0.56, sha256: '176d6278a53e1fed140433219b89bd8de11c388e8ad78f4358700f968b10feba' },
  ham: { y: 0.67, sha256: '1498f52121e35fcbe1010f97333d13236c3d865ba0a03b5814b973b35398eba7' },
  ham_wife: { y: 0.55, sha256: '1dfe06a9784ffd14666cf9cfe75e6b28fb8fc40c2077c4ed45f75641610d1e45' },
  japheth: { y: 0.74, sha256: 'd40aa030ae1a98e1b1dd6bb95fcab3ddfc9c1962bdcd47f6bcb228a376741ad9' },
  japheth_wife: { y: 0.57, sha256: 'b10f7b46f6d2d70e82ca5b1b2e3287831bd003627050909bc8e742ffa883e88b' },
};
