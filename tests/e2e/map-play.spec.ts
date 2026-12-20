import type { Page } from '@playwright/test';
import { getMap, rt } from '../../src/sim/index.ts';
import type { RtPoint } from '../../src/sim/index.ts';
import { rtRoleRefusalKey } from '../../src/i18n/rt-keys.ts';
import type { RtRoleRefusal } from '../../src/sim/index.ts';
import { expect, languages, test } from './fixtures.ts';
import { expectLayout } from './hud-helpers.ts';
import { data, map } from './map-helpers.ts';
import { closeEvents, closePanel, dispatch, expectTargets, openFromStrip, openRt, panel, play, readCommission, screen, side, stepToAlert, stepUntil, text, tile } from './rt-helpers.ts';
import type { Window as RtWindow } from './rt-helpers.ts';
import { demoMarks } from '../../src/render/marks-demo.ts';
import { compassClashesEverywhere } from './compass-helpers.ts';

/**
 * Step 29b: the map joined to the play screen of the game in real time. A member is chosen by a tap on the figure, a zone
 * and a place to explore are chosen on the map by a tap and from the keyboard, the simulation's check says yes or names its refusal, the
 * question for land under threat is asked as for a listed place, an alert's recall works with the map shown, and a covering screen leaves
 * the one map alive. Runs where play.spec runs, in English and German. No test waits for real time: the game is stepped by the hook.
 */

interface Figure {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}
interface MarksNow {
  member: RtPoint | null;
  follows: string | null;
  zone: { centre: RtPoint; reachMm: number } | null;
  aim: RtPoint | null;
  levels: { member: number; zone: number; aim: number };
  zoneStrokes: number;
  zoneWash: number;
  washLevel: number;
}
interface MapHook {
  rtFigures(): readonly Figure[];
  screenOfPoint(point: RtPoint): { x: number; y: number; visible: boolean } | null;
  pickPoint(clientX: number, clientY: number): { point: RtPoint; hex: number } | null;
  stats(): { groundMarks: number; zoneWash: number };
  marksNow(): MarksNow;
  setMemberMark(point: RtPoint | null): void;
  setZoneMark(zone: { centre: RtPoint; reachMm: number } | null): void;
  setAimMark(point: RtPoint | null): void;
}
type Window = RtWindow & { __tevahMap?: MapHook };

/** An explored wood of the home valley at the start of seed 12, which a feller may take with no question (found through the engine). */
const HOME_WOOD = 249;
/** The wood along the lower river that the alert of seed 12 names (rt-helpers: SEED). */
const RIVER_WOOD = 350;

// The map is drawn by WebGL (by the processor on CI): these tests take longer than the screen's alone.
test.describe.configure({ timeout: 120_000 });

const touch = (): boolean => test.info().project.use.hasTouch === true;

/**
 * Where an open list leaves the map free to choose on (src/ui/rt/map-free.ts: a free square of 240 px a side), by project: the side of
 * the largest free square, measured with Shem's list of woods open at the start of seed 12, in English / German (step 29b, round 4):
 * desktop 496 / 496, tablet 400 / 400, upright tablet 544 / 544, Slide Over 304 / 288; phone 144 / 144, narrow window 64 / 64.
 */
const FREE_BESIDE_LIST: Readonly<Record<string, boolean>> = {
  desktop: true,
  tablet: true,
  'tablet-portrait': true,
  'tablet-slide-over': true,
  'phone-landscape': false,
  'desktop-narrow': false,
};
/**
 * The same at the alert of seed 12 with Japheth's list of woods open, where the alert's notice and card stand too (measured likewise):
 * desktop 416 / 416, tablet 288 / 288, upright tablet 336 / 336; Slide Over 16 / 16, phone 144 / 144, narrow window 16 / 16.
 */
const FREE_AT_ALERT: Readonly<Record<string, boolean>> = {
  desktop: true,
  tablet: true,
  'tablet-portrait': true,
  'tablet-slide-over': false,
  'phone-landscape': false,
  'desktop-narrow': false,
};
const pickOffered = (): boolean => FREE_BESIDE_LIST[test.info().project.name] === true;
/** Whether the line on how to choose tells of the arrow keys: only where a keyboard can be expected (no touch-only device). */
const keysTold = (): boolean => !touch();

