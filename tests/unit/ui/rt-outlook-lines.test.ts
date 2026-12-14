import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RtController, RtFoodForecast, RtRoleOutlook } from '../../../src/app/rt-interface.ts';
import { setLanguage, t } from '../../../src/i18n/index.ts';
import { unityKey } from '../../../src/i18n/keys.ts';
import { rtRoleOwnTasks } from '../../../src/i18n/rt-keys.ts';
import { fixtureCampaign, rt, serializeCampaign } from '../../../src/sim/index.ts';
import type { FixtureName, MemberId, RtRoleId, RtView } from '../../../src/sim/index.ts';
import { bringsModel } from '../../../src/ui/rt/brings.ts';
import { schedule } from '../../../src/ui/rt/budget.ts';
import { say } from '../../../src/ui/rt/keys.ts';
import { zonePlaces } from '../../../src/ui/rt/places.ts';
import { harness, started, stepThrough } from '../app/rt/helpers.ts';
import type { Harness } from '../app/rt/helpers.ts';
import { fakeDocument, installFakeDom, removeFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

/*
 * What the play screen of the game in real time says of the food and of what a role brings (step 29d), on the stand-in document, driven by
 * the real controller: the card of the food stocks, the notice for food that will not last (it comes, stands, goes, is dismissed, comes again,
 * and pauses nothing), what a member's panel says of the role they have, each role's row and each place's row in the lists, and what no row
 * does (rank, sort, mark, show unity's factor).
 */
interface ScreenModule {
  mountRtScreen(host: unknown, deps: { controller: RtController; size: () => { width: number; height: number } }): { root: FakeElement; dispose(): void };
}
const MODULE = '../../../src/ui/rt/screen.ts';
let mountRtScreen: ScreenModule['mountRtScreen'];
beforeAll(async () => {
  installFakeDom();
  ({ mountRtScreen } = (await import(/* @vite-ignore */ MODULE)) as ScreenModule);
});

let h: Harness;
let controller: RtController;
let root: FakeElement;
let dispose: () => void;
let windowSize = { width: 1440, height: 900 };

function mount(): void {
  const host = fakeDocument.createElement('div');
  fakeDocument.body.append(host);
  ({ root, dispose } = mountRtScreen(host, { controller, size: () => windowSize }));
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
  schedule.budgetMs = 4;
});

const q = (selector: string): FakeElement => {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`nothing matches ${selector}`);
  return node;
};
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const CLOSE = '.rt-overlay [data-focus="panel-close"], .rt-overlay [data-focus="commission-next"]';
async function closePanels(): Promise<void> {
  for (let i = 0; i < 10 && root.dataset['panel']; i++) {
    q(CLOSE).click();
    await settle();
  }
}
/** Past the commission and the first tick's panel, paused. */
async function ready(): Promise<void> {
  await closePanels();
  await controller.step(1);
  await settle();
  await closePanels();
}
const live = (): string => q('[data-live="rt"]').textContent;
/** The words of the visible items of a brings box, by group. */
function words(box: FakeElement): Record<'tasks' | 'gives' | 'takes' | 'none', string[]> {
  const visible = (selector: string): string[] => box.querySelectorAll(selector).filter((node) => !node.hidden && !node.closest('[hidden]')).map((node) => node.textContent);
  return { tasks: visible('.rt-brings-tasks .rt-brings-item'), gives: visible('.rt-brings-gives .rt-brings-item'), takes: visible('.rt-brings-takes .rt-brings-item'), none: visible('.rt-brings-none') };
}

// ---------------------------------------------------------------- The food forecast

/** What the view tells of the food and the season, put over the real view (the controller's view is the screen's only source). */
function overrideView(over: () => Partial<Pick<RtView, 'food' | 'season' | 'year'>>): void {
  const real = controller.view.bind(controller);
  (controller as { view: RtController['view'] }).view = () => {
    const view = real();
    return view ? ({ ...view, ...over() } as RtView) : view;
  };
}
const forecast = (over: Partial<RtFoodForecast>): RtFoodForecast => ({ foodSeasons: 4, seasonsToHarvest: 2, foodLastsToHarvest: true, expectedCrop: 0, foodSeasonsWithCrop: 4, ...over });
/** A tick on: the screen reads the view again. */
async function tickOn(): Promise<void> {
  await controller.step(1);
  await settle();
}
const noticeOf = (): FakeElement | null => root.querySelector('.rt-notice[data-notice="food_short"]');
const cardLines = (): string[] => q('.hud-popover-host').querySelectorAll('.popover-forecast').map((node) => node.textContent);
const occurrences = (text: string, part: string): number => text.split(part).length - 1;

