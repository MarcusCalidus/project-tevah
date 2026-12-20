import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RtController, RtControllerAction, TickedEvent } from '../../../src/app/rt-interface.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import { FAILURE_HEADLINE_KEY, seasonKey, sectionKey, unityKey } from '../../../src/i18n/keys.ts';
import { DESIGN_PARAMETERS, SEASONS, getMap, rt } from '../../../src/sim/index.ts';
import { explorePlaces, zonePlaces } from '../../../src/ui/rt/places.ts';
import { rtRoleRefusalKey } from '../../../src/i18n/rt-keys.ts';
import type { RtRoleRefusal } from '../../../src/sim/index.ts';
import type { RtPoint, RtView } from '../../../src/sim/index.ts';
import { SAVE_3, harness, started, stepThrough, stepUntil } from '../app/rt/helpers.ts';
import type { Harness } from '../app/rt/helpers.ts';
import { fakeDocument, installFakeDom, pressKey, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * The play screen of the game in real time (src/ui/rt/screen.ts) on a stand-in document (fake-dom.ts), driven by the real controller on
 * the controller's test harness: built once, updated in place while time runs, so that the focus, a scrolled card and an open panel
 * survive every tick. screen.ts is type-checked with the DOM's types (tsconfig.app.json); the unit tests' project has none, so the module
 * is loaded from a computed address and typed here by hand.
 */
interface ScreenModule {
  mountRtScreen(host: unknown, deps: { controller: RtController; size: () => { width: number; height: number }; map?: unknown }): { root: FakeElement; dispose(): void };
}
const MODULE = '../../../src/ui/rt/screen.ts';
let mountRtScreen: ScreenModule['mountRtScreen'];
/** What the notices' module tells of itself (src/ui/rt/notices.ts, loaded as the screen is). */
interface NoticesModule {
  MAX_PLAIN: number;
  eventNoticeId(e: TickedEvent): string;
}
const NOTICES = '../../../src/ui/rt/notices.ts';
let MAX_PLAIN: number;
let eventNoticeId: NoticesModule['eventNoticeId'];
beforeAll(async () => {
  installFakeDom();
  ({ mountRtScreen } = (await import(/* @vite-ignore */ MODULE)) as ScreenModule);
  ({ MAX_PLAIN, eventNoticeId } = (await import(/* @vite-ignore */ NOTICES)) as NoticesModule);
});

let h: Harness;
let controller: RtController;
let root: FakeElement;
let dispose: () => void;
/** The screen as mounted last (its `setClosing` and `setActive`, which the shell calls). */
let mountedScreen: { root: FakeElement; dispose(): void };
/** The window's size, changed by a test to see another layout. */
let windowSize = { width: 1440, height: 900 };

/** Mounts the screen on a controller (and a map's port, if given). */
function mount(map?: unknown): void {
  const host = fakeDocument.createElement('div');
  fakeDocument.body.append(host);
  mountedScreen = mountRtScreen(host, { controller, size: () => windowSize, ...(map ? { map } : {}) });
  ({ root, dispose } = mountedScreen);
}

beforeEach(async () => {
  installFakeDom();
  setLanguage('en');
  windowSize = { width: 1440, height: 900 };
  h = harness();
  controller = await started(h, 12);
  mount();
});

afterEach(() => {
  dispose();
  controller.dispose();
  removeFakeDom();
});

const q = (selector: string): FakeElement => {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`nothing matches ${selector}`);
  return node;
};
/** Lets the promises of a click (an action sent to the controller) settle. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
/** A panel's own button that closes it (or reads the commission on), beside whatever else it offers. */
const CLOSE = '.rt-overlay [data-focus="panel-close"], .rt-overlay [data-focus="commission-next"]';
/** Closes the panel that stands with its own button, until none stands. */
async function closePanels(): Promise<void> {
  for (let i = 0; i < 10 && root.dataset['panel']; i++) {
    q(CLOSE).click();
    await settle();
  }
  expect(root.dataset['panel']).toBe('');
}

describe('at tick 0', () => {
  it('shows the commission over the screen, the family, unity as a word and why the game is paused', () => {
    expect(root.dataset['panel']).toBe('commission');
    expect(root.querySelectorAll('.rt-member')).toHaveLength(8);
    const unity = q('.hud-unity b').textContent;
    expect(unity).toBe(t(unityKey(controller.view()!.unity)));
    // Unity is a word: no number anywhere in its button or in the card it opens.
    q('.hud-unity').click();
    expect(q('.hud-unity').textContent).not.toMatch(/\d/);
    expect(q('.hud-popover-host').textContent).not.toMatch(/\d/);
    // Nor in what a screen reader reads of them: no attribute of words holds a number.
    for (const node of [q('.hud-unity'), ...q('.hud-unity').all(), q('.hud-popover-host'), ...q('.hud-popover-host').all()]) {
      for (const [name, value] of node.attributes) {
        if (name.startsWith('aria-') || name === 'title' || name === 'alt' || name.startsWith('data-')) expect(`${name}=${value}`).not.toMatch(/=.*\d/);
      }
      expect(node.title).not.toMatch(/\d/);
    }
    expect(q('.rt-why').textContent).toBe(t('ui.rt.paused.start'));
    expect(controller.clock().running).toBe(false);
  });
});

describe('updates in place', () => {
  it('keeps every node, the focus, an open panel and its scroll place through 600 ticks of time', async () => {
    await closePanels();
    await controller.step(1);
    await settle();
    await closePanels();
    // Shem's panel, scrolled down, with the focus on one of its buttons.
    q('.rt-member[data-member="shem"]').click();
    await settle();
    const body = q('.rt-side .rt-side-body');
    body.scrollTop = 120;
    const button = q('.rt-side [data-focus="role:feller"]');
    button.focus();
    const before = new Set(root.all());
    await controller.dispatch({ type: 'set_speed', speed: 4 });
    await controller.dispatch({ type: 'resume' });
    await settle();
    const started = controller.view()?.tick ?? 0;
    let frames = 0;
    let timeCalls = 0;
    const stop = controller.subscribeTime(() => timeCalls++);
    while ((controller.view()?.tick ?? 0) < started + 600 && frames < 5000) {
      h.advance(100);
      frames++;
    }
    stop();
    expect((controller.view()?.tick ?? 0) - started).toBeGreaterThanOrEqual(600);
    expect(controller.clock().running).toBe(true);
    expect(timeCalls).toBeGreaterThan(100);
    // No node of the screen was built again: each that stood before still stands where it stood (notices may have come beside them).
    const gone = [...before].filter((node) => !root.contains(node));
    expect(gone.map((node) => node.className)).toEqual([]);
    expect(fakeDocument.activeElement).toBe(button);
    expect(body.scrollTop).toBe(120);
    expect(q('.rt-side').hidden).toBe(false);
    expect(q('.rt-member[data-member="shem"]').getAttribute('aria-pressed')).toBe('true');
    // The time bar says the time in words that changed in place.
    expect(q('.rt-calendar .visually-hidden').textContent).toContain(t('ui.hud.year', { year: 1 }).split(' ')[0] ?? '');
  });
});

describe('the keyboard', () => {
  it('Space pauses and resumes with the focus on no control, 1 to 3 choose a speed, and Escape closes and gives the focus back', async () => {
    await closePanels();
    await controller.step(1);
    await settle();
    await closePanels();
    fakeDocument.activeElement = fakeDocument.body;
    pressKey('3');
    await settle();
    expect(controller.clock().speed).toBe(4);
    expect(controller.clock().running).toBe(false);
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(true);
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(false);
    expect(controller.clock().pausedBy.map((p) => p.cause)).toEqual(['player']);
    // Space on a button is the button's.
    const tile = q('.rt-member[data-member="ham"]');
    tile.focus();
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(false);
    tile.click();
    await settle();
    expect(q('.rt-side').hidden).toBe(false);
    expect(root.dataset['side']).toBe('member');
    pressKey('Escape');
    await settle();
    expect(root.dataset['side']).toBe('');
    expect(fakeDocument.activeElement).toBe(tile);
  });
});

describe('the season in a few lines', () => {
  it('stands when the game paused at a season\'s end, holds no count, and closing it does not start time', async () => {
    await closePanels();
    await controller.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    let left = rt.SEASON_TICKS + 100;
    while (left > 0 && !controller.clock().pausedBy.some((p) => p.cause === 'season_end')) {
      const result = await controller.step(left);
      left -= result.ran;
      if (result.ran === 0) break;
    }
    await settle();
    // The event's panel of the first tick stands first; then the season's.
    for (let i = 0; i < 5 && root.dataset['panel'] === 'event'; i++) {
      q(CLOSE).click();
      await settle();
    }
    expect(root.dataset['panel']).toBe('season');
    const lines = root.querySelectorAll('.rt-season-lines li').map((li) => li.textContent);
    expect(lines.length).toBeGreaterThan(0);
    expect(new Set(lines).size).toBe(lines.length);
    for (const line of lines) expect(line).not.toMatch(/\d/);
    q(CLOSE).click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    expect(controller.clock().running).toBe(false);
  });
});

/** Lets the controller run at speed 4 for `ticks` ticks of the harness's time (stops early at a pause). */
async function run(ticks: number): Promise<void> {
  await controller.dispatch({ type: 'set_speed', speed: 4 });
  await controller.dispatch({ type: 'resume' });
  await settle();
  const from = controller.view()?.tick ?? 0;
  for (let frames = 0; (controller.view()?.tick ?? 0) < from + ticks && controller.clock().running && frames < 5000; frames++) h.advance(100);
  await settle();
}

/** Past the commission and the first tick's panel, paused. */
async function ready(): Promise<void> {
  await closePanels();
  await controller.step(1);
  await settle();
  await closePanels();
}

/** A map's port that draws nothing (as the screen's own `noMap`, src/ui/rt/ctx.ts, which the unit tests' project cannot load). */
const noMap = () => ({
  setView: () => undefined,
  markMember: () => undefined,
  markZone: () => undefined,
  markAim: () => undefined,
  canPick: false,
  pickPoint: (): Promise<RtPoint | null> => Promise.resolve(null),
  cancelPick: () => undefined,
  moveTo: () => undefined,
  holdTurn: () => undefined,
  yaw: 0,
  facingNorth: true,
  turnNorth: () => undefined,
  onCameraChanged: () => () => undefined,
  dispose: () => undefined,
});

const live = (): string => q('[data-live="rt"]').textContent;

/**
 * Seed 12 to its alert along the lower river (with step 22b's values, at the end of the sixth season, tick 3600): four work the fields,
 * Ham explores towards the river, and Shem fells in a wood there (hex 350), so the alert names him. Found through the controller: a
 * survey of seeds 1 to 60 with this household over twelve seasons (seeds 5, 14, 28, 32, 33, 42, 51, 52 and 57 bring the same alert).
 */