/** A tap where a finger or the mouse would make it. */
async function tapAt(page: Page, x: number, y: number): Promise<void> {
  if (touch()) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** How far member, zone and aim have come up, as the turn page's `data-marks-level` writes it. */
const levelsNow = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const l = (window as unknown as Window).__tevahMap?.marksNow().levels;
    return l ? [l.member, l.zone, l.aim].map((v) => v.toFixed(2)).join(',') : '';
  });
/** The meshes of the marks of the game in real time that the map draws now. */
const groundMarksDrawn = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Window).__tevahMap?.stats().groundMarks ?? 0);

/** The map stands under the play screen and has drawn. */
async function mapReady(page: Page): Promise<void> {
  await expect(page.locator('.rt-play .rt-stage .map-view')).toHaveAttribute('data-map-ready', '1');
}

/** Opens the game with the map's camera where the test wants it, reads the commission and closes the first tick's panel. */
async function start(page: Page, lang: 'en' | 'de', camera: string): Promise<void> {
  await openRt(page, lang, `&nosave=1${camera}`);
  await mapReady(page);
  await readCommission(page, lang);
  await stepUntil(page, 1, 1);
  await closePanel(page, 'event');
}

/**
 * A point of the window where the map itself takes the tap (no part of the interface over it) and whose ground the page's own check
 * accepts: scanned in a grid over the window. Null where none is in view.
 */
async function spot(page: Page, want: { readonly member: string; readonly role: 'feller'; readonly answer: 'ok' | 'consent' | 'refused' }): Promise<{ x: number; y: number; point: RtPoint; reason: string } | null> {
  return page.evaluate(({ member, role, answer }) => {
    const w = window as unknown as Window;
    const map = w.__tevahMap;
    const controller = w.__tevahRt?.controller;
    const canvas = document.querySelector('.rt-play .rt-stage canvas');
    if (!map || !controller || !canvas) return null;
    for (let y = 30; y < window.innerHeight - 30; y += 9) {
      for (let x = 30; x < window.innerWidth - 30; x += 9) {
        if (document.elementFromPoint(x, y) !== canvas) continue;
        const ground = map.pickPoint(x, y);
        if (!ground) continue;
        const check = controller.checkRole(member as never, role, ground.point);
        if (!check) continue;
        const fits = check.ok ? (check.consentFor.length > 0 ? 'consent' : 'ok') : 'refused';
        if (fits === answer) return { x, y, point: ground.point, reason: check.ok ? '' : check.reason };
      }
    }
    return null;
  }, want);
}

const aimNow = (page: Page): Promise<RtPoint | null> => page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim ?? null);

/**
 * Walks the keyboard's aim towards `target` (the view not turned: right is east, up is north): the first arrow shows the aim; then each
 * arrow goes the way that is furthest off (a step follows the zoom where the aim is, so it is read again after each); near the target,
 * the point reached and its neighbours are tried until `fits` says yes.
 */
async function walkAimTo(page: Page, target: RtPoint, fits: (at: RtPoint) => Promise<boolean>): Promise<void> {
  await page.keyboard.press('ArrowUp');
  let at = await aimNow(page);
  if (!at) throw new Error('no aim');
  const start = at;
  let step = 0;
  for (let k = 0; k < 80; k++) {
    const dx = target.x - at.x;
    const dy = target.y - at.y;
    if (step > 0 && Math.max(Math.abs(dx), Math.abs(dy)) <= step / 2) break;
    await page.keyboard.press(Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : dy > 0 ? 'ArrowDown' : 'ArrowUp');
    const next = await aimNow(page);
    if (!next) throw new Error('the aim went');
    step = Math.hypot(next.x - at.x, next.y - at.y);
    expect(step, 'an arrow moves the aim').toBeGreaterThan(0);
    at = next;
  }
  for (const key of ['', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowRight']) {
    if (key) await page.keyboard.press(key);
    const now = await aimNow(page);
    if (now && (await fits(now))) return;
  }
  throw new Error(`the aim found no place that fits near the target: from ${JSON.stringify(start)} to ${JSON.stringify(target)}, reached ${JSON.stringify(await aimNow(page))}`);
}

/** The distance between two hexes in hexes. */
function hexesApart(a: number, b: number): number {
  const x = getMap().hexes[a];
  const y = getMap().hexes[b];
  if (!x || !y) return Infinity;
  return Math.max(Math.abs(x.q - y.q), Math.abs(x.r - y.r), Math.abs(x.q + x.r - y.q - y.r));
}

/**
 * Explores through the game's own `explore` orders, one hex beyond the explored land at a time (ham walking, the game stepped by the hook,
 * so no waiting for real time), until every target hex is explored. An outline is drawn on explored land only.
 */
async function exploreTo(page: Page, targets: readonly number[]): Promise<void> {
  const map = getMap();
  const explored = (): Promise<number[]> => page.evaluate(() => (window as unknown as { __tevahRt?: { view(): { explored: number[] } | null } }).__tevahRt?.view()?.explored ?? []);
  for (const target of targets) {
    for (let round = 0; round < 40; round++) {
      const seen = await explored();
      if (seen[target] === 1) break;
      // The land hex nearest the target that lies next to explored land and is not explored itself.
      const next = map.hexes
        .filter((h) => h.terrain !== 'water' && seen[h.index] !== 1 && map.hexes.some((o) => seen[o.index] === 1 && hexesApart(o.index, h.index) === 1))
        .sort((a, b) => hexesApart(a.index, target) - hexesApart(b.index, target))[0];
      expect(next, 'a hex to explore next').toBeDefined();
      if (!next) return;
      const at = rt.centreOf(next.index);
      expect(await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: at.x, y: at.y } })).toEqual({ ok: true });
      await stepUntil(page, 'season_end', 60);
      for (let n = 0; n < 40 && (await explored())[next.index] !== 1; n++) await stepUntil(page, 'season_end', 100);
    }
    expect((await explored())[target], `hex ${target} is explored`).toBe(1);
  }
}

