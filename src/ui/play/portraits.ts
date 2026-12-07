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

interface Look {
  readonly skin: string;
  readonly hair: string;
  readonly garment: string;
  /** A head cloth (the wives) or a cap (the sons), or nothing. */
  readonly cover: 'veil' | 'cap' | 'none';
  readonly coverColour: string;
  readonly beard: boolean;
}

/**
 * Where the head lies in every portrait, as fractions of the picture (left, top, right, bottom): hair, face, beard and, for the wives,
 * the head cloth. All eight pictures are rendered with one camera, so one box serves. The numbers are the union of what was measured
 * on the eight pictures (the part of the picture that is not the flat green ground, from the crown down to 0.6 of the height: left
 * 0.254, right 0.859, top 0.102; the lowest chin is at 0.668), widened a little. A test in tests/e2e/play.spec.ts measures the pictures
 * again and fails when a head reaches outside this box. Nothing of the interface may cover it: the order's badge hangs below it, at
 * the tile's corner, and a second test measures the badge against this box.
 */
export const FACE_BOX = { x0: 0.24, y0: 0.08, x1: 0.88, y1: 0.72 } as const;

const v = (name: string): string => `var(--tevah-${name})`;

const LOOKS: Readonly<Record<MemberId, Look>> = {
  noah: { skin: v('wall-light'), hair: v('paper'), garment: v('stone'), cover: 'none', coverColour: v('paper'), beard: true },
  noah_wife: { skin: v('wall-light'), hair: v('stone'), garment: v('soil-light'), cover: 'veil', coverColour: v('sand-shade'), beard: false },
  shem: { skin: v('wall'), hair: v('dusk'), garment: v('forest-floor'), cover: 'cap', coverColour: v('sand'), beard: true },
  shem_wife: { skin: v('wall'), hair: v('soil-shade'), garment: v('needle-light'), cover: 'veil', coverColour: v('stone'), beard: false },
  ham: { skin: v('soil-light'), hair: v('dusk'), garment: v('household'), cover: 'cap', coverColour: v('earth'), beard: true },
  ham_wife: { skin: v('soil-light'), hair: v('dusk'), garment: v('household-shade'), cover: 'veil', coverColour: v('needle-shade'), beard: false },
  japheth: { skin: v('wall-pale'), hair: v('household-shade'), garment: v('store'), cover: 'none', coverColour: v('paper'), beard: true },
  japheth_wife: { skin: v('wall-light'), hair: v('soil-shade'), garment: v('soil'), cover: 'veil', coverColour: v('needle-deep'), beard: false },
};

function bust(look: Look): string {
  const body = `<path d="M6 64 C6 50 16 45 32 45 C48 45 58 50 58 64 Z" style="fill:${look.garment}"/>` +
    `<path d="M26 44 L38 44 L36 52 L28 52 Z" style="fill:${look.skin}"/>` +
    `<rect x="27" y="38" width="10" height="9" rx="3" style="fill:${look.skin}"/>`;
  const head = `<ellipse cx="32" cy="29" rx="10.5" ry="12.5" style="fill:${look.skin}"/>`;
  const hair = look.cover === 'none' ? `<path d="M21.5 27 C21 16 27 12.5 32 12.5 C38 12.5 43.5 16 42.5 27 C40 21 24 21 21.5 27 Z" style="fill:${look.hair}"/>` : '';
  const beard = look.beard ? `<path d="M22.5 31 C23 42 28 45 32 45 C36 45 41 42 41.5 31 C38 36 26 36 22.5 31 Z" style="fill:${look.hair}"/>` : '';
  const cover =
    look.cover === 'veil'
      ? `<path d="M18 46 C16 30 19 14 32 13 C45 14 48 30 46 46 L40 46 C42 36 42 27 40 24 C36 21 28 21 24 24 C22 27 22 36 24 46 Z" style="fill:${look.coverColour}"/>`
      : look.cover === 'cap'
        ? `<path d="M21 24 C21 14 27 11 32 11 C38 11 43 14 43 24 C38 20 26 20 21 24 Z" style="fill:${look.coverColour}"/>`
        : '';
  const face = `<path d="M28 29.5 H29.6 M34.4 29.5 H36" style="stroke:${v('dusk')};stroke-width:1.4;stroke-linecap:round;fill:none"/>`;
  return `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" class="portrait-bust" preserveAspectRatio="xMidYMax slice">${body}${head}${face}${beard}${hair}${cover}</svg>`;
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
