import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

/**
 * The compass over the map (decision 162, on every play screen since step 26k): whether it fits the layout without covering or being
 * covered. Read from the page's own boxes and hit tests, never from pixels.
 *
 * - Covered (checked unless `opened`): at a grid of points over the compass's box, the element the browser hits is the compass or a part
 *   of it. While something has been opened over the map (a card, the drawer, a panel) it may lie over the compass for that time.
 * - Covering (always): the compass is never drawn over a visible piece of the interface that carries something to read or press (a button,
 *   a link, a field, a picture, or an element with text of its own): where such a piece overlaps the compass's box, the browser hits the
 *   piece there, not the compass.
 *
 * Returns what is wrong, as short lines; an empty list when the compass is clear. `root` is the play screen (`.play-screen` or `.rt-play`).
 */
export async function compassClash(page: Page, root: string, opened = false): Promise<string[]> {
  return page.evaluate(({ rootSelector, opened }) => {
    const out: string[] = [];
    const screen = document.querySelector<HTMLElement>(rootSelector);
    if (!screen) return [`no ${rootSelector}`];
    const compass = screen.querySelector<HTMLElement>('.hud-compass');
    if (!compass) return ['no compass'];
    const c = compass.getBoundingClientRect();
    if (c.width === 0 || c.height === 0) return ['the compass is not shown'];
    const name = (node: Element): string => `${node.tagName.toLowerCase()}.${[...node.classList].join('.')}`;
    // Covered: the compass is what a tap hits all over its box (the rounded corners left out).
    for (const fx of opened ? [] : [0.25, 0.5, 0.75]) {
      for (const fy of [0.25, 0.5, 0.75]) {
        const x = c.left + c.width * fx;
        const y = c.top + c.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (!hit || !compass.contains(hit)) out.push(`covered at (${Math.round(x)}, ${Math.round(y)}) by ${hit ? name(hit) : 'nothing'}`);
      }
    }
    // Covering: anything to read or press under the compass's box.
    const shown = (node: HTMLElement): boolean => {
      const style = getComputedStyle(node);
      return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0 && node.getClientRects().length > 0;
    };
    const ownText = (node: Element): boolean => [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '');
    for (const node of screen.querySelectorAll<HTMLElement>('*')) {
      if (node === compass || compass.contains(node) || node.contains(compass)) continue;
      if (node.closest('.map-view, [hidden], .visually-hidden')) continue;
      const meaningful = node.matches('button, a, input, select, textarea, img, svg, [role="button"], [role="switch"]') || ownText(node);
      if (!meaningful || !shown(node)) continue;
      // The piece as far as it can be seen: a part scrolled out of a list (clipped by a box that scrolls or hides its overflow) is not there.
      const b = node.getBoundingClientRect();
      const r = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      for (let up = node.parentElement; up && up !== screen; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const box = up.getBoundingClientRect();
        r.left = Math.max(r.left, box.left);
        r.top = Math.max(r.top, box.top);
        r.right = Math.min(r.right, box.right);
        r.bottom = Math.min(r.bottom, box.bottom);
      }
      const left = Math.max(c.left, r.left);
      const top = Math.max(c.top, r.top);
      const x = Math.min(c.right, r.right) - left;
      const y = Math.min(c.bottom, r.bottom) - top;
      if (x <= 1 || y <= 1) continue;
      // Where the two overlap, the piece is on top: the compass hides none of it.
      let under = 0;
      for (const fx of [0.15, 0.5, 0.85]) {
        for (const fy of [0.15, 0.5, 0.85]) {
          const hit = document.elementFromPoint(left + x * fx, top + y * fy);
          if (hit && compass.contains(hit)) under++;
        }
      }
      if (under > 0) out.push(`${name(node)} lies under the compass (${Math.round(x)} x ${Math.round(y)} px)`);
    }
    // Inside the window, at least 44 CSS pixels.
    if (c.left < 0 || c.top < 0 || c.right > window.innerWidth || c.bottom > window.innerHeight) out.push('the compass is not wholly in the window');
    if (c.width < 44 || c.height < 44) out.push(`the compass is ${Math.round(c.width)} x ${Math.round(c.height)} px`);
    return out;
  }, { rootSelector: root, opened });
}

