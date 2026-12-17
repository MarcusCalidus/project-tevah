import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contentIdShowing, expect, expectOnlyTranslatedText, markCount, openGame, pseudoUrl, test, withWideFont } from './fixtures.ts';

// The page of the game in real time mounts the 3D map on every visit, and a software renderer paints slowly: the longer limit of the specs
// that open the map (playwright.config.ts). A limit is not a check. On a slow runner of CI a test of 35 to 53 seconds ran past one minute
// (step 32b, CI's third run on pull request 133).
test.describe.configure({ timeout: 120_000 });

/** The English line of a key: interface lines are in ui.json, the commission's in content.json. */
function text(_lang: 'en', key: string): string {
  const file = key.startsWith('ui.') ? 'ui' : 'content';
  const entries = JSON.parse(readFileSync(resolve('src', 'lang', 'en', `${file}.json`), 'utf8')) as Record<string, string>;
  const entry = entries[key];
  if (entry === undefined) throw new Error(`No English text for ${key}`);
  return entry;
}

/**
 * The build-design screen of the game in real time (`?rt=1&fixture=<name>#design`, the same screen the turn page shows with
 * `screen=design`), at every size its twin `design.spec.ts` runs at, in English, German and the pseudo-language. Each test asserts
 * what its twin asserts (step 32b), so that the twin can go with the turn page.
 */
const FIXTURES_SHOWN = ['start', 'design', 'midgame', 'late'] as const;
const SECTIONS = ['hull', 'decks', 'compartments', 'coating', 'window', 'door'] as const;

/** The design is reached by its address, as the strip's button reaches it (`#design`, src/ui/rt/shell-logic.ts). */
const open = async (page: Page, fixture: string, lang = 'en', extra = ''): Promise<void> => {
  await openGame(page, `rt=1&still=1&lang=${lang}&fixture=${fixture}${extra}#design`);
  await expect(page.locator('.design-screen .step').first()).toBeVisible();
};

const step = (page: Page, section: string) => page.locator(`.step[data-section="${section}"]`);
const option = (page: Page, parameter: string, value: string | number) => page.locator(`.option[data-parameter="${parameter}"][data-value="${value}"]`);

test('with the content unchecked the commission of every section carries the mark', async ({ page }) => {
  await open(page, 'design', 'en', '&content=unchecked');
  await expect(page.locator('.commission h2')).toBeVisible();
  await expect(page.locator('.commission .check-mark')).toHaveCount(markCount(undefined, true));
  for (const section of SECTIONS) {
    await step(page, section).click();
    await expect(page.locator('.commission .check-mark')).toHaveCount(1);
  }
});

for (const fixture of FIXTURES_SHOWN) {
  test(`the screen opens from the ${fixture} fixture, with its six parts, the commission and the sketch`, async ({ page }) => {
    await open(page, fixture);
    await expect(page.locator('.step')).toHaveCount(6);
    for (const section of SECTIONS) await expect(step(page, section)).toBeVisible();
    await expect(page.locator('.commission h2')).toBeVisible();
    await expect(page.locator('.commission-link')).toHaveAttribute('href', /^https:\/\/wol\.jw\.org\/en\/wol\/b\/r1\/lp-e\/nwtsty\/1\/6$/);
    // The mark stands exactly when the section's instruction that the panel shows (found by its title) is unchecked.
    const shown = contentIdShowing('en', (await page.locator('.commission h2').textContent()) ?? '', ['instruction']);
    await expect(page.locator('.commission .check-mark'), `the mark on the commission of ${shown}`).toHaveCount(markCount([shown]));
    await expect(page.locator('.plan-art svg')).toBeVisible();
    await expect(page.locator('.step[aria-current="step"]')).toHaveCount(1);
    await expect(page.locator('.option').first()).toBeVisible();
  });
}

