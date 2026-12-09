import { brokenWordsUnder } from './hud-helpers.ts';
import type { Page } from '@playwright/test';
import { contentItems } from '../../src/content/index.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contentIdShowing, expect, expectOnlyTranslatedText, markCount, noticeKey, openGame, pseudoUrl, test, withWideFont } from './fixtures.ts';
import { openScreen } from './screens-harness.ts';

/**
 * The side screens (title, its credits, menu, notes, skills and the three panels), mounted by `src/ui/preview.ts` from a fixture, at the
 * sizes of the gate, in English and in the pseudo-language. They are opened through the page's `?fixture=&screen=` hook.
 */
const FIXTURES = ['start', 'midgame', 'late', 'complete'] as const;
const SCREENS = ['title', 'credits', 'menu', 'notes', 'skills', 'failure', 'complete', 'restore'] as const;
/** The class of a screen's root: the menu and the credits are the title's (the credits open in its place). */
const rootOf = (screen: (typeof SCREENS)[number]): string => `.aside-${screen === 'menu' || screen === 'credits' ? 'title' : screen}`;

/** The English line of a key: interface lines are in ui.json, the content's in content.json. */
function text(_lang: 'en', key: string): string {
  const file = key.startsWith('ui.') ? 'ui' : 'content';
  const entries = JSON.parse(readFileSync(resolve('src', 'lang', 'en', `${file}.json`), 'utf8')) as Record<string, string>;
  const entry = entries[key];
  if (entry === undefined) throw new Error(`No English text for ${key}`);
  return entry;
}