const memberOf = (page: Page, id: string) => page.evaluate((m) => (window as unknown as Window).__tevahRt?.view()?.members.find((x) => x.id === m) ?? null, id);

// Where the readings of map-marks.spec are made in real time: the zone test below reads that the three marks come up (levels 1.00,1.00,1.00)
// and that the outline has at least 1 stroke, from `marksNow()` (the renderer's test hook; the turn page reads the same numbers from
// the attributes of its `?marks=` hook). The strokes of the twin's three places (the ark's ground, at least 2; by the river, at least 4; the mist's edge, at least 2) are read in the
// test "a zone at the ark's ground, by the river and at the mist's edge ..." at the end of this file.

for (const lang of languages) {
  test.describe(`in ${lang}`, () => {
    test('a tap on a figure chooses that member, and their diamond stays under the figure as it walks', async ({ page }) => {
      await start(page, lang, '&zoom=0.12');
      // A member whose body is in view and not under the interface: the tap goes a little above the feet, on the body.
      const target = await page.evaluate(() => {
        const w = window as unknown as Window;
        const canvas = document.querySelector('.rt-play .rt-stage canvas');
        for (const f of w.__tevahMap?.rtFigures() ?? []) {
          if (f.key.startsWith('neph:')) continue;
          const s = w.__tevahMap?.screenOfPoint({ x: f.x, y: f.y });
          if (s?.visible && document.elementFromPoint(s.x, s.y - 8) === canvas) return { key: f.key, x: s.x, y: s.y - 8 };
        }
        return null;
      });
      expect(target, 'a member of the family stands in view at the start').not.toBeNull();
      if (!target) return;
      await tapAt(page, target.x, target.y);
      await expect(play(page)).toHaveAttribute('data-side', 'member');
      await expect(side(page).locator('.rt-side-head .hud-h')).toHaveText(text(lang, `member.${target.key}`));
      await expect(tile(page, target.key)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().follows)).toBe(target.key);
      // The member goes to work and walks for 40 ticks: the diamond is where the figure is drawn, not where it stood.
      const before = (await page.evaluate((k) => (window as unknown as Window).__tevahMap?.rtFigures().find((f) => f.key === k), target.key)) as Figure;
      expect(await dispatch(page, { type: 'set_role', member: target.key as never, role: 'farmer' })).toEqual({ ok: true });
      await stepUntil(page, 41, 40);
      const now = async (): Promise<{ figure: Figure | undefined; mark: RtPoint | null | undefined }> =>
        page.evaluate((k) => {
          const map = (window as unknown as Window).__tevahMap;
          return { figure: map?.rtFigures().find((f) => f.key === k), mark: map?.marksNow().member };
        }, target.key);
      await expect.poll(async () => {
        const { figure, mark } = await now();
        return figure && mark ? Math.hypot(figure.x - mark.x, figure.y - mark.y) : Infinity;
      }).toBeLessThan(2);
      const { figure } = await now();
      expect(figure && Math.hypot(figure.x - before.x, figure.y - before.y), 'the member walked').toBeGreaterThan(1000);
      // A tap on ground where nobody stands chooses nobody and gives no order.
      await side(page).locator('.rt-close').click();
      await expect(play(page)).toHaveAttribute('data-side', '');
      const bare = await spot(page, { member: 'shem', role: 'feller', answer: 'refused' });
      expect(bare, 'bare ground in view').not.toBeNull();
      if (!bare) return;
      const view = await page.evaluate(() => (window as unknown as Window).__tevahRt?.view()?.members.map((m) => [m.id, m.role, m.order?.kind ?? null]));
      await tapAt(page, bare.x, bare.y);
      await expect(play(page)).toHaveAttribute('data-side', '');
      expect(await page.evaluate(() => (window as unknown as Window).__tevahRt?.view()?.members.map((m) => [m.id, m.role, m.order?.kind ?? null]))).toEqual(view);
    });

    test('a zone is chosen on the map by a tap: the engine’s zone is that point; a point the check refuses says why and gives nothing', async ({ page }) => {
      await start(page, lang, `&hex=${HOME_WOOD}&zoom=0.62`);
      await tile(page, 'shem').click();
      await side(page).locator('[data-focus="role:feller"]').click();
      if (pickOffered()) await pickByTap(page, lang);
      else await expect(side(page).locator('[data-focus="list-pick"]')).toBeHidden();
      // A list's entry with the focus shows on the map where it aims, and the zone it would take in.
      const first = side(page).locator('.rt-places .rt-choice').first();
      await first.focus();
      await expect.poll(() => page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim)).not.toBeNull();
      const marks = await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow());
      expect(marks?.zone?.reachMm).toBe(rt.zoneReachOf('feller'));
      expect(marks?.zone?.centre).toEqual(marks?.aim);
      // The member's mark, the zone's outline and the aim's diamond are all drawn: the map's own count of the meshes of its marks, as the
      // twin's (two for each of the three marks).
      await expect.poll(() => groundMarksDrawn(page)).toBe(6);
      // The three have come up fully (as the turn page's reading, two decimals), and the zone's outline has its strokes.
      await expect.poll(() => levelsNow(page)).toBe('1.00,1.00,1.00');
      const set = await page.evaluate(() => {
        const m = (window as unknown as Window).__tevahMap?.marksNow();
        return { member: m?.member !== null, zone: m?.zone !== null, aim: m?.aim !== null, strokes: m?.zoneStrokes ?? 0 };
      });
      expect(set).toMatchObject({ member: true, zone: true, aim: true });
      expect(set.strokes).toBeGreaterThanOrEqual(1);
      await expectTargets(page, `${lang}: a list with the map`);
    });

    /** Shem's list of woods is open: a refused point by a tap gives nothing and says why; a wood by a tap becomes his zone; his list of places opens again. */
    async function pickByTap(page: Page, lang: 'en' | 'de'): Promise<void> {
      // Choosing on the map: the line says how, and a refused point gives no role.
      await side(page).locator('[data-focus="list-pick"]').click();
      await expect(side(page).locator('.rt-pick-hint')).toBeVisible();
      if (keysTold()) await expect(side(page).locator('.rt-pick-hint')).toContainText(text(lang, 'ui.rt.pick.keys'));
      else await expect(side(page).locator('.rt-pick-hint')).not.toContainText(text(lang, 'ui.rt.pick.keys'));
      await expectLayout(page, `${lang}: choosing a place on the map`);
      const refused = await spot(page, { member: 'shem', role: 'feller', answer: 'refused' });
      expect(refused, 'ground the check refuses in view').not.toBeNull();
      if (!refused) return;
      await tapAt(page, refused.x, refused.y);
      // The refusal is said (and stands among the notices where the layout shows them).
      await expect(page.locator('[data-live="rt"]')).toContainText(text(lang, rtRoleRefusalKey(refused.reason as RtRoleRefusal)));
      expect((await memberOf(page, 'shem'))?.role).toBeNull();
      // Now a wood: the zone the engine holds is exactly the point under the tap.
      await side(page).locator('[data-focus="list-pick"]').click();
      const wood = await spot(page, { member: 'shem', role: 'feller', answer: 'ok' });
      expect(wood, 'a wood of the home valley in view').not.toBeNull();
      if (!wood) return;
      await tapAt(page, wood.x, wood.y);
      await expect(tile(page, 'shem')).toHaveAttribute('data-role', 'feller');
      expect((await memberOf(page, 'shem'))?.zone).toEqual(wood.point);
      // The list closed: its marks went with it.
      await expect.poll(() => page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().zone)).toBeNull();
      await side(page).locator('[data-focus="member-place"]').click();
    }

    test('a list offers choosing on the map only where the map lies free beside it, and tells of the arrow keys only where a keyboard is likely', async ({ page }) => {
      await start(page, lang, '');
      await tile(page, 'shem').click();
      await side(page).locator('[data-focus="role:feller"]').click();
      const pick = side(page).locator('[data-focus="list-pick"]');
      const offered = pickOffered();
      await expect(play(page)).toHaveAttribute('data-map-free', offered ? '1' : '0');
      if (offered) {
        await expect(pick).toBeVisible();
        await pick.click();
        const hint = side(page).locator('.rt-pick-hint');
        await expect(hint).toBeVisible();
        await expect(hint).toContainText(text(lang, 'ui.plan.picking').split('{member}')[0] ?? '');
        if (keysTold()) await expect(hint).toContainText(text(lang, 'ui.rt.pick.keys'));
        else await expect(hint).not.toContainText(text(lang, 'ui.rt.pick.keys'));
        await page.keyboard.press('Escape');
        await expect(hint).toHaveCount(0);
      } else {
        await expect(pick).toBeHidden();
        await expect(side(page).locator('.rt-pick-hint')).toBeHidden();
        // The list itself is there to choose from.
        await expect(side(page).locator('.rt-places .rt-choice').first()).toBeVisible();
      }
      if (test.info().project.name !== 'desktop') return;
      // On the desktop the window changes: a low laptop window (compact) and a small mid one leave no square of 240 px free, a full and a
      // larger mid one do; the measure follows the window, and a picking under way ends where the button goes.
      await side(page).locator('[data-focus="role:feller"]').click();
      await expect(pick).toBeVisible();
      await pick.click();
      // (The largest free square with the list open, in English and German alike: 1100 by 600 (compact) 192 px; 1100 by 740 (full)
      // 320; 760 by 560 (mid) 48; 1000 by 700 (mid) 288; 1440 by 900 496.)
      for (const [width, height, free] of [
        [1100, 600, false],
        [1100, 740, true],
        [760, 560, false],
        [1000, 700, true],
        [1440, 900, true],
      ] as const) {
        await page.setViewportSize({ width, height });
        await expect(play(page), `${width}x${height}`).toHaveAttribute('data-map-free', free ? '1' : '0');
        if (free) await expect(pick, `${width}x${height}`).toBeVisible();
        else await expect(pick, `${width}x${height}`).toBeHidden();
      }
      // The picking under way ended when the button went (at the first size), and nothing was given.
      await expect(side(page).locator('.rt-pick-hint')).toBeHidden();
      expect((await memberOf(page, 'shem'))?.role).toBeNull();
    });

    test('a zone is chosen from the keyboard: the arrows move the aim, the live region says what the check answers, Enter takes it', async ({ page }) => {
      await start(page, lang, `&hex=${HOME_WOOD}&zoom=0.3`);
      await tile(page, 'ham').click();
      await side(page).locator('[data-focus="role:feller"]').click();
      // The keyboard's way is offered wherever choosing on the map is (the button); where it is not, the list is the only way, and an
      // arrow and Enter with the list's button in focus choose nothing on the map.
      if (!pickOffered()) {
        await expect(side(page).locator('[data-focus="list-pick"]')).toBeHidden();
        await side(page).locator('[data-focus="list-back"]').focus();
        const before = await aimNow(page);
        await page.keyboard.press('ArrowUp');
        // The arrow moved no aim; Enter presses the focused button (back to the member's panel), and no role is given.
        expect(await aimNow(page)).toEqual(before);
        await page.keyboard.press('Enter');
        await expect(side(page).locator('[data-focus="list-back"]')).toHaveCount(0);
        expect((await memberOf(page, 'ham'))?.role).toBeNull();
        return;
      }
      await side(page).locator('[data-focus="list-pick"]').focus();
      await page.keyboard.press('Enter');
      await expect(side(page).locator('.rt-pick-hint')).toBeVisible();
      // The first arrow shows the aim in the middle of the map (the wood the camera looks at); the check's answer is said.
      await page.keyboard.press('ArrowUp');
      const aim = await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim ?? null);
      expect(aim).not.toBeNull();
      await expect(page.locator('[data-live="rt"]')).toContainText(text(lang, 'ui.rt.pick.fits'));
      // A step and back: the aim moves by whole metres and comes back.
      await page.keyboard.press('ArrowRight');
      const moved = await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim ?? null);
      expect(moved && aim && moved.x - aim.x).toBeGreaterThan(0);
      await page.keyboard.press('ArrowLeft');
      expect(await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim ?? null)).toEqual(aim);
      // Enter takes the point (and presses no button); the role is given with that zone.
      await page.keyboard.press('Enter');
      await expect(tile(page, 'ham')).toHaveAttribute('data-role', 'feller');
      expect((await memberOf(page, 'ham'))?.zone).toEqual(aim);
      await expect(screen(page)).toHaveAttribute('data-rt-running', '0');
      // Escape ends a picking: nothing is given.
      await tile(page, 'shem').click();
      await side(page).locator('[data-focus="role:feller"]').click();
      await side(page).locator('[data-focus="list-pick"]').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Escape');
      await expect(side(page).locator('.rt-pick-hint')).toHaveCount(0);
      expect((await memberOf(page, 'shem'))?.role).toBeNull();
      await expect.poll(() => page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim ?? null)).toBeNull();
      // With the map's own container focused (it is a tab stop while it is free, as a Tab would put the focus there): the arrows move the
      // aim and Enter takes it, while plus, minus, Q and E still zoom and turn the view (step 32b, phase 7).
      // (Shem's panel is still open after Escape, on its first page: no tap on his tile, which would close it.)
      await side(page).locator('[data-focus="role:feller"]').click();
      await side(page).locator('[data-focus="list-pick"]').focus();
      await page.keyboard.press('Enter');
      await expect(side(page).locator('.rt-pick-hint')).toBeVisible();
      await map(page).focus();
      await expect(map(page)).toBeFocused();
      await page.keyboard.press('ArrowUp');
      const first = await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim ?? null);
      expect(first).not.toBeNull();
      await page.keyboard.press('ArrowRight');
      const second = await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim ?? null);
      expect(second && first && second.x - first.x).toBeGreaterThan(0);
      const zoom = Number(await data(page, 'zoom'));
      await page.keyboard.press('+');
      await expect.poll(async () => Number(await data(page, 'zoom'))).toBeLessThan(zoom);
      const yaw = await data(page, 'yaw');
      await page.keyboard.press('e');
      await expect.poll(() => data(page, 'yaw')).not.toBe(yaw);
      // The aim is where the arrows left it; Enter takes it, and the role is given with that zone.
      expect(await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim ?? null)).toEqual(second);
      await page.keyboard.press('Enter');
      await expect(tile(page, 'shem')).toHaveAttribute('data-role', 'feller');
      expect((await memberOf(page, 'shem'))?.zone).toEqual(second);
    });

    test('a point in land under threat asks first, by a tap and from the keyboard, and No gives nothing; the alert’s recall works with the map shown', async ({ page }) => {
      await openRt(page, lang, `&nosave=1&hex=${RIVER_WOOD}&zoom=0.3`);
      await mapReady(page);
      await readCommission(page, lang);
      for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await dispatch(page, { type: 'set_role', member, role: 'farmer' });
      const lower = rt.centreOf(254);
      await dispatch(page, { type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
      await stepUntil(page, 200, 200);
      expect(getMap().hexes[RIVER_WOOD]?.region).toBe('lower_river');
      expect(await dispatch(page, { type: 'set_role', member: 'shem', role: 'feller', zone: rt.centreOf(RIVER_WOOD) })).toEqual({ ok: true });
      await stepToAlert(page);
      await closeEvents(page);
      const question = panel(page, 'question');
      // By a tap, where the open list leaves the map free to choose on (elsewhere the list is the only way, and only the recall is tested).
      await tile(page, 'japheth').click();
      await side(page).locator('[data-focus="role:feller"]').click();
      // Where the alert leaves the map free beside the list (FREE_AT_ALERT, measured), the screen's own measure must say so, and the pick is run.
      const atAlert = FREE_AT_ALERT[test.info().project.name] === true;
      await expect(play(page)).toHaveAttribute('data-map-free', atAlert ? '1' : '0');
      if (atAlert) await threatByPick(page, lang, question);
      else await expect(side(page).locator('[data-focus="list-pick"]')).toBeHidden();
      // The alert's recall from its notice, with the map shown: everybody it names is called home.
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(side(page)).toBeHidden();
      const notice = page.locator('.rt-notice[data-notice="alert:lower_river"]');
      await notice.locator('.btn-primary').click();
      await expect.poll(async () => (await memberOf(page, 'shem'))?.recalled).toBe(true);
      await mapReady(page);
    });

    /** Japheth's list of woods is open at the alert: a wood under threat asks first, by a tap and from the keyboard, and No gives nothing. */
    async function threatByPick(page: Page, lang: 'en' | 'de', question: ReturnType<typeof panel>): Promise<void> {
      await side(page).locator('[data-focus="list-pick"]').click();
      const threatened = await spot(page, { member: 'japheth', role: 'feller', answer: 'consent' });
      expect(threatened, 'a wood under threat in view').not.toBeNull();
      if (threatened) {
        await tapAt(page, threatened.x, threatened.y);
        await expect(question).toBeVisible();
        await expect(question.locator('.rt-question-line').first()).toHaveText(text(lang, 'ui.rt.confirm.region_under_threat').replace('{region_in}', text(lang, 'region.lower_river.in')));
        // The point stays marked while its question stands.
        expect(await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim)).toEqual(threatened.point);
        await question.locator('[data-focus="question-no"]').click();
        await expect(question).toBeHidden();
        expect((await memberOf(page, 'japheth'))?.role).toBeNull();
      }
      // From the keyboard: the arrows walk the aim to the same wood, step by step, and the live region says the land is under threat.
      await side(page).locator('[data-focus="list-pick"]').focus();
      await page.keyboard.press('Enter');
      await walkAimTo(page, threatened?.point ?? rt.centreOf(RIVER_WOOD), (at) =>
        page.evaluate((p) => {
          const check = (window as unknown as Window).__tevahRt?.controller.checkRole('japheth', 'feller', p);
          return check?.ok === true && check.consentFor.length > 0;
        }, at),
      );
      await expect(page.locator('[data-live="rt"]')).toContainText(text(lang, 'ui.rt.confirm.region_under_threat').replace('{region_in}', text(lang, 'region.lower_river.in')));
      await page.keyboard.press('Enter');
      await expect(question).toBeVisible();
      await question.locator('[data-focus="question-no"]').click();
      await expect(question).toBeHidden();
      expect((await memberOf(page, 'japheth'))?.role).toBeNull();
    }

    test('a covering screen leaves the one map alive under it, hidden, and it is there again on the way back', async ({ page }) => {
      await start(page, lang, '');
      const count = (): Promise<number> => page.locator('canvas').count();
      expect(await count()).toBe(1);
      const before = await page.evaluate(() => {
        (window as unknown as { __mapBefore?: unknown }).__mapBefore = (window as unknown as Window).__tevahMap;
        return true;
      });
      expect(before).toBe(true);
      await openFromStrip(page, 'notes');
      await expect(page.locator('.rt-play')).toBeHidden();
      expect(await count()).toBe(1);
      await page.keyboard.press('Escape');
      await expect(page.locator('.rt-play')).toBeVisible();
      await expect(page.locator('.rt-play .rt-stage canvas')).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { __mapBefore?: unknown }).__mapBefore === (window as unknown as Window).__tevahMap)).toBe(true);
      expect(await count()).toBe(1);
      // Nothing of the interface that takes a tap lies over the map without a surface of its own: at a grid of points, what a tap reaches
      // is the map, or a part of the interface that has a surface of its own (a background) round it.
      const bare = await page.evaluate(() => {
        const canvas = document.querySelector('.rt-play .rt-stage canvas');
        const out: string[] = [];
        for (let y = 5; y < window.innerHeight; y += 23) {
          for (let x = 5; x < window.innerWidth; x += 23) {
            const hit = document.elementFromPoint(x, y);
            if (!hit || hit === canvas) continue;
            let surfaced = false;
            for (let n: Element | null = hit; n && !n.matches('.rt-play'); n = n.parentElement) {
              const style = getComputedStyle(n);
              if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none') surfaced = true;
            }
            if (!surfaced && !hit.closest('svg')) out.push(`${x},${y}: ${hit.className}`);
          }
        }
        return out;
      });
      expect(bare).toEqual([]);
      await expectLayout(page, `${lang}: the play screen with its map`);
      await expectTargets(page, `${lang}: the play screen with its map`);
      await expect(screen(page)).toHaveAttribute('data-rt-ready', '1');
    });
  });
}