test('the parts stand in the design\'s order, and both parts that the frame waits for are marked as needed, and named', async ({ page }) => {
  await open(page, 'start');
  const order = await page.locator('.step').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset['section']));
  expect(order).toEqual(['hull', 'door', 'decks', 'compartments', 'coating', 'window']);
  await expect(step(page, 'hull')).toHaveAttribute('data-state', 'needed');
  await expect(step(page, 'door')).toHaveAttribute('data-state', 'needed');
  await expect(step(page, 'decks')).toHaveAttribute('data-state', 'not_set');
  const hullName = text('en', 'design.section.hull');
  const doorName = text('en', 'design.section.door');
  const note = page.locator('.locked-note');
  await expect(note).toHaveText(text('en', 'ui.design.missing_two').replace('{first}', hullName).replace('{second}', doorName));
  // The hull is set: the entrance alone is still missing.
  await option(page, 'hull_material', 'resinous').click();
  await option(page, 'hull_length', 300).click();
  await option(page, 'hull_width', 50).click();
  await option(page, 'hull_height', 30).click();
  await expect(step(page, 'hull')).not.toHaveAttribute('data-state', 'needed');
  await expect(step(page, 'door')).toHaveAttribute('data-state', 'needed');
  await expect(note).toHaveText(text('en', 'ui.design.missing_one').replace('{part}', doorName));
  // The entrance is set: nothing is missing.
  await step(page, 'door').click();
  await option(page, 'door_position', 'side').click();
  await expect(step(page, 'door')).not.toHaveAttribute('data-state', 'needed');
  await expect(page.locator('.locked-note')).toHaveCount(0);
});

test('the commission text of every part comes from the translation files', async ({ page }) => {
  await open(page, 'start');
  for (const section of SECTIONS) {
    await step(page, section).click();
    await expect(page.locator('.commission h2')).toHaveText(text('en', `instruction.${section}.title`));
    await expect(page.locator('.commission-body')).toHaveText(text('en', `instruction.${section}.body`));
  }
});

test('a choice changes the view, the state of the part, the sketch and the cost', async ({ page }) => {
  await open(page, 'start');
  await expect(page.locator('.option[aria-pressed="true"]')).toHaveCount(0);
  await expect(step(page, 'hull')).toHaveAttribute('data-state', 'needed');
  const sketchBefore = await page.locator('.plan-art').innerHTML();
  await option(page, 'hull_material', 'resinous').click();
  await option(page, 'hull_length', 300).click();
  await option(page, 'hull_width', 50).click();
  await expect(step(page, 'hull')).toHaveAttribute('data-state', 'needed');
  await option(page, 'hull_height', 30).click();
  await expect(step(page, 'hull')).not.toHaveAttribute('data-state', 'needed');
  await expect(step(page, 'hull')).not.toHaveAttribute('data-state', 'not_set');
  await expect(option(page, 'hull_height', 30)).toHaveAttribute('aria-pressed', 'true');
  expect(await page.locator('.plan-art').innerHTML()).not.toBe(sketchBefore);
  const costBefore = await page.locator('.cost-list').innerText();
  expect(costBefore).toMatch(/\d/);
  await option(page, 'hull_material', 'any_wood').click();
  await expect(option(page, 'hull_material', 'any_wood')).toHaveAttribute('aria-pressed', 'true');
  await expect(option(page, 'hull_material', 'resinous')).toHaveAttribute('aria-pressed', 'false');
  expect(await page.locator('.cost-list').innerText()).not.toBe(costBefore);
  // Every option of the open part shows what the part would take with it.
  const options = await page.locator('.option').all();
  expect(options.length, 'the open part has options to check').toBeGreaterThan(0);
  for (const o of options) await expect(o.locator('.option-cost')).toBeVisible();
});

test('a part whose check has passed shows its values and cannot be changed', async ({ page }) => {
  await open(page, 'midgame');
  await expect(step(page, 'hull')).toHaveAttribute('data-state', 'locked');
  await step(page, 'hull').click();
  await expect(page.locator('.locked-note')).toHaveText(text('en', 'ui.refusal.design_section_locked'));
  const chosen = await page.locator('.option[aria-pressed="true"]').evaluateAll((nodes) => nodes.map((n) => `${(n as HTMLElement).dataset['parameter']}=${(n as HTMLElement).dataset['value']}`));
  expect(chosen).toHaveLength(4);
  const other = page.locator('.option[data-parameter="hull_length"][aria-pressed="false"]').first();
  // The button says it is disabled to assistive technology; a person can still press it, and the controller refuses.
  await other.click({ force: true });
  await expect(page.locator('.status')).toHaveText(text('en', 'ui.refusal.design_section_locked'));
  const after = await page.locator('.option[aria-pressed="true"]').evaluateAll((nodes) => nodes.map((n) => `${(n as HTMLElement).dataset['parameter']}=${(n as HTMLElement).dataset['value']}`));
  expect(after).toEqual(chosen);
  // The refusal goes away when another part is opened.
  await step(page, 'decks').click();
  await expect(page.locator('.status')).toBeEmpty();
});