/** Problems with the box model of what is on the page now. */
async function measureLayout(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push(`page scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`);
    if (root.scrollHeight > root.clientHeight) out.push(`page scrolls: ${root.scrollHeight} > ${root.clientHeight}`);
    for (const node of document.querySelectorAll<HTMLElement>('.aside-screen *')) {
      if (node.closest('svg')) continue;
      if (node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX === 'visible' && node.clientWidth > 0) out.push(`${node.className || node.tagName} is wider than its box: ${node.scrollWidth} > ${node.clientWidth}`);
      const r = node.getBoundingClientRect();
      if (r.width > 0 && (r.right > window.innerWidth + 0.5 || r.left < -0.5)) out.push(`${node.className || node.tagName} is outside the window sideways`);
    }
    for (const node of document.querySelectorAll<HTMLElement>('.aside-screen button, .aside-screen a')) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.width < 44 || r.height < 44) out.push(`${node.className} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
    }
    return out;
  });
}

/** The same with the system's own font and with a wide one (Linux, Android and Windows have wider fonts than a Mac). */
async function layoutProblems(page: Page): Promise<string[]> {
  const narrow = await measureLayout(page);
  const wide = await withWideFont(page, () => measureLayout(page));
  return [...narrow, ...wide.map((problem) => `wide font: ${problem}`)];
}

for (const screen of SCREENS) {
  for (const fixture of FIXTURES) {
    test(`${screen} opens from the ${fixture} fixture, fits, and has big enough targets`, async ({ page }) => {
      await openScreen(page, screen, fixture);
      await expect(page.locator(rootOf(screen))).toBeVisible();
      if (screen === 'credits') await expect(page.locator('.title-credits')).toBeVisible();
      expect(await layoutProblems(page)).toEqual([]);
    });
  }
}

// German is longer: nothing overflows, nothing is cut off, every target is 44 px.
for (const screen of SCREENS) {
  for (const fixture of ['start', 'late']) {
    test(`${screen} fits in German, from the ${fixture} fixture`, async ({ page }) => {
      await openScreen(page, screen, fixture, 'de');
      expect(await layoutProblems(page)).toEqual([]);
    });
  }
}

test('the gaps between the skill cards of different branches never line up, in English and German', async ({ page }) => {
  for (const lang of ['en', 'de']) {
    await openScreen(page, 'skills', 'late', lang);
    const gaps = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.skill-branch')].map((branch) => {
        const cards = [...branch.querySelectorAll<HTMLElement>('.skill-card')].map((card) => card.getBoundingClientRect());
        // The vertical gaps of the row: from the right edge of one card to the left edge of the next.
        return cards.slice(1).map((card, i) => ({ from: (cards[i] as DOMRect).right, to: card.left, top: card.top })).filter((gap) => gap.to > gap.from);
      }),
    );
    expect(gaps.length, `${lang}: the skill view has its branches`).toBeGreaterThan(0);
    // Cards that stand in one column (a narrow window) have no vertical gap between them.
    for (let a = 0; a < gaps.length; a++) {
      for (let b = a + 1; b < gaps.length; b++) {
        for (const ga of gaps[a] ?? []) {
          for (const gb of gaps[b] ?? []) {
            if (Math.abs(ga.top - gb.top) < 2) continue;
            const overlap = Math.min(ga.to, gb.to) - Math.max(ga.from, gb.from);
            expect(overlap, `${lang}: a gap of branch ${a} lies over a gap of branch ${b}`).toBeLessThanOrEqual(0);
          }
        }
      }
    }
  }
});

test.describe('in the pseudo-language', () => {
  test.use({ baseURL: pseudoUrl });
  for (const screen of SCREENS) {
    test(`${screen} shows only translated text`, async ({ page }) => {
      await openScreen(page, screen, 'late', 'xx');
      await expectOnlyTranslatedText(page, screen);
      expect(await layoutProblems(page)).toEqual([]);
    });
  }
});

test('the title shows the prototype notice, the stored game and the links; a new game asks first and then starts', async ({ page }) => {
  await openScreen(page, 'title', 'start');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text('en', 'ui.game_title'));
  await expect(page.locator('.prototype-notice')).toHaveText(text('en', noticeKey()));
  // The fixture's controller holds a game and has written it, so a game is stored; a new game replaces it only after the question.
  await expect(page.locator('.title-stored')).toContainText('year 1');
  await expect(page.locator('[data-role="continue"]')).toHaveCount(0);
  await expect(page.locator('a[href="https://github.com/MarcusCalidus/project-tevah"]')).toHaveAttribute('target', '_blank');
  await page.locator('[data-role="new_game"]').click();
  await expect(page.locator('.aside-skills')).toHaveCount(0);
  await expect(page.locator('#title-ask-heading')).toBeVisible();
  await page.locator('[data-role="confirm_new"]').click();
  await expect(page.locator('.aside-skills')).toBeVisible();
});

test('the menu offers the way back and the return to an earlier year, and asks before a new game replaces this one', async ({ page }) => {
  await openScreen(page, 'menu', 'late');
  await expect(page.locator('[data-role="back"]')).toBeVisible();
  await expect(page.locator('[data-role="restore"]')).toBeVisible();
  await page.locator('[data-role="new_game"]').click();
  await expect(page.locator('#title-ask-heading')).toHaveText(text('en', 'ui.title.ask_heading'));
  await expect(page.locator('[data-role="cancel_new"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#title-ask-heading')).toHaveCount(0);
  await expect(page.locator('[data-role="new_game"]')).toBeFocused();
  await page.locator('[data-role="restore"]').click();
  await expect(page.locator('.aside-restore')).toBeVisible();
});

test('with the content unchecked the title carries the long notice and the notes view marks every entry, as the status asks', async ({ page }) => {
  await openGame(page, 'lang=en&fixture=start&screen=title&content=unchecked');
  await expect(page.locator('.prototype-notice')).toHaveText(text('en', 'ui.prototype_notice'));
  await openGame(page, 'lang=en&fixture=start&screen=notes&content=unchecked');
  const first = contentItems.find((i) => i.kind === 'note');
  expect(first).toBeDefined();
  await page.locator(`.notes-item[data-id="${first?.id}"]`).click();
  await expect(page.locator('.notes-entry .check-mark')).toHaveCount(1);
  await openGame(page, 'lang=en&fixture=start&screen=failure&content=unchecked');
  await expect(page.locator('.aside-failure .check-mark')).toHaveCount(1);
  await openGame(page, 'lang=en&fixture=complete&screen=complete&content=unchecked');
  await page.locator('[data-role="next"]').click();
  await expect(page.locator('.aside-complete .check-mark')).toHaveCount(1);
});

test('the notes view lists every note of the content index, each with its mark when unchecked, and opens links in a new tab', async ({ page }) => {
  await openScreen(page, 'notes', 'start');
  const notes = contentItems.filter((item) => item.kind === 'note');
  expect(notes.length).toBeGreaterThan(30);
  // The instruction panels have a group of their own (all but the one that belongs to the closing only).
  const instructions = contentItems.filter((item) => item.kind === 'instruction' && item.placement !== 'complete');
  expect(instructions.length).toBeGreaterThan(8);
  const entryIds = [...notes.map((n) => n.id), ...instructions.map((i) => i.id), 'term.glossary'];
  await expect(page.locator('.notes-item')).toHaveCount(entryIds.length);
  for (const id of entryIds) {
    await page.locator(`.notes-item[data-id="${id}"]`).click();
    await expect(page.locator('.notes-entry h2')).toBeVisible();
    await expect(page.locator('.notes-entry .check-mark')).toHaveCount(markCount([id]));
    const item = contentItems.find((i) => i.id === id);
    if (item && item.references.length > 0) {
      const links = page.locator('.notes-entry .aside-link');
      expect(await links.count()).toBeGreaterThan(0);
      for (const link of await links.all()) {
        await expect(link).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/\d+\/\d+$/);
        await expect(link).toHaveAttribute('target', '_blank');
      }
    }
  }
  await expect(page.locator('.notes-entry p')).not.toHaveCount(0);
});

test('the skill view shows the ten skills in four branches, and its link lines are slanted and never meet', async ({ page }) => {
  await openScreen(page, 'skills', 'late');
  await expect(page.locator('.skill-card')).toHaveCount(10);
  await expect(page.locator('.skill-branch')).toHaveCount(4);
  const segments = await page.evaluate(() =>
    [...document.querySelectorAll<SVGLineElement>('.skill-link svg line')].map((line) => {
      const box = (line.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
      const at = (name: string) => Number(line.getAttribute(name)) / 100;
      return { x1: box.left + at('x1') * box.width, y1: box.top + at('y1') * box.height, x2: box.left + at('x2') * box.width, y2: box.top + at('y2') * box.height };
    }),
  );
  expect(segments.length).toBe(6);
  const cross = (a: number, b: number, c: number, d: number, e: number, f: number) => (c - a) * (f - b) - (d - b) * (e - a);
  for (const [i, s] of segments.entries()) {
    // Never level or upright, so it never meets a card edge or another line at a right angle.
    expect(Math.abs(s.x2 - s.x1)).toBeGreaterThan(8);
    expect(Math.abs(s.y2 - s.y1)).toBeGreaterThan(8);
    for (const o of segments.slice(i + 1)) {
      const d1 = cross(s.x1, s.y1, s.x2, s.y2, o.x1, o.y1);
      const d2 = cross(s.x1, s.y1, s.x2, s.y2, o.x2, o.y2);
      const d3 = cross(o.x1, o.y1, o.x2, o.y2, s.x1, s.y1);
      const d4 = cross(o.x1, o.y1, o.x2, o.y2, s.x2, s.y2);
      expect(d1 * d2 > 0 || d3 * d4 > 0, 'two lines cross').toBe(true);
      // Where two lines could meet, the angle between them is nowhere near 90 degrees.
      const dot = (s.x2 - s.x1) * (o.x2 - o.x1) + (s.y2 - s.y1) * (o.y2 - o.y1);
      const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
      expect(Math.abs(dot / len)).toBeGreaterThan(0.5);
    }
  }
});

test('the skill view can be used by keyboard: a focus button sets the focus and the card says so', async ({ page }) => {
  await openScreen(page, 'skills', 'start');
  const first = page.locator('.skill-focus').first();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.skill-card.is-focus')).toHaveCount(1);
  await expect(page.locator('.skill-card.is-focus .skill-focus')).toHaveText(text('en', 'ui.skills.unfocus'));
});

test('the failure panel shows the fixed headline, the text with its link and mark, and the ways on', async ({ page }) => {
  await openScreen(page, 'failure', 'start');
  await expect(page.locator('#failure-headline')).toHaveText(text('en', 'failure.headline'));
  await expect(page.locator('.aside-failure .aside-link')).toHaveAttribute('href', /wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/6$/);
  // One mark when the headline or the failure's own text that the panel shows (found by its line) is unchecked.
  const shown = [
    contentIdShowing('en', (await page.locator('#failure-headline').textContent()) ?? '', ['failure']),
    contentIdShowing('en', (await page.locator('.aside-failure .aside-panel > p').first().textContent()) ?? '', ['failure']),
  ];
  await expect(page.locator('.aside-failure .check-mark'), `the mark on the failure panel of ${shown.join(' and ')}`).toHaveCount(markCount(shown));
  await expect(page.locator('.aside-failure :is(button)')).not.toHaveCount(0);
});

test('the completion panels come in order: the event, then Genesis 6:22, then the way back to the title', async ({ page }) => {
  await openScreen(page, 'complete', 'complete');
  await expect(page.locator('#complete-title')).toHaveText(text('en', 'event.complete.title'));
  await page.locator('[data-role="next"]').click();
  await expect(page.locator('#complete-title')).toHaveText(text('en', 'instruction.did_so.title'));
  await expect(page.locator('.aside-complete .aside-link')).toHaveAttribute('href', /wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/6$/);
  await expect(page.locator('.aside-complete .check-mark')).toHaveCount(markCount(['instruction.did_so']));
  await page.locator('[data-role="title"]').click();
  await expect(page.locator('.aside-title')).toBeVisible();
});

test('returning to an earlier year says what is lost and asks once; Escape leaves the question', async ({ page }) => {
  await openScreen(page, 'restore', 'late');
  const years = page.locator('.year-button');
  expect(await years.count()).toBeGreaterThan(0);
  await years.first().click();
  await expect(page.locator('.restore-warning')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.restore-warning')).toHaveCount(0);
  await expect(page.locator('.year-button').first()).toBeFocused();
  await page.locator('.year-button').first().click();
  await page.locator('[data-role="confirm"]').click();
  await expect(page.locator('.aside-skills')).toBeVisible();
});

test('the years to return to lie like bricks: no two buttons overlap, none is under 44 px, no plus-shaped gap where four meet, the dialog holds, with few years and with forty', async ({ page }) => {
  await openScreen(page, 'restore', 'late');
  // The late fixture has some years; the same list is tried with more (a late campaign has forty), and with odd and even counts.
  for (const count of [7, 15, 16, 23, 40]) {
    const found = await page.evaluate((wanted) => {
      const list = document.querySelector<HTMLElement>('.year-list')!;
      const first = list.querySelector<HTMLElement>('.year-button')!;
      while (list.children.length > wanted) list.lastElementChild!.remove();
      while (list.children.length < wanted) list.append(first.cloneNode(true));
      const rects = [...list.querySelectorAll<HTMLElement>('.year-button')].map((n) => n.getBoundingClientRect());
      const which = (x: number, y: number): number => rects.findIndex((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
      const problems: string[] = [];
      rects.forEach((r, i) => {
        // Reading order: no button stands higher than the one before it.
        if (i > 0 && r.top < rects[i - 1]!.top - 1) problems.push(`button ${i} stands higher than button ${i - 1}`);
        if (r.width < 43.5 || r.height < 43.5) problems.push(`button ${i} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
        if (r.right > window.innerWidth + 0.5 || r.left < -0.5) problems.push(`button ${i} is outside the window sideways`);
        for (let j = i + 1; j < rects.length; j++) {
          const o = rects[j]!;
          if (Math.min(r.right, o.right) - Math.max(r.left, o.left) > 0.5 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 0.5) problems.push(`buttons ${i} and ${j} overlap`);
        }
        // At every corner the four points a few pixels round it are probed: four different buttons in the four quarters is a plus.
        for (const [cx, cy] of [[r.right, r.bottom], [r.left, r.bottom], [r.right, r.top], [r.left, r.top]] as const) {
          const d = 9;
          const around = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dy]) => which(cx + dx! * d, cy + dy! * d));
          if (around.every((k) => k >= 0) && new Set(around).size === 4) problems.push(`a plus at ${Math.round(cx)},${Math.round(cy)}`);
        }
      });
      // The dialog stays inside the window and its way back can be reached; the long list scrolls inside it.
      const panel = document.querySelector<HTMLElement>('.aside-panel')!.getBoundingClientRect();
      if (panel.bottom > window.innerHeight + 0.5 || panel.top < -0.5 || panel.right > window.innerWidth + 0.5 || panel.left < -0.5) problems.push('the dialog is not inside the window');
      for (const back of document.querySelectorAll<HTMLElement>('.aside-panel .aside-button')) {
        const q = back.getBoundingClientRect();
        if (q.bottom > window.innerHeight + 0.5 || q.top < -0.5) problems.push('the way back is outside the window');
      }
      if (list.scrollWidth > list.clientWidth + 1) problems.push('the list is wider than its box');
      return { count: rects.length, problems };
    }, count);
    expect(found.count).toBe(count);
    expect(found.problems, `${count} years`).toEqual([]);
  }
});

