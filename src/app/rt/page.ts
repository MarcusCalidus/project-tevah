import { arkPlan } from '../../art/ark-plan.ts';
import { paletteCssText } from '../../art/palette.ts';
import { getLanguage, setLanguage, t } from '../../i18n/index.ts';
import { isFixtureName, rt } from '../../sim/index.ts';
import { mountRtShell } from '../../ui/rt/index.ts';
import type { RtView } from '../../sim/index.ts';
import { indexedDbSaveStores, memorySaveStores, randomSeed } from '../controller/index.ts';
import { settleFonts } from '../fonts.ts';
import { parseMapHooks, yawRadians } from '../map-page.ts';
import { mountMap } from '../../render/index.ts';
import type { MapView } from '../../render/index.ts';
import { sceneOfMap } from '../sound/scene.ts';
import type { SceneSource } from '../sound/scene.ts';
import { rtMapAdapter } from './map-port.ts';
import { laterMapPort } from './map-later.ts';
import { facesNorth } from '../../render/camera.ts';
import type { Hooks } from '../hooks.ts';
import { narrationIsOn, readOptions, soundIsOn, writeOptions } from '../options.ts';
import type { OptionsStorage } from '../options.ts';
import { createAudio } from '../../audio/index.ts';
import { createAmbienceFiles } from '../sound/ambience.ts';
import { browserHost, deviceMemoryGb, isPhone } from '../sound/browser.ts';
import { MUSIC_IN_BUILD } from '../sound/music-build.ts';
import { musicSource } from '../sound/recorded.ts';
import { createSound } from '../sound/index.ts';
import type { RtSoundSituation, Sound } from '../sound/index.ts';
import { loadBytes } from '../sound/load.ts';
import { createNarration } from '../sound/narration.ts';
import type { Narration } from '../sound/narration.ts';
import { COMMISSION_TEXT } from '../sound/situation.ts';
import type { ShortSound } from '../sound/situation.ts';
import { createRtController } from './controller.ts';
import type { FrameScheduler, VisibilitySource } from './controller.ts';
import { indexedDbKeptStore, memoryKeptStore } from './kept.ts';
import { consoleWarning, createStayAsker } from './stay-asker.ts';
import type { StayMode, StayWorkerPort } from './stay-asker.ts';
import type { StayReply } from './stay-work.ts';
import type { ClockView, RtController, RtControllerAction, RtActionResult, StepResult } from './types.ts';

/*
 * The page of the game (since step 32c every visitor's; until then behind `?rt=1`): the controller of the game in real time with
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

/** `window.__tevahRt`: installed by the page for the browser tests and the pictures. */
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

/** `window.__tevahSound`, for the browser tests (as on the turn-based page, with the holds and the narration's requests). */
export interface RtSoundHooks {
  /** What the interface last told the sound. */
  situation(): RtSoundSituation | undefined;
  /** The short sounds that were asked for, in order (whether or not they could sound). */
  sounds(): readonly string[];
  /** The short sounds that were passed on to the engine. */
  passed(): readonly string[];
  /** What was asked of the engine's music, in order, as `name args`: pieces, rotations, pieces in between, holds and releases. */
  music(): readonly string[];
  /** The addresses the narration fetched (none while no clip exists). */
  fetched(): readonly string[];
}

/**
 * The sound of the game in real time (step 30): one audio object, made now, which makes no AudioContext and no sound until the player's
 * first tap, click or key press; the ambient recordings are fetched from here on, in the background, but not on a phone; and the
 * narration's hooks, which fetch nothing while no clip exists. `scene` is what the map shows (step 29b: `sceneInView()` of the page's map).
 */
