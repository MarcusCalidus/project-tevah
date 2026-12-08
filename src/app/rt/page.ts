import { arkPlan } from '../../art/ark-plan.ts';
import { paletteCssText } from '../../art/palette.ts';
import { getLanguage, setLanguage, t } from '../../i18n/index.ts';
import { rt } from '../../sim/index.ts';
import { mountRtShell } from '../../ui/rt/index.ts';
import type { RtView } from '../../sim/index.ts';
import { isFixtureName, memorySaveStores, randomSeed } from '../controller/index.ts';
import { settleFonts } from '../fonts.ts';
import { parseMapHooks } from '../map-page.ts';
import type { Hooks } from '../hooks.ts';
import { readOptions, soundIsOn, writeOptions } from '../options.ts';
import type { OptionsStorage } from '../options.ts';
import { createRtController } from './controller.ts';
import type { FrameScheduler, VisibilitySource } from './controller.ts';
import { indexedDbHookStores } from './hook-record.ts';
import { memoryKeptStore } from './kept.ts';
import type { ClockView, RtController, RtControllerAction, RtActionResult, StepResult } from './types.ts';

/*
 * The page of `?rt=1` (docs/rtwp-plan.md, steps 28 to 31): the controller of the game in real time with
 * the shell of step 29c (`src/ui/rt/shell.ts`: the play screen of step 29a and the other screens) mounted
 * into its root. The root carries the controller's state as data attributes, so that browser tests wait on
 * attributes, and `window.__tevahRt` drives the game without waiting for real time.
 */

/** A member's place or point and heading, as the browser tests read them (from the view). */
export interface HookPlace {
  readonly id: string;
  readonly place: number | null;
  readonly point: { readonly x: number; readonly y: number };
  readonly heading: { readonly from: number; readonly to: number } | null;
  readonly doing: string;
}

/** `window.__tevahRt`: installed with `?rt=1` only. */
export interface RtHooks {
  /** Runs up to `n` ticks at once through the clock's path (events, pauses, save moments), also while paused; stops after a tick that pauses. */
  step(n: number): Promise<StepResult>;
  /** The tick now, or null without a campaign. */
  tick(): number | null;
  /** Every member's place (a hex while at a place) or point on a way, with the heading on a way. */
  places(): readonly HookPlace[] | null;
  /** Running or paused, the speed, and what paused the game. */
  clock(): ClockView;
  /** The player's view, as plain data. */
  view(): RtView | null;
  /** Any action of the controller or of the simulation, through the controller's queue. */
  dispatch(action: RtControllerAction): Promise<RtActionResult>;
  /** Waits for every write that has been started. */
  flush(): Promise<void>;
  /** The controller itself, for what the list above does not name (its queries and subscriptions). */
  readonly controller: RtController;
  /** The calendar: ticks a second at 1× and ticks a season, from the engine. */
  readonly ticksPerSecond: number;
  readonly seasonTicks: number;
}

/** Animation frames, from the browser. */
const animationFrames: FrameScheduler = (frame) => {
  let id = 0;
  let stopped = false;
  const loop = (): void => {
    if (stopped) return;
    frame();
    id = requestAnimationFrame(loop);
  };
  id = requestAnimationFrame(loop);
  return () => {
    stopped = true;
    cancelAnimationFrame(id);
  };
};

/** The page's visibility, from the browser. */
const pageVisibility: VisibilitySource = (listener) => {
  const changed = (): void => listener(document.visibilityState === 'hidden');
  document.addEventListener('visibilitychange', changed);
  return () => document.removeEventListener('visibilitychange', changed);
};

/** Writes the controller's state onto the root as data attributes. */
function reflect(root: HTMLElement, controller: RtController, full: boolean): void {
  root.dataset['rtTick'] = String(controller.view()?.tick ?? '');
  if (!full) return;
  const clock = controller.clock();
  root.dataset['rtRunning'] = clock.running ? '1' : '0';
  root.dataset['rtSpeed'] = String(clock.speed);
  root.dataset['rtPausedBy'] = clock.pausedBy.map((p) => p.cause).join(' ');
  root.dataset['rtSaving'] = controller.saving();
  root.dataset['rtStatus'] = controller.status().kind;
}

