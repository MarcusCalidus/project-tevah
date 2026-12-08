/**
 * Which of the threatened wash's three looks (art/washes.ts THREAT_LOOKS) is drawn: T2, the middle
 * one, unless the page is opened with `?wash=t1` or `?wash=t3`, a hook for the maintainer's pictures
 * and the tests (the third round of step 24); he chooses among the three (decision 208). Read once, when the module
 * loads: the fields and the shaders are made with it.
 */

import { THREAT_LOOKS } from '../art/washes.ts';
import type { ThreatLook, ThreatStyle } from '../art/washes.ts';

function fromPage(): ThreatStyle {
  const search = (globalThis as { location?: { search?: string } }).location?.search ?? '';
  const asked = new URLSearchParams(search).get('wash');
  return asked === 't1' || asked === 't3' ? asked : 't2';
}

let style: ThreatStyle = fromPage();

/** The threatened wash's look in use. */
export function threatLook(): ThreatLook {
  return THREAT_LOOKS[style];
}

/** Its name. */
export function threatStyle(): ThreatStyle {
  return style;
}

/** For the tests: draw another look from now on (fields made after this, shader text asked for after this). */
export function setThreatStyle(s: ThreatStyle): void {
  style = s;
}