describe('the card of the food stocks', () => {
  it('says that the food lasts, on the card of the larder and on that of the ark\'s stores', async () => {
    await ready();
    expect(controller.view()?.food.foodLastsToHarvest).toBe(true);
    for (const stock of ['larder', 'stores']) {
      q(`.hud-stock[data-stock="${stock}"]`).click();
      await settle();
      expect(cardLines()).toEqual([t('ui.forecast.food_lasts')]);
      q(`.hud-stock[data-stock="${stock}"]`).click();
      await settle();
    }
    // The other stocks say nothing of food.
    q('.hud-stock[data-stock="logs"]').click();
    await settle();
    expect(cardLines()).toEqual([]);
  });

  it('says in seasons, whole, that the food does not last, with the crop where one is expected, and changes in place with the forecast', async () => {
    await ready();
    let food = forecast({ foodLastsToHarvest: false, foodSeasons: 2, seasonsToHarvest: 4, expectedCrop: 6.5, foodSeasonsWithCrop: 3 });
    overrideView(() => ({ food }));
    q('.hud-stock[data-stock="larder"]').click();
    await settle();
    expect(cardLines()).toEqual([t('ui.forecast.food_short', { seasons: 2 }), t('ui.forecast.food_short_crop', { seasons: 3 })]);
    // The forecast says "lasts": the card follows without being closed.
    food = forecast({});
    await tickOn();
    expect(cardLines()).toEqual([t('ui.forecast.food_lasts')]);
  });

  it('says it in words where the food does not cover the meal at this season\'s end (zero), in both languages, and does not say it twice', async () => {
    await ready();
    overrideView(() => ({ food: forecast({ foodLastsToHarvest: false, foodSeasons: 0, seasonsToHarvest: 1, expectedCrop: 3, foodSeasonsWithCrop: 0 }) }));
    q('.hud-stock[data-stock="larder"]').click();
    await settle();
    // The meal is covered neither by the food nor by the food with the crop: the first line stops at the harvest, the second says the rest.
    expect(cardLines()).toEqual(["The food won't last until the next harvest.", "Even with the crop the fields are expected to give, the meal at the end of this season isn't covered."]);
    for (const line of cardLines()) expect(line).not.toMatch(/\d/);
    setLanguage('de');
    q('.hud-stock[data-stock="larder"]').click();
    await settle();
    q('.hud-stock[data-stock="larder"]').click();
    await settle();
    expect(cardLines()).toEqual(['Die Nahrung reicht nicht bis zur nächsten Ernte.', 'Auch mit der erwarteten Ernte der Felder ist die Mahlzeit am Ende dieser Jahreszeit nicht gedeckt.']);
    // No crop expected: one line, with the meal.
    overrideView(() => ({ food: forecast({ foodLastsToHarvest: false, foodSeasons: 0, seasonsToHarvest: 1, expectedCrop: 0, foodSeasonsWithCrop: 0 }) }));
    await tickOn();
    expect(cardLines()).toEqual(['Die Nahrung reicht nicht bis zur nächsten Ernte. Sie deckt die Mahlzeit am Ende dieser Jahreszeit nicht.']);
  });

  it('reads the real forecast of a game in which nobody works: from "lasts" to "won\'t last" at the harvest, and "not even this season\'s meal" in the end', async () => {
    await ready();
    q('.hud-stock[data-stock="larder"]').click();
    await settle();
    expect(cardLines()).toEqual([t('ui.forecast.food_lasts')]);
    await closePanels();
    // Seed 12 with nobody working: the food stops lasting to the harvest at the harvest's start (tick 1200), and by tick 3000 the meal at the season's end is not covered.
    await stepThrough(controller, 1250 - (controller.view()?.tick ?? 0));
    await settle();
    await closePanels();
    const view = controller.view();
    expect(view?.food.foodLastsToHarvest).toBe(false);
    expect(cardLines()).toEqual([t('ui.forecast.food_short', { seasons: view?.food.foodSeasons ?? 0 })]);
    await stepThrough(controller, 3050 - (controller.view()?.tick ?? 0));
    await settle();
    await closePanels();
    expect(controller.view()?.food.foodSeasons).toBe(0);
    expect(cardLines()).toEqual([t('ui.rt.forecast.food_short_none')]);
  });
});

