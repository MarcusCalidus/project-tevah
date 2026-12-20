/**
 * "How to play", opened from the title (and from the menu over a game) and closed back to it (`../title/screen.ts`), as the credits are.
 * One column that scrolls inside its own surface:
 *  1. the answer to the question that sets most players off, how to turn the camera, in one panel at the top;
 *  2. the controls by device (mouse, keyboard, touch screen) and the time bar, from `controls.ts`, whose rows a unit test holds against
 *     the code that binds the keys;
 *  3. the first steps, in short: where the family, the work, the design, the skills and the standing routine are;
 *  4. the link to the full guide on the project's page, in the player's language.
 * Every word is a key; the names of the game's own buttons come from the keys those buttons are written with. Nothing here tells what
 * a verse says, and nothing tells which choice is wise. The link opens outside the game: the game asks nothing of that address.
 */
import { getLanguage } from '../../i18n/index.ts';
import { el, externalLink } from '../panels/base.ts';
import { HOW_TO_PLAY_PAGES } from '../title/links.ts';
import { CONTROL_ROWS, DEVICES, DEVICE_HEADINGS, STEP_ROWS } from './controls.ts';
import type { ControlRow } from './controls.ts';
import { fillLine } from './rich.ts';
import './howto.css';

export interface HowToPlayDeps {
  /** Back to what opened the screen (the title, or the menu); the caller gives the focus back to the button that opened it. */
  onBack(): void;
}

export interface HowToPlay {
  readonly root: HTMLElement;
  dispose(): void;
}

/** The address of the full guide in the player's language (English for every language that has no guide of its own). */
export const guideAddress = (): string => (getLanguage() === 'de' ? HOW_TO_PLAY_PAGES.de : HOW_TO_PLAY_PAGES.en);

function rows(list: readonly ControlRow[]): HTMLElement {
  const dl = el('dl', 'howto-rows');
  for (const row of list) {
    const group = el('div', 'howto-row');
    group.dataset['row'] = row.id;
    group.append(el('dt', 'howto-label', row.label), fillLine(el('dd', 'howto-text'), row.text, row.names));
    dl.append(group);
  }
  return dl;
}

function section(id: string, className: string): HTMLElement {
  const node = el('section', className);
  node.setAttribute('aria-labelledby', id);
  return node;
}

/** Mounts the screen into `host` (the title's root), with the focus on "Back". */
export function mountHowToPlay(host: HTMLElement, deps: HowToPlayDeps): HowToPlay {
  const root = el('div', 'title-howto');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-labelledby', 'howto-title');

  const head = el('div', 'howto-head');
  const back = el('button', 'aside-button howto-back', 'ui.howto.back');
  back.type = 'button';
  back.dataset['role'] = 'howto_back';
  back.addEventListener('click', () => deps.onBack());
  const title = el('h1', undefined, 'ui.howto.heading');
  title.id = 'howto-title';
  head.append(back, title);

  const scroll = el('div', 'howto-scroll');
  scroll.dataset['scroll'] = 'howto';
  // The surface scrolls, so the keyboard must be able to reach it.
  scroll.tabIndex = 0;
  const sheet = el('div', 'howto-sheet');

  // The answer to "how do I turn the camera?", first, so that it is found at once.
  const camera = section('howto-camera-heading', 'howto-camera');
  const cameraHead = el('h2', 'howto-heading', 'ui.howto.camera_heading');
  cameraHead.id = 'howto-camera-heading';
  camera.append(cameraHead, el('p', 'howto-answer', 'ui.howto.camera_turn'), el('p', 'howto-more', 'ui.howto.camera_more'));
  sheet.append(camera);

  const controls = section('howto-controls-heading', 'howto-section');
  const controlsHead = el('h2', 'howto-heading', 'ui.howto.controls_heading');
  controlsHead.id = 'howto-controls-heading';
  controls.append(controlsHead);
  for (const device of DEVICES) {
    const group = section(`howto-${device}-heading`, 'howto-group');
    group.dataset['device'] = device;
    const heading = el('h3', 'howto-subheading', DEVICE_HEADINGS[device]);
    heading.id = `howto-${device}-heading`;
    group.append(heading, rows(CONTROL_ROWS.filter((row) => row.device === device)));
    controls.append(group);
  }
  sheet.append(controls);

  const steps = section('howto-steps-heading', 'howto-section');
  const stepsHead = el('h2', 'howto-heading', 'ui.howto.steps_heading');
  stepsHead.id = 'howto-steps-heading';
  steps.append(stepsHead, rows(STEP_ROWS));
  sheet.append(steps);

  const foot = el('div', 'howto-foot');
  const link = el('p');
  link.append(externalLink('aside-link howto-guide', guideAddress(), 'ui.howto.guide_link'));
  foot.append(el('p', undefined, 'ui.howto.guide_text'), link);
  sheet.append(foot);

  scroll.append(sheet);
  root.append(head, scroll);
  host.append(root);
  back.focus({ preventScroll: true });
  return {
    root,
    dispose(): void {
      root.remove();
    },
  };
}
