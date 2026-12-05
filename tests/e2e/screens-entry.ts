/**
 * The page script of the side-screen tests: what `src/app/main.ts` does for `?fixture=<name>&screen=<name>`, so that
 * the screens can be tested before and after that wiring exists. Bundled by `screens-harness.ts`.
 */
import { createController, memorySaveStores } from '../../src/app/controller/index.ts';
import { paletteCssText } from '../../src/art/palette.ts';
import { getLanguage, parseLanguage, setLanguage } from '../../src/i18n/index.ts';
import { isPreviewScreen, showPreview } from '../../src/ui/preview.ts';

const params = new URLSearchParams(window.location.search);
const language = parseLanguage(params.get('lang')) ?? 'en';
setLanguage(language);
const style = document.createElement('style');
style.textContent = paletteCssText();
document.head.append(style);
const screen = params.get('screen');
const fixture = params.get('fixture') ?? 'start';
const app = document.getElementById('app');
if (app && isPreviewScreen(screen)) {
  void createController({ stores: memorySaveStores(), fixture: fixture as 'start' }).then(async (controller) => {
    // Let the controller finish writing the fixture's game, so that `stored()` is what it will be.
    await controller.flush();
    showPreview(app, screen, controller);
    document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
    document.documentElement.dataset['ready'] = '1';
  });
}