async function toAlert(): Promise<void> {
  await ready();
  for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await controller.dispatch({ type: 'set_role', member, role: 'farmer' });
  const lower = rt.centreOf(254);
  await controller.dispatch({ type: 'order', member: 'ham', order: { kind: 'explore', x: lower.x, y: lower.y } });
  await stepUntil(controller, () => false, 200);
  await settle();
  await closePanels();
  expect((await controller.dispatch({ type: 'set_role', member: 'shem', role: 'feller', zone: rt.centreOf(350) })).ok).toBe(true);
  await stepUntil(controller, (pause) => pause.cause === 'alert', 8 * rt.SEASON_TICKS);
  await settle();
  const named = controller.view()?.alerts.some((alert) => alert.members.length > 0) ?? false;
  expect(named, `seed 12 no longer brings an alert that names a member by tick ${8 * rt.SEASON_TICKS}: find another seed`).toBe(true);
}

describe('the commission', () => {
  it('is not closed by Escape: it is read to its end', async () => {
    expect(root.dataset['panel']).toBe('commission');
    const first = q('.rt-overlay .sheet-title').textContent;
    pressKey('Escape');
    await settle();
    expect(root.dataset['panel']).toBe('commission');
    expect(q('.rt-overlay .sheet-title').textContent).toBe(first);
  });
});

describe('a failure (rules section 13)', () => {
  it('can be answered by staying where the game went back to: the panel closes, the game stays paused there, and Space resumes it', async () => {
    await ready();
    // Nobody works the fields: the food runs out (seed 12: at the end of the fifth season).
    await stepUntil(controller, (pause) => pause.cause === 'failure', 8 * rt.SEASON_TICKS);
    await settle();
    expect(controller.failure()?.failure.id).toBe('food_out');
    expect(root.dataset['panel']).toBe('failure');
    // Escape is no way on: the panel stands, the failure is held, the game paused.
    pressKey('Escape');
    await settle();
    expect(root.dataset['panel']).toBe('failure');
    expect(controller.failure()).not.toBeNull();
    expect(controller.clock().running).toBe(false);
    const tick = controller.view()?.tick;
    expect(q('.rt-overlay .sheet-foot button').dataset['focus']).toBe('restore:stay');
    q('.rt-overlay [data-focus="restore:stay"]').click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    expect(controller.clock().running).toBe(false);
    expect(controller.view()?.tick).toBe(tick);
    const view = controller.view() as RtView;
    expect(live()).toContain(t('ui.rt.failure.now_at', { year: view.year, season: t(seasonKey(view.season)) }));
    fakeDocument.activeElement = fakeDocument.body;
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(true);
    expect(controller.failure()).toBeNull();
  });
});

describe('the live region', () => {
  it('says a pause by the player each time, that the game runs again once in a word, and never that time passes', async () => {
    await ready();
    await controller.dispatch({ type: 'resume' });
    await settle();
    expect(live()).toBe(t('ui.rt.live.resumed'));
    await controller.dispatch({ type: 'pause' });
    await settle();
    expect(live()).toBe(t('ui.rt.paused.player'));
    // A second pause at the same tick is said again.
    await controller.dispatch({ type: 'resume' });
    await settle();
    await controller.dispatch({ type: 'pause' });
    await settle();
    expect(live()).toBe(t('ui.rt.paused.player'));
    // While time runs, nothing of the calendar or of the season's progress is said.
    await controller.dispatch({ type: 'set_speed', speed: 4 });
    await controller.dispatch({ type: 'resume' });
    await settle();
    const said = new Set<string>();
    const from = controller.view()?.tick ?? 0;
    for (let frames = 0; (controller.view()?.tick ?? 0) < from + 280 && controller.clock().running && frames < 5000; frames++) {
      h.advance(100);
      await new Promise((resolve) => setTimeout(resolve, 0));
      said.add(live());
    }
    const seasons = SEASONS.map((season) => t(seasonKey(season)));
    for (const text of said) {
      expect(text).not.toMatch(/\d/);
      for (const season of seasons) expect(text).not.toContain(season);
    }
  });

  it('says what came and the pause it caused in one moment, both, the alert first', async () => {
    await toAlert();
    const text = live();
    const alert = t('ui.report.region_threatened', { region_in: t('region.lower_river.in') });
    const pause = t('ui.rt.paused.alert', { region_in: t('region.lower_river.in') });
    expect(text).toContain(alert);
    expect(text).toContain(pause);
    expect(text.indexOf(alert)).toBeLessThan(text.indexOf(pause));
    await closePanels();
    // The call home is offered only to a member the alert names.
    q('.rt-member[data-member="japheth"]').click();
    await settle();
    expect(q('.rt-side .rt-recall').hidden).toBe(true);
    q('.rt-member[data-member="shem"]').click();
    await settle();
    expect(q('.rt-side .rt-recall').hidden).toBe(false);
    // An upright tablet: the open card hides the notices, so the alert that names Shem stands in the card.
    expect(q('.rt-side .rt-side-alerts').hidden).toBe(false);
    windowSize = { width: 820, height: 1180 };
    await controller.dispatch({ type: 'set_speed', speed: 2 });
    await settle();
    expect(root.dataset['layout']).toBe('mid');
    const named = root.querySelectorAll('.rt-side .rt-side-alerts .rt-named-member');
    expect(named.map((node) => node.textContent)).toEqual([t('member.shem')]);
    named[0]?.click();
    await settle();
    expect(q('.rt-side .rt-side-head .hud-h').textContent).toBe(t('member.shem'));
  });
});

