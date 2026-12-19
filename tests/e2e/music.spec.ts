import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { RtSoundHooks } from '../../src/app/rt/page.ts';
import { expect, reportMemory, test } from './fixtures.ts';
import { SEED, newGameFromTitle, readCommission, screen } from './rt-helpers.ts';
import { TITLE, installStarts, segmentLengths, starts } from './music-helpers.ts';

/**
 * The album's recordings in the built game (step 34; decisions 112, 113, 115, 229 to 231), on the real files: they are fetched in the
 * background from the start, from the game's own address, each once, and never later on demand; a phone and a device that reports under
 * 4 GB fetch none; and a recording is unpacked and played. Every other browser test blocks them (`music` in tests/e2e/fixtures.ts).
 */
test.use({ music: 'recordings' });
// The page of the game in real time mounts the 3D map; the longer limit of the specs that open it (sound.spec.ts). A limit is not a check.
test.describe.configure({ timeout: 120_000 });

/** The projects that are phones (decision 113): a phone fetches no recording. */
const PHONES = ['phone-landscape', 'phone-landscape-slow', 'phone-portrait'];

const INDEX = JSON.parse(readFileSync('assets/audio/music/index.json', 'utf8')) as { pieces: Record<string, { file: string; bytes: number }> };
const FILES = Object.values(INDEX.pieces).map((piece) => piece.file);

type SoundWindow = { __tevahSound?: RtSoundHooks };
const music = (page: Page): Promise<readonly string[]> => page.evaluate(() => (window as SoundWindow).__tevahSound?.music() ?? []);

/** Watches every request below `/audio/music/`: what was asked, and what answered with which status and length. */
function watchMusic(page: Page): { asked: string[]; origins: string[]; answered: { name: string; status: number; length: number }[] } {
  const seen = { asked: [] as string[], origins: [] as string[], answered: [] as { name: string; status: number; length: number }[] };
  const name = (url: string): string => url.split('/audio/music/')[1] ?? '';
  page.on('request', (request) => {
    if (!request.url().includes('/audio/music/')) return;
    seen.asked.push(name(request.url()));
    seen.origins.push(new URL(request.url()).origin);
  });
  page.on('response', (response) => {
    if (response.url().includes('/audio/music/')) seen.answered.push({ name: name(response.url()), status: response.status(), length: Number(response.headers()['content-length'] ?? -1) });
  });
  return seen;
}

async function openTitle(page: Page): Promise<void> {
  await page.goto(`/?seed=${SEED}&still=1&lang=en&nosave=1`);
  await page.locator('html[data-ready="1"]').waitFor({ state: 'attached' });
  await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
}

test('the recordings arrive in the background from the start, each once and whole, the title\'s first; a phone fetches none; nothing is fetched later', async ({ page }, info) => {
  await reportMemory(page, 8);
  const seen = watchMusic(page);
  await openTitle(page);
  if (PHONES.includes(info.project.name)) {
    // A phone gets no source (decision 113): no request at all, also after a new game has begun.
    await newGameFromTitle(page);
    await readCommission(page, 'en');
    await page.waitForTimeout(500);
    expect(seen.asked).toEqual([]);
    return;
  }
  // Before any tap: the index, then every recording it names, one after the other.
  await expect.poll(() => seen.answered.length, { timeout: 90_000 }).toBe(FILES.length + 1);
  expect(seen.asked[0]).toBe('index.json');
  expect(seen.asked[1]).toBe(INDEX.pieces[TITLE]?.file);
  expect([...seen.asked].sort()).toEqual(['index.json', ...FILES].sort());
  // From the game's own address, every one (CONTRIBUTING section 4: nothing is loaded from another server).
  expect([...new Set(seen.origins)]).toEqual([new URL(page.url()).origin]);
  for (const answer of seen.answered) {
    expect(answer.status, answer.name).toBe(200);
    const piece = Object.values(INDEX.pieces).find((p) => p.file === answer.name);
    if (piece) expect(answer.length, answer.name).toBe(piece.bytes);
  }
  const total = seen.answered.reduce((sum, answer) => sum + Math.max(0, answer.length), 0);
  expect(total).toBeGreaterThan(55_000_000);
  // A new game, the opening under the commission and the stage's music: nothing more is asked for (CONTRIBUTING section 5).
  await newGameFromTitle(page);
  await readCommission(page, 'en');
  await expect.poll(async () => (await music(page)).some((call) => call.startsWith('playRotation'))).toBe(true);
  await page.waitForTimeout(500);
  expect(seen.asked).toHaveLength(FILES.length + 1);
});

for (const gb of [2, 4]) {
  test(`a device that reports ${gb} GB of memory ${gb < 4 ? 'fetches no recording' : 'fetches them, as one with more does'}, except on a phone`, async ({ page }, info) => {
    await reportMemory(page, gb);
    const seen = watchMusic(page);
    await openTitle(page);
    if (gb < 4 || PHONES.includes(info.project.name)) {
      // Decision 115 (the lead's reading b, kept by decision 236): under 4 GB the music is synthesized from the start.
      await newGameFromTitle(page);
      await readCommission(page, 'en');
      await page.waitForTimeout(500);
      expect(seen.asked).toEqual([]);
    } else {
      await expect.poll(() => seen.answered.length, { timeout: 90_000 }).toBe(FILES.length + 1);
    }
  });
}

test('the title\'s theme plays from its recording, unpacked in the browser: on a phone it is synthesized', async ({ page }, info) => {
  await reportMemory(page, 8);
  await installStarts(page);
  const seen = watchMusic(page);
  await openTitle(page);
  const phone = PHONES.includes(info.project.name);
  if (!phone) await expect.poll(() => seen.answered.some((a) => a.name === INDEX.pieces[TITLE]?.file && a.status === 200), { timeout: 60_000 }).toBe(true);
  // The first key press begins the sound and, on the title, the title's theme.
  await page.keyboard.press('a');
  await expect.poll(() => music(page)).toContain(`playMusic "${TITLE}" {"loop":true}`);
  const lengths = segmentLengths(TITLE);
  if (phone) {
    // The synthesized score plays: no segment of a recording is ever started.
    await page.waitForTimeout(2000);
    expect((await starts(page)).filter((s) => lengths.includes(s.length))).toEqual([]);
    return;
  }
  // Its first segment and the next are handed to the audio clock: stereo at 48 kHz, with sound in them.
  await expect.poll(async () => (await starts(page)).filter((s) => lengths.includes(s.length)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  const title = (await starts(page)).filter((s) => lengths.includes(s.length));
  expect(title[0]?.length).toBe(lengths[0]);
  expect(title[1]?.length).toBe(lengths[1]);
  for (const start of title.slice(0, 2)) {
    expect(start.channels).toBe(2);
    expect(start.rate).toBe(48_000);
    expect(start.peak).toBeGreaterThan(0.01);
  }
  // The second follows the first where the first ends, less the join they share (tools/music/segments.ts).
  expect(title[1]?.when ?? 0).toBeGreaterThan(title[0]?.when ?? 0);
});