describe('the notice for food that will not last', () => {
  it('comes when the forecast turns to "won\'t last", with the card\'s lines and nothing to do but put it away, and goes by itself when it lasts again', async () => {
    await ready();
    let food = forecast({});
    overrideView(() => ({ food }));
    await tickOn();
    expect(noticeOf()).toBeNull();
    food = forecast({ foodLastsToHarvest: false, foodSeasons: 1, seasonsToHarvest: 2, expectedCrop: 5, foodSeasonsWithCrop: 2 });
    await tickOn();
    const notice = noticeOf();
    expect(notice).not.toBeNull();
    expect(notice?.querySelectorAll('.t').map((node) => node.textContent)).toEqual([t('ui.forecast.food_short', { seasons: 1 }), t('ui.forecast.food_short_crop', { seasons: 2 })]);
    // No text to open, no button that does anything for the player, no advice: the one button puts the notice away.
    expect(notice?.querySelectorAll('button').map((node) => node.textContent)).toEqual([t('ui.hud.dismiss')]);
    // It stands while the forecast says so, with the same node.
    await tickOn();
    expect(noticeOf()).toBe(notice);
    // It goes by itself when the forecast says it lasts.
    food = forecast({});
    await tickOn();
    expect(noticeOf()).toBeNull();
  });

  it('pauses nothing: time runs on while it stands', async () => {
    await ready();
    let food = forecast({});
    overrideView(() => ({ food }));
    await controller.dispatch({ type: 'resume' });
    await settle();
    expect(controller.clock().running).toBe(true);
    const pausedBefore = controller.clock().pausedBy.length;
    food = forecast({ foodLastsToHarvest: false, foodSeasons: 1 });
    const from = controller.view()?.tick ?? 0;
    for (let frames = 0; (controller.view()?.tick ?? 0) < from + 30 && frames < 500; frames++) h.advance(100);
    await settle();
    expect(noticeOf()).not.toBeNull();
    expect(controller.clock().running).toBe(true);
    expect(controller.clock().pausedBy.length).toBe(pausedBefore);
    expect(root.dataset['panel']).toBe('');
  });

  it('is dismissed by the player and stays away through the season, also when the forecast flickers; comes again after "lasts" in between, and in a new season while the food still does not last', async () => {
    await ready();
    let food = forecast({ foodLastsToHarvest: false, foodSeasons: 1 });
    let season: RtView['season'] = 'harvest';
    overrideView(() => ({ food, season }));
    await tickOn();
    expect(noticeOf()).not.toBeNull();
    noticeOf()?.querySelector('button')?.click();
    await settle();
    expect(noticeOf()).toBeNull();
    // Still short, the same season: away, whatever the numbers do.
    food = forecast({ foodLastsToHarvest: false, foodSeasons: 0 });
    await tickOn();
    expect(noticeOf()).toBeNull();
    // The forecast says "lasts" in between: the dismissal is forgotten, and the next "won't last" comes again.
    food = forecast({});
    await tickOn();
    expect(noticeOf()).toBeNull();
    food = forecast({ foodLastsToHarvest: false, foodSeasons: 1 });
    await tickOn();
    expect(noticeOf()).not.toBeNull();
    // Dismissed again; a new season begins and the food still does not last: it comes again.
    noticeOf()?.querySelector('button')?.click();
    await settle();
    expect(noticeOf()).toBeNull();
    season = 'fallow';
    await tickOn();
    expect(noticeOf()).not.toBeNull();
    // The same season a year later is another season.
    noticeOf()?.querySelector('button')?.click();
    await settle();
    expect(noticeOf()).toBeNull();
    const year = (controller.view()?.year ?? 1) + 1;
    overrideView(() => ({ food, season, year }));
    await tickOn();
    expect(noticeOf()).not.toBeNull();
  });

  it('forgets a dismissal made later when the game goes back in time: the notice stands again at the earlier tick', async () => {
    await ready();
    overrideView(() => ({ food: forecast({ foodLastsToHarvest: false, foodSeasons: 1 }), season: 'harvest' }));
    await tickOn();
    await stepThrough(controller, 40);
    await settle();
    await closePanels();
    expect(noticeOf()).not.toBeNull();
    const dismissedAt = controller.view()?.tick ?? 0;
    noticeOf()?.querySelector('button')?.click();
    await settle();
    expect(noticeOf()).toBeNull();
    // Time goes on: still away, the same season.
    await stepThrough(controller, 20);
    await settle();
    expect(noticeOf()).toBeNull();
    // The game goes back to the start of the season, before the dismissal: what the player said later lies in what was gone back over.
    expect((await controller.dispatch({ type: 'return_to', point: { kind: 'season' } })).ok).toBe(true);
    await settle();
    expect(controller.view()?.tick ?? Infinity).toBeLessThan(dismissedAt);
    await closePanels();
    expect(noticeOf()).not.toBeNull();
    // And it can be dismissed again from there.
    noticeOf()?.querySelector('button')?.click();
    await settle();
    expect(noticeOf()).toBeNull();
  });

  it('at the edge of going back: a dismissal made at the very tick the game goes back to is forgotten, one made a tick before it is kept', async () => {
    await ready();
    // The season and the year are held still over the view, so that only going back in time can bring the notice again.
    overrideView(() => ({ food: forecast({ foodLastsToHarvest: false, foodSeasons: 1 }), season: 'harvest', year: 1 }));
    const season = rt.SEASON_TICKS;
    const stepTo = async (tick: number): Promise<void> => {
      await stepThrough(controller, tick - (controller.view()?.tick ?? tick));
      await settle();
      await closePanels();
    };
    const dismiss = async (): Promise<void> => {
      noticeOf()?.querySelector('button')?.click();
      await settle();
      expect(noticeOf()).toBeNull();
    };
    const back = async (): Promise<void> => {
      expect((await controller.dispatch({ type: 'return_to', point: { kind: 'season' } })).ok).toBe(true);
      await settle();
      await closePanels();
      expect(controller.view()?.tick).toBe(season);
    };
    // Dismissed at the last tick of the first season; the game goes back to the start of the second: the dismissal lies before it, and stays.
    await stepTo(season - 1);
    expect(noticeOf()).not.toBeNull();
    await dismiss();
    await stepTo(season + 20);
    await back();
    expect(noticeOf()).toBeNull();
    // Dismissed at the start of the second season, the very tick the game then goes back to: forgotten, and the notice stands again. (It is
    // brought back at that tick by the forecast saying "lasts" in between, as the player would see it, and dismissed there.)
    overrideView(() => ({ food: forecast({}), season: 'harvest', year: 1 }));
    await controller.dispatch({ type: 'set_speed', speed: 2 });
    await settle();
    overrideView(() => ({ food: forecast({ foodLastsToHarvest: false, foodSeasons: 1 }), season: 'harvest', year: 1 }));
    await controller.dispatch({ type: 'set_speed', speed: 1 });
    await settle();
    expect(controller.view()?.tick).toBe(season);
    expect(noticeOf()).not.toBeNull();
    await dismiss();
    await stepTo(season + 20);
    await back();
    expect(noticeOf()).not.toBeNull();
  });

  it('is said once in the live region when it comes, not on every refresh, and again when it comes again', async () => {
    await ready();
    let food = forecast({});
    overrideView(() => ({ food }));
    await tickOn();
    const mark = (): void => {
      q('[data-live="rt"]').textContent = 'marker';
    };
    mark();
    food = forecast({ foodLastsToHarvest: false, foodSeasons: 1, expectedCrop: 5, foodSeasonsWithCrop: 2 });
    await tickOn();
    const said = live();
    expect(occurrences(said, t('ui.forecast.food_short', { seasons: 1 }))).toBe(1);
    expect(occurrences(said, t('ui.forecast.food_short_crop', { seasons: 2 }))).toBe(1);
    // Refreshes of the screen (ticks, a card opened, an action) say nothing more.
    mark();
    for (let i = 0; i < 3; i++) await tickOn();
    q('.hud-stock[data-stock="larder"]').click();
    await settle();
    q('.hud-stock[data-stock="larder"]').click();
    await settle();
    await controller.dispatch({ type: 'set_speed', speed: 2 });
    await settle();
    expect(live()).toBe('marker');
    // It lasts, and short again: it comes again, and is said again.
    food = forecast({});
    await tickOn();
    mark();
    food = forecast({ foodLastsToHarvest: false, foodSeasons: 1 });
    await tickOn();
    expect(occurrences(live(), t('ui.forecast.food_short', { seasons: 1 }))).toBe(1);
  });

  it('follows the language: the notice and the card say their lines in German after a change of language', async () => {
    await ready();
    overrideView(() => ({ food: forecast({ foodLastsToHarvest: false, foodSeasons: 1 }) }));
    await tickOn();
    expect(q('.rt-notice[data-notice="food_short"] .t').textContent).toBe(t('ui.forecast.food_short', { seasons: 1 }));
    dispose();
    setLanguage('de');
    mount();
    await settle();
    expect(q('.rt-notice[data-notice="food_short"] .t').textContent).toBe(t('ui.forecast.food_short', { seasons: 1 }));
    expect(q('.rt-notice[data-notice="food_short"] .t').textContent).toContain('Nahrung');
  });
});

