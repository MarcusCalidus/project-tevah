/**
 * The title's picture (decisions 185 to 189): the render the maintainer chose, bundled with the game in `assets/` and drawn behind the
 * title's plaque, cut and placed as `layout.ts` works out for the window.
 *
 * It is asked for once, when the interface starts (`startTitleBackdrop`), so that it never has to be fetched after the game has loaded
 * (CONTRIBUTING section 5). While it decodes a plain ground of the palette stands; it then comes up over 0.6 s, for reduced motion too
 * (a change of brightness is no movement: CONTRIBUTING section 4, "Nothing flashes"), or stands from the first picture where it was
 * already decoded when the title was drawn. If it cannot be loaded, the title shows the picture
 * drawn in code instead (`picture.ts`, decision 107). It carries no text and has no caption.
 */
import { titlePicture } from './picture.ts';
import { TITLE_PICTURE_URL, backdropLayout } from './layout.ts';
import type { BackdropLayout } from './layout.ts';

export { TITLE_PICTURE_URL } from './layout.ts';

let probe: HTMLImageElement | undefined;
let state: 'loading' | 'loaded' | 'failed' = 'loading';

/**
 * Asks for the picture once, as the interface starts, so that it is in the browser's memory whenever the title shows (the shells call
 * this when they are mounted, whatever screen they open on). Later calls do nothing.
 */
export function startTitleBackdrop(): void {
  if (probe || typeof Image === 'undefined') return;
  probe = new Image();
  probe.decoding = 'async';
  probe.addEventListener('load', () => (state = 'loaded'));
  probe.addEventListener('error', () => (state = 'failed'));
  probe.src = TITLE_PICTURE_URL;
}

export interface Backdrop {
  readonly node: HTMLElement;
  /** Lays the picture and the plaque's room out for the window's size now; returns the layout. */
  layout(): BackdropLayout;
  dispose(): void;
}

/**
 * The picture behind the title, with its fallback, laid out for the window and again whenever the window changes. `root` gets the
 * layout's mode (`data-layout`) and the plaque's room as custom properties (`--room-left`, `--room-top`, `--room-width`,
 * `--room-height`, the band's height `--band-height`, and the distance from the window's edges `--edge`).
 */
export function mountBackdrop(root: HTMLElement): Backdrop {
  startTitleBackdrop();
  const node = document.createElement('div');
  node.className = 'title-backdrop';
  node.setAttribute('aria-hidden', 'true');
  const image = document.createElement('img');
  image.className = 'title-backdrop-image';
  image.alt = '';
  image.decoding = 'async';
  image.draggable = false;

  const drawn = (): void => {
    // The picture cannot be loaded: the picture drawn in code stands in its place, filling the same box.
    image.remove();
    const art = titlePicture();
    art.setAttribute('preserveAspectRatio', 'xMidYMax slice');
    node.append(art);
    node.dataset['picture'] = 'drawn';
  };
  image.addEventListener('load', () => {
    if (node.dataset['picture'] === 'loading') node.dataset['picture'] = 'shown';
  });
  image.addEventListener('error', () => {
    if (node.dataset['picture'] !== 'drawn') drawn();
  });
  node.append(image);
  if (state === 'failed') drawn();
  else {
    image.src = TITLE_PICTURE_URL;
    // Already decoded (the probe or an earlier title had it): there from the first picture, with nothing to come up.
    node.dataset['picture'] = image.complete && image.naturalWidth > 0 ? 'ready' : 'loading';
  }

  const layout = (): BackdropLayout => {
    const made = backdropLayout(window.innerWidth, window.innerHeight);
    root.dataset['layout'] = made.mode;
    const set = (name: string, value: number): void => root.style.setProperty(name, `${value}px`);
    set('--room-left', made.room.left);
    set('--room-top', made.room.top);
    set('--room-width', made.room.width);
    set('--room-height', made.room.height);
    set('--band-height', made.box.height);
    set('--edge', made.margin);
    image.style.setProperty('object-position', `${made.drawn.left}px ${made.drawn.top}px`);
    return made;
  };
  const onResize = (): void => void layout();
  window.addEventListener('resize', onResize);
  layout();
  return {
    node,
    layout,
    dispose(): void {
      window.removeEventListener('resize', onResize);
      node.remove();
    },
  };
}

/** For a unit test: forget the probe, so that the next start asks again. */
export function resetTitleBackdrop(): void {
  probe = undefined;
  state = 'loading';
}
