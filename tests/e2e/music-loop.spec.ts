import type { Page } from '@playwright/test';
import type { RtSoundHooks } from '../../src/app/rt/page.ts';
import { REST } from '../../src/audio/engine/tape.ts';
import { expect, reportMemory, test } from './fixtures.ts';
import { MUSIC_INDEX, TITLE, installStarts, segmentLengths, starts } from './music-helpers.ts';
import { SEED, screen } from './rt-helpers.ts';

/**
 * The title's theme goes round on its recording (step 34): its second round begins `REST` seconds after the last bar of the first
 * (src/audio/engine/tape.ts: no loop cut, a breath while the tail still rings; the maintainer kept it so on 2026-12-19). The page offers
 * no honest way to begin a recording near its end, so this test listens to one whole round: about 165 seconds of the real audio
 * clock. It runs in one project only, `map-heavy`, the project of the long observations (playwright.config.ts).
 */
test.use({ music: 'recordings' });

type SoundWindow = { __tevahSound?: RtSoundHooks };
const music = (page: Page): Promise<readonly string[]> => page.evaluate(() => (window as SoundWindow).__tevahSound?.music() ?? []);

test('the title\'s theme begins its second round where the first round\'s music ends and the breath after it', async ({ page }) => {
  const piece = MUSIC_INDEX.pieces[TITLE];
  if (!piece) throw new Error(`no ${TITLE} in the music index`);
  const period = piece.music + REST;
  // A round of the real audio clock, and the time to load the page and the recording: a limit, not a check.
  test.setTimeout((period + 120) * 1000);
  await reportMemory(page, 8);
  await installStarts(page);
  const arrived = page.waitForResponse((response) => response.url().endsWith(`/audio/music/${piece.file}`) && response.status() === 200, { timeout: 60_000 });
  await page.goto(`/?seed=${SEED}&still=1&lang=en&nosave=1`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
  await arrived;
  await page.keyboard.press('a');
  await expect.poll(() => music(page)).toContain(`playMusic "${TITLE}" {"loop":true}`);
  const first = segmentLengths(TITLE)[0];
  const tops = async (): Promise<number[]> => (await starts(page)).filter((s) => s.length === first).map((s) => s.when);
  await expect.poll(async () => (await tops()).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  // The next round is handed to the clock a few seconds before it begins.
  await expect.poll(async () => (await tops()).length, { timeout: (period + 30) * 1000, intervals: [1000] }).toBeGreaterThanOrEqual(2);
  const [one, two] = await tops();
  expect((two ?? 0) - (one ?? 0)).toBeCloseTo(period, 2);
  // Both begin at the top of the recording's first segment, at the same place in it.
  const both = (await starts(page)).filter((s) => s.length === first);
  expect(both[1]?.offset).toBeCloseTo(both[0]?.offset ?? -1, 3);
  // And the title's theme was asked for once: the second round is the recording going round, not the piece begun again.
  expect((await music(page)).filter((call) => call.startsWith(`playMusic "${TITLE}"`))).toHaveLength(1);
});