// ---------------------------------------------------------------- What a role brings

const roleRow = (role: string): FakeElement => q(`.rt-side [data-focus="role:${role}"]`);
const rowBrings = (role: string): FakeElement => q(`.rt-side [data-focus="role:${role}"] .rt-choice-brings`);

async function openPanel(member: string): Promise<void> {
  q(`.rt-member[data-member="${member}"]`).click();
  await settle();
}

describe("a member's panel: what the role they have brings in a season", () => {
  it('has no lines for a member with no role, and for a hewer: what a season gives and takes, from the view, under what they do now', async () => {
    await ready();
    await openPanel('shem');
    expect(q('.rt-side .rt-now-brings').hidden).toBe(true);
    await controller.dispatch({ type: 'set_role', member: 'shem', role: 'hewer', zone: null });
    await settle();
    const now = q('.rt-side .rt-now-brings');
    expect(now.hidden).toBe(false);
    const brings = controller.view()?.members.find((m) => m.id === 'shem')?.brings;
    expect(brings?.role).toBe('hewer');
    const model = bringsModel(brings ?? null, rtRoleOwnTasks('hewer'));
    expect(words(q('.rt-side .rt-brings-now'))).toEqual({ tasks: [], gives: model?.gives.map(say), takes: model?.takes.map(say), none: [] });
    expect(words(q('.rt-side .rt-brings-now')).gives[0]).toMatch(/^Beams: about \d+(\.\d)?$/);
    expect(now.textContent).toContain(t('ui.rt.brings.title'));
    // The lines are under the member's own "now" lines, before the buttons.
    const order = q('.rt-side .rt-section-body').children.map((node) => node.className);
    expect(order.indexOf('rt-now-brings')).toBeGreaterThan(order.indexOf('rt-now-doing'));
    expect(order.indexOf('rt-now-brings')).toBeLessThan(order.indexOf('btn btn-primary rt-recall'));
  });

  it('is the same, in German, with the German names', async () => {
    setLanguage('de');
    dispose();
    mount();
    await ready();
    await openPanel('shem');
    await controller.dispatch({ type: 'set_role', member: 'shem', role: 'hewer', zone: null });
    await settle();
    expect(words(q('.rt-side .rt-brings-now')).gives[0]).toMatch(/^Balken: etwa \d+(,\d)?$/);
    expect(words(q('.rt-side .rt-brings-now')).takes[0]).toMatch(/^Stämme: etwa \d+(,\d)?$/);
    expect(q('.rt-side .rt-brings-now .rt-brings-gives .rt-brings-label').textContent).toBe(t('ui.outlook.gives_title'));
  });

  it('a role that finds no work says so in one line, and says no amounts', async () => {
    await ready();
    await openPanel('shem');
    // A hauler with no pile to fetch from: the simulation answers with no tasks.
    await controller.dispatch({ type: 'set_role', member: 'shem', role: 'hauler', zone: null });
    await settle();
    const brings = controller.view()?.members.find((m) => m.id === 'shem')?.brings;
    expect(brings?.tasks).toEqual([]);
    expect(words(q('.rt-side .rt-brings-now'))).toEqual({ tasks: [], gives: [], takes: [], none: [t('ui.rt.brings.no_work')] });
  });

  it('the lines change in place while time runs: no node is taken out, and the words follow the view', async () => {
    await ready();
    await openPanel('shem');
    await controller.dispatch({ type: 'set_role', member: 'shem', role: 'farmer', zone: null });
    await controller.dispatch({ type: 'set_role', member: 'noah', role: 'hewer', zone: null });
    await settle();
    const before = new Set(root.all());
    await controller.dispatch({ type: 'set_speed', speed: 4 });
    await controller.dispatch({ type: 'resume' });
    await settle();
    const from = controller.view()?.tick ?? 0;
    const seen = new Set<string>();
    for (let frames = 0; (controller.view()?.tick ?? 0) < from + 400 && controller.clock().running && frames < 5000; frames++) {
      h.advance(100);
      seen.add(q('.rt-side .rt-brings-now').textContent);
    }
    await settle();
    expect(controller.view()?.tick).toBeGreaterThanOrEqual(from + 100);
    expect([...before].filter((node) => !root.contains(node)).map((node) => node.className)).toEqual([]);
    const brings = controller.view()?.members.find((m) => m.id === 'shem')?.brings;
    const model = bringsModel(brings ?? null, rtRoleOwnTasks('farmer'));
    const shown = words(q('.rt-side .rt-brings-now'));
    expect([shown.tasks, shown.gives, shown.takes, shown.none]).toEqual([model?.tasks.map(say) ?? [], model?.gives.map(say) ?? [], model?.takes.map(say) ?? [], model?.line ? [say(model.line)] : []]);
  });
});

