/**
 * The page around a screen, as far as one screen needs it: the document title and language, the screen
 * itself, and the request to turn a phone that is held upright. The title screen and the map are not
 * here yet; they stay where they are until the interface has more than one screen.
 */
import { getLanguage, t } from '../i18n/index.ts';
import { mountDesignScreen } from './design/screen.ts';
import type { DesignScreenOptions } from './design/screen.ts';
import './design/design.css';

export function showDesignScreen(app: HTMLElement, options: DesignScreenOptions): void {
  document.title = t('ui.game_title');
  document.documentElement.lang = getLanguage() === 'xx' ? 'en' : getLanguage();
  document.documentElement.classList.add('design-page');
  const screen = document.createElement('main');
  screen.className = 'screen design-screen';
  const rotate = document.createElement('div');
  rotate.className = 'screen rotate-screen';
  rotate.setAttribute('role', 'status');
  rotate.textContent = t('ui.rotate_device');
  app.replaceChildren(screen, rotate);
  mountDesignScreen(screen, options);
}