for (const fixture of ['start', 'late'] as const) {
  test(`the skill view shows each skill's tool and its progress as pebbles, and keeps its links slanted, from the ${fixture} fixture`, async ({ page }) => {
    await openScreen(page, 'skills', fixture);
    const cards = page.locator('.skill-card');
    await expect(cards).toHaveCount(10);
    for (const card of await cards.all()) {
      await expect(card.locator('.skill-head svg.tool-pic')).toHaveCount(1);
      const bar = card.locator('.pebbles');
      await expect(bar).toHaveAttribute('role', 'progressbar');
      const now = Number(await bar.getAttribute('aria-valuenow'));
      expect(now).toBeGreaterThanOrEqual(0);
      expect(now).toBeLessThanOrEqual(100);
      if ((await card.getAttribute('data-state')) === 'learned') expect(now).toBe(100);
      await expect(bar.locator('i')).toHaveCount(5);
    }
    // The links are slanted lines: not level, not upright (so never a right angle, never a cross).
    const links = await page.locator('.skill-link line').all();
    expect(links.length, 'the skill tree has links to check').toBeGreaterThan(0);
    for (const line of links) {
      const [x1, y1, x2, y2] = await Promise.all(['x1', 'y1', 'x2', 'y2'].map(async (a) => Number(await line.getAttribute(a))));
      expect(x1).not.toBe(x2);
      expect(y1).not.toBe(y2);
    }
  });
}