describe('the list of roles: what a season of each would bring for this member', () => {
  it('each role that can be given says it, as the controller answers; a role refused keeps its reason and shows no outlook; a role that needs a place says it in the list of places', async () => {
    await ready();
    await openPanel('ham');
    for (const role of ['hewer', 'hauler', 'farmer']) {
      const result = controller.outlook('ham', role as never, null);
      expect(result?.ok, role).toBe(true);
      const model = result?.ok ? bringsModel(result.outlook, rtRoleOwnTasks(role as never)) : null;
      const shown = words(rowBrings(role));
      expect(rowBrings(role).hidden, role).toBe(false);
      expect([shown.tasks, shown.gives, shown.takes, shown.none], role).toEqual([model?.tasks.map(say) ?? [], model?.gives.map(say) ?? [], model?.takes.map(say) ?? [], model?.line ? [say(model.line)] : []]);
    }
    // The joiner needs a skill: the row says why, and shows nothing of an outlook.
    expect(roleRow('joiner').getAttribute('aria-disabled')).toBe('true');
    expect(roleRow('joiner').querySelector('.rt-choice-note')?.textContent).toBe(t('ui.refusal.skill_missing'));
    expect(rowBrings('joiner').hidden).toBe(true);
    // So does the tar boiler (tar boiling is not learned at the start): its row says why, and no line stands either.
    expect(controller.outlook('ham', 'pitch_worker', null)).toMatchObject({ ok: false, reason: 'skill_missing' });
    expect(roleRow('pitch_worker').getAttribute('aria-disabled')).toBe('true');
    expect(roleRow('pitch_worker').querySelector('.rt-choice-note')?.textContent).toBe(t('ui.refusal.skill_missing'));
    expect(rowBrings('pitch_worker').hidden).toBe(true);
    expect(words(rowBrings('pitch_worker'))).toEqual({ tasks: [], gives: [], takes: [], none: [] });
    // A feller needs a place: no line in this list, but the hint stays.
    expect(rowBrings('feller').hidden).toBe(true);
    expect(roleRow('feller').querySelector('.rt-choice-note')?.textContent).toBe(t('ui.rt.role_hint.feller'));
    // The note that says what the amounts are for stands while a row shows them.
    expect(q('.rt-side .rt-brings-note').hidden).toBe(false);
    expect(q('.rt-side .rt-brings-note').textContent).toBe(t('ui.rt.brings.pace_note'));
  });

  it('the note of what the amounts are for stands only while a row really shows lines: not when no row does, though the member has a role', async () => {
    await ready();
    // The simulation gives no outlook at all, and the view's own lines of the member are none.
    (controller as { outlook: RtController['outlook'] }).outlook = () => null;
    const real = controller.view.bind(controller);
    (controller as { view: RtController['view'] }).view = () => {
      const view = real();
      return view ? ({ ...view, members: view.members.map((m) => ({ ...m, brings: null })) } as RtView) : view;
    };
    await controller.dispatch({ type: 'set_role', member: 'ham', role: 'hewer', zone: null });
    await openPanel('ham');
    for (const role of ['hewer', 'hauler', 'farmer']) expect(rowBrings(role).hidden, role).toBe(true);
    expect(q('.rt-side .rt-brings-note').hidden).toBe(true);
    await tickOn();
    expect(q('.rt-side .rt-brings-note').hidden).toBe(true);
  });

  it('the role the member has says the same as the lines under what they do now', async () => {
    await ready();
    await controller.dispatch({ type: 'set_role', member: 'ham', role: 'hewer', zone: null });
    await openPanel('ham');
    expect(words(rowBrings('hewer'))).toEqual(words(q('.rt-side .rt-brings-now')));
  });

  it('every row has the same parts, whatever it says: none differs in shape from another; no row is marked, sorted or worded above another', async () => {
    await ready();
    await openPanel('ham');
    const rows = ['hewer', 'hauler', 'farmer', 'joiner', 'feller', 'tar_gatherer', 'pitch_worker', 'storekeeper'].map(rowBrings);
    // The same parts (the single line and the three groups with their labels); the items in a group come as many as there are amounts.
    const shape = (node: FakeElement): string[] => node.querySelectorAll('*').map((child) => child.className).filter((name) => name !== 'rt-brings-item');
    for (const row of rows) {
      expect(row.className).toBe('rt-brings rt-choice-brings');
      expect(shape(row)).toEqual(shape(rows[0] as FakeElement));
      expect([...row.attributes.keys()].filter((name) => name !== 'data-shape')).toEqual([]);
    }
    // The rows stand in the order of the roles, whatever they bring (not by yield); no row says "most", "best" or "recommended" or marks itself.
    const order = q('.rt-side .rt-choices').children.map((node) => node.getAttribute('data-focus'));
    expect(order).toEqual([...rt.ROLES, null].map((role) => `role:${role ?? 'none'}`));
    const text = rows.map((row) => row.textContent).join(' ');
    expect(text).not.toMatch(/most|best|recommend|meiste|beste|empfohlen/i);
    for (const row of q('.rt-side .rt-choices').children) expect(row.className).not.toMatch(/best|top|recommended|highlight/);
  });

  it('shows nothing of unity, the tools or practice: no factor, percentage or bar, and not the word of unity', async () => {
    await ready();
    await controller.dispatch({ type: 'set_role', member: 'ham', role: 'farmer', zone: null });
    await openPanel('ham');
    const view = controller.view();
    const unity = t(unityKey(view?.unity ?? 'steady'));
    const boxes = [...q('.rt-side').querySelectorAll('.rt-brings')];
    expect(boxes.length).toBeGreaterThan(3);
    for (const box of boxes) {
      expect(box.textContent).not.toMatch(/%|×|factor|Faktor/i);
      expect(box.textContent).not.toContain(unity);
      expect(box.querySelectorAll('[role="progressbar"], progress, meter').length).toBe(0);
    }
    for (const node of q('.rt-side').querySelectorAll('.rt-brings, .rt-brings *')) {
      for (const [name, value] of node.attributes) if (name !== 'data-shape' && name !== 'class') expect(`${name}=${value}`).not.toMatch(/unity|factor|percent/i);
    }
  });
});

