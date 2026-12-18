/**
 * THE SEAM FOR PROGRESS (decision 107): the skill in focus as five pebbles. The picture of the build's progress as a small side view
 * of the ark that filled with planks went with the turn-based interface (step 32d). It reads only `fraction` (0 to 1); a plain bar
 * could take this place again without touching it.
 */
import { h } from '../dom.ts';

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