/** While a panel is over the game: the compass is under the panel's layer all over (the panel's text is never under the compass). */
export async function compassUnderPanel(page: Page, root: string): Promise<string[]> {
  return page.evaluate((rootSelector) => {
    const screen = document.querySelector<HTMLElement>(rootSelector);
    const compass = screen?.querySelector<HTMLElement>('.hud-compass');
    const overlay = screen?.querySelector<HTMLElement>('.overlay:not([hidden])');
    if (!screen || !compass || !overlay) return [`no ${!compass ? 'compass' : 'panel'}`];
    const c = compass.getBoundingClientRect();
    if (c.width === 0) return [];
    const out: string[] = [];
    for (const fx of [0.1, 0.5, 0.9]) {
      for (const fy of [0.1, 0.5, 0.9]) {
        const hit = document.elementFromPoint(c.left + c.width * fx, c.top + c.height * fy);
        if (!hit || !overlay.contains(hit)) out.push(`at (${Math.round(c.left + c.width * fx)}, ${Math.round(c.top + c.height * fy)}) ${hit ? hit.className : 'nothing'} is hit, not the panel's layer`);
      }
    }
    return out;
  }, root);
}

/**
 * The visible buttons of the screen that open and close something (`aria-expanded`: the strip's cards, the folded buttons, the family's
 * drawer), outside the map and any panel, by their `data-focus` name: what a test opens in turn. A toggle without a name is listed as
 * `unnamed:<class>`, so that a test sees it and fails rather than skip it.
 */
export async function toggles(page: Page, root: string): Promise<string[]> {
  return page.evaluate((rootSelector) => {
    const screen = document.querySelector<HTMLElement>(rootSelector);
    if (!screen) return [];
    const out: string[] = [];
    for (const node of screen.querySelectorAll<HTMLElement>('button[aria-expanded]')) {
      if (node.closest('.overlay, .hud-compass, [hidden]') || node.getClientRects().length === 0) continue;
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      out.push(node.dataset['focus'] ?? `unnamed:${node.className}`);
    }
    return [...new Set(out)];
  }, root);
}

/**
 * The compass is clear in every state the play screen can be in over a free map: as it opens, with each card and folded button of the
 * strip open in turn (and the family's drawer on the real-time screen), with a place's panel, and with a member's panel (and on the
 * real-time screen that member's list of places to explore). `kind` says which screen: `turn` (`.play-screen`) or `rt` (`.rt-play`).
 * Returns every clash found, each with the state it was found in.
 */
export async function compassClashesEverywhere(page: Page, kind: 'turn' | 'rt'): Promise<string[]> {
  const root = kind === 'turn' ? '.play-screen' : '.rt-play';
  const out: string[] = [];
  const check = async (state: string, opened = true): Promise<void> => {
    // Two frames, so that what opened has been laid out (a card that hangs from the strip measures itself after it is drawn).
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    for (const line of await compassClash(page, root, opened)) out.push(`${state}: ${line}`);
  };
  await check('as it opens', false);
  for (const name of await toggles(page, root)) {
    if (name.startsWith('unnamed:')) {
      out.push(`a toggle without a name: ${name}`);
      continue;
    }
    const toggle = page.locator(`${root} button[aria-expanded][data-focus="${name}"]`).first();
    if (!(await toggle.isVisible())) continue;
    await toggle.click();
    await check(`with ${name} open`);
    // Closed again by its own button when it is still there and open; Escape otherwise.
    if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
    else await page.keyboard.press('Escape');
  }
  const touch = test.info().project.use.hasTouch === true;
  if (kind === 'turn') {
    // A place's panel: a tap on the map where nothing of the interface is.
    const box = await page.locator('.map-view').boundingBox();
    if (box) {
      const x = box.x + box.width / 2;
      const y = box.y + box.height * 0.6;
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await expect(page.locator('.hud-select')).toBeVisible();
      await check("with a place's panel");
      await page.keyboard.press('Escape');
      await expect(page.locator('.hud-select')).toBeHidden();
    }
    await page.locator('.hud-family .tile[data-member="noah"]').click();
    await expect(page.locator('.hud-select')).toBeVisible();
    await check("with a member's panel");
    await page.keyboard.press('Escape');
  } else {
    await page.locator('.rt-member[data-member="shem"]').click();
    await expect(page.locator('.rt-side')).toBeVisible();
    await check("with a member's panel");
    const explore = page.locator('.rt-side [data-focus="order:explore"]');
    if (await explore.isVisible()) {
      await explore.click();
      await check("with a member's list of places");
    }
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
  return out;
}