describe('the list of places: what a season at each place would bring', () => {
  it('each place says it, from the controller\'s answer for that place, in the order the places are listed; the row refused keeps its reason', async () => {
    await ready();
    await controller.dispatch({ type: 'set_role', member: 'ham', role: 'tar_gatherer', zone: null }).catch(() => undefined);
    // Explore for a wood: the land around home that is explored at the start (the household's valley) holds woods.
    await openPanel('shem');
    roleRow('feller').click();
    await settle();
    const view = controller.view() as RtView;
    const places = zonePlaces(view, 'feller');
    expect(places.length).toBeGreaterThan(0);
    const rows = q('.rt-side .rt-places').querySelectorAll('.rt-choice');
    expect(rows.length).toBe(places.length);
    rows.forEach((row, i) => {
      const result = controller.outlook('shem', 'feller', places[i]?.point ?? null);
      const brings = row.querySelector('.rt-choice-brings') as FakeElement;
      if (!result?.ok) {
        expect(brings.hidden).toBe(true);
        return;
      }
      const model = bringsModel(result.outlook, rtRoleOwnTasks('feller'));
      const shown = words(brings);
      expect([shown.tasks, shown.gives, shown.takes, shown.none]).toEqual([model?.tasks.map(say) ?? [], model?.gives.map(say) ?? [], model?.takes.map(say) ?? [], model?.line ? [say(model.line)] : []]);
    });
    // Every row has the same parts.
    const shape = (node: FakeElement): string[] => node.querySelectorAll('*').map((child) => child.className);
    const first = rows[0]?.querySelector('.rt-choice-brings') as FakeElement;
    for (const row of rows) expect(shape(row.querySelector('.rt-choice-brings') as FakeElement)).toEqual(shape(first));
    // The note that says what the amounts are for.
    expect(q('.rt-side .rt-brings-note').hidden).toBe(false);
  });

  it('works the rows out one after the other from the top, not all at once: the first rows when the list opens, the rest in the frames that follow', async () => {
    await ready();
    // A hauler's list holds the default place and every wood and tar pit explored: more than one row.
    await controller.dispatch({ type: 'set_role', member: 'shem', role: 'hauler', zone: null });
    await openPanel('shem');
    schedule.budgetMs = -1;
    let asked = 0;
    const real = controller.outlook.bind(controller);
    (controller as { outlook: RtController['outlook'] }).outlook = (member, role, zone) => {
      asked++;
      return real(member, role, zone);
    };
    roleRow('hauler').click();
    // The list is built and the first row asked at once; the rest wait for the next frames.
    const rows = q('.rt-side .rt-places').querySelectorAll('.rt-choice');
    expect(rows.length).toBeGreaterThan(1);
    expect(asked).toBe(1);
    expect((rows[0]?.querySelector('.rt-choice-brings') as FakeElement).hidden).toBe(false);
    await settle();
    expect(asked).toBe(rows.length);
    // Closing the list in the middle of its rows asks for no more: of the places with a point of their own, none is asked.
    let points = 0;
    (controller as { outlook: RtController['outlook'] }).outlook = (member, role, zone) => {
      if (zone !== null) points++;
      return real(member, role, zone);
    };
    q('.rt-side [data-focus="list-back"]').click();
    roleRow('hauler').click();
    q('.rt-side [data-focus="list-back"]').click();
    await settle();
    expect(points).toBe(0);
  });

  it('the places are asked again with the refusals, not on every tick of time', async () => {
    await ready();
    await openPanel('shem');
    roleRow('feller').click();
    await settle();
    let asked = 0;
    const real = controller.outlook.bind(controller);
    (controller as { outlook: RtController['outlook'] }).outlook = (member, role, zone) => {
      asked++;
      return real(member, role, zone);
    };
    // Ten ticks of time: the refusals are not asked again, nor the outlooks.
    await controller.step(10);
    await settle();
    expect(asked).toBe(0);
    // Thirty more: they are, once.
    await controller.step(30);
    await settle();
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThanOrEqual(q('.rt-side .rt-places').querySelectorAll('.rt-choice').length);
  });
});

