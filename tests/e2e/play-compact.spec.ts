import type { Page } from '@playwright/test';
import { expect, test, withWideFont } from './fixtures.ts';
import type { Lang } from './fixtures.ts';
import { expectLayout, expectMiddleFree, expectStockNames } from './hud-helpers.ts';
import { compassClashesEverywhere } from './compass-helpers.ts';
import { checkOutlookLines, checkBothStayLines, checkFieldsOutOfReach, checkRestLine, checkStayComfort, checkStayEvening, checkTightLines, closeEvents, expectMoreFollowsScrolling, expectScreenFits, expectTargets, openFromStrip, openRt, play, readCommission, side, stepUntil, text, tile } from './rt-helpers.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/**
 * The play screen of the game in real time (step 29a), and its other screens (step 29c), in the compact wide layout: a window 1100 px wide or more and 600 to 739 px high, as
 * a laptop's browser leaves it. The family's column, a member's panel, the notices and the time bar fit, in English and German. The spec
 * sets the window's size itself, so one project (`desktop`) runs it (playwright.config.ts).
 */
const SIZES = [
  { width: 1366, height: 650 },
  { width: 1100, height: 600 },
] as const;
const LANGS: readonly Lang[] = ['en', 'de'];

// Step 32b: the turn page measured 1280 x 620 too (play-compact.spec.ts); the first test runs there as well.
for (const size of [...SIZES, { width: 1280, height: 620 }] as const) {
  for (const lang of LANGS) {
    const where = `${size.width} x ${size.height}, ${lang}`;
    test(`the strip, the family, a member's panel, the notices and the time bar fit at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openRt(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
      await expectLayout(page, `compact, the commission, ${where}`);
      await readCommission(page, lang);
      await stepUntil(page, 1, 1);
      await closeEvents(page);
      await expectStockNames(page, lang);
      // The twin's three readings (play-compact.spec.ts): the middle of the map is free, every round button carries its name, and the
      // eight portraits show theirs.
      await expectMiddleFree(page, `compact, ${where}`);
      const labels = await page.locator('.hud-buttons .hud-btn .btn-name').all();
      expect(labels.length, `the round buttons' names, ${where}`).toBeGreaterThan(0);
      for (const label of labels) await expect(label).toBeVisible();
      const names = page.locator('.rt-member .rt-name');
      await expect(names).toHaveCount(8);
      for (const name of await names.all()) await expect(name).toBeVisible();
      await tile(page, 'ham_wife').click();
      await expect(side(page)).toBeVisible();
      await expectLayout(page, `compact, a member's panel, ${where}`);
      await expectTargets(page, `compact, a member's panel, ${where}`);
      // The panel lies inside the window and, where its content is taller than it, scrolls inside itself (overflow auto, nothing cut), with the
      // system's font and with a wide one (the twin's reading: scrollIntoViewIfNeeded below also scrolls a box whose overflow is hidden).
      const panelProblems = (): Promise<string[]> =>
        page.evaluate(() => {
          const out: string[] = [];
          const panel = document.querySelector('.rt-side');
          const r = panel?.getBoundingClientRect();
          if (!r) return ['the member\'s panel: missing'];
          if (r.bottom > window.innerHeight + 0.5 || r.top < -0.5 || r.right > window.innerWidth + 0.5) out.push(`the member's panel is outside the window: ${JSON.stringify(r)}`);
          const body = document.querySelector<HTMLElement>('.rt-side-body');
          if (body && body.scrollHeight > body.clientHeight + 1 && getComputedStyle(body).overflowY !== 'auto') out.push('the panel is cut and does not scroll');
          return out;
        });
      expect(await panelProblems(), where).toEqual([]);
      expect(await withWideFont(page, panelProblems), `${where}, wide font`).toEqual([]);
      // The panel scrolls inside itself down to the errands.
      await side(page).locator('[data-focus="order:visit_smith"]').scrollIntoViewIfNeeded();
      await expect(side(page).locator('[data-focus="order:visit_smith"]')).toBeInViewport();
    });
  }
}

