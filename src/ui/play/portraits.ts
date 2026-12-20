/**
 * The portrait of a family member, for the tiles of the family row. THE SEAM: `portrait()` hands back an element that fills
 * its tile. It is the rendered portrait (heads and shoulders from the figures' own models, `assets/textures/portraits/`, on
 * record in `assets/manifest.json`, served from the game's own address like every other asset) where that picture has arrived,
 * and until then, or if it never does, a plain bust drawn here in the members' colours (the three sons differ in hair colour and
 * skin, the wives may differ too: CONTRIBUTING section 4). The interface is drawn again after every change, so a picture that has
 * arrived once is shown at once on every later drawing: nothing flashes from the bust to the picture.
 *
 * No halo and no ring: the tile behind the bust is a flat colour with a straight edge, nothing round lies behind the head.
 */
import type { MemberId } from '../../sim/index.ts';
import { svg } from '../dom.ts';

/**
 * How a member's hair is worn, as the figure's model has it: the men short (Ham's in curls); Noah's wife drawn back into a knot at
 * the nape; Shem's wife gathered into a tail over her right shoulder; Ham's wife open and wavy, falling behind both shoulders;
 * Japheth's wife open and long behind, with one lock forward over her right shoulder. Nobody wears a veil or a head cloth.
 */
type Hair = 'short' | 'knot' | 'tail' | 'wavy' | 'lock';

interface Look {
  readonly skin: string;
  readonly hair: string;
  readonly garment: string;
  readonly style: Hair;
  /** A woven headband (clearly visible over the hair; only some of the men wear one) or none. */
  readonly band: string | null;
  readonly beard: boolean;
}

/**
 * Where the head lies in every portrait, as fractions of the picture (left, top, right, bottom): hair, face, beard and
 * headband. All eight pictures are rendered with one camera, so one box serves. The numbers are the union of what was measured
 * on the eight pictures (the part of the picture that is not the flat green ground, from the crown down to 0.6 of the height: left
 * 0.281 (Japheth's wife's hair), right 0.762 (Japheth's hair), top 0.098; the lowest beard tip is at 0.74), widened a little. A test in tests/e2e/play-wide.spec.ts measures
 * the pictures again and fails when a head reaches outside this box. Nothing of the interface may cover it: the order's badge
 * hangs below it, at the tile's corner, and a second test measures the badge against this box.
 */
export const FACE_BOX = { x0: 0.24, y0: 0.08, x1: 0.77, y1: 0.74 } as const;

const v = (name: string): string => `var(--tevah-${name})`;

const LOOKS: Readonly<Record<MemberId, Look>> = {
  noah: { skin: v('wall-light'), hair: v('paper'), garment: v('stone'), style: 'short', band: v('soil-shade'), beard: true },
  noah_wife: { skin: v('wall-light'), hair: v('stone'), garment: v('sand'), style: 'knot', band: null, beard: false },
  shem: { skin: v('wall'), hair: v('dusk'), garment: v('forest-floor'), style: 'short', band: v('sand'), beard: true },
  shem_wife: { skin: v('wall'), hair: v('soil-shade'), garment: v('needle-light'), style: 'tail', band: null, beard: false },
  ham: { skin: v('soil-light'), hair: v('dusk'), garment: v('household'), style: 'short', band: null, beard: true },
  ham_wife: { skin: v('soil-light'), hair: v('dusk'), garment: v('household-shade'), style: 'wavy', band: null, beard: false },
  japheth: { skin: v('wall-pale'), hair: v('household-shade'), garment: v('store'), style: 'short', band: null, beard: true },
  japheth_wife: { skin: v('wall-pale'), hair: v('store'), garment: v('needle-shade'), style: 'lock', band: null, beard: false },
};

// The bust is seen from the front: the member's right is the picture's left. Hair that falls behind the shoulders is drawn
// before the body, so the shoulders hide its ends; a lock or a tail brought forward is drawn over the body. No shape frames the
// face: the back hair shows only beside the neck, below the jaw, never beside the cheeks and never as one outline round the head.
const BACK: Readonly<Record<Hair, string>> = {
  short: '',
  knot: 'M39.5 31 C43.5 30 46.5 33 45.6 36.6 C44.8 39.6 41.4 40.6 39 38.6 Z',
  tail: '',
  // it starts behind the head, below the jaw, and goes down beside the neck behind the shoulders
  wavy:
    'M27.4 40 C25 42.5 21.6 44.6 20.2 47.2 C19.6 49 19.8 51 20.6 53 C22.4 51.6 24.2 52.2 26 50.6 C26.8 47.6 27.2 44.4 27.6 41.4 Z ' +
    'M36.6 40 C39 42.5 42.4 44.6 43.8 47.2 C44.4 49 44.2 51 43.4 53 C41.6 51.6 39.8 52.2 38 50.6 C37.2 47.6 36.8 44.4 36.4 41.4 Z',
  lock: 'M42 25 C45 31 45.6 38 45 44 C44.8 47 45.6 50 44.4 53 C42.8 51 41.6 52 40.2 49.6 C39.6 43 39.8 36 40.4 29 Z',
};
const FRONT: Readonly<Record<Hair, string>> = {
  short: '',
  knot: '',
  tail: 'M22.6 26.5 C21 33 21.4 40 23.4 46 C24.6 50 24.2 54 23.4 58.5 C25.6 57.4 27 55.4 27.4 52 C27.8 47 26.4 41 25.6 35 C25.2 32 25.2 29.5 25.6 27.5 Z',
  wavy: '',
  lock: 'M22 25.5 C19.8 32.5 20.2 40 22 46.5 C23.2 51 22.6 56.5 23.6 62 L26.6 60.4 L28.6 62 C28 56 28.4 51 27.2 46 C25.8 40 25.2 33 25.4 27 Z',
};