describe('a list of places', () => {
  it('offers choosing on the map only where the map can pick, and closing the list or Escape ends a picking under way', async () => {
    await ready();
    q('.rt-member[data-member="shem"]').click();
    await settle();
    q('.rt-side [data-focus="role:feller"]').click();
    await settle();
    expect(root.querySelector('.rt-side [data-focus="list-pick"]')).toBeNull();
    dispose();
    let cancelled = 0;
    let picking: ((point: RtPoint | null) => void) | null = null;
    const port = {
      ...noMap(),
      canPick: true,
      pickPoint: () => new Promise<RtPoint | null>((resolve) => (picking = resolve)),
      cancelPick: () => {
        cancelled++;
        picking?.(null);
      },
    };
    mount(port);
    // (A screen mounted anew shows the panels of the pauses that stand again.)
    await closePanels();
    q('.rt-member[data-member="shem"]').click();
    await settle();
    q('.rt-side [data-focus="role:feller"]').click();
    await settle();
    q('.rt-side [data-focus="list-pick"]').click();
    await settle();
    expect(picking).not.toBeNull();
    pressKey('Escape');
    await settle();
    expect(cancelled).toBe(1);
    expect(root.querySelector('.rt-side [data-focus="list-pick"]')).toBeNull();
  });

  it('while a place is picked from the keyboard, the check’s answer is said when it changes, not on every step that keeps it', async () => {
    await ready();
    let aimed: ((point: RtPoint) => void) | null = null;
    dispose();
    mount({
      ...noMap(),
      canPick: true,
      pickPoint: (options?: { aimed?: (point: RtPoint) => void }) => {
        aimed = options?.aimed ?? null;
        return new Promise<RtPoint | null>(() => undefined);
      },
    });
    await closePanels();
    await openList('shem', 'role:feller');
    q('.rt-side [data-focus="list-pick"]').click();
    await settle();
    expect(aimed).not.toBeNull();
    const say = aimed as unknown as (point: RtPoint) => void;
    // Points the check answers alike: two that fit, two refused for one reason, one refused for another (found through the controller).
    const answers = new Map<string, RtPoint[]>();
    for (const hex of getMap().hexes) {
      const point = rt.centreOf(hex.index);
      const check = controller.checkRole('shem', 'feller', point);
      if (!check || (check.ok && check.consentFor.length > 0)) continue;
      const answer = check.ok ? 'fits' : check.reason;
      answers.set(answer, [...(answers.get(answer) ?? []), point]);
    }
    const fits = answers.get('fits') ?? [];
    const refusals = [...answers.entries()].filter(([answer, points]) => answer !== 'fits' && points.length >= 2);
    const other = [...answers.keys()].find((answer) => answer !== 'fits' && answer !== refusals[0]?.[0]);
    expect(fits.length).toBeGreaterThanOrEqual(2);
    expect(refusals.length).toBeGreaterThanOrEqual(1);
    expect(other).toBeDefined();
    const [reason, refused] = refusals[0] as [string, RtPoint[]];
    const clear = (): void => void (q('[data-live="rt"]').textContent = '');
    const step = async (point: RtPoint): Promise<string> => {
      clear();
      say(point);
      await settle();
      return live();
    };
    expect(await step(fits[0] as RtPoint)).toBe(t('ui.rt.pick.fits'));
    expect(await step(fits[1] as RtPoint)).toBe('');
    expect(await step(refused[0] as RtPoint)).toBe(t(rtRoleRefusalKey(reason as RtRoleRefusal)));
    expect(await step(refused[1] as RtPoint)).toBe('');
    expect(await step((answers.get(other as string) ?? [])[0] as RtPoint)).toBe(t(rtRoleRefusalKey(other as RtRoleRefusal)));
    expect(await step(fits[1] as RtPoint)).toBe(t('ui.rt.pick.fits'));
    expect(await step(fits[0] as RtPoint)).toBe('');
  });

  it('measures the free map once after the window has settled, ends a picking where it is no longer free, and says so once', async () => {
    await ready();
    let cancelled = 0;
    let picking: ((point: RtPoint | null) => void) | null = null;
    dispose();
    mount({
      ...noMap(),
      canPick: true,
      pickPoint: () => new Promise<RtPoint | null>((resolve) => (picking = resolve)),
      cancelPick: () => {
        cancelled++;
        picking?.(null);
        picking = null;
      },
    });
    await closePanels();
    await openList('shem', 'role:feller');
    // The stage as a browser would lay it out: 320 px a side, so a measure tries 20 by 20 points; the map in it takes every tap, or none.
    const stage = q('.rt-stage');
    const mapNode = fakeDocument.createElement('div');
    stage.append(mapNode);
    stage.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 320, right: 320, width: 320, height: 320 });
    let tried = 0;
    let free = true;
    const doc = fakeDocument as unknown as { elementFromPoint?: (x: number, y: number) => unknown };
    doc.elementFromPoint = () => {
      tried++;
      return free ? mapNode : null;
    };
    const win = (globalThis as unknown as { window: { dispatchEvent(event: { type: string }): void } }).window;
    // The list's own measure, at the next change of the screen (once for the list).
    await controller.dispatch({ type: 'set_speed', speed: 2 });
    await settle();
    expect(tried).toBe(400);
    expect(root.dataset['mapFree']).toBe('1');
    tried = 0;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // Ten resize events, 50 ms apart (a drag of the window's edge): nothing is measured until 150 ms after the last, then once.
      for (let i = 0; i < 10; i++) {
        win.dispatchEvent({ type: 'resize' });
        vi.advanceTimersByTime(50);
      }
      expect(tried).toBe(0);
      vi.advanceTimersByTime(99);
      expect(tried).toBe(0);
      vi.advanceTimersByTime(1);
      expect(tried).toBe(400);
      expect(root.dataset['mapFree']).toBe('1');
      // A picking under way; then the window changes and the map is covered: the picking ends, and that is said once.
      q('.rt-side [data-focus="list-pick"]').click();
      expect(picking).not.toBeNull();
      for (let i = 0; i < 3; i++) await Promise.resolve();
      q('[data-live="rt"]').textContent = '';
      free = false;
      win.dispatchEvent({ type: 'resize' });
      vi.advanceTimersByTime(150);
      expect(root.dataset['mapFree']).toBe('0');
      expect(cancelled).toBe(1);
      for (let i = 0; i < 5; i++) await Promise.resolve();
      expect(live()).toBe(t('ui.rt.pick.ended'));
      q('[data-live="rt"]').textContent = '';
      win.dispatchEvent({ type: 'resize' });
      vi.advanceTimersByTime(150);
      for (let i = 0; i < 5; i++) await Promise.resolve();
      expect(cancelled).toBe(1);
      expect(live()).toBe('');
      // With no list open, a resize measures nothing.
      q('.rt-side [data-focus="list-back"]').click();
      const before = tried;
      win.dispatchEvent({ type: 'resize' });
      vi.advanceTimersByTime(500);
      expect(tried).toBe(before);
    } finally {
      vi.useRealTimers();
      delete doc.elementFromPoint;
    }
  });

  it('hands the map its test for something over the screen: true under a panel over the game, false once it closes', async () => {
    let test: (() => boolean) | null = null;
    dispose();
    mount({ ...noMap(), coveredBy: (fn: () => boolean) => ((test = fn), () => undefined) });
    expect(test).not.toBeNull();
    const covered = test as unknown as () => boolean;
    // The commission's panel stands at the start.
    expect(root.dataset['panel']).not.toBe('');
    expect(covered()).toBe(true);
    await closePanels();
    expect(root.dataset['panel']).toBe('');
    expect(covered()).toBe(false);
    q('.rt-member[data-member="ham"]').click();
    await settle();
    expect(covered()).toBe(false);
  });

  it('shows the compass over a map and none without one; holds the map\'s turn under a panel, the closing and another screen, and lets it go once it is free', async () => {
    // Without a map (the screen's own stand-in) there is no compass.
    expect(root.querySelectorAll('.hud-compass')).toHaveLength(0);
    dispose();
    const held: boolean[] = [];
    mount({ ...noMap(), holdTurn: (on: boolean) => held.push(on) });
    expect(root.querySelectorAll('.hud-compass')).toHaveLength(1);
    // The commission's panel stands at the start: the turn is held.
    expect(root.dataset['panel']).not.toBe('');
    expect(held.at(-1)).toBe(true);
    await closePanels();
    expect(held.at(-1)).toBe(false);
    const screen = (mountedScreen as unknown as { setClosing(on: boolean): void; setActive(on: boolean): void });
    screen.setClosing(true);
    expect(held.at(-1)).toBe(true);
    screen.setClosing(false);
    expect(held.at(-1)).toBe(false);
    screen.setActive(false);
    expect(held.at(-1)).toBe(true);
    screen.setActive(true);
    expect(held.at(-1)).toBe(false);
  });

  it('asks the controller again on every change but time, not only now and then while time runs', async () => {
    await ready();
    q('.rt-member[data-member="ham"]').click();
    await settle();
    q('.rt-side [data-focus="order:explore"]').click();
    await settle();
    const list = q('.rt-side .rt-places');
    let asked = 0;
    const checkOrder = controller.checkOrder.bind(controller);
    (controller as { checkOrder: RtController['checkOrder'] }).checkOrder = (member, order) => {
      asked++;
      return checkOrder(member, order);
    };
    await controller.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    await settle();
    expect(root.contains(list)).toBe(true);
    expect(asked).toBeGreaterThanOrEqual(list.querySelectorAll('.rt-choice').length);
  });

  it('asks before a zone in land under threat, with a heading of its own and Yes and No as equals, and the yes sets it', async () => {
    await toAlert();
    // A wood along the threatened lower river, picked on the map (the list's woods there reach into safe land, so they need no yes).
    dispose();
    const wood = rt.centreOf(350);
    mount({ ...noMap(), canPick: true, pickPoint: () => Promise.resolve(wood) });
    await closePanels();
    const check = controller.checkRole('japheth', 'feller', wood);
    // The question names exactly the regions the controller gives the yes for.
    expect(check?.ok === true && check.consentFor).toEqual(['lower_river']);
    q('.rt-member[data-member="japheth"]').click();
    await settle();
    q('.rt-side [data-focus="role:feller"]').click();
    await settle();
    q('.rt-side [data-focus="list-pick"]').click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    expect(q('.rt-overlay .sheet-title').textContent).toBe(t('ui.rt.confirm.title'));
    expect(root.querySelectorAll('.rt-overlay .rt-question-line').map((line) => line.textContent)).toEqual([
      t('ui.rt.confirm.region_under_threat', { region_in: t('region.lower_river.in') }),
      t('ui.rt.confirm.only_with_yes'),
      t('ui.rt.confirm.send_there', { member: t('member.japheth') }),
    ]);
    expect(root.querySelectorAll('.rt-overlay .sheet-foot .btn-primary')).toEqual([]);
    // The question stands while time runs, and is kept in place.
    const before = new Set(q('.rt-overlay').all());
    await run(20);
    expect([...before].filter((node) => !root.contains(node))).toEqual([]);
    await controller.dispatch({ type: 'pause' });
    await settle();
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    // The yes went with the action: the controller took it (without it, the zone would be refused).
    const japheth = controller.view()?.members.find((m) => m.id === 'japheth');
    expect([japheth?.role, japheth?.zone]).toEqual(['feller', wood]);
    expect(root.dataset['panel']).toBe('');
    expect(q('.rt-notices .rt-refusal').hidden).toBe(true);
  });
});

describe('the yes for land under threat is the controller\'s to ask for', () => {
  it('a wood of the threatened region whose land reaches into safe land needs no yes: no question, the zone is set at once', async () => {
    await toAlert();
    await closePanels();
    const view = controller.view() as RtView;
    // The list's places in the lower river: each group of woods there reaches into land of a safe region (seed 12, the engine's answer).
    const places = zonePlaces(view, 'feller');
    const index = places.findIndex((place) => place.point && getMap().hexes[rt.hexAt(place.point)]?.region === 'lower_river');
    expect(index, 'a wood of the lower river in the list').toBeGreaterThanOrEqual(0);
    const place = places[index]!;
    const check = controller.checkRole('japheth', 'feller', place.point);
    expect(check?.ok === true && check.consentFor).toEqual([]);
    q('.rt-member[data-member="japheth"]').click();
    await settle();
    q('.rt-side [data-focus="role:feller"]').click();
    await settle();
    root.querySelectorAll('.rt-side .rt-places .rt-choice')[index]?.click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    const japheth = controller.view()?.members.find((m) => m.id === 'japheth');
    expect([japheth?.role, japheth?.zone]).toEqual(['feller', place.point]);
  });
});

describe('notices', () => {
  it('of an event says its line when it comes, and stays through the next season until it is dismissed', async () => {
    await ready();
    // Seed 12: the first season's last tick threatens the upper river and tells unity in a word, in one moment; the next season begins.
    await stepThrough(controller, rt.SEASON_TICKS - (controller.view()?.tick ?? 0));
    await settle();
    expect(controller.view()?.season).toBe('growing');
    const notice = q('.rt-notice.is-event');
    const line = notice.querySelector('.t')?.textContent ?? '';
    expect(line).not.toBe('');
    expect(live()).toContain(line);
    expect(live()).toContain(t('ui.report.region_threatened', { region_in: t('region.upper_river.in') }));
    await stepThrough(controller, 20);
    await settle();
    expect(root.contains(notice)).toBe(true);
    notice.querySelectorAll('button').at(-1)?.click();
    await settle();
    expect(root.querySelector('.rt-notice.is-event')).toBeNull();
  });

  it("the carried-over game's switch sets the pause at a season's end, and its button dismisses it", async () => {
    dispose();
    controller.dispose();
    h = harness({ campaignText: SAVE_3 });
    controller = await started(h);
    mount();
    await settle();
    const notice = q('.rt-notice[data-notice="carried"]');
    const toggle = notice.querySelector('[aria-pressed]');
    expect(toggle?.getAttribute('aria-pressed')).toBe(String(controller.options().pause_at_season_end));
    const was = controller.options().pause_at_season_end;
    toggle?.click();
    await settle();
    expect(controller.options().pause_at_season_end).toBe(!was);
    expect(q('.rt-notice[data-notice="carried"] [aria-pressed]').getAttribute('aria-pressed')).toBe(String(!was));
    q('.rt-notice[data-notice="carried"] .btn-primary').click();
    await settle();
    expect(controller.rtNotice()).toBeNull();
    expect(root.querySelector('.rt-notice[data-notice="carried"]')).toBeNull();
  });

  it('the screen keeps its nodes in place through work and carrying, with the drawer, a list or a card over the strip open', async () => {
    await ready();
    // The design as commanded, so that the ark site wants logs; a feller and a hauler in one wood, a hewer at the site.
    for (const section of new Set(DESIGN_PARAMETERS.map((p) => p.section))) {
      const values = Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => [p.id, p.commanded]));
      expect((await controller.dispatch({ type: 'set_design', section, values })).ok).toBe(true);
    }
    for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await controller.dispatch({ type: 'set_role', member, role: 'farmer' });
    await controller.dispatch({ type: 'set_role', member: 'japheth', role: 'feller', zone: rt.centreOf(249) });
    await controller.dispatch({ type: 'set_role', member: 'japheth_wife', role: 'hauler', zone: rt.centreOf(249) });
    await controller.dispatch({ type: 'set_role', member: 'shem', role: 'hewer' });
    // Seed 12: the first load is fetched at about tick 1170.
    await stepUntil(controller, () => false, 1150);
    await settle();
    await closePanels();
    const states: (() => void)[] = [
      () => q('.rt-drawer-toggle').click(),
      () => {
        q('.rt-member[data-member="ham"]').click();
        q('.rt-side [data-focus="order:explore"]').click();
      },
      () => q('.hud-unity').click(),
    ];
    let carried = false;
    for (const open of states) {
      await controller.dispatch({ type: 'pause' });
      await closePanels();
      pressKey('Escape');
      pressKey('Escape');
      await settle();
      open();
      await settle();
      const before = new Set(root.all());
      await run(60);
      carried ||= controller.view()?.members.some((m) => m.load !== null) ?? false;
      const gone = [...before].filter((node) => !root.contains(node));
      expect(gone.map((node) => node.className)).toEqual([]);
      expect(root.querySelectorAll('.rt-member .rt-doing').map((node) => node.textContent).join()).not.toBe('');
    }
    // Someone carried in the run, so that the tiles' lines changed while the nodes stayed.
    expect(carried).toBe(true);
  });
});