test('the keyboard reaches every control: the arrow keys move within a group and Enter chooses', async ({ page }) => {
  await open(page, 'start');
  const first = option(page, 'hull_length', 200);
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(option(page, 'hull_length', 250)).toBeFocused();
  await page.keyboard.press('End');
  await expect(option(page, 'hull_length', 350)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(option(page, 'hull_length', 350)).toHaveAttribute('aria-pressed', 'true');
  await expect(option(page, 'hull_length', 350)).toBeFocused();
  await step(page, 'decks').focus();
  await page.keyboard.press('ArrowDown');
  await expect(step(page, 'compartments')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(step(page, 'compartments')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator(':focus-visible')).toHaveCount(1);
});

for (const fixture of FIXTURES_SHOWN) for (const lang of ['en', 'de']) {
  test(`nothing overflows and every target is at least 44 px, in every part, from the ${fixture} fixture in ${lang}`, async ({ page }) => {
    await open(page, fixture, lang);
    for (const section of SECTIONS) {
      await step(page, section).click();
      const measure = (): Promise<string[]> => page.evaluate(() => {
        const out: string[] = [];
        const root = document.documentElement;
        // In a narrow window the screen is one column that scrolls inside itself; it is the width that must hold.
        const narrow = window.innerWidth <= 720;
        if (root.scrollWidth > root.clientWidth) out.push(`page scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`);
        if (root.scrollHeight > root.clientHeight) out.push(`page scrolls: ${root.scrollHeight} > ${root.clientHeight}`);
        for (const node of document.querySelectorAll<HTMLElement>('.design-screen, .panel, .step, .option, .stepper, .work, .column, .commission-link')) {
          if (node.scrollWidth > node.clientWidth) out.push(`${node.className} is wider than its box: ${node.scrollWidth} > ${node.clientWidth}`);
          const r = node.getBoundingClientRect();
          if (r.right > window.innerWidth + 0.5 || r.left < -0.5 || (!narrow && (r.bottom > window.innerHeight + 0.5 || r.top < -0.5))) out.push(`${node.className} is outside the window`);
        }
        for (const node of document.querySelectorAll<HTMLElement>('button, a')) {
          // The play screen stays mounted, hidden, under a covering screen (src/ui/rt/shell.ts): a control that is not drawn is no target.
          if (node.getClientRects().length === 0) continue;
          const r = node.getBoundingClientRect();
          if (r.width < 44 || r.height < 44) out.push(`${node.className} is ${Math.round(r.width)} x ${Math.round(r.height)}`);
        }
        // A panel may scroll up and down inside itself, but what it holds must not be cut off sideways, and the options must be seen.
        const parts = document.querySelectorAll<HTMLElement>('.option, .step');
        if (parts.length === 0) out.push('no option or step on the screen to check');
        for (const node of parts) {
          const box = node.getBoundingClientRect();
          for (const parent of ['.params', '.cost', '.commission', '.stepper']) {
            const holder = node.closest<HTMLElement>(parent);
            if (!holder) continue;
            const h = holder.getBoundingClientRect();
            if (!narrow && (box.bottom > h.bottom + 0.5 || box.top < h.top - 0.5)) out.push(`${node.className} is cut off by ${parent} (scroll)`);
          }
        }
        // Short lines (names, options, labels, buttons) never have a word broken, by a hyphen or without one; the commission's text may be.
        for (const leaf of document.querySelectorAll<HTMLElement>('.design-screen *')) {
          if (leaf.getBoundingClientRect().width < 6 || leaf.closest('.commission-body')) continue;
          if (getComputedStyle(leaf).hyphens === 'auto') out.push(`${leaf.className || leaf.tagName} hyphenates by itself`);
          for (const node of leaf.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE) continue;
            for (const word of (node.textContent ?? '').matchAll(/\S+/g)) {
              const range = document.createRange();
              range.setStart(node, word.index ?? 0);
              range.setEnd(node, (word.index ?? 0) + word[0].length);
              if (new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 3))).size > 1) out.push(`the word "${word[0]}" is broken over two lines`);
            }
          }
        }
        return out;
      });
      expect(await measure(), `${fixture} / ${section}`).toEqual([]);
      // The same with a wide font (Linux, Android and Windows have wider ones than a Mac's).
      expect(await withWideFont(page, measure), `${fixture} / ${section}, wide font`).toEqual([]);
    }
  });
}