/** A prepared game of the tests (a save of the season engine, carried over) in place of the seed-12 start, with the screen mounted on it. */
async function useFixture(name: FixtureName): Promise<void> {
  dispose();
  controller.dispose();
  h = harness({ campaignText: serializeCampaign(fixtureCampaign(name)) });
  controller = await started(h, 1);
  mount();
  await ready();
}

/** The first member the controller would give the role as it stands (the lines of a season of it), with the outlook it answers. */
function whoCanDo(role: RtRoleId): { member: string; outlook: RtRoleOutlook } {
  for (const member of controller.view()?.members ?? []) {
    const result = controller.outlook(member.id, role, null);
    if (result?.ok && result.outlook?.gives.some((amount) => amount.resource === 'stage')) return { member: member.id, outlook: result.outlook };
  }
  throw new Error(`nobody can do ${role} with a stage built`);
}

describe('a game with a hull to build: the lines of a season that builds into a stage', () => {
  it('a joiner says what they build into which stage and what it takes, in both languages', async () => {
    await useFixture('early');
    const { member, outlook } = whoCanDo('joiner');
    expect(outlook.tasks).toEqual(['join']);
    await openPanel(member);
    await controller.dispatch({ type: 'set_role', member: member as MemberId, role: 'joiner', zone: null });
    await settle();
    const stage = outlook.gives.find((amount) => amount.resource === 'stage')?.stage;
    expect(stage).toBe('frame');
    const now = words(q('.rt-side .rt-brings-now'));
    expect(now.none).toEqual([]);
    expect(now.tasks).toEqual([]);
    expect(now.gives).toHaveLength(1);
    expect(now.gives[0]).toMatch(/^Hull frame: about \d+(\.\d)? built in$/);
    expect(now.takes).toHaveLength(1);
    expect(now.takes[0]).toMatch(/^Beams: about \d+(\.\d)?$/);
    // The row of the role says the same, and the German has the German names.
    expect(words(rowBrings('joiner'))).toEqual(now);
    setLanguage('de');
    dispose();
    mount();
    await ready();
    await openPanel(member);
    const german = words(q('.rt-side .rt-brings-now'));
    expect(german.gives).toHaveLength(1);
    expect(german.gives[0]).toMatch(/^Rumpfrahmen: etwa \d+(,\d)? verbaut$/);
    expect(german.takes[0]).toMatch(/^Balken: etwa \d+(,\d)?$/);
  });

  it('a pitch worker who coats says the same of the coating, and one who boils says the prepared tar', async () => {
    await useFixture('late');
    const { member, outlook } = whoCanDo('pitch_worker');
    expect(outlook.tasks).toEqual(['coat']);
    await openPanel(member);
    await controller.dispatch({ type: 'set_role', member: member as MemberId, role: 'pitch_worker', zone: null });
    await settle();
    expect(outlook.gives.find((amount) => amount.resource === 'stage')?.stage).toBe('coating');
    const now = words(q('.rt-side .rt-brings-now'));
    expect(now.tasks).toEqual([]);
    expect(now.gives[0]).toMatch(/^Tar coating: about \d+(\.\d)? built in$/);
    expect(now.takes[0]).toMatch(/^Prepared tar: about \d+(\.\d)?$/);
    setLanguage('de');
    dispose();
    mount();
    await ready();
    await openPanel(member);
    const german = words(q('.rt-side .rt-brings-now'));
    expect(german.gives[0]).toMatch(/^Teerschicht: etwa \d+(,\d)? verbaut$/);
    expect(german.takes[0]).toMatch(/^Teer \(gekocht\): etwa \d+(,\d)?$/);
    // One who boils: a game whose coating is not the stage yet (the fixture `midgame`), where the tar boiler's work is boiling.
    setLanguage('en');
    await useFixture('midgame');
    const boiling = controller.outlook('noah', 'pitch_worker', null);
    expect(boiling?.ok ? boiling.outlook?.tasks : null).toEqual(['boil_tar']);
    await openPanel('noah');
    await controller.dispatch({ type: 'set_role', member: 'noah', role: 'pitch_worker', zone: null });
    await settle();
    const boils = words(q('.rt-side .rt-brings-now'));
    // Boiling is the tar boiler's own work: no line names it; what it gives and takes does.
    expect(boils.tasks).toEqual([]);
    expect(boils.gives).toHaveLength(1);
    expect(boils.gives[0]).toMatch(/^Prepared tar: about \d+(\.\d)?$/);
    expect(boils.takes).toHaveLength(1);
    expect(boils.takes[0]).toMatch(/^Raw tar: about \d+(\.\d)?$/);
    setLanguage('de');
    dispose();
    mount();
    await ready();
    await openPanel('noah');
    const germanBoils = words(q('.rt-side .rt-brings-now'));
    expect(germanBoils.gives[0]).toMatch(/^Teer \(gekocht\): etwa \d+(,\d)?$/);
    expect(germanBoils.takes[0]).toMatch(/^Teer \(roh\): etwa \d+(,\d)?$/);
  });

  it('a button of the list of work reads as separate lines, in its text and in its name: the role, the hint, what it gives, what it takes', async () => {
    await useFixture('early');
    const { member } = whoCanDo('joiner');
    await openPanel(member);
    // The row of the hewer holds two amounts (the beams it gives, the logs it takes) and no line for the work.
    const row = roleRow('hewer');
    const text = row.textContent.replace(/\s+/g, ' ').trim();
    expect(text).toBe(`${t('ui.rt.role.hewer')} ${t('ui.rt.role_hint.hewer')} ${t('ui.outlook.gives_title')} ${rowGives('hewer')} ${t('ui.outlook.takes_title')} ${rowTakes('hewer')}`);
    expect(rowGives('hewer')).toMatch(/^Beams: about \d+(\.\d)?$/);
    expect(rowTakes('hewer')).toMatch(/^Logs: about \d+(\.\d)?$/);
    // No separator is written by the code: the words of the lines come apart by the spaces between the parts alone.
    expect(row.textContent).not.toContain(',');
    expect(row.textContent).not.toMatch(/\S(Gives|Takes)/);
  });
});

const rowGives = (role: string): string => words(rowBrings(role)).gives.join(' ');
const rowTakes = (role: string): string => words(rowBrings(role)).takes.join(' ');