/** Every action the screen sends to the controller, from now on. */
function recordActions(): RtControllerAction[] {
  const sent: RtControllerAction[] = [];
  const dispatch = controller.dispatch.bind(controller);
  (controller as { dispatch: RtController['dispatch'] }).dispatch = (action) => {
    sent.push(action);
    return dispatch(action);
  };
  return sent;
}
const memberOf = (id: string) => controller.view()?.members.find((m) => m.id === id);
/** The question's lines as they stand. */
const questionLines = (): string[] => root.querySelectorAll('.rt-overlay .rt-question-line').map((line) => line.textContent);
/** Opens a member's list: their tile, then the role's or the order's button. */
async function openList(member: string, focus: string): Promise<void> {
  q(`.rt-member[data-member="${member}"]`).click();
  await settle();
  q(`.rt-side [data-focus="${focus}"]`).click();
  await settle();
}
/** From the alert of seed 12 (tick 3600): Shem called home, and time on until the lower river is unsafe (tick 4800). */
async function toUnsafe(): Promise<void> {
  await toAlert();
  await closePanels();
  expect((await controller.dispatch({ type: 'recall', region: 'lower_river' })).ok).toBe(true);
  const unsafe = (): boolean => controller.view()?.regions.find((r) => r.id === 'lower_river')?.status === 'unsafe';
  for (let i = 0; i < 40 && !unsafe(); i++) await stepThrough(controller, 50);
  await settle();
  expect(unsafe(), `seed 12: the lower river is not unsafe by tick ${controller.view()?.tick}`).toBe(true);
  await closePanels();
}
/** The row of the explore list towards the south-east from home: on seed 12 that unexplored land lies along the lower river. */
const SOUTH_EAST = '.rt-side [data-focus="place:edge:se"]';

describe('a refused place in a list', () => {
  it('is marked, says why in words under it, and neither a click nor a key gives the order', async () => {
    await toUnsafe();
    const sent = recordActions();
    await openList('japheth', 'order:explore');
    const row = q(SOUTH_EAST);
    // The controller refuses that place, and the row says so.
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.classList.contains('is-refused')).toBe(true);
    const note = row.querySelector('.rt-choice-note');
    expect(note?.hidden).toBe(false);
    expect(note?.textContent).toBe(t('ui.refusal.region_unsafe'));
    // The other directions are not refused, and say nothing under them.
    const others = root.querySelectorAll('.rt-side .rt-places .rt-choice').filter((node) => node !== row);
    expect(others.length).toBeGreaterThan(0);
    for (const other of others) expect([other.getAttribute('aria-disabled'), other.querySelector('.rt-choice-note')?.hidden]).toEqual(['false', true]);
    row.click();
    row.focus();
    pressKey('Enter');
    pressKey(' ');
    await settle();
    expect(sent.filter((action) => action.type === 'order')).toEqual([]);
    expect(memberOf('japheth')?.order).toBeNull();
    expect(root.dataset['panel']).toBe('');
    expect(root.contains(row)).toBe(true);
  });
});

describe('the question on the way through a list', () => {
  it('an order towards land under threat asks with a line for the region; No gives nothing, Yes gives it with the yes', async () => {
    await toAlert();
    await closePanels();
    const sent = recordActions();
    // A place that needs no yes is sent at once, without one.
    await openList('noah_wife', 'order:explore');
    q('.rt-side [data-focus="place:edge:n"]').click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    expect(sent.filter((a) => a.type === 'order')).toHaveLength(1);
    expect('confirmed' in (sent[0] ?? {})).toBe(false);
    sent.length = 0;
    await openList('japheth', 'order:explore');
    q(SOUTH_EAST).click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    expect(questionLines()).toEqual([
      t('ui.rt.confirm.region_under_threat', { region_in: t('region.lower_river.in') }),
      t('ui.rt.confirm.only_with_yes'),
      t('ui.rt.confirm.send_there', { member: t('member.japheth') }),
    ]);
    q('.rt-overlay [data-focus="question-no"]').click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    expect(sent).toEqual([]);
    expect(memberOf('japheth')?.order).toBeNull();
    q(SOUTH_EAST).click();
    await settle();
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'order', member: 'japheth', order: { kind: 'explore' }, confirmed: true });
    expect(memberOf('japheth')?.order?.kind).toBe('explore');
  });

  it('a role\'s list asks too, where the controller gives the yes for a region, and the yes goes with the role', async () => {
    await toAlert();
    await closePanels();
    const view = controller.view() as RtView;
    const first = zonePlaces(view, 'feller')[0];
    // The controller's answer, made to ask for the lower river at the list's first wood (seed 12's woods there reach into safe land).
    const checkRole = controller.checkRole.bind(controller);
    (controller as { checkRole: RtController['checkRole'] }).checkRole = (member, role, zone) => {
      const check = checkRole(member, role, zone);
      return check?.ok && JSON.stringify(zone) === JSON.stringify(first?.point) ? { ...check, consentFor: ['lower_river'] } : check;
    };
    const sent = recordActions();
    await openList('japheth', 'role:feller');
    root.querySelectorAll('.rt-side .rt-places .rt-choice')[0]?.click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    expect(questionLines()[0]).toBe(t('ui.rt.confirm.region_under_threat', { region_in: t('region.lower_river.in') }));
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    expect(sent).toEqual([{ type: 'set_role', member: 'japheth', role: 'feller', zone: first?.point, confirmed: true }]);
  });

  it('several warners unprepared, as the controller notes it, are asked about, and the yes is no yes for a region', async () => {
    await ready();
    const checkOrder = controller.checkOrder.bind(controller);
    (controller as { checkOrder: RtController['checkOrder'] }).checkOrder = (member, order) => {
      const check = checkOrder(member, order);
      return check?.ok ? { ...check, notes: [...check.notes, 'several_warners'] } : check;
    };
    const sent = recordActions();
    await openList('ham', 'order:explore');
    q('.rt-side [data-focus="place:edge:n"]').click();
    await settle();
    expect(questionLines()).toEqual([t('ui.forecast.several_warn_unprepared'), t('ui.rt.confirm.send', { member: t('member.ham') })]);
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.type).toBe('order');
    expect('confirmed' in (sent[0] ?? {})).toBe(false);
  });

  it('asks the controller again when Yes is pressed: land that turned unsafe meanwhile is refused in words, and nothing is given', async () => {
    await toAlert();
    await closePanels();
    await openList('japheth', 'order:explore');
    q(SOUTH_EAST).click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    // Time runs on under the question: Shem comes home, and the lower river turns unsafe.
    await controller.dispatch({ type: 'recall', region: 'lower_river' });
    const unsafe = (): boolean => controller.view()?.regions.find((r) => r.id === 'lower_river')?.status === 'unsafe';
    for (let i = 0; i < 40 && !unsafe(); i++) await stepThrough(controller, 50);
    await settle();
    expect(unsafe()).toBe(true);
    const sent = recordActions();
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    // No yes for a region the controller no longer asks about: the order goes as it is, and the controller says why it is refused.
    expect(sent.every((a) => !('confirmed' in a))).toBe(true);
    expect(memberOf('japheth')?.order).toBeNull();
    expect(q('.rt-notices .rt-refusal').hidden).toBe(false);
    expect(q('.rt-notices .rt-refusal').textContent).toContain(t('ui.refusal.region_unsafe'));
  });

  it('where the regions to say yes to changed meanwhile, the question stands again with its new lines and nothing is sent', async () => {
    await toAlert();
    await closePanels();
    let regions: string[] = ['lower_river'];
    const checkOrder = controller.checkOrder.bind(controller);
    (controller as { checkOrder: RtController['checkOrder'] }).checkOrder = (member, order) => {
      const check = checkOrder(member, order);
      return check?.ok && check.consentFor.length > 0 ? { ...check, consentFor: regions as never } : check;
    };
    const sent = recordActions();
    await openList('japheth', 'order:explore');
    q(SOUTH_EAST).click();
    await settle();
    expect(questionLines()).toHaveLength(3);
    regions = ['lower_river', 'eastern_plain'];
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    expect(sent).toEqual([]);
    expect(root.dataset['panel']).toBe('question');
    // A screen reader hears that the question changed.
    expect(live()).toContain(t('ui.rt.confirm.changed'));
    expect(questionLines()).toEqual([
      t('ui.rt.confirm.region_under_threat', { region_in: t('region.lower_river.in') }),
      t('ui.rt.confirm.region_under_threat', { region_in: t('region.eastern_plain.in') }),
      t('ui.rt.confirm.only_with_yes'),
      t('ui.rt.confirm.send_there', { member: t('member.japheth') }),
    ]);
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'order', member: 'japheth', confirmed: true });
    expect(root.dataset['panel']).toBe('');
    // The order given, the list closes as it does after a question asked once: Japheth's card stands without it.
    expect(memberOf('japheth')?.order?.kind).toBe('explore');
    expect(root.querySelector('.rt-side [data-focus="list-title"]')).toBeNull();
    expect(q('.rt-side [data-focus="order:explore"]').hidden).toBe(false);
  });

  it('gives the focus back where it was: the row under the question, then the list\'s button in the card', async () => {
    await toAlert();
    await closePanels();
    q('.rt-member[data-member="japheth"]').click();
    await settle();
    const explore = q('.rt-side [data-focus="order:explore"]');
    explore.focus();
    explore.click();
    await settle();
    const row = q(SOUTH_EAST);
    row.focus();
    row.click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    q('.rt-overlay [data-focus="question-no"]').click();
    await settle();
    expect(fakeDocument.activeElement).toBe(row);
    q('.rt-side [data-focus="list-back"]').click();
    await settle();
    expect(fakeDocument.activeElement?.dataset['focus']).toBe('order:explore');
  });
});

describe('time under a question or a text', () => {
  it('the pause key pauses and resumes there, nothing else gets through, and the panel says when the game stands and offers the toggle', async () => {
    await toAlert();
    await closePanels();
    await openList('japheth', 'order:explore');
    q(SOUTH_EAST).click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    const note = q('.rt-overlay .rt-panel-time .rt-paused-note');
    const why = q('.rt-overlay .rt-panel-why');
    const toggle = q('.rt-overlay [data-focus="panel-time"]');
    expect(controller.clock().running).toBe(false);
    expect(note.hidden).toBe(false);
    // Why it stands is shown, in the time bar's words (the time bar lies under the panel).
    expect(why.hidden).toBe(false);
    expect(why.textContent).toBe(q('.rt-why').textContent);
    expect(note.textContent).toBe(t('ui.rt.panel.paused_note'));
    expect(toggle.textContent).toBe(t('ui.rt.time.resume'));
    // Space, with the focus on the question's No: time runs, the question stands.
    q('.rt-overlay [data-focus="question-no"]').focus();
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(true);
    expect(root.dataset['panel']).toBe('question');
    expect(note.hidden).toBe(true);
    expect(why.hidden).toBe(true);
    expect(toggle.textContent).toBe(t('ui.rt.time.pause'));
    // A speed's key does not get through.
    const speed = controller.clock().speed;
    pressKey(speed === 4 ? '1' : '3');
    await settle();
    expect(controller.clock().speed).toBe(speed);
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(false);
    expect(note.hidden).toBe(false);
    expect(why.hidden).toBe(false);
    expect(why.textContent).toBe(t('ui.rt.paused.player'));
    // The toggle on the panel works by pointer.
    toggle.click();
    await settle();
    expect(controller.clock().running).toBe(true);
    toggle.click();
    await settle();
    expect(controller.clock().running).toBe(false);
    expect(root.dataset['panel']).toBe('question');
    expect(memberOf('japheth')?.order).toBeNull();
  });
});