for (const size of SIZES) {
  for (const lang of LANGS) {
    const where = `${size.width} x ${size.height}, ${lang}`;
    test(`the tight lines fit at ${where}: tiles on an errand and waiting, the longest reasons, the longest name and its call home`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkTightLines(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    test(`the longest reason fits where the game shows it at ${where}: a farmer waiting while field work is out of reach (decision 235)`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkFieldsOutOfReach(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });
  }
}

for (const size of SIZES) {
  for (const lang of LANGS) {
    const where = `${size.width} x ${size.height}, ${lang}`;
    test(`the food forecast and what a season of a role brings fit at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkOutlookLines(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    // Decision 204's four places are two tests (step 22l), as in rt-play.spec.ts: each opens its own game, and the two together ran to 22 s here.
    test(`what a stay at home would keep the family from fits at ${where}, in the first place, the evening's switches (decision 204)`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkStayEvening(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    test(`what a stay at home would keep the family from fits at ${where}, in the other three places, comfort (decision 204)`, async ({ page }) => {
      await page.setViewportSize(size);
      await checkStayComfort(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    test(`what switching the rest days on would keep the family from fits above the switch at ${where} (decision 234)`, async ({ page }) => {
      // Fails on 3276759a: no line stands above the rest switch.
      await page.setViewportSize(size);
      await checkRestLine(page, lang);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });

    test(`both lines of decision 204 at once fit in the overview at ${where} (decision 234)`, async ({ page }) => {
      await page.setViewportSize(size);
      const lines = await checkBothStayLines(page, lang);
      test.info().annotations.push({ type: 'lines', description: JSON.stringify(lines) });
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    });
  }
}

// The other screens of the game in real time (step 29c) in the compact wide window: the menu, the options, the design, the skills and the
// earlier years fit, nothing is cut and every control is 44 px, in English and German.
for (const size of SIZES) {
  for (const lang of LANGS) {
    const where = `${size.width} x ${size.height}, ${lang}`;
    test(`the menu, the options, the design, the skills and the earlier years fit at ${where}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openRt(page, lang);
      await readCommission(page, lang);
      await stepUntil(page, 1, 1);
      await closeEvents(page);
      await expect(play(page)).toHaveAttribute('data-layout', 'compact');
      const screens: readonly [Parameters<typeof openFromStrip>[1], string][] = [['menu', '.aside-title'], ['design', '.design-screen'], ['skills', '.aside-skills'], ['years', '.aside-restore']];
      for (const [name, selector] of screens) {
        await openFromStrip(page, name);
        await expect(page.locator(selector)).toBeVisible();
        await expectScreenFits(page, `compact, ${name}, ${where}`);
        if (name === 'menu') {
          await page.locator('.aside-title [data-role="options"]').click();
          await expect(page.locator('.aside-options')).toBeVisible();
          await expectScreenFits(page, `compact, the options, ${where}`);
          await page.keyboard.press('Escape');
          await expect(page.locator('.aside-title')).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await expect(play(page)).toBeVisible();
      }
    });
  }
}

// ---- Step 32b: the rest of what the turn page's play-compact.spec.ts asked of the compact layout and still means in real time.

/** Opens a fixture on the page of the game in real time, paused as it comes. */
async function openRtFixture(page: Page, fixture: string, lang: Lang): Promise<void> {
  await page.goto(`/?still=1&quality=low&nosave=1&lang=${lang}&fixture=${fixture}`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(page.locator('.rt-screen')).toHaveAttribute('data-rt-ready', '1');
  await expect(play(page)).toHaveAttribute('data-ready', '1');
}

test("the window sizes at the edges of the compact layout: 740 px high is the full layout, 599 px high the phone's", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 739 });
  await openRtFixture(page, 'midgame', 'en');
  await expect(play(page)).toHaveAttribute('data-layout', 'compact');
  await page.setViewportSize({ width: 1280, height: 740 });
  await expect(play(page)).toHaveAttribute('data-layout', 'full');
  await page.setViewportSize({ width: 1280, height: 599 });
  await expect(play(page)).toHaveAttribute('data-layout', 'phone');
  await page.setViewportSize({ width: 1280, height: 600 });
  await expect(play(page)).toHaveAttribute('data-layout', 'compact');
});

for (const lang of LANGS) {
  test(`the wide layout at 1100 x 760 (full) with a member chosen: nothing reaches the last portrait's name, in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await openRtFixture(page, 'midgame', lang);
    await expect(play(page)).toHaveAttribute('data-layout', 'full');
    await tile(page, 'noah').click();
    await expect(side(page)).toBeVisible();
    await expectLayout(page, `full 1100 x 760, member chosen, ${lang}`);
    await expectTargets(page, `full 1100 x 760, member chosen, ${lang}`);
    const gap = await page.evaluate(() => {
      const names = [...document.querySelectorAll('.rt-member .rt-name')].map((n) => n.getBoundingClientRect()).filter((r) => r.width > 0);
      const last = Math.max(...names.map((r) => r.right));
      return { names: names.length, last, panel: document.querySelector('.rt-side')?.getBoundingClientRect().left ?? Infinity };
    });
    expect(gap.names).toBe(8);
    expect(gap.last, "the last portrait's name is clear of the member's panel").toBeLessThanOrEqual(gap.panel + 0.5);
  });
}

test.describe('with a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 735 } });

  test('an iPad held sideways in Safari (1180 x 735) has the compact layout: a tap on a stock shows its card, a finger resting on a round button keeps its name', async ({ page }) => {
    await openRtFixture(page, 'midgame', 'en');
    await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    await expectLayout(page, 'compact with touch');
    // A tap on a stock shows its card, with its name.
    await page.locator('.hud-top .hud-stock[data-stock="logs"]').tap();
    await expect(page.locator('.popover-stock')).toContainText(text('en', 'resource.logs'));
    await page.keyboard.press('Escape');
    // A finger that rests on a round button shows its name and does not open what the button opens.
    const round = page.locator('.hud-buttons .hud-round[data-k="design"]');
    const at = await round.boundingBox();
    expect(at).not.toBeNull();
    const point = { x: (at?.x ?? 0) + (at?.width ?? 0) / 2, y: (at?.y ?? 0) + (at?.height ?? 0) / 2 };
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 0 }] });
    const box = page.locator('.hud-btn[data-k="design"]');
    // The finger has rested long enough to name the button (half a second, src/ui/play/parts.ts `labelled`).
    await expect(box).toHaveClass(/is-named/);
    // (The strip's names stand under their buttons on the compact layout, on the strip's own plaster: the turn page's tag with a background of
    // its own belonged to the season button over the map, which real time does not have.)
    await expect(box.locator('.btn-name')).toBeVisible();
    await expect(box.locator('.btn-name')).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(300);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();
    await expect(page.locator('.design-screen')).toBeHidden();
    // A tap on a portrait opens the member's panel, and the names stand under the portraits.
    await tile(page, 'noah').tap();
    await expect(side(page)).toBeVisible();
    await expect(page.locator('.rt-member .rt-name')).toHaveCount(8);
    await expect(page.locator('.rt-member .rt-name').first()).toBeVisible();
    await expectLayout(page, 'compact with touch, a member chosen');
  });
});