/**
 * Builds the controller (the hook's own IndexedDB record, or memory with `?nosave=1`, or a fixture of the
 * season engine carried over on a slot in memory of its own with `?fixture=`), starts a new campaign when no
 * game was loaded (paused at the commission, as the test bed of steps 28 and 29a opens), mounts the shell and
 * installs the hooks. A game loaded from the record opens on the title, which offers "Continue" (as the
 * turn-based game opens); a fixture opens on the play screen.
 */
export async function startRt(app: HTMLElement, hooks: Hooks, storage: () => OptionsStorage | undefined): Promise<void> {
  // The typefaces are asked for at once and settled before anything is drawn, as on the turn-based page.
  const fonts = settleFonts();
  const fixture = hooks.fixture !== undefined && isFixtureName(hooks.fixture) ? hooks.fixture : undefined;
  const inMemory = hooks.nosave || fixture !== undefined;
  // While `?rt=1` is a test bed, its game lives in a record of its own (`hook-record.ts`, key `rt_hook_campaign`):
  // the page neither reads nor writes the turn-based game's `campaign` and `plan` records, so it carries no
  // turn-based game over and needs no kept records (in memory, always empty). The controller can do both, and
  // its unit tests cover them on injected stores. STEP 32 must give the controller the slot's own records here,
  // `indexedDbSaveStores()` and `indexedDbKeptStore()`, so that the game in real time carries the player's
  // turn-based game over and keeps a copy of it; whatever was saved under `rt_hook_campaign` in between was
  // never published and may be left behind.
  const controller = await createRtController({
    stores: inMemory ? memorySaveStores() : indexedDbHookStores(),
    kept: memoryKeptStore(),
    options: { read: () => readOptions(storage()), write: (change) => writeOptions(storage(), change) },
    now: () => performance.now(),
    frames: animationFrames,
    visibility: pageVisibility,
    newSeed: randomSeed,
    ...(hooks.seed !== undefined ? { seed: hooks.seed } : {}),
    ...(fixture !== undefined ? { fixture } : {}),
  });
  const loaded = controller.view() !== null;
  if (!loaded) await controller.dispatch({ type: 'new_campaign' });

  await fonts;
  const palette = document.createElement('style');
  palette.textContent = paletteCssText();
  document.head.append(palette);
  document.documentElement.classList.add('map-page');
  document.title = t('ui.game_title');
  document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
  const root = document.createElement('div');
  root.className = 'rt-screen';
  // `?still=1`: no movement at all, for pictures (as on the map's page).
  if (parseMapHooks(window.location.search).still) root.dataset['still'] = '1';
  // A phone held upright shows only the request to turn it (src/app/style.css).
  const rotate = document.createElement('div');
  rotate.className = 'screen rotate-screen';
  rotate.setAttribute('role', 'status');
  rotate.textContent = t('ui.rotate_device');
  app.replaceChildren(root, rotate);
  mountRtShell(root, {
    controller,
    arkSketch: (design) => arkPlan(design).svg,
    // The sound of the game in real time is step 30's: until then the port holds the player's switch only, stored as on the turn-based page.
    sound: {
      enabled: () => soundIsOn(readOptions(storage())),
      setEnabled: (on) => writeOptions(storage(), { sound: on }),
    },
    setLanguage: (language) => {
      setLanguage(language);
      writeOptions(storage(), { lang: language });
    },
    ...(loaded && fixture === undefined ? { titleFirst: true } : {}),
  });
  controller.subscribe(() => reflect(root, controller, true));
  controller.subscribeTime(() => reflect(root, controller, false));
  reflect(root, controller, true);

  const hooksObject: RtHooks = {
    step: (n) => controller.step(n),
    tick: () => controller.view()?.tick ?? null,
    places: () =>
      controller.view()?.members.map((m) => ({
        id: m.id,
        place: m.place,
        point: { x: m.point.x, y: m.point.y },
        heading: m.heading ? { from: m.heading.from, to: m.heading.to } : null,
        doing: m.doing,
      })) ?? null,
    clock: () => controller.clock(),
    view: () => controller.view(),
    dispatch: (action) => controller.dispatch(action),
    flush: () => controller.flush(),
    controller,
    ticksPerSecond: rt.TICKS_PER_SECOND,
    seasonTicks: rt.SEASON_TICKS,
  };
  (window as unknown as { __tevahRt?: RtHooks }).__tevahRt = hooksObject;
  root.dataset['rtReady'] = '1';
  document.documentElement.dataset['ready'] = '1';
}
