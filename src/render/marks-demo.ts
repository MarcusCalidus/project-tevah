/**
 * A hook for pictures and browser tests only (the page's `?marks=`, MapOptions.marks): the new marks
 * of groundmarks.ts set at fixed places, so that they can be looked at and tested before the
 * interface of the game in real time sets them (step 29). Without the hook nothing here runs.
 *
 * - `demo`: a zone in the wood south-west of home (the outline meets the ark's ground and, at its
 *   south-western end, the mist), the aim's diamond at its point, and the member's diamond at the
 *   feet of the member of the family nearest to the zone's point who does not walk to and fro and
 *   stands on open land (not in a wood, where trees hide the figure), where the map draws the family.
 * - `water`: the same with the zone in the wood by the river: its outline meets the water.
 * - `mist`: the same with the zone in the wood at the map's southern edge: its outline meets the mist.
 *
 * The places are those of the fixture `early`; on another state they still stand where they stand.
 */

import type { GameMap } from '../sim/index.ts';
import { hexAtPoint, hexCentre, mmOfScene } from './coords.ts';
import type { MmPoint } from './coords.ts';

export const MARKS_DEMOS = ['demo', 'water', 'mist'] as const;
export type MarksDemo = (typeof MARKS_DEMOS)[number];

export function isMarksDemo(value: string | null | undefined): value is MarksDemo {
  return value !== null && value !== undefined && (MARKS_DEMOS as readonly string[]).includes(value);
}

/**
 * The reach of a zone in a wood, millimetres: 50 m (rules section 4; the rule's value is
 * WOOD_ZONE_REACH_MM in src/sim/data/rt.ts, which the simulation's surface does not export yet: the
 * interface will pass on the reach the engine tells). Here it only sizes a picture.
 */
export const DEMO_REACH_MM = 50000;

/** The wood each demo's zone lies in (col, row on the map) and how far its point lies off that hex's middle, world units. */
const ZONES: Readonly<Record<MarksDemo, { readonly col: number; readonly row: number; readonly dx: number; readonly dz: number }>> = {
  demo: { col: 7, row: 10, dx: 0.15, dz: -0.12 },
  water: { col: 16, row: 10, dx: 0.08, dz: 0.1 },
  mist: { col: 13, row: 14, dx: -0.1, dz: -0.08 },
};

export interface DemoMarks {
  readonly member: MmPoint;
  readonly zone: { readonly centre: MmPoint; readonly reachMm: number };
  readonly aim: MmPoint;
}

/** The demo's marks on a map, the member's at the family figure nearest to the zone that does not walk and stands in the open (else home's middle). */
export function demoMarks(map: Pick<GameMap, 'cols' | 'rows' | 'home' | 'hexes'>, which: MarksDemo, family: readonly { readonly x: number; readonly y: number; readonly route: unknown }[]): DemoMarks {
  const z = ZONES[which];
  const c = hexCentre(map, z.row * map.cols + z.col);
  const cx = c.x + z.dx;
  const cz = c.z + z.dz;
  const centre = mmOfScene(cx, cz);
  // The land under the figure's feet (a figure may stand beside the place its work is at).
  const still = family.filter((f) => f.route === null && map.hexes[hexAtPoint(map, f.x, f.y)]?.terrain !== 'forest').sort((a, b) => Math.hypot(a.x - cx, a.y - cz) - Math.hypot(b.x - cx, b.y - cz))[0];
  const home = hexCentre(map, map.home);
  const member = still ? mmOfScene(still.x, still.y) : mmOfScene(home.x, home.z);
  return { member, zone: { centre, reachMm: DEMO_REACH_MM }, aim: centre };
}
