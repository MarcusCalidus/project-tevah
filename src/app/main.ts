import { getLanguage, resolveLanguage, setLanguage, t } from '../i18n/index.ts';
import type { Language } from '../i18n/index.ts';
import { parseHooks } from './hooks.ts';
import { isFixture, parseMapHooks, showFixtureMap } from './map-page.ts';
import { FIXTURES } from '../sim/index.ts';
import { arkPlan } from '../art/ark-plan.ts';
import { paletteCssText } from '../art/palette.ts';
import { showDesignScreen } from '../ui/shell.ts';
import { createController, memorySaveStores } from './controller/index.ts';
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

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function languageButton(app: HTMLElement, language: 'en' | 'de'): HTMLButtonElement {
  const button = el('button', undefined, t(language === 'en' ? 'ui.language_name_en' : 'ui.language_name_de'));
  button.type = 'button';
  button.lang = language;
  button.setAttribute('aria-pressed', String(getLanguage() === language));
  button.addEventListener('click', () => {
    setLanguage(language);
    saveLanguage(language);
    render(app);
  });
  return button;
}

function render(app: HTMLElement): void {
  document.title = t('ui.game_title');
  document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();

  const title = el('main', 'screen title-screen');
  title.append(el('h1', undefined, t('ui.game_title')), el('p', 'notice', t('ui.prototype_notice')));

  const switcher = el('div', 'language-switch');
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', t('ui.language_switch'));
  switcher.append(el('span', undefined, t('ui.language_switch')));
  switcher.append(languageButton(app, 'en'), languageButton(app, 'de'));
  title.append(switcher);

  const rotate = el('div', 'screen rotate-screen', t('ui.rotate_device'));
  rotate.setAttribute('role', 'status');

  app.replaceChildren(title, rotate);
  document.documentElement.dataset['fixtures'] = KNOWN_FIXTURES.join(',');
  document.documentElement.dataset['ready'] = '1';
}

/** With `?fixture=<name>`: the map of that prepared state, full-screen (until the DOM interface exists). */
function renderFixture(app: HTMLElement, name: string): void {
  document.title = t('ui.game_title');
  document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
  document.documentElement.classList.add('map-page');
  const screen = el('main', 'screen map-screen');
  const host = el('div', 'map-view');
  screen.append(host);
  const rotate = el('div', 'screen rotate-screen', t('ui.rotate_device'));
  rotate.setAttribute('role', 'status');
  app.replaceChildren(screen, rotate);
  document.documentElement.dataset['fixtures'] = KNOWN_FIXTURES.join(',');
  if (isFixture(name)) showFixtureMap(host, name, parseMapHooks(window.location.search));
  document.documentElement.dataset['ready'] = '1';
}

/** The palette as custom properties (--tevah-<name>[-<tone>]), the only source of colour for the style sheets. */
function installPalette(): void {
  const style = document.createElement('style');
  style.textContent = paletteCssText();
  document.head.append(style);
}

/** With `?fixture=<name>&screen=design`: the build-design screen of that prepared state, full-window. */
async function renderDesign(app: HTMLElement, name: string): Promise<void> {
  if (!isFixture(name)) return;
  const controller = await createController({ stores: memorySaveStores(), fixture: name });
  document.documentElement.dataset['fixtures'] = KNOWN_FIXTURES.join(',');
  showDesignScreen(app, { host: controller, plan: (design) => arkPlan(design).svg });
  document.documentElement.dataset['ready'] = '1';
}

const app = document.getElementById('app');
if (app) {
  setLanguage(
    hooks.lang ?? resolveLanguage({ saved: readSavedLanguage(), browser: window.navigator.languages }),
  );
  installPalette();
  if (hooks.fixture !== undefined && KNOWN_FIXTURES.includes(hooks.fixture)) {
    if (hooks.screen === 'design') void renderDesign(app, hooks.fixture);
    else renderFixture(app, hooks.fixture);
  } else render(app);
}
