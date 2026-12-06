import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import vacuousTests from '../../tools/eslint-rules/vacuous-tests.ts';

const lint = (code: string, filename = 'tests/e2e/probe.spec.ts'): string[] => {
  const linter = new Linter({ configType: 'flat' });
  const messages = linter.verify(
    code,
    [{ files: ['**/*.ts', '**/*.js'], plugins: { tevah: { rules: { 'no-vacuous-tests': vacuousTests as never } } }, rules: { 'tevah/no-vacuous-tests': 'error' }, languageOptions: { ecmaVersion: 2023, sourceType: 'module', parser: undefined } }],
    { filename: filename.replace(/\.ts$/, '.js') },
  );
  return messages.map((m) => m.message);
};

describe('a browser test that can end before its first expect fails lint', () => {
  it.each([
    "test('a', async ({ page }) => { if (!(await open(page))) return; await expect(page).toBeVisible(); });",
    "test('a', async ({ page }) => { if (await turnedAway(page)) return; await expect(page).toBeVisible(); });",
    "test('a', async ({ page }, info) => { if (!info.project.use.hasTouch) return; await expect(page).toBeVisible(); });",
    "test('a', async ({ page }) => { for (const x of xs) { if (x) return; } await expect(page).toBeVisible(); });",
    "test('a', async ({ page }) => { if (c) { await expect(page).toBeVisible(); } else { return; } });",
    "test('a', async ({ page }) => { try { return; } finally { await expect(page).toBeVisible(); } });",
    "test('a', async ({ page }) => { switch (k) { case 1: return; } await expect(page).toBeVisible(); });",
    "it('a', async () => { return; });",
  ])('refuses a return before the first expect: %s', (code) => {
    expect(lint(code)).toHaveLength(1);
  });

  it.each([
    // the reviewer's probes
    "test('a', async ({ page }) => { if (await open(page)) { await expect(page).toBeVisible(); } });",
    "test('a', async ({ page }) => { const shown = await open(page); if (shown) { await expect(page).toBeVisible(); } });",
    "test('a', async ({ page }) => { const c = await open(page); c && expect(page).toBeTruthy(); });",
    "test('a', async ({ page }) => { const c = await open(page); c ? expect(page).toBeTruthy() : undefined; });",
    "test('a', async ({ page }) => { const c = await open(page); return c ? expect(page).toBeTruthy() : undefined; });",
    "const t = test; t('a', async ({ page }) => { if (!(await open(page))) return; await expect(page).toBeVisible(); });",
    "import { test as it } from './fixtures.ts'; it('a', async ({ page }) => { if (!(await open(page))) return; await expect(page).toBeVisible(); });",
    "import { test as base } from '@playwright/test'; const t = base.extend({}); t('a', async ({ page }) => { if (c) return; await expect(page).toBeVisible(); });",
    "test('a', async ({ page }) => { await test.step('s', async () => { if (c) return; await expect(page).toBeVisible(); }); await expect(page).toBeVisible(); });",
    // ends without an expect on some path
    "test('a', async ({ page }) => { for (const x of computed) { await expect(x).toBeVisible(); } });",
    "test('a', async ({ page }) => { if (c) { await expect(page).toBeVisible(); } else { await go(page); } });",
    "test('a', async ({ page }) => { await go(page); });",
    "test('a', async ({ page }) => await go(page));",
    "test('a', async ({ page }) => { switch (k) { case 1: await expect(page).toBeVisible(); break; } });",
  ])('refuses a test that can end without an expect: %s', (code) => {
    expect(lint(code).length).toBeGreaterThan(0);
  });

  it.each([
    "test('a', async ({ page }) => { await expect(page).toBeVisible(); if (c) return; await expect(page).toBeHidden(); });",
    "test('a', async ({ page }) => { await expect.poll(() => 1).toBe(1); if (c) return; });",
    "test('a', async ({ page }) => { await expectOnlyTranslatedText(page, 'x'); if (c) return; });",
    "test('a', async ({ page }) => { if (expect(1).toBe(1), c) return; });",
    "test('a', async ({ page }) => { for (const x of ['a']) { await expect(x).toBeVisible(); if (c) return; } });",
    "test('a', async ({ page }) => { await go(page); await expect(page).toBeVisible(); });",
    // a return inside a nested function is not the test's own
    "test('a', async ({ page }) => { await page.evaluate(() => { if (c) return 1; return 2; }); await expect(page).toBeVisible(); });",
    "test('a', async ({ page }) => { if (c) { await expect(page).toBeVisible(); } else { await expect(page).toBeHidden(); } });",
    "test('a', async ({ page }) => { if (c) { await expect(page).toBeVisible(); } else { throw new Error('no'); } });",
    "test('a', async ({ page }) => { await go(page); if (c) { await expect(page).toBeVisible(); } await expect(page).toBeHidden(); });",
    "test('a', async ({ page }) => { for (const lang of languages) { await expect(lang).toBe(lang); } });",
    "test('a', async ({ page }) => { for (const lang of ['en', 'de']) { await expect(lang).toBe(lang); } });",
    "const SECTIONS = ['a', 'b']; test('a', async ({ page }) => { for (const s of SECTIONS) { await expect(s).toBe(s); } });",
    "test('a', async ({ page }) => { await test.step('s', async () => { await expect(page).toBeVisible(); }); });",
    "test('a', async ({ page }) => expect(page).toBeVisible());",
    "test('a', async ({ page }) => { switch (k) { case 1: await expect(page).toBeVisible(); break; default: await expect(page).toBeHidden(); } });",
    "test.describe('g', () => { test('a', async ({ page }) => { await expect(page).toBeVisible(); }); });",
    // helpers that are not tests may return early
    'export async function open(page) { if (await page.x()) return false; return true; }',
  ])('accepts %s', (code) => {
    expect(lint(code)).toEqual([]);
  });

  it('only looks at tests/e2e', () => {
    expect(lint("test('a', async () => { return; });", 'tests/unit/probe.test.ts')).toEqual([]);
    expect(lint("test('a', async () => { return; });", 'tests/e2e/probe.spec.ts')).toHaveLength(1);
  });
});