test('the commanded option cannot be told apart: every option is built alike, in natural order, and none is chosen at the start', async ({ page }) => {
  await open(page, 'start');
  for (const section of SECTIONS) {
    await step(page, section).click();
    const groups = await page.locator('.param').all();
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      const options = await group.locator('.option').evaluateAll((nodes) =>
        nodes.map((n) => {
          const node = n as HTMLElement;
          const clone = node.cloneNode(true) as HTMLElement;
          // What may differ: the value, the words and numbers shown, the player's own choice. Nothing else.
          for (const attr of ['data-value', 'data-focus', 'aria-pressed']) clone.removeAttribute(attr);
          for (const span of clone.querySelectorAll('span')) span.textContent = '';
          // Every computed property of the option and of everything in it, and of their ::before and ::after, except
          // the sizes that follow the words (a longer label is a wider box).
          const geometry = new Set(['width', 'height', 'inline-size', 'block-size', 'perspective-origin', 'transform-origin', 'min-width', 'min-height']);
          const all = (target: Element, pseudo: string | null): string => {
            const style = getComputedStyle(target, pseudo);
            const parts: string[] = [];
            for (let i = 0; i < style.length; i++) {
              const name = style.item(i);
              if (!geometry.has(name)) parts.push(`${name}:${style.getPropertyValue(name)}`);
            }
            return parts.join(';');
          };
          const styles = [node, ...node.querySelectorAll('*')].flatMap((target) => [all(target, null), all(target, '::before'), all(target, '::after')]).join('|');
          return {
            value: node.dataset['value'] ?? '',
            shape: clone.outerHTML,
            pressed: node.getAttribute('aria-pressed'),
            style: styles,
          };
        }),
      );
      // Nothing is chosen at the start, and every option is the same shape and style (tab stops differ only for the first).
      for (const o of options) expect(o.pressed).toBe('false');
      const shapes = new Set(options.map((o) => o.shape.replace(/tabindex="-?\d"/, '')));
      expect(shapes.size, `${section}: options differ in shape`).toBe(1);
      expect(new Set(options.map((o) => o.style)).size, `${section}: options differ in style`).toBe(1);
      // Natural order: numbers ascending.
      const numbers = options.map((o) => Number(o.value));
      if (numbers.every((n) => !Number.isNaN(n))) expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
      // Words: by their id in plain alphabetical order, whichever option the commission names.
      else expect(options.map((o) => o.value)).toEqual(options.map((o) => o.value).sort());
    }
  }
});

test('after a choice, the options that were not chosen are still alike, whichever one was chosen', async ({ page }) => {
  await open(page, 'start');
  for (const value of [200, 250, 300, 350]) {
    await option(page, 'hull_length', value).click();
    const rest = await page.locator('.option[data-parameter="hull_length"][aria-pressed="false"]').evaluateAll((nodes) =>
      nodes.map((n) => {
        const style = getComputedStyle(n);
        return ['color', 'backgroundColor', 'borderTopColor', 'borderTopWidth', 'fontWeight', 'opacity', 'height'].map((p) => `${p}:${(style as unknown as Record<string, string>)[p]}`).join(';');
      }),
    );
    expect(rest).toHaveLength(3);
    expect(new Set(rest).size).toBe(1);
    const chosen = await page.locator('.option[data-parameter="hull_length"][aria-pressed="true"]').evaluateAll((nodes) => nodes.map((n) => (n as HTMLElement).dataset['value']));
    expect(chosen).toEqual([String(value)]);
  }
});