for (const lang of languages) {
  test(`the compass covers nothing and nothing covers it: as the screen opens, with each card and the drawer open in turn, a member's panel and a list, in ${lang}`, async ({ page }) => {
    await start(page, lang, '');
    expect(await compassClashesEverywhere(page, 'rt')).toEqual([]);
  });
}

// A zone by the river and a zone at the mist's edge, as map-marks.spec's `water` and `mist` (outline strokes at least 4 and at least 2).
// The land is explored through the game's own `explore` orders (one hex beyond the explored land at a time, ham walking, the game stepped
// by the hook, so no waiting for real time) until the two woods of marks-demo.ts's places are explored: an outline is drawn on explored
// land only. The marks are then set with the map's own setters at those places, because the game's controls would not name them (a role's
// zone there asks about land under threat first, and its member must walk there before the engine takes it), and the zone's reach is the demo's.
test('a zone at the ark’s ground (at least 2 strokes), by the river (at least 4) and at the mist’s edge (at least 2) has its outline, and the three marks come up', async ({ page }) => {
  await start(page, 'en', '&zoom=0.5');
  const map = getMap();
  const hexOfPlace = { demo: 10 * map.cols + 7, water: 10 * map.cols + 16, mist: 14 * map.cols + 13 };
  // The land round the ark's place too, so that the mist's edge does not cut its outline.
  const ring = (hex: number): number[] => map.hexes.filter((h) => h.terrain !== 'water' && hexesApart(h.index, hex) <= 1).map((h) => h.index);
  await exploreTo(page, [...ring(hexOfPlace.demo), hexOfPlace.water, hexOfPlace.mist]);
  for (const which of ['demo', 'water', 'mist'] as const) {
    const d = demoMarks(map, which, []);
    await page.evaluate((m) => {
      const view = (window as unknown as Window).__tevahMap;
      // The member's diamond 30 m off the zone's point, so that the aim's diamond has its own place.
      view?.setMemberMark({ x: m.aim.x + 30000, y: m.aim.y });
      view?.setZoneMark(m.zone);
      view?.setAimMark(m.aim);
    }, d);
    await expect.poll(() => levelsNow(page)).toBe('1.00,1.00,1.00');
    const strokes = (await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().zoneStrokes)) ?? 0;
    expect(strokes).toBeGreaterThanOrEqual(which === 'water' ? 4 : 2);
    await expect.poll(() => groundMarksDrawn(page)).toBe(6);
  }
});

