/**
 * The one condition for drawing anything that stands on the land (rocks, stones, shrubs, trees,
 * animals, settlement pieces, ford stones, figures, crop rows): its hex is explored in the player's
 * view, or it is home or on the ark's footprint (the building ground), and the point lies clear of
 * the mist at every phase of the mist's drift (fields.ts `clearOfMist`). Under the mist nothing of an
 * unexplored hex is drawn, and nothing stands half in the mist or comes and goes as its edge drifts.
 *
 * The mist itself is the field of fields.ts, made from the same flags; `fieldsFor` makes it once per
 * set of flags, and the renderer draws the very same numbers (overlay.ts).
 */

import type { GroundView } from '../art/ground-view.ts';
import type { GameMap } from '../sim/index.ts';
import { HEX_RADIUS } from '../art/hex.ts';
import { clearOfMist, decodeMist, FIELD_RES, groundFieldsWork, MIST_CLEAR, MIST_DRIFT, STAND_MARGIN, TONGUE_SCALE } from './fields.ts';
import { riverCourse } from '../art/placement.ts';
import type { FieldsWork, GroundFields } from './fields.ts';
import { hexAtPoint, hexCentre } from './coords.ts';

/** Whether things on hex `hex` are drawn for this view (no view yet: only home and the building ground). */
export function shownHex(map: GameMap, view: GroundView | null, hex: number): boolean {
  // Home and the ark's whole footprint are explored from the start (tier1-rules section 2).
  if (hex === map.home || hex === map.ark || footprint(map).has(hex)) return true;
  return hex >= 0 && (view?.explored[hex] ?? 0) > 0;
}

/** A region's state as the map shows it on a hex of this view. */
export function stateOf(map: GameMap, view: GroundView | null): (hex: number) => 'safe' | 'threatened' | 'unsafe' {
  const status = new Map<string, 'safe' | 'threatened' | 'unsafe'>((view?.regions ?? []).map((r) => [r.id, r.status]));
  return (hex) => status.get(map.hexes[hex]?.region ?? '') ?? 'safe';
}

/** The flags the fields are made from, as one key: per hex, hidden, or shown and the region's state. */
function flagsKey(map: GameMap, view: GroundView | null): string {
  const state = stateOf(map, view);
  let key = '';
  for (let h = 0; h < map.hexes.length; h++) key += shownHex(map, view, h) ? (state(h) === 'safe' ? 's' : state(h) === 'threatened' ? 't' : 'u') : '.';
  return key;
}

/** The last few fields made, newest last (views change often and come back: an earlier year, a test going through fixtures). */
const made = new WeakMap<GameMap, { key: string; fields: GroundFields }[]>();
const KEEP = 6;
/** The grids of the last picture made, to make the next from (fields.ts `groundFieldsWork`). */
const lastWork = new WeakMap<GameMap, FieldsWork>();

/** The fields last found for a view object (a view is plain data that is not changed once made). */
const byView = new WeakMap<GameMap, WeakMap<GroundView, GroundFields>>();

/** The mist and the washes for a view (fields.ts), made once per set of flags. */
export function fieldsFor(map: GameMap, view: GroundView | null): GroundFields {
  let views = byView.get(map);
  if (!views) byView.set(map, (views = new WeakMap()));
  const seen = view ? views.get(view) : undefined;
  if (seen) return seen;
  const fields = fieldsForFlags(map, view);
  if (view) views.set(view, fields);
  return fields;
}

function fieldsForFlags(map: GameMap, view: GroundView | null): GroundFields {
  const key = flagsKey(map, view);
  let list = made.get(map);
  if (!list) made.set(map, (list = []));
  const hit = list.find((e) => e.key === key);
  if (hit) return hit.fields;
  const state = stateOf(map, view);
  // The river as told (art/features.ts, step 26i): its tongue of mist and its channel follow told water
  // and fords only, as the water and the 3D ground do.
  const rivers = riverCourse(map, (h) => shownHex(map, view, h)).rivers;
  // Made from the last picture where few hexes changed (land opening while the clock runs): the same bytes.
  const work = groundFieldsWork(map, { shown: (h) => shownHex(map, view, h), state, rivers }, lastWork.get(map) ?? null);
  lastWork.set(map, work);
  const fields = work.fields;
  list.push({ key, fields });
  if (list.length > KEEP) list.shift();
  return fields;
}

