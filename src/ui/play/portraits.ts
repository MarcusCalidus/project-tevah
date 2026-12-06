/**
 * The portrait of a family member, for the tiles of the family row. THE SEAM: rendered portraits (heads and shoulders
 * from the figures' own models, made by a script of ours and put on record in `assets/manifest.json`) replace the body of
 * `portrait()` and nothing else: it hands back an element that fills its tile. Until then a plain bust is drawn here, in
 * the members' colours (the three sons differ in hair colour and skin, the wives may differ too: CONTRIBUTING section 4).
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

/** The picture that fills a member's tile. */
export function portrait(member: MemberId): SVGSVGElement {
  return svg(bust(LOOKS[member]));
}
