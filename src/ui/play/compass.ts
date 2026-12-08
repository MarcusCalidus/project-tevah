/**
 * The compass over the map: one soft-cornered tile with a needle, shown only where the view may turn (the page's `?turn=1`, until
 * step 26). The needle points to where north is on the screen; one tap, or Enter or Space with the focus on it, turns the view back to
 * north. At north it stays where it is, calmer, and a tap does nothing.
 *
 * The needle is one kite in one piece, long towards north and short towards south, in the accent colour. No rose, no four points, no tick marks, no letter:
 * each of those would be a cross (CONTRIBUTING section 3). It is turned by an SVG attribute, never by a style with a transition: the camera's
 * easing is the movement, and a second easing would make the needle swim. It is told in the frame that draws a change of the view.
 */
import { t } from '../../i18n/index.ts';
import { h } from '../dom.ts';
import type { CompassHandle } from './ctx.ts';
import type { Layout } from './logic.ts';

/** What the compass needs of the map. `MapPort` has all of it. */
export interface CompassPort {
  /** Which way the view faces, radians in [0, 2π): 0 north, a quarter turn east (clockwise seen from above). */
  readonly yaw: number;
  readonly facingNorth: boolean;
  turnNorth(): void;
  onCameraChanged(fn: (info: { readonly yaw: number; readonly north: boolean }) => void): () => void;
}

/** Where the compass stands in a layout: hung beside the tracker's column (the three landscape layouts), or in the head's flow under the tracker (the two upright ones). */
const PLACES: Readonly<Record<Layout, 'tracker' | 'head'>> = { full: 'tracker', compact: 'tracker', phone: 'tracker', mid: 'head', narrow: 'head' };

export function compassPlace(layout: Layout): 'tracker' | 'head' {
  return PLACES[layout];
}

const SVG = 'http://www.w3.org/2000/svg';
/** The kite: the north tip at the top, the widest point (y 20) clearly below the middle, a short tail (18 long towards north, 7 towards south). */
const KITE = '16,2 21,20 16,27 11,20';
/** The picture is 32 by 32; the needle turns about its middle. */
const MIDDLE = 16;

/**
 * How far the needle is turned (SVG `rotate`, clockwise for a positive angle) when the view faces `yaw`: a view turned a quarter turn
 * east has north to its left, so the needle turns a quarter turn counterclockwise. Degrees in (-180, 180].
 */
export function needleDegrees(yaw: number): number {
  const turned = (-yaw * 180) / Math.PI;
  const degrees = turned - 360 * Math.floor((turned + 180) / 360);
  // A half turn is 180, not -180; and no negative zero.
  return degrees === -180 ? 180 : degrees + 0;
}

function shape(tag: string, attributes: Readonly<Record<string, string>>): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

export function createCompass(port: CompassPort): CompassHandle & { dispose(): void } {
  const node = h('button', 'hud-compass');
  node.type = 'button';
  node.dataset['focus'] = 'compass';

  // The needle: one kite in one piece, long towards north and short towards south, one fill and one outline round the whole. Which way is
  // north is told by the shape alone: no second colour, no seam, no dot in the middle (each would read as a line or a ring across it).
  const picture = shape('svg', { viewBox: '0 0 32 32', 'aria-hidden': 'true', focusable: 'false', class: 'compass-pic' });
  const needle = shape('g', { class: 'compass-needle' });
  needle.append(shape('polygon', { class: 'compass-kite', points: KITE }));
  picture.append(needle);
  node.append(picture);

  function show(yaw: number, north: boolean): void {
    needle.setAttribute('transform', `rotate(${needleDegrees(yaw)} ${MIDDLE} ${MIDDLE})`);
    node.dataset['north'] = String(north);
  }

  function refresh(): void {
    const label = t('ui.map.turn_north');
    if (node.getAttribute('aria-label') !== label) {
      node.setAttribute('aria-label', label);
      node.title = label;
    }
    show(port.yaw, port.facingNorth);
  }

  // One listener, on the click: Enter and Space on a button are clicks, so a key and a tap do the same, once. At north there is nothing to turn.
  node.addEventListener('click', () => {
    if (port.facingNorth) return;
    port.turnNorth();
  });
  const stop = port.onCameraChanged((info) => show(info.yaw, info.north));
  refresh();

  return { node, refresh, dispose: stop };
}

/** The compass of a map, or none where the view cannot turn: then the interface has nothing of it, not even a hidden node. */
export function compassFor(port: CompassPort & { readonly canTurn: boolean }): (CompassHandle & { dispose(): void }) | null {
  return port.canTurn ? createCompass(port) : null;
}
