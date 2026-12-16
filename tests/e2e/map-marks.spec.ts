import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { data, map, openMapShown } from './map-helpers.ts';
import { mm, placeToTap, tap } from './turn-helpers.ts';
import type { MapApi } from './turn-helpers.ts';

// A software renderer paints the 3D map slowly, on CI and on a loaded machine: a time limit is not a check.
test.describe.configure({ timeout: 120_000 });

/**
 * The marks of the game in real time (step 24, decision 176) and the ground point a tap gives, behind the page's `?marks=` hook
 * (marks-demo.ts) until the interface sets them. The tests read the map's data attributes (`data-member-mark`, `data-zone-mark`,
 * `data-aim-mark`, `data-zone-strokes`, `data-marks-level`, `data-ground-tap`) and the map's own numbers (`stats().groundMarks`, the
 * meshes of the new marks drawn); pixels are never read, and nothing waits for a fixed time.
 *
 * Runs where map.spec.ts runs: desktop, tablet and phone-landscape (playwright.config.ts).
 */

const NEW_ATTRIBUTES = ['data-member-mark', 'data-zone-mark', 'data-aim-mark', 'data-zone-strokes', 'data-marks-level', 'data-ground-tap'] as const;

async function groundMarksDrawn(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __tevahMap: MapApi }).__tevahMap.stats().groundMarks);
}

/** Q or E pressed with the focus on the map. */
async function turn(page: Page, times: number): Promise<void> {
  await map(page).focus();
  for (let i = 0; i < times; i++) await page.keyboard.press('e');
}

test('without ?marks= no new mark is drawn and no new attribute is written; a tap selects its hex as before, and onGroundTapped hears the point', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&still=1&zoom=0.3');
  for (const name of NEW_ATTRIBUTES) expect(await map(page).getAttribute(name), name).toBeNull();
  expect(await groundMarksDrawn(page)).toBe(0);
  await page.evaluate(() => {
    const w = window as unknown as { __tevahMap: MapApi; __ground: unknown[] };
    w.__ground = [];
    w.__tevahMap.onGroundTapped((pick) => w.__ground.push(pick));
  });
  const box = await map(page).boundingBox();
  if (!box) throw new Error('no map');
  await tap(page, testInfo, box.x + box.width / 2, box.y + box.height / 2);
  await expect(map(page)).not.toHaveAttribute('data-selected', '');
  const heard = await page.evaluate(() => (window as unknown as { __ground: { point: { x: number; y: number }; hex: number }[] }).__ground);
  expect(heard).toHaveLength(1);
  expect(String(heard[0]?.hex)).toBe(await data(page, 'selected'));
  for (const name of NEW_ATTRIBUTES) expect(await map(page).getAttribute(name), name).toBeNull();
  expect(await groundMarksDrawn(page)).toBe(0);
});

for (const which of ['demo', 'water', 'mist'] as const) {
  test(`with ?marks=${which} the member's mark, the zone's outline and the aim's diamond are set and have come up`, async ({ page }, testInfo) => {
    await openMapShown(page, testInfo, `&marks=${which}&still=1&zoom=0.5`);
    await expect(map(page)).toHaveAttribute('data-marks-level', '1.00,1.00,1.00');
    await expect(map(page)).toHaveAttribute('data-member-mark', /^\d+,\d+$/);
    await expect(map(page)).toHaveAttribute('data-zone-mark', /^\d+,\d+,50000$/);
    const zone = await data(page, 'zone-mark');
    // The aim's diamond stands at the zone's point; no line leads to it.
    expect(await data(page, 'aim-mark')).toBe(zone.split(',').slice(0, 2).join(','));
    // Strokes with gaps: more by the river, fewer where the ark's ground (demo) or the mist (mist) take part of the outline.
    expect(Number(await data(page, 'zone-strokes'))).toBeGreaterThanOrEqual(which === 'water' ? 4 : 2);
    // Three marks, each draped and seen through what stands in front (the flat forms only in the
    // planning view). The hook's member may stand at the zone's point, so its mark is set 30 m off first.
    const [ax, ay] = zone.split(',').map(Number) as [number, number];
    const setMember = (p: { x: number; y: number }): Promise<void> => page.evaluate((q) => (window as unknown as { __tevahMap: MapApi }).__tevahMap.setMemberMark(q), p);
    await setMember({ x: ax + 30000, y: ay });
    await expect.poll(() => groundMarksDrawn(page)).toBe(6);
    // On the member's diamond the aim's gives way (their sides would cross at right angles).
    await setMember({ x: ax, y: ay });
    await expect.poll(() => groundMarksDrawn(page)).toBe(4);
    expect(await data(page, 'selected')).toBe('');
  });
}

test('with ?marks=demo a tap gives the ground point under it at two yaws, and the old tap still selects that point’s hex', async ({ page }, testInfo) => {
  await openMapShown(page, testInfo, '&marks=demo&still=1&zoom=0.3');
  await expect(map(page)).toHaveAttribute('data-zone-mark', /^\d+,\d+,50000$/);
  const zone = mm(await data(page, 'zone-mark'));
  // Within 0.4 m: a few pixels at this zoom, on the phone too.
  const TOLERANCE_MM = 400;
  for (const [presses, yaw] of [
    [0, '0.0'],
    [6, '90.0'],
  ] as const) {
    await turn(page, presses);
    await expect(map(page)).toHaveAttribute('data-yaw', yaw);
    const place = await placeToTap(page, zone);
    expect(place, `a place in view at ${yaw} degrees`).not.toBeNull();
    if (!place) continue;
    await page.evaluate(() => delete (document.querySelector('.map-view') as HTMLElement).dataset['groundTap']);
    await tap(page, testInfo, place.x, place.y);
    await expect(map(page)).toHaveAttribute('data-ground-tap', /^\d+,\d+$/);
    const got = mm(await data(page, 'ground-tap'));
    expect(Math.hypot(got.x - place.point.x, got.y - place.point.y), `the point tapped at ${yaw} degrees: ${got.x},${got.y} for ${place.point.x},${place.point.y}`).toBeLessThan(TOLERANCE_MM);
    // The old tap selects the hex that point lies in.
    const picked = await page.evaluate(({ x, y }) => (window as unknown as { __tevahMap: MapApi }).__tevahMap.pickPoint(x, y), place);
    expect(picked).not.toBeNull();
    await expect(map(page)).toHaveAttribute('data-selected', String(picked?.hex));
    await expect(map(page)).toHaveAttribute('data-yaw', yaw);
    await page.keyboard.press('Escape');
    await expect(map(page)).toHaveAttribute('data-selected', '');
  }
});