describe('a picking on the map', () => {
  it('ends when its list closes by another way (another tile, the drawer), and a late pick gives nothing', async () => {
    await ready();
    let cancelled = 0;
    let picking: ((point: RtPoint | null) => void) | null = null;
    dispose();
    mount({ ...noMap(), canPick: true, pickPoint: () => new Promise<RtPoint | null>((resolve) => (picking = resolve)), cancelPick: () => cancelled++ });
    await closePanels();
    const sent = recordActions();
    const role = memberOf('shem')?.role;
    for (const away of [() => q('.rt-member[data-member="ham"]').click(), () => q('.rt-drawer-toggle').click()]) {
      const before = cancelled;
      await openList('shem', 'role:feller');
      q('.rt-side [data-focus="list-pick"]').click();
      await settle();
      expect(picking).not.toBeNull();
      away();
      await settle();
      expect(cancelled).toBe(before + 1);
      // The map answers late anyway: Shem gets nothing, and the card stays where the player went.
      const side = JSON.stringify(root.dataset['side']);
      (picking as unknown as (point: RtPoint | null) => void)(rt.centreOf(249));
      picking = null;
      await settle();
      expect(sent).toEqual([]);
      expect(memberOf('shem')?.role).toBe(role);
      expect(memberOf('shem')?.zone).toBeNull();
      expect(JSON.stringify(root.dataset['side'])).toBe(side);
      pressKey('Escape');
      await settle();
    }
  });
});

describe('text that must stand', () => {
  it("an alert's notice says in words when the region turns unsafe", async () => {
    await toAlert();
    const alert = controller.view()?.alerts[0];
    const window = q('.rt-notices .rt-notice[data-notice="alert:lower_river"] .rt-notice-window');
    expect(window.textContent).toBe(t('ui.rt.notice.unsafe_after', { season: t(seasonKey(alert!.unsafeAfter.season)), year: alert!.unsafeAfter.year }));
  });

  it('on a phone, the short copy of each alert in the card names its region', async () => {
    await toAlert();
    await closePanels();
    // Constructed: a second alert, along the upper river, naming Japheth (seed 12 brings one alert; the controller's view is rewritten).
    const real = controller.view.bind(controller);
    (controller as { view: RtController['view'] }).view = () => {
      const view = real();
      return view && { ...view, alerts: [...view.alerts, { region: 'upper_river', members: ['japheth'], unsafeAfter: { season: 'harvest', year: 2 } }] };
    };
    windowSize = { width: 844, height: 390 };
    q('.rt-member[data-member="shem"]').click();
    await settle();
    expect(root.dataset['layout']).toBe('phone');
    expect(root.querySelectorAll('.rt-side .rt-side-alerts .rt-notice-region').map((node) => node.textContent)).toEqual([t('region.lower_river.name'), t('region.upper_river.name')]);
    // Not at the edge, where the notice's line names it.
    expect(root.querySelectorAll('.rt-notices .rt-notice-region')).toEqual([]);
  });

  it('after staying where a design that does not match took the game, the notice of the part to correct stands', async () => {
    await ready();
    await stepUntil(controller, (pause) => pause.cause === 'failure', 8 * rt.SEASON_TICKS);
    await settle();
    // Constructed: seed 12 reaches no design failure in a short run, so the held failure is read as one of the design (the controller's
    // answer rewritten here; nothing else changes).
    const real = controller.failure.bind(controller);
    (controller as { failure: RtController['failure'] }).failure = () => (real() ? { failure: { id: 'design_mismatch', params: { section: 'hull' } }, offers: [] } : null);
    await controller.dispatch({ type: 'set_speed', speed: 2 });
    await settle();
    expect(root.dataset['panel']).toBe('failure');
    expect(root.querySelector('.rt-notice[data-notice="design_fix:hull"]')).toBeNull();
    q('.rt-overlay [data-focus="restore:stay"]').click();
    await settle();
    const notice = q('.rt-notices .rt-notice[data-notice="design_fix:hull"]');
    expect(notice.querySelector('.t')?.textContent).toBe(t('ui.rt.notice.design_fix_line', { section: t(sectionKey('hull')) }));
  });

  it('the live region says that the game runs once when it starts again, not on every change of the screen while it runs', async () => {
    await ready();
    await controller.dispatch({ type: 'resume' });
    await settle();
    expect(live()).toBe(t('ui.rt.live.resumed'));
    q('[data-live="rt"]').textContent = '';
    // Changes of the screen while time runs: a speed, a tile, the drawer.
    await controller.dispatch({ type: 'set_speed', speed: 2 });
    q('.rt-member[data-member="ham"]').click();
    q('.rt-drawer-toggle').click();
    h.advance(100);
    await settle();
    expect(controller.clock().running).toBe(true);
    expect(live()).toBe('');
  });
});

describe('a notice with a text, on the screen', () => {
  it('keeps its place while its text is unopened; once opened through its button and closed, it gives way as any other', async () => {
    await ready();
    // The events come through the controller's own seam, as the engine sends them: one with a text (the smith's offer), then more
    // plain ones than the column holds (constructed: seed 12 brings no such run of events in a short game).
    dispose();
    let send: ((events: readonly TickedEvent[]) => void) | null = null;
    const subscribe = controller.subscribeEvents.bind(controller);
    (controller as { subscribeEvents: RtController['subscribeEvents'] }).subscribeEvents = (listener) => {
      send = listener;
      return subscribe(listener);
    };
    mount();
    await closePanels();
    const tick = controller.view()?.tick ?? 0;
    const offer: TickedEvent = { tick, event: { id: 'smith_offer', params: {} } };
    const learned = (n: number): TickedEvent => ({ tick, event: { id: 'skill_learned', params: { skill: 'log_sledges', n } } });
    const deliver = async (events: readonly TickedEvent[]): Promise<void> => {
      (send as unknown as (events: readonly TickedEvent[]) => void)(events);
      await settle();
    };
    const offerNode = (): FakeElement | null => root.querySelector(`.rt-notices [data-notice="${eventNoticeId(offer)}"]`);
    const plainShown = (): number => root.querySelectorAll('.rt-notices .rt-notice.is-event').filter((node) => node !== offerNode()).length;
    await deliver([offer]);
    expect(offerNode()).not.toBeNull();
    await deliver(Array.from({ length: MAX_PLAIN + 3 }, (_, i) => learned(i)));
    // Unopened, it stands beside as many plain notices as the column holds.
    expect(offerNode()).not.toBeNull();
    expect(plainShown()).toBe(MAX_PLAIN);
    // The player opens its text with the notice's own button, and closes it again.
    const open = offerNode()?.querySelector(`[data-focus="notice:${eventNoticeId(offer)}:0"]`);
    expect(open?.textContent).toBe(t('ui.rt.notice.open_text'));
    open?.click();
    await settle();
    expect(root.dataset['panel']).toBe('reading');
    q(CLOSE).click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    // Opened, it is a plain notice like the others: the oldest of more than the column holds, it gives way (U60: it stays until it is
    // opened or dismissed), and the plain ones still stand as many as the column holds.
    expect(offerNode()).toBeNull();
    expect(plainShown()).toBe(MAX_PLAIN);
  });
});

/** A question over the screen, now: the controller's check is made to note several warners, and Ham's explore list's north is chosen. */
async function askAboutWarners(member = 'ham'): Promise<void> {
  const checkOrder = controller.checkOrder.bind(controller);
  (controller as { checkOrder: RtController['checkOrder'] }).checkOrder = (who, order) => {
    const check = checkOrder(who, order);
    return check?.ok ? { ...check, notes: [...check.notes, 'several_warners'] } : check;
  };
  await openList(member, 'order:explore');
  q('.rt-side [data-focus="place:edge:n"]').click();
  await settle();
  expect(root.dataset['panel']).toBe('question');
}
/** Space and Enter with the focus on nothing, and Space held down: under a pause's own panel none starts time. */
async function keysStartNothing(): Promise<void> {
  fakeDocument.activeElement = fakeDocument.body;
  for (const [key, repeat] of [[' ', false], ['Enter', false], [' ', true]] as const) {
    pressKey(key, repeat);
    await settle();
    expect(controller.clock().running, `${key} under the ${root.dataset['panel']} panel`).toBe(false);
  }
  // The pause button stands only in a question and in a notice's text.
  expect(root.querySelector('.rt-overlay [data-focus="panel-time"]')).toBeNull();
}

