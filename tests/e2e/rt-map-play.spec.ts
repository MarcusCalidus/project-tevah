import type { Page } from '@playwright/test';
import { getMap, rt } from '../../src/sim/index.ts';
import type { RtPoint } from '../../src/sim/index.ts';
import { rtRoleRefusalKey } from '../../src/i18n/rt-keys.ts';
import type { RtRoleRefusal } from '../../src/sim/index.ts';
import { expect, languages, test } from './fixtures.ts';
import { expectLayout } from './hud-helpers.ts';
import { closeEvents, closePanel, dispatch, expectTargets, openFromStrip, openRt, panel, play, readCommission, screen, side, stepToAlert, stepUntil, text, tile } from './rt-helpers.ts';
import type { Window as RtWindow } from './rt-helpers.ts';

/**
 * Step 29b: the map joined to the play screen of the game in real time behind `?rt=1`. A member is chosen by a tap on the figure, a zone
 * and a place to explore are chosen on the map by a tap and from the keyboard, the simulation's check says yes or names its refusal, the
 * question for land under threat is asked as for a listed place, an alert's recall works with the map shown, and a covering screen leaves
 * the one map alive. Runs where rt-play.spec runs, in English and German. No test waits for real time: the game is stepped by the hook.
 */

interface Figure {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}
interface MapHook {
  rtFigures(): readonly Figure[];
  screenOfPoint(point: RtPoint): { x: number; y: number; visible: boolean } | null;
  pickPoint(clientX: number, clientY: number): { point: RtPoint; hex: number } | null;
  marksNow(): { member: RtPoint | null; follows: string | null; zone: { centre: RtPoint; reachMm: number } | null; aim: RtPoint | null };
}
type Window = RtWindow & { __tevahMap?: MapHook };

/** An explored wood of the home valley at the start of seed 12, which a feller may take with no question (found through the engine). */
const HOME_WOOD = 249;
/** The wood along the lower river that the alert of seed 12 names (rt-helpers: SEED). */
const RIVER_WOOD = 350;

// The map is drawn by WebGL (by the processor on CI): these tests take longer than the screen's alone.
test.describe.configure({ timeout: 120_000 });

const touch = (): boolean => test.info().project.use.hasTouch === true;

/** A tap where a finger or the mouse would make it. */
async function tapAt(page: Page, x: number, y: number): Promise<void> {
  if (touch()) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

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

const memberOf = (page: Page, id: string) => page.evaluate((m) => (window as unknown as Window).__tevahRt?.view()?.members.find((x) => x.id === m) ?? null, id);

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
      // Choosing on the map: the line says how, and a refused point gives no role.
      await side(page).locator('[data-focus="list-pick"]').click();
      await expect(side(page).locator('.rt-pick-hint')).toBeVisible();
      await expect(side(page).locator('.rt-pick-hint')).toContainText(text(lang, 'ui.rt.pick.keys'));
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
      // A list's entry with the focus shows on the map where it aims, and the zone it would take in.
      await side(page).locator('[data-focus="member-place"]').click();
      const first = side(page).locator('.rt-places .rt-choice').first();
      await first.focus();
      await expect.poll(() => page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow().aim)).not.toBeNull();
      const marks = await page.evaluate(() => (window as unknown as Window).__tevahMap?.marksNow());
      expect(marks?.zone?.reachMm).toBe(rt.zoneReachOf('feller'));
      expect(marks?.zone?.centre).toEqual(marks?.aim);
      await expectTargets(page, `${lang}: a list with the map`);
    });

    test('a zone is chosen from the keyboard: the arrows move the aim, the live region says what the check answers, Enter takes it', async ({ page }) => {
      await start(page, lang, `&hex=${HOME_WOOD}&zoom=0.3`);
      await tile(page, 'ham').click();
      await side(page).locator('[data-focus="role:feller"]').click();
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
      // By a tap.
      await tile(page, 'japheth').click();
      await side(page).locator('[data-focus="role:feller"]').click();
      await side(page).locator('[data-focus="list-pick"]').click();
      const threatened = await spot(page, { member: 'japheth', role: 'feller', answer: 'consent' });
      // Where the window is a narrow strip (an iPad's Slide Over), the panels leave no land of the map free to tap while a list is open:
      // there the keyboard's way is the one tested, and the report of step 29b names it.
      if (!['tablet-slide-over'].includes(test.info().project.name)) expect(threatened, 'a wood under threat in view').not.toBeNull();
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
      // The alert's recall from its notice, with the map shown: everybody it names is called home.
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(side(page)).toBeHidden();
      const notice = page.locator('.rt-notice[data-notice="alert:lower_river"]');
      await notice.locator('.btn-primary').click();
      await expect.poll(async () => (await memberOf(page, 'shem'))?.recalled).toBe(true);
      await mapReady(page);
    });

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