test('the years to return to, with forty: the list opens at its newest year, and the focus ring of the first has room', async ({ page }) => {
  await openScreen(page, 'restore', 'complete');
  const found = await page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('.year-list')!;
    const buttons = [...list.querySelectorAll<HTMLElement>('.year-button')];
    const box = list.getBoundingClientRect();
    const last = buttons[buttons.length - 1]!.getBoundingClientRect();
    const overflows = list.scrollHeight > list.clientHeight + 1;
    const newestInView = last.top >= box.top - 1 && last.bottom <= box.bottom + 1;
    const allInView = buttons.every((n) => { const r = n.getBoundingClientRect(); return r.top >= box.top - 1 && r.bottom <= box.bottom + 1; });
    const focusedYear = (document.activeElement as HTMLElement | null)?.dataset['year'] ?? '';
    // Scrolled to the top, the first button stands clear of the box's edge by more than its ring (3 px and 2 px of offset).
    list.scrollTop = 0;
    const first = buttons[0]!.getBoundingClientRect();
    return { count: buttons.length, overflows, allInView, focusedYear, newestInView, left: first.left - box.left, top: first.top - box.top };
  });
  expect(found.count).toBe(40);
  // Either the list scrolls (and then it stands at its end), or all forty fit in view; on the low phone they cannot all fit.
  expect(found.overflows || found.allInView, 'the list scrolls or shows every year').toBe(true);
  if ((page.viewportSize()?.height ?? 900) <= 500) expect(found.overflows, 'forty years do not fit on a low phone: the list scrolls').toBe(true);
  expect(found.focusedYear, 'the focus is on the newest year').toBe('40');
  expect(found.newestInView, 'the newest year is in view when the dialog opens').toBe(true);
  expect(found.left, 'room for the ring at the left').toBeGreaterThanOrEqual(5);
  expect(found.top, 'room for the ring above').toBeGreaterThanOrEqual(5);
});

