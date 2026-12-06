import { resolveLanguage, setLanguage } from '../i18n/index.ts';
import type { Language } from '../i18n/index.ts';
import { parseHooks } from './hooks.ts';
import { isFixture, parseMapHooks } from './map-page.ts';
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
import './style.css';

/**
 * Names that `?fixture=` accepts. The browser tests read them from `data-fixtures` on the page and walk
 * each one in the pseudo-language (tests/e2e/pseudo.spec.ts), so a name added to the controller's
 * fixtures must be added here too.
 */
const KNOWN_FIXTURES: readonly string[] = FIXTURES;

const OPTIONS_KEY = 'tevah.options';

const hooks = parseHooks(window.location.search);

function readSavedLanguage(): string | undefined {
  if (hooks.nosave) return undefined;
  try {
    const raw = window.localStorage.getItem(OPTIONS_KEY);
    const parsed: unknown = raw === null ? undefined : JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && 'lang' in parsed && typeof parsed.lang === 'string') {
      return parsed.lang;
    }
  } catch {
    // Storage may be blocked; the game then starts in the default language.
  }
  return undefined;
}

function saveLanguage(language: Language): void {
  if (hooks.nosave) return;
  try {
    window.localStorage.setItem(OPTIONS_KEY, JSON.stringify({ lang: language }));
  } catch {
    // Not saving is harmless.
  }
}

/**
 * The game: the controller (IndexedDB, or memory with `?nosave=1`, or a prepared campaign with `?fixture=`),
 * and the shell of the interface, which is handed the map, the palette and the ark sketch. `?screen=design`
 * opens the design screen first; `still=1`, `quality=`, `hex=` and `zoom=` go to the map.
 */
async function start(app: HTMLElement): Promise<void> {
  // The typefaces are asked for at once and settled before anything is drawn (src/app/fonts.ts), so that no text changes face in view.
  const fonts = settleFonts();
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
        start: { ...(mapHooks.hex !== undefined ? { hex: mapHooks.hex } : {}), ...(mapHooks.zoom !== undefined ? { zoom: mapHooks.zoom } : {}) },
      });
      // For the screenshot script and browser tests: the map's numbers (triangles, draw calls, memory).
      (window as unknown as { __tevahMap?: MapView }).__tevahMap = view;
      return view;
    },
    paletteCss: paletteCssText(),
    arkSketch: (design) => arkPlan(design).svg,
    newSeed: randomSeed,
    setLanguage: (language) => {
      setLanguage(language);
      saveLanguage(language);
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
    hooks.lang ?? resolveLanguage({ saved: readSavedLanguage(), browser: window.navigator.languages }),
  );
  void start(app);
}