describe("a pause's own panel over a question or a text (rules section 15: these pauses always stop the game)", () => {
  it("a season's end that comes while time runs under a question: its panel shows at once, nothing but its buttons starts time, and the question comes back and asks again", async () => {
    await toAlert();
    await closePanels();
    await controller.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    await openList('japheth', 'order:explore');
    q(SOUTH_EAST).click();
    await settle();
    const lines = questionLines();
    expect(root.dataset['panel']).toBe('question');
    // Under the question, Space starts time (the alert has no panel of its own).
    q('.rt-overlay [data-focus="question-no"]').focus();
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(true);
    for (let frames = 0; controller.clock().running && frames < 5000; frames++) h.advance(100);
    await settle();
    expect(controller.clock().pausedBy.map((p) => p.cause)).toEqual(['season_end']);
    expect(root.dataset['panel']).toBe('season');
    await keysStartNothing();
    // Its own close: the question stands again, as it was, and Yes asks the simulation again before anything is sent.
    let asked = 0;
    const checkOrder = controller.checkOrder.bind(controller);
    (controller as { checkOrder: RtController['checkOrder'] }).checkOrder = (who, order) => {
      asked++;
      return checkOrder(who, order);
    };
    q(CLOSE).click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    expect(questionLines()).toEqual(lines);
    expect(controller.clock().running).toBe(false);
    // Paused at the season's end: the question says why, in the time bar's words.
    expect(q('.rt-overlay .rt-panel-why').textContent).toBe(t('ui.rt.paused.season_end'));
    const before = asked;
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    expect(asked).toBeGreaterThan(before);
    expect(memberOf('japheth')?.order?.kind).toBe('explore');
  });

  it('an event that always pauses, coming under a question: its panel shows, Space starts nothing, and the question comes back', async () => {
    // At the start, past the commission: a question, then time on to the first tick's event (seed 12: a design section to set).
    await closePanels();
    await askAboutWarners();
    pressKey(' ');
    await settle();
    for (let frames = 0; controller.clock().running && frames < 100; frames++) h.advance(100);
    await settle();
    expect(controller.clock().pausedBy.map((p) => [p.cause, p.event?.id])).toEqual([['event', 'design_needed']]);
    expect(root.dataset['panel']).toBe('event');
    await keysStartNothing();
    q(CLOSE).click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    expect(q('.rt-overlay .rt-panel-why').textContent).toBe(t('ui.rt.paused.event', { title: t('ui.rt.event.design_needed') }));
  });

  it('an event with a text, coming while a notice\'s text is read: its text shows over it, and the text read comes back', async () => {
    await ready();
    // Constructed: Lamech's death pauses the game while the smith's offer is being read (seed 12 brings neither in a short game; the
    // event comes through the controller's seam and its pause through the clock, as the controller gives them).
    dispose();
    let send: ((events: readonly TickedEvent[]) => void) | null = null;
    const subscribe = controller.subscribeEvents.bind(controller);
    (controller as { subscribeEvents: RtController['subscribeEvents'] }).subscribeEvents = (listener) => {
      send = listener;
      return subscribe(listener);
    };
    mount();
    await closePanels();
    const tick = controller.view()?.tick ?? 0;
    const offer: TickedEvent = { tick, event: { id: 'smith_offer', params: {} } };
    (send as unknown as (events: readonly TickedEvent[]) => void)([offer]);
    await settle();
    q(`.rt-notices [data-focus="notice:${eventNoticeId(offer)}:0"]`).click();
    await settle();
    expect(root.dataset['panel']).toBe('reading');
    const lamech = { id: 'lamech_death', params: {} } as const;
    const real = controller.clock.bind(controller);
    (controller as { clock: RtController['clock'] }).clock = () => ({ ...real(), running: false, pausedBy: [...real().pausedBy, { cause: 'event', tick, event: lamech }] });
    await controller.dispatch({ type: 'set_speed', speed: 2 });
    await settle();
    expect(root.dataset['panel']).toBe('event');
    expect(q('.rt-overlay').textContent).toContain(t('event.lamech_death.title'));
    await keysStartNothing();
    q(CLOSE).click();
    await settle();
    expect(root.dataset['panel']).toBe('reading');
    expect(q('.rt-overlay').textContent).toContain(t('event.smith_offer.title'));
  });

  it('a failure that comes under a question: its panel shows, Space starts nothing, and staying brings the question back', async () => {
    await ready();
    for (const member of ['noah', 'noah_wife', 'shem_wife', 'ham_wife'] as const) await controller.dispatch({ type: 'set_role', member, role: 'farmer' });
    // Seed 12 with four farmers and no worship: unity is lost at tick 7800.
    await stepThrough(controller, 7700 - (controller.view()?.tick ?? 0));
    await settle();
    await closePanels();
    await askAboutWarners('japheth');
    pressKey(' ');
    await settle();
    for (let frames = 0; controller.clock().running && frames < 5000; frames++) h.advance(100);
    await settle();
    expect(controller.failure()).not.toBeNull();
    expect(root.dataset['panel']).toBe('failure');
    await keysStartNothing();
    q('.rt-overlay [data-focus="restore:stay"]').click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    expect(controller.clock().running).toBe(false);
    expect(q('.rt-overlay .rt-panel-why').textContent).toBe(t('ui.rt.paused.failure', { headline: t(FAILURE_HEADLINE_KEY) }));
  });

  it('a failure that comes again at the same tick, after staying and letting time run, shows its panel again, and Space starts nothing', async () => {
    await ready();
    // Seed 12 with nobody at work: the food runs out at tick 3000, and with the same actions again at the same tick (rules section 13).
    const failAgain = async (): Promise<void> => {
      for (let frames = 0; controller.clock().running && frames < 20000; frames++) h.advance(100);
      await settle();
    };
    await stepUntil(controller, (pause) => pause.cause === 'failure', 8 * rt.SEASON_TICKS);
    await settle();
    const first = controller.failure();
    const tick = controller.view()?.tick;
    expect(root.dataset['panel']).toBe('failure');
    q('.rt-overlay [data-focus="restore:stay"]').click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    fakeDocument.activeElement = fakeDocument.body;
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(true);
    await failAgain();
    expect(controller.failure()?.failure).toEqual(first?.failure);
    expect(controller.view()?.tick).toBe(tick);
    expect(root.dataset['panel']).toBe('failure');
    await keysStartNothing();
    expect(root.dataset['panel']).toBe('failure');
  });

  it('a design that does not match, failing again at the same tick with the same name, shows its panel again', async () => {
    await ready();
    // Constructed as above: the held failure is read as one of the design (seed 12 reaches none in a short run).
    const real = controller.failure.bind(controller);
    (controller as { failure: RtController['failure'] }).failure = () => (real() ? { failure: { id: 'design_mismatch', params: { section: 'hull' } }, offers: [] } : null);
    await stepUntil(controller, (pause) => pause.cause === 'failure', 8 * rt.SEASON_TICKS);
    await settle();
    expect(root.dataset['panel']).toBe('failure');
    q('.rt-overlay [data-focus="restore:stay"]').click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    expect(root.querySelector('.rt-notice[data-notice="design_fix:hull"]')).not.toBeNull();
    await controller.dispatch({ type: 'resume' });
    await settle();
    for (let frames = 0; controller.clock().running && frames < 20000; frames++) h.advance(100);
    await settle();
    expect(controller.failure()?.failure.id).toBe('design_mismatch');
    expect(root.dataset['panel']).toBe('failure');
    await keysStartNothing();
  });

  it('the commission: neither Space nor Enter starts time under it', async () => {
    expect(root.dataset['panel']).toBe('commission');
    await keysStartNothing();
  });
});

/** The notice at the edge whose id passes `which` (ids hold JSON, which a selector cannot name). */
const noticeOf = (which: (id: string) => boolean): FakeElement => {
  const node = root.querySelectorAll('.rt-notices .rt-notice').find((n) => which(n.dataset['notice'] ?? ''));
  if (!node) throw new Error('no such notice');
  return node;
};

describe('more of the way through a question', () => {
  it('a pick of land to explore on the map asks before land under threat', async () => {
    await toAlert();
    const place = explorePlaces(controller.view() as RtView).find((p) => p.id === 'edge:se');
    dispose();
    mount({ ...noMap(), canPick: true, pickPoint: () => Promise.resolve(place?.point ?? null) });
    await closePanels();
    const sent = recordActions();
    await openList('japheth', 'order:explore');
    q('.rt-side [data-focus="list-pick"]').click();
    await settle();
    expect(root.dataset['panel']).toBe('question');
    expect(questionLines()[0]).toBe(t('ui.rt.confirm.region_under_threat', { region_in: t('region.lower_river.in') }));
    expect(sent).toEqual([]);
    q('.rt-overlay [data-focus="question-yes"]').click();
    await settle();
    expect(sent[0]).toMatchObject({ type: 'order', member: 'japheth', order: { kind: 'explore' }, confirmed: true });
  });

  it("when the same member's list changes during a pick (the worn tools' notice opens the smith's list), the pick ends and a late one gives nothing", async () => {
    await ready();
    let cancelled = 0;
    let picking: ((point: RtPoint | null) => void) | null = null;
    let send: ((events: readonly TickedEvent[]) => void) | null = null;
    dispose();
    const subscribe = controller.subscribeEvents.bind(controller);
    (controller as { subscribeEvents: RtController['subscribeEvents'] }).subscribeEvents = (listener) => {
      send = listener;
      return subscribe(listener);
    };
    mount({ ...noMap(), canPick: true, pickPoint: () => new Promise<RtPoint | null>((resolve) => (picking = resolve)), cancelPick: () => cancelled++ });
    await closePanels();
    const sent = recordActions();
    // Noah's list of woods, choosing on the map; the notice of worn tools then opens the smith's list for Noah (the member it falls to).
    await openList('noah', 'role:feller');
    q('.rt-side [data-focus="list-pick"]').click();
    await settle();
    expect(picking).not.toBeNull();
    const view = controller.view() as RtView;
    // Constructed: the tools' wear comes through the controller's seam, in the condition the view gives (seed 12 wears none so soon).
    const worn: TickedEvent = { tick: view.tick, event: { id: 'tools_worn', params: { set: 'felling', condition: view.tools.felling } } };
    (send as unknown as (events: readonly TickedEvent[]) => void)([worn]);
    await settle();
    const go = noticeOf((id) => id === eventNoticeId(worn)).querySelectorAll('button')[0];
    expect(go?.textContent).toBe(t('ui.rt.notice.tools_go'));
    go?.click();
    await settle();
    expect(q('.rt-side [data-focus="list-title"]').textContent).toBe(t('ui.rt.member.list_visit_smith'));
    expect(cancelled).toBe(1);
    (picking as unknown as (point: RtPoint | null) => void)(rt.centreOf(249));
    await settle();
    expect(sent).toEqual([]);
    expect(q('.rt-side [data-focus="list-title"]').textContent).toBe(t('ui.rt.member.list_visit_smith'));
  });

  it('Space under a notice\'s text pauses and resumes, and is the panel\'s alone; a key held down toggles once', async () => {
    await toAlert();
    await closePanels();
    const reminder = noticeOf((id) => id.includes(':warn_reminder:'));
    reminder.querySelectorAll('button')[0]?.click();
    await settle();
    expect(root.dataset['panel']).toBe('reading');
    q('.rt-overlay [data-focus="panel-close"]').focus();
    const first = pressKey(' ');
    await settle();
    expect(first.defaultPrevented).toBe(true);
    expect(controller.clock().running).toBe(true);
    expect(root.dataset['panel']).toBe('reading');
    pressKey(' ', true);
    await settle();
    expect(controller.clock().running).toBe(true);
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(false);
    expect(root.dataset['panel']).toBe('reading');
    // Outside every panel too, a key held down toggles once.
    q(CLOSE).click();
    await settle();
    fakeDocument.activeElement = fakeDocument.body;
    pressKey(' ');
    await settle();
    expect(controller.clock().running).toBe(true);
    for (let i = 0; i < 3; i++) {
      expect(pressKey(' ', true).defaultPrevented).toBe(true);
      await settle();
      expect(controller.clock().running, `repeat ${i + 1}`).toBe(true);
    }
  });

  it('a held Enter presses once: its repeats press nothing, on a panel\'s button or on the button the focus returns to', async () => {
    await ready();
    // The focus on the pause button (as a player leaves it), then a season's end with its panel.
    await controller.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    q('[data-focus="time-toggle"]').focus();
    await stepThrough(controller, rt.SEASON_TICKS - (controller.view()?.tick ?? 0));
    await settle();
    expect(root.dataset['panel']).toBe('season');
    const close = q('.rt-overlay [data-focus="panel-close"]');
    expect(fakeDocument.activeElement).toBe(close);
    // The first keydown is the button's (the browser presses it): nothing takes it from the button.
    const first = pressKey('Enter');
    expect(first.defaultPrevented).toBe(false);
    close.click();
    await settle();
    expect(root.dataset['panel']).toBe('');
    expect(fakeDocument.activeElement?.dataset['focus']).toBe('time-toggle');
    // The repeats are taken before the button the focus returned to sees them: the browser presses nothing, and time stands.
    for (let i = 0; i < 3; i++) {
      expect(pressKey('Enter', true).defaultPrevented, `repeat ${i + 1}`).toBe(true);
      await settle();
    }
    expect(controller.clock().running).toBe(false);
    // Under a question or a text too, and on a list's row.
    q('.rt-member[data-member="ham"]').click();
    await settle();
    q('.rt-side [data-focus="order:explore"]').focus();
    expect(pressKey('Enter', true).defaultPrevented).toBe(true);
    expect(pressKey('Enter').defaultPrevented).toBe(false);
  });
});

