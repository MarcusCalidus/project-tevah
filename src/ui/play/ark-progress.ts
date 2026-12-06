/**
 * THE SEAM FOR PROGRESS (decision 107): the build's progress as a small side view of the ark that fills with planks from the
 * bottom as the stage goes on, and the skill in focus as five pebbles. `progress.ts` of the screen's logic reads only
 * `fraction` (0 to 1); a plain bar could take this place again without touching it.
 *
 * Rules (CONTRIBUTING sections 3 and 4): the picture is the same whatever size the player chose; it tells nothing of the design
 * and never marks the commanded option. Until the hull is set only a dashed footprint is drawn. The ark is a long box with a flat
 * bottom and square corners under a roof of slight slope: no keel, no pointed bow, no rudder, no sail. The plank joints stop at the
 * edge of their own course and alternate from course to course (no joint runs across a course, no plus appears).
 */
import { h, svg } from '../dom.ts';

const v = (name: string): string => `var(--tevah-${name})`;
const X0 = 6;
const X1 = 114;
const TOP = 10;
const BOTTOM = 32;
const HEIGHT = BOTTOM - TOP;
const ROWS = 5;

/** What the picture showed last time, so that a change fills smoothly (the drawing is made again after every change of the game). */
let lastFill = 0;

function planks(): string {
  const rowHeight = HEIGHT / ROWS;
  let out = '';
  for (let row = 0; row < ROWS; row++) {
    const y = BOTTOM - (row + 1) * rowHeight;
    out += `<rect x="${X0}" y="${y.toFixed(2)}" width="${X1 - X0}" height="${rowHeight.toFixed(2)}" style="fill:${row % 2 ? v('wood-light') : v('wood')};stroke:${v('wall-shade')};stroke-width:.8"/>`;
    const offset = row % 2 ? 10 : 31;
    for (let k = 0; k < 4; k++) {
      const x = X0 + offset + k * 27;
      if (x < X1 - 2) out += `<path d="M${x} ${(y + 0.6).toFixed(2)} V${(y + rowHeight - 0.6).toFixed(2)}" style="stroke:${v('wall-shade')};stroke-width:.8"/>`;
    }
  }
  return out;
}

const OUTLINE = `M${X0} ${TOP + 3} L${X0 + 6} ${TOP} H${X1 - 6} L${X1} ${TOP + 3} V${BOTTOM} H${X0} Z`;
let counter = 0;

/** The ark; `designSet` is false while the hull is not set (then only the footprint). `name` is the stage, for the picture's accessible name. */
export function arkProgress(name: string, fraction: number, designSet: boolean): SVGSVGElement {
  const box = '0 6 120 32';
  if (!designSet) {
    lastFill = 0;
    const footprint = svg(`<svg viewBox="${box}" aria-hidden="true" focusable="false" class="ark-pic is-footprint"><rect x="${X0}" y="${TOP + 4}" width="${X1 - X0}" height="${HEIGHT - 4}" rx="3" style="fill:none;stroke:${v('soil')};stroke-width:1.6;stroke-dasharray:5 4"/></svg>`);
    return footprint;
  }
  const clamped = Math.max(0, Math.min(1, fraction));
  const target = clamped * HEIGHT;
  const from = Math.min(lastFill, HEIGHT);
  const id = `ark-clip-${(counter = (counter + 1) % 1000)}`;
  const node = svg(
    `<svg viewBox="${box}" role="progressbar" aria-label="${name.replace(/"/g, '')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(clamped * 100)}" focusable="false" class="ark-pic" data-fill="${clamped.toFixed(3)}"><defs><clipPath id="${id}"><rect class="ark-clip" x="${X0 - 1}" y="${(BOTTOM - from).toFixed(2)}" width="${X1 - X0 + 2}" height="${from.toFixed(2)}"/></clipPath></defs><path d="${OUTLINE}" style="fill:${v('parchment-pale')};stroke:${v('soil')};stroke-width:1.6;stroke-linejoin:round"/><g clip-path="url(#${id})">${planks()}</g><path d="${OUTLINE}" style="fill:none;stroke:${v('soil')};stroke-width:1.6;stroke-linejoin:round"/></svg>`,
  );
  lastFill = target;
  if (Math.abs(target - from) > 0.01) {
    const rect = node.querySelector<SVGRectElement>('.ark-clip');
    // The style properties are what the stylesheet may move smoothly (and not at all under reduced motion).
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      rect?.style.setProperty('y', `${(BOTTOM - target).toFixed(2)}px`);
      rect?.style.setProperty('height', `${target.toFixed(2)}px`);
    }));
  }
  return node;
}

/** The skill in focus as five pebbles; `fraction` is points over cost. */
export function pebbles(name: string, fraction: number): HTMLElement {
  const row = h('div', 'pebbles');
  row.setAttribute('role', 'progressbar');
  row.setAttribute('aria-label', name);
  row.setAttribute('aria-valuemin', '0');
  row.setAttribute('aria-valuemax', '100');
  const clamped = Math.max(0, Math.min(1, fraction));
  row.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
  const filled = Math.round(clamped * 5);
  for (let i = 0; i < 5; i++) row.append(h('i', i < filled ? 'on' : undefined));
  return row;
}
