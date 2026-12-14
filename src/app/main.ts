import { resolveLanguage, setLanguage } from '../i18n/index.ts';
import { forceChecked } from '../content/index.ts';
import { parseHooks } from './hooks.ts';
import { readOptions, soundIsOn, writeOptions } from './options.ts';
import type { OptionsStorage } from './options.ts';
import { createAudio } from '../audio/index.ts';
import { createSound } from './sound/index.ts';
import type { SoundSituation } from './sound/index.ts';
import type { ShortSound } from './sound/situation.ts';
import { createAmbienceFiles } from './sound/ambience.ts';
import { loadBytes } from './sound/load.ts';
import { browserHost, deviceMemoryGb, isPhone } from './sound/browser.ts';
import { MUSIC_IN_BUILD } from './sound/music-build.ts';
import { musicSource } from './sound/recorded.ts';
import { sceneOfMap } from './sound/scene.ts';
import { isFixture, parseMapHooks, yawRadians } from './map-page.ts';
import { mountMap } from '../render/index.ts';
import type { MapView } from '../render/index.ts';
import { FIXTURES } from '../sim/index.ts';
import { arkPlan } from '../art/ark-plan.ts';
import { paletteCssText } from '../art/palette.ts';
import { showPreview } from '../ui/preview.ts';
import { mountShell } from '../ui/shell.ts';
import { withDesignMismatch, withRefusals } from './forced-failure.ts';
import { settleFonts } from './fonts.ts';
import { createController, indexedDbSaveStores, memorySaveStores, randomSeed } from './controller/index.ts';
import { startRt } from './rt/page.ts';
import { startRtMap } from './rt-map-page.ts';
import './style.css';

/**
 * Names that `?fixture=` accepts. The browser tests read them from `data-fixtures` on the page and walk
 * each one in the pseudo-language (tests/e2e/pseudo.spec.ts), so a name added to the controller's
 * fixtures must be added here too.
 */
const KNOWN_FIXTURES: readonly string[] = FIXTURES;

const hooks = parseHooks(window.location.search);
if (hooks.content === 'unchecked') forceChecked('none');