// Decision 256: a zone's area is washed faintly on shown land wherever its outline shows, and the wash goes with it. Read from the map's own
// numbers (marksNow: the points of the land the wash tints now, and how far it has come up; stats: the washes drawn), not from pixels.
test('a zone’s area is washed while its outline shows, and the wash goes with the outline', async ({ page }) => {
  await start(page, 'en', `&hex=${HOME_WOOD}&zoom=0.62`);
  const wash = (): Promise<{ points: number; level: number; drawn: number; strokes: number }> =>
    page.evaluate(() => {
      const view = (window as unknown as Window).__tevahMap;
      const m = view?.marksNow();
      return { points: m?.zoneWash ?? -1, level: m?.washLevel ?? -1, drawn: view?.stats().zoneWash ?? -1, strokes: m?.zoneStrokes ?? -1 };
    });
  expect(await wash()).toEqual({ points: 0, level: 0, drawn: 0, strokes: 0 });
  const centre = rt.centreOf(HOME_WOOD);
  const reachMm = rt.zoneReachOf('feller');
  expect(reachMm, 'a feller works in a zone').not.toBeNull();
  await page.evaluate((zone) => (window as unknown as Window).__tevahMap?.setZoneMark(zone), { centre: { x: centre.x, y: centre.y }, reachMm: reachMm ?? 0 });
  // A wood of the home valley, explored at the start: a good part of a zone of 50 m (some 2 000 points 2 m apart) lies on shown land
  // (999 points at the start of seed 12, step 37).
  await expect.poll(async () => (await wash()).level).toBe(1);
  const shown = await wash();
  expect(shown.points).toBeGreaterThan(500);
  expect(shown.drawn).toBe(1);
  expect(shown.strokes).toBeGreaterThanOrEqual(1);
  await page.evaluate(() => (window as unknown as Window).__tevahMap?.setZoneMark(null));
  await expect.poll(wash).toEqual({ points: 0, level: 0, drawn: 0, strokes: 0 });
});