/**
 * The same for a ground point (scene x, z): its hex is shown, and the point lies clear of the mist
 * at every phase of its drift, with room for a thing's own footprint (fields.ts `clearOfMist`).
 */
export function shownAt(map: GameMap, view: GroundView | null, x: number, z: number): boolean {
  const hex = hexAtPoint(map, x, z);
  if (!shownHex(map, view, hex)) return false;
  const f = fieldsFor(map, view);
  return allClear(map, view, f, hex) || clearOfMist(f, x, z);
}

/** Per field picture, the hexes known to lie clear of the mist at every point (1), or not (2); 0 not yet asked. */
const clearHexes = new WeakMap<GroundFields, Uint8Array>();

/** Whether every point of shown hex `hex` lies clear of the mist (`shownKey` 'e'), remembered per field picture. */
function allClear(map: GameMap, view: GroundView | null, f: GroundFields, hex: number): boolean {
  let known = clearHexes.get(f);
  if (!known) {
    known = new Uint8Array(map.hexes.length);
    clearHexes.set(f, known);
  }
  if (known[hex] === 0) known[hex] = shownKey(map, view, hex) === 'e' ? 1 : 2;
  return known[hex] === 1;
}

/** `shownAt` for one view, as a function: for placing people, who ask about many points. */
export function shownAtFor(map: GameMap, view: GroundView | null): (x: number, z: number) => boolean {
  const fields = fieldsFor(map, view);
  return (x: number, z: number): boolean => {
    const hex = hexAtPoint(map, x, z);
    return shownHex(map, view, hex) && (allClear(map, view, fields, hex) || clearOfMist(fields, x, z));
  };
}

/**
 * What decides whether the things of hex `hex` may stand for this view: 'u' when the hex is hidden;
 * 'e' when every point of it lies clear of the mist at every phase; otherwise 'm' and the mist's
 * field over the hex as it is stored (the grid points round it). Whatever was placed for a hex must
 * be placed again when this changes, also when only land nearby changed: going back to an earlier
 * year hides land again, and what stood near it would then stand in its mist; exploring frees it.
 */
export function shownKey(map: GameMap, view: GroundView | null, hex: number): string {
  if (!shownHex(map, view, hex)) return 'u';
  const f = fieldsFor(map, view);
  const c = hexCentre(map, hex);
  // The grid points whose values reach into the hex (one more each way: the lookup is bilinear).
  const i0 = Math.max(0, Math.floor((c.x - 0.5 - f.rect.x0) * FIELD_RES - 0.5) - 1);
  const i1 = Math.min(f.nx - 1, Math.ceil((c.x + 0.5 - f.rect.x0) * FIELD_RES - 0.5) + 1);
  const j0 = Math.max(0, Math.floor((c.z - HEX_RADIUS - f.rect.z0) * FIELD_RES - 0.5) - 1);
  const j1 = Math.min(f.nz - 1, Math.ceil((c.z + HEX_RADIUS - f.rect.z0) * FIELD_RES - 0.5) + 1);
  let clear = true;
  let bytes = '';
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const b = f.data[(j * f.nx + i) * 4] as number;
      const t = f.data[(j * f.nx + i) * 4 + 3] as number;
      bytes += String.fromCharCode(65 + (b >> 4), 65 + (b & 15), 65 + (t >> 4), 65 + (t & 15));
      // The lookup between grid points never exceeds the points round it: all clear, every point clear.
      if (!gridPointClear(f, j * f.nx + i)) clear = false;
    }
  }
  return clear ? 'e' : `m${bytes}`;
}

/**
 * Whether grid point `k` of the fields lies clear of the mist at the worst phase of its drift, with
 * the margin a thing keeps (fields.ts `clearOfMist`, at a grid point). Exported for its test: a
 * field of any one value makes every lookup that value, and this must then agree with clearOfMist.
 */
export function gridPointClear(f: GroundFields, k: number): boolean {
  const b = f.data[k * 4] as number;
  const t = f.data[k * 4 + 3] as number;
  return !(decodeMist(b) - (t / 255) * TONGUE_SCALE - MIST_DRIFT < MIST_CLEAR + STAND_MARGIN);
}

const footprints = new WeakMap<GameMap, ReadonlySet<number>>();

function footprint(map: GameMap): ReadonlySet<number> {
  let f = footprints.get(map);
  if (!f) {
    f = new Set(map.arkFootprint ?? []);
    footprints.set(map, f);
  }
  return f;
}