for (const lang of ['en', 'de'] as const) {
  for (const screen of ['menu', 'skills', 'notes', 'title'] as const) {
    test(`no word of a short line is broken on the ${screen} screen, with a wide font too, in ${lang}`, async ({ page }) => {
      await openScreen(page, screen, 'late', lang);
      await expect(page.locator('.aside-screen')).toBeVisible();
      expect(await brokenWordsUnder(page, '.aside-screen')).toEqual([]);
      expect(await withWideFont(page, () => brokenWordsUnder(page, '.aside-screen')), 'with a wide font').toEqual([]);
    });
  }
  // The credits: every short line, in the header, the sections and the foot, and the independence notice too. The notice is a
  // paragraph to read (the README's sentence), which may break after a hyphen its text holds ("non-commercial") and nowhere else.
  test(`no word of a short line is broken on the credits screen, with a wide font too, in ${lang}`, async ({ page }) => {
    await openScreen(page, 'credits', 'late', lang);
    await expect(page.locator('.title-credits')).toBeVisible();
    await expect(page.locator('.title-credits .credits-notice p')).toHaveCount(1);
    const broken = async (): Promise<string[]> =>
      (
        await Promise.all([
          ...['.credits-head', '.credits-section', '.credits-foot'].map((root) => brokenWordsUnder(page, `.title-credits ${root}`)),
          brokenWordsUnder(page, '.title-credits .credits-notice', { afterHyphen: true }),
        ])
      ).flat();
    expect(await broken()).toEqual([]);
    expect(await withWideFont(page, broken), 'with a wide font').toEqual([]);
  });
}