test.describe('in the pseudo-language', () => {
  test.use({ baseURL: pseudoUrl });
  for (const fixture of FIXTURES_SHOWN) {
    test(`every visible text on the screen is a translated string, from the ${fixture} fixture`, async ({ page }) => {
      await open(page, fixture, 'xx');
      for (const section of SECTIONS) {
        await step(page, section).click();
        await expectOnlyTranslatedText(page, `design screen, ${fixture}, ${section}`);
      }
    });
  }

  test('a choice and a refusal show only translated text, and nothing overflows', async ({ page }) => {
    await open(page, 'midgame', 'xx');
    await step(page, 'hull').click();
    await page.locator('.option[data-parameter="hull_length"][aria-pressed="false"]').first().click({ force: true });
    await expect(page.locator('.status.is-refusal')).toBeVisible();
    await expectOnlyTranslatedText(page, 'design screen, a refusal');
    await step(page, 'coating').click();
    await option(page, 'coating_sides', 'inside').click();
    await expectOnlyTranslatedText(page, 'design screen, after a choice');
    const wide = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.panel, .step, .option')].filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.className));
    expect(wide).toEqual([]);
  });
});

for (const fixture of FIXTURES_SHOWN) {
  test(`every option of a choice has the same picture, a part's mark is its state, and nothing marks the commissioned option, from the ${fixture} fixture`, async ({ page }) => {
    await open(page, fixture);
    for (const section of SECTIONS) {
      await step(page, section).click();
      const groups = await page.locator('.param').all();
      expect(groups.length, `${section} has choices to check`).toBeGreaterThan(0);
      for (const group of groups) {
        const pictures = await group.locator('.option .option-icon').evaluateAll((nodes) => nodes.map((n) => n.innerHTML));
        const options = await group.locator('.option').count();
        // A picture on a phone is folded away (it is not displayed there), but it is in every option or in none.
        expect([0, options]).toContain(pictures.length);
        expect(new Set(pictures).size, `${section}: the options of one choice share one picture`).toBeLessThanOrEqual(1);
      }
      // What differs between two options is the player's own choice: the pressed state and the colours that follow from it.
      const marked = await page.locator('.option').evaluateAll((nodes) => nodes.filter((n) => n.getAttribute('aria-pressed') !== 'true').map((n) => `${n.className}|${n.getAttribute('aria-pressed')}`));
      for (const entry of marked) expect(entry.split('|')[0]).not.toMatch(/chosen|commanded|suggested|recommended/);
    }
    // Each part has a state in words, and its mark agrees: a tick for a checked part, a dashed mark for the part that is needed now.
    for (const section of SECTIONS) {
      const state = await step(page, section).getAttribute('data-state');
      const mark = step(page, section).locator('.step-mark');
      if (state === 'locked') await expect(mark.locator('svg')).toHaveCount(1);
      else if (state === 'needed') await expect(mark).toHaveClass(/is-needed/);
      else await expect(mark).toBeHidden();
      await expect(step(page, section).locator('.step-state')).not.toHaveText('');
    }
  });
}

for (const lang of ['en', 'de'] as const) {
  test(`a scripture reference in the commission is never split over two lines, with a wide font too, in ${lang}`, async ({ page }) => {
    await open(page, 'late', lang);
    let seen = 0;
    const lines = (): Promise<{ refs: number; split: string[] }> =>
      page.evaluate(() => {
        const split: string[] = [];
        const refs = [...document.querySelectorAll<HTMLElement>('.commission .ref')];
        for (const ref of refs) {
          const tops = new Set([...ref.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top / 3)));
          if (tops.size > 1) split.push(ref.textContent ?? '');
        }
        return { refs: refs.length, split };
      });
    for (const section of SECTIONS) {
      await step(page, section).click();
      for (const run of [lines, () => withWideFont(page, lines)]) {
        const found = await run();
        seen += found.refs;
        expect(found.split, `${section}: references split over two lines`).toEqual([]);
      }
    }
    expect(seen, 'the commission shows references').toBeGreaterThan(0);
  });
}