for (const lang of LANGS) {
  test(`the compass covers nothing and nothing covers it at 1280 x 650, with each card and the drawer open in turn, a member's panel and a list, in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 650 });
    await openRt(page, lang);
    await expect(page.locator('.rt-play .rt-stage .map-view')).toHaveAttribute('data-map-ready', '1', { timeout: 60_000 });
    await readCommission(page, lang);
    await stepUntil(page, 1, 1);
    await closeEvents(page);
    await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    expect(await compassClashesEverywhere(page, 'rt')).toEqual([]);
  });
}

// Step 32b, phase 6: the twin's reading that `data-more` follows the scrolling (play-compact.spec.ts, the card at 1100 x 600): true at the top,
// false at the end, true again, with the content and the fade agreeing each time. At 1100 x 600 the family's column does overflow.
for (const lang of LANGS) {
  test(`the family's column scrolls inside itself with a fade while there is more below, and the sign follows the scrolling, at 1100 x 600, ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 600 });
    await openRt(page, lang);
    await readCommission(page, lang);
    await stepUntil(page, 1, 1);
    await closeEvents(page);
    await expect(play(page)).toHaveAttribute('data-layout', 'compact');
    expect(await expectMoreFollowsScrolling(page, '.rt-roster-list', `${lang}: 1100 x 600`), 'the family\'s column overflows at this size').toBe(true);
  });
}