describe('between the check at Yes and the order', () => {
  it('no tick comes: with time running, the order is taken before the next frame, at the tick the check was made', async () => {
    await toAlert();
    await closePanels();
    await openList('japheth', 'order:explore');
    q(SOUTH_EAST).click();
    await settle();
    await controller.dispatch({ type: 'resume' });
    for (let i = 0; i < 5; i++) h.advance(100);
    expect(controller.clock().running).toBe(true);
    let checkedAt = -1;
    const checkOrder = controller.checkOrder.bind(controller);
    (controller as { checkOrder: RtController['checkOrder'] }).checkOrder = (who, order) => {
      checkedAt = controller.view()?.tick ?? -1;
      return checkOrder(who, order);
    };
    q('.rt-overlay [data-focus="question-yes"]').click();
    // Only microtasks: the controller's queue takes the action at once (a frame is a task of its own and comes after).
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(memberOf('japheth')?.order?.kind).toBe('explore');
    expect(controller.view()?.tick).toBe(checkedAt);
  });
});

describe("the interface's memory of notices", () => {
  it('after a return to an earlier year, a notice that comes again at the same tick stands again, though it was dismissed', async () => {
    await ready();
    // Seed 12 with nobody at work: unity is told in a word at the end of the first season, and food runs out in year 2.
    await stepThrough(controller, rt.SEASON_TICKS + 1 - (controller.view()?.tick ?? 0));
    await settle();
    await closePanels();
    const threatened = (): FakeElement | undefined => root.querySelectorAll('.rt-notices .rt-notice').find((n) => (n.dataset['notice'] ?? '').includes(':unity_word:'));
    const first = threatened();
    expect(first).toBeDefined();
    const name = first?.dataset['notice'];
    first?.querySelectorAll('button').at(-1)?.click();
    await settle();
    expect(threatened()).toBeUndefined();
    await stepUntil(controller, (pause) => pause.cause === 'failure', 8 * rt.SEASON_TICKS);
    await settle();
    expect(root.dataset['panel']).toBe('failure');
    const offers = controller.failure()?.offers ?? [];
    const year1 = offers.findIndex((point) => point.kind === 'year' && point.year === 1);
    expect(year1).toBeGreaterThanOrEqual(0);
    q(`.rt-overlay [data-focus="restore:${year1}"]`).click();
    await settle();
    await closePanels();
    expect(controller.view()?.tick).toBeLessThan(rt.SEASON_TICKS);
    await stepThrough(controller, rt.SEASON_TICKS + 1 - (controller.view()?.tick ?? 0));
    await settle();
    await closePanels();
    expect(threatened()?.dataset['notice']).toBe(name);
  });
});

/** Mounts the screen anew with the controller's event seam caught, so that a test can send events as the engine sends them. */
async function mountWithSeam(map?: unknown): Promise<(events: readonly TickedEvent[]) => Promise<void>> {
  dispose();
  let send: ((events: readonly TickedEvent[]) => void) | null = null;
  const subscribe = controller.subscribeEvents.bind(controller);
  (controller as { subscribeEvents: RtController['subscribeEvents'] }).subscribeEvents = (listener) => {
    send = listener;
    return subscribe(listener);
  };
  mount(map);
  await closePanels();
  return async (events) => {
    (send as unknown as (events: readonly TickedEvent[]) => void)(events);
    await settle();
  };
}

describe('the member last opened', () => {
  it("is whoever's panel was opened last, by a tile too: the worn tools' notice opens the smith's errand for Ham", async () => {
    await ready();
    const deliver = await mountWithSeam();
    q('.rt-member[data-member="ham"]').click();
    await settle();
    pressKey('Escape');
    await settle();
    expect(root.dataset['side']).toBe('');
    // Constructed: the tools' wear comes through the controller's seam, in the condition the view gives (the event names no member).
    const view = controller.view() as RtView;
    const worn: TickedEvent = { tick: view.tick, event: { id: 'tools_worn', params: { set: 'felling', condition: view.tools.felling } } };
    await deliver([worn]);
    noticeOf((id) => id === eventNoticeId(worn)).querySelectorAll('button')[0]?.click();
    await settle();
    expect(q('.rt-side .rt-side-head .hud-h').textContent).toBe(t('member.ham'));
    expect(q('.rt-side [data-focus="list-title"]').textContent).toBe(t('ui.rt.member.list_visit_smith'));
  });
});

describe("the interface's memory of notices, when another game is loaded", () => {
  it('keeps nothing of the earlier game: a dismissed notice, an opened text and a closed pause of the same names stand again', async () => {
    await ready();
    await controller.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    const deliver = await mountWithSeam();
    // Seed 12 to the end of the first season (a save moment): the season's panel, closed; unity told in a word, dismissed.
    await stepThrough(controller, rt.SEASON_TICKS - (controller.view()?.tick ?? 0));
    await settle();
    const seasonEnd = controller.clock().pausedBy.find((pause) => pause.cause === 'season_end');
    expect(seasonEnd).toBeDefined();
    expect(root.dataset['panel']).toBe('season');
    await closePanels();
    const unity = (): FakeElement | undefined => root.querySelectorAll('.rt-notices .rt-notice').find((n) => (n.dataset['notice'] ?? '').includes(':unity_word:'));
    const word = unity();
    expect(word).toBeDefined();
    const wordName = word?.dataset['notice'];
    word?.querySelectorAll('button').at(-1)?.click();
    await settle();
    expect(unity()).toBeUndefined();
    // A text, opened and closed (constructed through the seam: the smith's offer, at this tick).
    const tick = controller.view()?.tick ?? 0;
    const offer: TickedEvent = { tick, event: { id: 'smith_offer', params: {} } };
    await deliver([offer]);
    noticeOf((id) => id === eventNoticeId(offer)).querySelectorAll('button')[0]?.click();
    await settle();
    expect(root.dataset['panel']).toBe('reading');
    q(CLOSE).click();
    await settle();
    // The game saved at the season's end is loaded: another game, at the same tick (so only the load can make the screen forget). It
    // stands at the season's end again (the controller makes the pause again from the state as saved), and the closed pause of the same
    // name shows its panel again.
    expect((await controller.dispatch({ type: 'load_save', replace: true })).ok).toBe(true);
    await settle();
    expect(controller.view()?.tick).toBe(tick);
    expect(controller.clock().pausedBy).toEqual([seasonEnd, { cause: 'loaded', tick, event: null }]);
    expect(root.dataset['panel']).toBe('season');
    await closePanels();
    // The same notices come again (as the engine would send them in the loaded game): the dismissed one stands, and the text, unopened,
    // holds its place among more plain notices than the column holds.
    const learned = (n: number): TickedEvent => ({ tick, event: { id: 'skill_learned', params: { skill: 'log_sledges', n } } });
    await deliver([{ tick: Number(wordName?.split(':')[1]), event: { id: 'unity_word', params: { word: controller.view()!.unity } } }]);
    expect(unity()?.dataset['notice']).toBe(wordName);
    await deliver([offer, ...Array.from({ length: MAX_PLAIN + 2 }, (_, i) => learned(i))]);
    expect(root.querySelector(`.rt-notices [data-notice="${eventNoticeId(offer)}"]`)).not.toBeNull();
  });
});

describe("the interface's memory, when another game begins in the same screen", () => {
  it('a new game shows its commission from its first step, though the last game\'s commission was read to its end or half way', async () => {
    const firstStep = q('.rt-overlay').textContent;
    expect(root.dataset['panel']).toBe('commission');
    // Read to the end: the start's pause is closed, by the name a new game's start has too.
    await closePanels();
    expect((await controller.dispatch({ type: 'new_campaign', seed: 12, replace: true })).ok).toBe(true);
    await settle();
    expect(root.dataset['panel']).toBe('commission');
    expect(q('.rt-overlay').textContent).toBe(firstStep);
    // Read one step on, and another new game while this one's start still stands.
    q('.rt-overlay [data-focus="commission-next"]').click();
    await settle();
    expect(q('.rt-overlay').textContent).not.toBe(firstStep);
    expect((await controller.dispatch({ type: 'new_campaign', seed: 12, replace: true })).ok).toBe(true);
    await settle();
    expect(q('.rt-overlay').textContent).toBe(firstStep);
    // A question asked and a refusal told in this game: neither stands in the next one.
    await ready();
    const dispatch = controller.dispatch.bind(controller);
    (controller as { dispatch: RtController['dispatch'] }).dispatch = () => {
      (controller as { dispatch: RtController['dispatch'] }).dispatch = dispatch;
      return Promise.resolve({ ok: false, reason: 'campaign_complete' });
    };
    q('[data-focus="time-toggle"]').click();
    await settle();
    expect(q('.rt-refusal').hidden).toBe(false);
    await askAboutWarners('japheth');
    expect((await controller.dispatch({ type: 'new_campaign', seed: 12, replace: true })).ok).toBe(true);
    await settle();
    expect(q('.rt-overlay').textContent).toBe(firstStep);
    await closePanels();
    expect(root.dataset['panel']).toBe('');
    expect(q('.rt-refusal').hidden).toBe(true);
  });

  it('a second load of the same save, at the same tick and while the first load still stands, keeps nothing of the first', async () => {
    await ready();
    const deliver = await mountWithSeam();
    // Seed 12 to the end of the first season, a save moment.
    await stepThrough(controller, rt.SEASON_TICKS - (controller.view()?.tick ?? 0));
    await settle();
    await closePanels();
    const tick = controller.view()?.tick ?? 0;
    const word: TickedEvent = { tick: tick - 1, event: { id: 'unity_word', params: { word: controller.view()!.unity } } };
    const unity = (): FakeElement | undefined => root.querySelectorAll('.rt-notices .rt-notice').find((n) => n.dataset['notice'] === eventNoticeId(word));
    const loadAndDismiss = async (): Promise<void> => {
      expect((await controller.dispatch({ type: 'load_save', replace: true })).ok).toBe(true);
      await settle();
      // Nothing of the game before stands over the screen, and the load is said.
      expect(root.dataset['panel']).toBe('');
      expect(live()).toContain(t('ui.rt.paused.loaded'));
      expect(controller.view()?.tick).toBe(tick);
      expect(controller.clock().pausedBy.some((pause) => pause.cause === 'loaded')).toBe(true);
      await deliver([word]);
      expect(unity()).toBeDefined();
      unity()?.querySelectorAll('button').at(-1)?.click();
      await settle();
      expect(unity()).toBeUndefined();
    };
    await loadAndDismiss();
    // A notice of the first load's game, left standing.
    const learned: TickedEvent = { tick: tick - 1, event: { id: 'skill_learned', params: { skill: 'log_sledges' } } };
    await deliver([learned]);
    expect(root.querySelectorAll('.rt-notices .rt-notice').some((n) => n.dataset['notice'] === eventNoticeId(learned))).toBe(true);
    // The second load: the first one's pause still stood (nothing resumed), with the same name as the second's. Nothing of the first
    // game's notices stands, and what was dismissed in it stands again when told.
    // And a text of the first game being read.
    const offer: TickedEvent = { tick: tick - 1, event: { id: 'smith_offer', params: {} } };
    await deliver([offer]);
    noticeOf((id) => id === eventNoticeId(offer)).querySelectorAll('button')[0]?.click();
    await settle();
    expect(root.dataset['panel']).toBe('reading');
    await loadAndDismiss();
    expect(root.querySelectorAll('.rt-notices .rt-notice').some((n) => n.dataset['notice'] === eventNoticeId(learned))).toBe(false);
  });
});