/** Where the options are stored: nowhere with `?nosave=1`, and nowhere if the browser blocks it. */
function optionsStorage(): OptionsStorage | undefined {
  if (hooks.nosave) return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The game: the controller (IndexedDB, or memory with `?nosave=1`, or a prepared campaign with `?fixture=`),
 * and the shell of the interface, which is handed the map, the palette and the ark sketch. `?screen=design`
 * opens the design screen first; `still=1`, `quality=`, `hex=` and `zoom=` go to the map.
 */
async function start(app: HTMLElement): Promise<void> {
  // `?rt=1`: the game in real time on a bare screen (src/app/rt/page.ts), started only then; without it nothing below changes.
  // Imported statically: a chunk of its own would make the published and the test build differ in two scripts (two-builds.test.ts).
  if (hooks.rt) {
    await startRt(app, hooks, optionsStorage);
    return;
  }
  // `?rtmap=1` (step 25b, a test hook): the map alone, fed by the game in real time (src/app/rt-map-page.ts).
  const rtMapHooks = parseMapHooks(window.location.search);
  if (rtMapHooks.rtmap) {
    await startRtMap(app, hooks, rtMapHooks);
    return;
  }
  // The typefaces are asked for at once and settled before anything is drawn (src/app/fonts.ts), so that no text changes face in view.
  const fonts = settleFonts();
  // The sound: one audio object, made now; it makes no AudioContext and no sound until the player's first tap, click or key press.
  // The ambient recordings are fetched from here on, in the background, but not on a phone.
  /** The map that is mounted now, for the sound's scene. */
  let mounted: MapView | undefined;
  const options = readOptions(optionsStorage());
  // For the browser tests: the short sounds that were passed on to the engine (the controller drops some of those that were asked for).
  const passed: string[] = [];
  const engine = createAudio();
  // And the music the controller asked of the engine, in order, as `name args` (read only).
  const music: string[] = [];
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
    },
    host: browserHost(),
    enabled: soundIsOn(options),
    store: (on) => writeOptions(optionsStorage(), { sound: on }),
    phone: isPhone(),
    ambience: () => createAmbienceFiles(loadBytes),
    music: musicSource(MUSIC_IN_BUILD, deviceMemoryGb(), loadBytes),
    scene: sceneOfMap(() => mounted),
  });
  // For the browser tests, as `__tevahMap` is for the map: what the interface last said is on the screen, as ids.
  let said: SoundSituation | undefined;
  const asked: string[] = [];
  const watched = {
    ...sound,
    situation: (situation: SoundSituation) => ((said = situation), sound.situation(situation)),
    // The short sounds that were asked for, in order (whether or not they could sound).
    sound: (id: ShortSound) => (asked.push(id), sound.sound(id)),
  };
  (window as unknown as { __tevahSound?: { situation(): SoundSituation | undefined; sounds(): readonly string[]; passed(): readonly string[]; music(): readonly string[] } }).__tevahSound = { situation: () => said, sounds: () => [...asked], passed: () => [...passed], music: () => [...music] };
  const fixture = isFixture(hooks.fixture) ? hooks.fixture : undefined;
  const stores = hooks.nosave || fixture ? memorySaveStores() : indexedDbSaveStores();
  const real = await createController({
    stores,
    ...(hooks.seed !== undefined ? { seed: hooks.seed } : {}),
    ...(fixture ? { fixture } : {}),
  });
  await fonts;
  const failing = fixture && hooks.failure === 'design_mismatch' ? withDesignMismatch(real) : real;
  const controller = fixture && hooks.refuse !== undefined ? withRefusals(failing, hooks.refuse) : failing;
  if (fixture && hooks.screen !== undefined && hooks.screen !== 'design') {
    // One of the side screens alone, for looking at it and for the browser tests.
    await controller.flush();
    document.documentElement.dataset['fixtures'] = KNOWN_FIXTURES.join(',');
    document.documentElement.classList.add('map-page');
    const palette = document.createElement('style');
    palette.textContent = paletteCssText();
    document.head.append(palette);
    showPreview(app, hooks.screen, controller);
    document.documentElement.dataset['ready'] = '1';
    return;
  }
  const mapHooks = parseMapHooks(window.location.search);
  const shell = mountShell(app, {
    controller,
    mountMap: (container) => {
      const view: MapView = mountMap(container, {
        quality: mapHooks.quality ?? 'auto',
        still: mapHooks.still,
        turn: mapHooks.turn,
        // The new marks at fixed places, on a fixture page only (pictures and browser tests).
        ...(fixture && mapHooks.marks !== undefined ? { marks: mapHooks.marks } : {}),
        start: { ...(mapHooks.hex !== undefined ? { hex: mapHooks.hex } : {}), ...(mapHooks.zoom !== undefined ? { zoom: mapHooks.zoom } : {}), ...(mapHooks.yaw !== undefined ? { yaw: yawRadians(mapHooks.yaw) } : {}) },
      });
      // For the screenshot script and browser tests: the map's numbers (triangles, draw calls, memory).
      (window as unknown as { __tevahMap?: MapView }).__tevahMap = view;
      mounted = view;
      const dispose = view.dispose.bind(view);
      view.dispose = () => {
        if (mounted === view) mounted = undefined;
        dispose();
      };
      return view;
    },
    paletteCss: paletteCssText(),
    arkSketch: (design) => arkPlan(design).svg,
    newSeed: randomSeed,
    sound: watched,
    setLanguage: (language) => {
      setLanguage(language);
      writeOptions(optionsStorage(), { lang: language });
    },
    ...(fixture ? {} : { titleFirst: true }),
    ...(fixture && hooks.panel === 'none' ? { quiet: true } : {}),
    ...(fixture && (mapHooks.hex !== undefined || mapHooks.zoom !== undefined) ? { keepCamera: true } : {}),
    ...(fixture && hooks.screen === 'design' ? { initialScreen: 'design' as const } : {}),
  });
  document.documentElement.dataset['fixtures'] = KNOWN_FIXTURES.join(',');
  document.documentElement.dataset['ready'] = '1';
  void shell;
}

const app = document.getElementById('app');
if (app) {
  setLanguage(
    hooks.lang ?? resolveLanguage({ saved: readOptions(optionsStorage()).lang, browser: window.navigator.languages }),
  );
  void start(app);
}
