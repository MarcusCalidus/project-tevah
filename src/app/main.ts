import { resolveLanguage, setLanguage } from '../i18n/index.ts';
import { forceChecked } from '../content/index.ts';
import { parseHooks } from './hooks.ts';
import { readOptions } from './options.ts';
import type { OptionsStorage } from './options.ts';
import { parseMapHooks } from './map-page.ts';
import { startRt } from './rt/page.ts';
import { startRtMap } from './rt-map-page.ts';
import './style.css';

/*
 * The page: the game in real time (`src/app/rt/page.ts`) for every visitor, on the player's save slot in IndexedDB (step 32c of the
 * refactor). The turn-based game's controller and shell (`src/app/controller/`, `src/ui/shell.ts`, `src/ui/preview.ts`,
 * `forced-failure.ts`) are no longer started from here; their code stays until step 32d. A `?rt=1` left in an address is ignored.
 */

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

async function start(app: HTMLElement): Promise<void> {
  // `?rtmap=1` (step 25b, a test hook): the map alone, fed by the game in real time on memory stores (src/app/rt-map-page.ts).
  const mapHooks = parseMapHooks(window.location.search);
  if (mapHooks.rtmap) {
    await startRtMap(app, hooks, mapHooks);
    return;
  }
  await startRt(app, hooks, optionsStorage);
}

const app = document.getElementById('app');
if (app) {
  setLanguage(
    hooks.lang ?? resolveLanguage({ saved: readOptions(optionsStorage()).lang, browser: window.navigator.languages }),
  );
  void start(app);
}