function bust(look: Look): string {
  const fill = (d: string, colour: string): string => (d ? `<path d="${d}" style="fill:${colour}"/>` : '');
  const body = `<path d="M6 64 C6 50 16 45 32 45 C48 45 58 50 58 64 Z" style="fill:${look.garment}"/>` +
    `<path d="M26 44 L38 44 L36 52 L28 52 Z" style="fill:${look.skin}"/>` +
    `<rect x="27" y="38" width="10" height="9" rx="3" style="fill:${look.skin}"/>`;
  const head = `<ellipse cx="32" cy="29" rx="10.5" ry="12.5" style="fill:${look.skin}"/>`;
  // the hair over the skull: the men's to the top of the ears, the women's a little lower over the ears
  const cap = look.style === 'short'
    ? 'M21.5 27 C21 16 27 12.5 32 12.5 C38 12.5 43.5 16 42.5 27 C40 21 24 21 21.5 27 Z'
    : 'M21.4 30 C20.4 17 26.6 12.6 32 12.6 C38 12.6 43.8 17 42.6 30 C41.6 23 37 20 32.4 20.2 C27.4 20 22.6 23 21.4 30 Z';
  const beard = look.beard ? `<path d="M22.5 31 C23 42 28 45 32 45 C36 45 41 42 41.5 31 C38 36 26 36 22.5 31 Z" style="fill:${look.hair}"/>` : '';
  const band = look.band
    ? `<path d="M21 22.5 Q32 19.5 43 22.5 L42.5 25.5 Q32 22.5 21.5 25.5 Z" style="fill:${look.band}"/>`
    : '';
  const face = `<path d="M28 29.5 H29.6 M34.4 29.5 H36" style="stroke:${v('dusk')};stroke-width:1.4;stroke-linecap:round;fill:none"/>`;
  return `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" class="portrait-bust" preserveAspectRatio="xMidYMax slice">` +
    `${fill(BACK[look.style], look.hair)}${body}${fill(FRONT[look.style], look.hair)}${head}${face}${beard}${fill(cap, look.hair)}${band}</svg>`;
}

/** Which rendered portraits have arrived (the browser then has them in memory). */
const arrived = new Set<MemberId>();
const failed = new Set<MemberId>();

/** The game's own address of a member's rendered portrait (a relative address: `assets/` is the build's root). */
const portraitUrl = (member: MemberId): string => `./textures/portraits/portrait_${member}.webp`;

function startLoading(member: MemberId): void {
  if (arrived.has(member) || failed.has(member)) return;
  const probe = new Image();
  probe.addEventListener('load', () => {
    arrived.add(member);
    // Tiles that are on the screen now take the picture without waiting for the next drawing.
    for (const node of document.querySelectorAll<HTMLElement>(`.portrait[data-member="${member}"]:not(.has-picture)`)) showPicture(node, member);
  });
  probe.addEventListener('error', () => failed.add(member));
  probe.src = portraitUrl(member);
}

function showPicture(box: HTMLElement, member: MemberId): void {
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'sync';
  img.draggable = false;
  img.src = portraitUrl(member);
  img.className = 'portrait-picture';
  box.classList.add('has-picture');
  box.append(img);
}

/** The picture that fills a member's tile: the rendered portrait over the drawn bust, which stays as the fallback. */
export function portrait(member: MemberId): HTMLElement {
  const box = document.createElement('span');
  box.className = 'portrait';
  box.dataset['member'] = member;
  box.dataset['face'] = `${FACE_BOX.x0},${FACE_BOX.y0},${FACE_BOX.x1},${FACE_BOX.y1}`;
  box.append(svg(bust(LOOKS[member])));
  if (arrived.has(member)) showPicture(box, member);
  else startLoading(member);
  return box;
}