describe("the interface's memory after a return to the start of a year", () => {
  it('keeps the unopened notices from before it, drops those after it, and a notice told at that very tick stands again though dismissed', async () => {
    await ready();
    const deliver = await mountWithSeam();
    const YEAR_2 = 4 * rt.SEASON_TICKS;
    await stepThrough(controller, YEAR_2 + 100 - (controller.view()?.tick ?? 0));
    await settle();
    await closePanels();
    // Constructed through the seam, at ticks the state has passed: an offer told before the year's start (unopened), a skill learned at
    // its first tick (dismissed), and one after it.
    const offer: TickedEvent = { tick: YEAR_2 - 1, event: { id: 'smith_offer', params: {} } };
    const atStart: TickedEvent = { tick: YEAR_2, event: { id: 'skill_learned', params: { skill: 'log_sledges' } } };
    const after: TickedEvent = { tick: YEAR_2 + 50, event: { id: 'skill_learned', params: { skill: 'tar_boiling' } } };
    await deliver([offer, atStart, after]);
    const standing = (e: TickedEvent): boolean => root.querySelectorAll('.rt-notices .rt-notice').some((n) => n.dataset['notice'] === eventNoticeId(e));
    expect([offer, atStart, after].map(standing)).toEqual([true, true, true]);
    noticeOf((id) => id === eventNoticeId(atStart)).querySelectorAll('button').at(-1)?.click();
    await settle();
    expect(standing(atStart)).toBe(false);
    // Seed 12 with nobody at work: the food runs out, and the failure offers the start of year 2.
    await stepUntil(controller, (pause) => pause.cause === 'failure', 8 * rt.SEASON_TICKS);
    await settle();
    expect(root.dataset['panel']).toBe('failure');
    const offers = controller.failure()?.offers ?? [];
    const year2 = offers.findIndex((point) => point.kind === 'year' && point.year === 2);
    expect(year2).toBeGreaterThanOrEqual(0);
    q(`.rt-overlay [data-focus="restore:${year2}"]`).click();
    await settle();
    expect(controller.view()?.tick).toBe(YEAR_2);
    // Before the point: still there, unopened. After it: gone.
    expect(standing(offer)).toBe(true);
    expect(standing(after)).toBe(false);
    // Told again by the tick from the point on, with the same name: it stands.
    await deliver([atStart]);
    expect(standing(atStart)).toBe(true);
  });
});

describe('the map is a named group (step 32b)', () => {
  it('has the role and the name of play, and of "Look at the ark" once the ark is complete, in both languages', () => {
    // The page's map container lies in the stage; here a plain node stands for it.
    const stage = q('.rt-stage');
    const node = fakeDocument.createElement('div');
    stage.append(node);
    const screen = mountedScreen as unknown as { refresh(): void };
    screen.refresh();
    expect(stage.getAttribute('aria-hidden')).toBeNull();
    expect(node.getAttribute('role')).toBe('group');
    expect(node.getAttribute('aria-label')).toBe(t('ui.rt.map.label'));
    // The commission stands at the start: the map is covered, so no tab stop.
    expect(node.getAttribute('tabindex')).toBeNull();
    const view = controller.view();
    if (!view) throw new Error('no view');
    const spy = vi.spyOn(controller, 'view').mockReturnValue({ ...view, complete: true });
    screen.refresh();
    expect(node.getAttribute('aria-label')).toBe(t('ui.map.label_look'));
    spy.mockRestore();
    setLanguage('de');
    screen.refresh();
    expect(node.getAttribute('aria-label')).toBe(t('ui.rt.map.label'));
    expect(node.getAttribute('aria-label')).toContain('Pfeiltasten');
  });

  it('is a tab stop while it is free and none while a panel, the closing or another screen covers it, in both languages (step 32b, phase 7)', async () => {
    const stage = q('.rt-stage');
    const node = fakeDocument.createElement('div');
    stage.append(node);
    const screen = mountedScreen as unknown as { refresh(): void; setClosing(on: boolean): void; setActive(on: boolean): void };
    // A panel stands (the commission): covered, in each language.
    for (const language of ['en', 'de'] as const) {
      setLanguage(language);
      screen.refresh();
      expect(root.dataset['panel']).toBe('commission');
      expect(node.getAttribute('tabindex'), `a panel covers it (${language})`).toBeNull();
    }
    await closePanels();
    for (const language of ['en', 'de'] as const) {
      setLanguage(language);
      screen.refresh();
      expect(root.dataset['panel']).toBe('');
      expect(node.getAttribute('tabindex'), `free (${language})`).toBe('0');
      expect(node.getAttribute('aria-label')).toBe(t('ui.rt.map.label'));
      screen.setClosing(true);
      expect(node.getAttribute('tabindex'), `the closing covers it (${language})`).toBeNull();
      screen.setClosing(false);
      expect(node.getAttribute('tabindex'), `the closing is gone (${language})`).toBe('0');
      screen.setActive(false);
      expect(node.getAttribute('tabindex'), `another screen covers it (${language})`).toBeNull();
      screen.setActive(true);
      expect(node.getAttribute('tabindex'), `back on the screen (${language})`).toBe('0');
    }
  });
});

describe('the closing frames the ark again when it shows after another screen was over it (step 32b, phase 7)', () => {
  it('sets the mark to 0 at once, asks the port after the next frames, and sets it to 1 when the port has framed', async () => {
    dispose();
    const asked: number[] = [];
    const g = globalThis as unknown as { requestAnimationFrame?: (fn: () => void) => number };
    const had = g.requestAnimationFrame;
    const queue: (() => void)[] = [];
    g.requestAnimationFrame = (fn) => queue.push(fn);
    try {
      let finish: (framed: boolean) => void = () => undefined;
      mount({ ...noMap(), frameArk: () => new Promise<boolean>((resolve) => (asked.push(1), (finish = resolve))) });
      const screen = mountedScreen as unknown as { frameArk(panel: null): void };
      screen.frameArk(null);
      expect(root.dataset['arkFramed']).toBe('0');
      // Not before the map has measured its container again: two frames pass first.
      expect(asked).toEqual([]);
      for (let i = 0; i < 2; i++) queue.splice(0).forEach((fn) => fn());
      await settle();
      expect(asked).toEqual([1]);
      expect(root.dataset['arkFramed']).toBe('0');
      finish(true);
      await settle();
      expect(root.dataset['arkFramed']).toBe('1');
    } finally {
      if (had) g.requestAnimationFrame = had;
      else delete g.requestAnimationFrame;
    }
  });
});

describe('a newer request to frame the ark is the only one that asks the port and writes the mark (step 32b, phase 7)', () => {
  it('two requests close together: the port is asked once (by the second), the mark is 0 until its answer, and an older answer never writes it', async () => {
    dispose();
    const g = globalThis as unknown as { requestAnimationFrame?: (fn: () => void) => number };
    const had = g.requestAnimationFrame;
    const queue: (() => void)[] = [];
    g.requestAnimationFrame = (fn) => queue.push(fn);
    const flush = (): void => {
      for (let i = 0; i < 2; i++) queue.splice(0).forEach((fn) => fn());
    };
    try {
      const answers: ((framed: boolean) => void)[] = [];
      mount({ ...noMap(), frameArk: () => new Promise<boolean>((resolve) => answers.push(resolve)) });
      const screen = mountedScreen as unknown as { frameArk(panel: null): void };
      screen.frameArk(null);
      screen.frameArk(null);
      flush();
      await settle();
      // The first request was superseded during its wait: it never asked the port.
      expect(answers).toHaveLength(1);
      expect(root.dataset['arkFramed']).toBe('0');
      answers[0]!(true);
      await settle();
      expect(root.dataset['arkFramed']).toBe('1');
      // A third request, and an older answer arriving after it was asked: it does not write the mark.
      screen.frameArk(null);
      flush();
      await settle();
      expect(answers).toHaveLength(2);
      screen.frameArk(null);
      expect(root.dataset['arkFramed']).toBe('0');
      answers[1]!(true);
      await settle();
      expect(root.dataset['arkFramed']).toBe('0');
      flush();
      await settle();
      expect(answers).toHaveLength(3);
      answers[2]!(true);
      await settle();
      expect(root.dataset['arkFramed']).toBe('1');
    } finally {
      if (had) g.requestAnimationFrame = had;
      else delete g.requestAnimationFrame;
    }
  });
});

describe('the focus goes back to the map when a panel over the game closes (step 32b, phase 7)', () => {
  it('a panel opens over the focused map and closes by its button: the map has the focus again, not the time button', async () => {
    await closePanels();
    const stage = q('.rt-stage');
    const node = fakeDocument.createElement('div');
    stage.append(node);
    const screen = mountedScreen as unknown as { refresh(): void };
    screen.refresh();
    expect(node.getAttribute('tabindex')).toBe('0');
    node.focus();
    expect(fakeDocument.activeElement === node).toBe(true);
    // The season's end, with "pause at the end of each season": a panel opens over the game.
    await controller.dispatch({ type: 'set_option', option: 'pause_at_season_end', on: true });
    let left = 4 * rt.SEASON_TICKS;
    while (left > 0 && !controller.clock().pausedBy.some((p) => p.cause === 'season_end')) {
      const result = await controller.step(left);
      left -= result.ran;
      if (result.ran === 0) break;
    }
    await settle();
    expect(root.dataset['panel']).not.toBe('');
    expect(fakeDocument.activeElement === node).toBe(false);
    await closePanels();
    expect(fakeDocument.activeElement === node).toBe(true);
  });
});