function rtSound(storage: () => OptionsStorage | undefined, scene: SceneSource): { readonly sound: Sound; readonly narration: Narration } {
  const options = readOptions(storage());
  const engine = createAudio();
  const music: string[] = [];
  const passed: string[] = [];
  const asked: string[] = [];
  const fetched: string[] = [];
  const noted =
    <A extends unknown[]>(name: string, call: (...args: A) => void) =>
    (...args: A): void => {
      music.push(args.length > 0 ? `${name} ${args.map((a) => JSON.stringify(a)).join(' ')}` : name);
      call(...args);
    };
  const sound = createSound({
    audio: {
      ...engine,
      playSound: (id: string) => (passed.push(id), engine.playSound(id)),
      playMusic: noted('playMusic', engine.playMusic),
      playRotation: noted('playRotation', engine.playRotation),
      playInterlude: noted('playInterlude', engine.playInterlude),
      endInterlude: noted('endInterlude', engine.endInterlude),
      stopMusic: noted('stopMusic', engine.stopMusic),
      hold: noted('hold', engine.hold),
      release: noted('release', engine.release),
    },
    host: browserHost(),
    enabled: soundIsOn(options),
    store: (on) => writeOptions(storage(), { sound: on }),
    phone: isPhone(),
    ambience: () => createAmbienceFiles(loadBytes),
    music: musicSource(MUSIC_IN_BUILD, deviceMemoryGb(), loadBytes),
    scene,
  });
  const narration = createNarration({
    enabled: narrationIsOn(options),
    store: (on) => writeOptions(storage(), { narration: on }),
    language: () => (getLanguage() === 'de' ? 'de' : 'en'),
    soundOn: () => sound.enabled(),
    load: (address) => (fetched.push(address), loadBytes(address)),
  });
  let said: RtSoundSituation | undefined;
  const watched: Sound = {
    ...sound,
    realTime: (situation) => {
      said = situation;
      sound.realTime(situation);
      // The narration: the commission's opening text is next while the title stands; the texts that stand are spoken where a clip exists.
      narration.ahead(situation.screen === 'title' ? [COMMISSION_TEXT] : []);
      narration.show(situation.texts);
    },
    // The sound's own switch: turned off, what the narration speaks stops at once.
    setEnabled: (on) => {
      sound.setEnabled(on);
      narration.show(said?.texts ?? []);
    },
    sound: (id: ShortSound) => (asked.push(id), sound.sound(id)),
  };
  const hooks: RtSoundHooks = { situation: () => said, sounds: () => [...asked], passed: () => [...passed], music: () => [...music], fetched: () => [...fetched] };
  (window as unknown as { __tevahSound?: RtSoundHooks }).__tevahSound = hooks;
  return { sound: watched, narration };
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

/** Whether this is the development server (`npm run dev`): set by the build (vite.config.ts), false in every build and in the unit tests. */
declare const __TEVAH_DEV__: boolean | undefined;
const DEVELOPING: boolean = typeof __TEVAH_DEV__ === 'boolean' && __TEVAH_DEV__;

/**
 * Step 22k: the worker of the answers of decision 204 (`stay-worker.ts`), made once, as the page starts, so that its file arrives with the
 * game's own files and is never fetched later on demand (CONTRIBUTING section 5). Its address is the build's own, relative to this
 * script's (Vite's worker support). Null where the browser has no module workers or refuses to make one: the answers are then worked out
 * on the main thread.
 */
function stayWorker(): StayWorkerPort | null {
  if (typeof Worker !== 'function') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./stay-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  return {
    post: (ask) => worker.postMessage(ask),
    listen: (onReply, onError) => {
      worker.addEventListener('message', (event: MessageEvent<StayReply>) => onReply(event.data));
      worker.addEventListener('error', (event) => {
        // Said once by the asker (in development); the page's console is not to show it as an uncaught error.
        event.preventDefault();
        onError(event.message || 'error');
      });
      worker.addEventListener('messageerror', () => onError('messageerror'));
    },
    stop: () => worker.terminate(),
  };
}

/** On the main thread (no worker): one question after the next painted frame, in a task of its own, as the lines asked before step 22k. */
const afterPaint = (run: () => void): void => {
  requestAnimationFrame(() => setTimeout(run, 0));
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
 * Builds the controller and mounts the shell (step 32c). The controller works on the player's save slot in IndexedDB
 * (`indexedDbSaveStores`, the records `campaign` and `plan`) with the kept records of the turn-based version beside it
 * (`indexedDbKeptStore`): a stored game of any published format is read and played, a turn-based one carried over, and its old text
 * is copied to a kept record before the first write over it (`kept.ts`). With `?nosave=1` (holding `stored` when given) or `?fixture=`
 * (a fixture of the season engine carried over, on a slot in memory of its own) nothing of the player's is read or written.
 *
 * Where the page opens, one rule: on the title, with "Continue" where a game was loaded, unless the address names a fixture, which
 * opens on the play screen (or on the screen its hash names) as the browser tests and the checkpoint need it. `?nosave=1` opens on
 * the title too, with nothing stored, as the turn-based page did. A new game is started only by the player ("New game" on the title),
 * paused at the commission; the map's test hook `?rtmap=1` asks for one itself (`newGame`), since it shows no title.
 */
export async function startRt(app: HTMLElement, hooks: Hooks, storage: () => OptionsStorage | undefined, stored: string | null = null, options: { readonly map?: boolean; readonly newGame?: boolean } = {}): Promise<void> {
  // The typefaces are asked for at once and settled before anything is drawn, as on the turn-based page.
  const fonts = settleFonts();
  /** The page's one map (step 29b), for the sound's scene: what the camera sees is handed on to the sound here and nowhere else. */
  let map: MapView | undefined;
  const { sound, narration } = rtSound(storage, sceneOfMap(() => map));
  const fixture = hooks.fixture !== undefined && isFixtureName(hooks.fixture) ? hooks.fixture : undefined;
  const inMemory = hooks.nosave || fixture !== undefined;
  // The worker of decision 204's answers, made now, with the page (`data-rt-stay` on the root says where they are worked out).
  let stayMode: (mode: StayMode) => void = () => undefined;
  const stay = createStayAsker({
    worker: stayWorker(),
    later: afterPaint,
    ...consoleWarning(DEVELOPING),
    onMode: (mode) => stayMode(mode),
  });
  const controller = await createRtController({
    stay,
    // The player's save slot and the kept records beside it; in memory with `?nosave=1` and `?fixture=` (the controller puts a
    // fixture on a slot of its own in any case). `stored` (only the map's test hook `?rtmap=1` gives one): a saved game in memory,
    // played as a loaded one. The record `rt_hook_campaign`, where `?rt=1` kept its game until step 32c, is no longer opened and is
    // left as it is.
    stores: inMemory ? memorySaveStores(stored) : indexedDbSaveStores(),
    kept: inMemory ? memoryKeptStore() : indexedDbKeptStore(),
    options: { read: () => readOptions(storage()), write: (change) => writeOptions(storage(), change) },
    now: () => performance.now(),
    frames: animationFrames,
    visibility: pageVisibility,
    newSeed: randomSeed,
    ...(hooks.seed !== undefined ? { seed: hooks.seed } : {}),
    ...(fixture !== undefined ? { fixture } : {}),
  });
  // No game is started by the page: the title offers "New game". Only the map's test hook, which has no title, asks for one.
  const started = options.newGame === true && controller.view() === null;
  if (started) await controller.dispatch({ type: 'new_campaign' });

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
  const mapHooks = parseMapHooks(window.location.search);
  if (mapHooks.still) root.dataset['still'] = '1';
  // A phone held upright shows only the request to turn it (src/app/style.css).
  const rotate = document.createElement('div');
  rotate.className = 'screen rotate-screen';
  rotate.setAttribute('role', 'status');
  rotate.textContent = t('ui.rotate_device');
  app.replaceChildren(root, rotate);
  // The map (step 29b): one for the whole page, made once and fed by the controller through the adapter, which hands the play screen its
  // port. Each play screen puts it into its stage; under another screen it stays alive, hidden with the play screen. `?rtmap=1` has its own.
  // It is made only when a play screen is first seen (step 32c, `laterMapPort`): the title of a freshly opened page, and the notes, credits
  // and options opened from it, stand without a renderer, as the published page's title does. Its container stands in the stage at once,
  // empty until then (no canvas, no `data-map-ready`).
  const startYaw = mapHooks.yaw !== undefined ? yawRadians(mapHooks.yaw) : 0;
  const mapPort =
    options.map === false
      ? null
      : (() => {
          const container = document.createElement('div');
          container.className = 'map-view rt-map';
          return laterMapPort({
            yaw: startYaw,
            facingNorth: facesNorth(startYaw),
            // Whole: the models are in, the ground's last paint is done and the one draw of everything has run (the marks of `src/render/index.ts`);
            // the title stands in front of the play screen until then (step 33).
            whole: () => container.dataset['assets'] === '1' && container.dataset['painted'] === '1' && container.dataset['drawnAll'] === '1',
            place: (stage) => {
              if (container.parentElement !== stage) stage.append(container);
            },
            make: () => {
              map = mountMap(container, {
                quality: mapHooks.quality ?? 'auto',
                still: mapHooks.still,
                start: { ...(mapHooks.hex !== undefined ? { hex: mapHooks.hex } : {}), ...(mapHooks.zoom !== undefined ? { zoom: mapHooks.zoom } : {}), ...(mapHooks.toward !== undefined ? { toward: mapHooks.toward } : {}), ...(mapHooks.yaw !== undefined ? { yaw: startYaw } : {}) },
              });
              // For the browser tests and the pictures: the map, whose `rtFigures()` and `screenOfPoint` let a test tap a figure or a place.
              (window as unknown as { __tevahMap?: MapView }).__tevahMap = map;
              return rtMapAdapter({
                map,
                controller,
                container,
                // Every key press, before anything else on the page sees it: while a place is picked and nothing covers the map, the arrows
                // (and Enter, once they have set an aim) are the map's; Escape ends the picking.
                keys: (fn) => {
                  const listener = (event: KeyboardEvent): void => fn(event);
                  window.addEventListener('keydown', listener, true);
                  return () => window.removeEventListener('keydown', listener, true);
                },
                // The closing frames the ark once the map has drawn (step 32b); a camera the address placed with a fixture stays (as on the turn page).
                drawn: () => ({ ready: container.dataset['mapReady'] === '1', frames: Number(container.dataset['frames'] ?? '0') }),
                ...(fixture !== undefined && (mapHooks.hex !== undefined || mapHooks.zoom !== undefined) ? { keepCamera: true } : {}),
              }).port;
            },
          });
        })();
  mountRtShell(root, {
    controller,
    arkSketch: (design) => arkPlan(design).svg,
    sound,
    narration,
    setLanguage: (language) => {
      setLanguage(language);
      writeOptions(storage(), { lang: language });
    },
    // The title first for every address but a fixture's (one rule; see above); the map's test hook keeps the new game it asked for.
    ...(fixture === undefined && !started ? { titleFirst: true } : {}),
    // `panel=none` with a fixture, as on the turn page: the finished ark is looked at directly (the checkpoint's pictures).
    ...(fixture !== undefined && hooks.panel === 'none' ? { lookFirst: true } : {}),
    ...(mapPort ? { map: mapPort } : {}),
  });
  stayMode = (mode) => (root.dataset['rtStay'] = mode);
  stayMode(stay.mode());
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
