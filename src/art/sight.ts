/**
 * What the camera sees of a place on the ground (CONTRIBUTING section 4: a member at work is shown at
 * work). The camera looks north and only tilts with the zoom (render/camera.ts: it pans and zooms and
 * never turns), from 26 degrees above the ground at the closest zoom to about 48 at the middle zoom
 * (`PEOPLE_TILTS`, rounds.ts). A tree stands between the camera and a figure when it stands south of
 * the figure, across it within its crown, and near enough that the line from the figure's body up to
 * the camera passes through the crown at one of those tilts.
 *
 * Only the trees the view shows count: the woods on explored hexes, at the stand the view shows for
 * them (objects.ts draws the same). Nothing of an unexplored hex is read (decision 124), and a felled
 * wood hides nothing.
 */

import type { GroundView } from './ground-view.ts';
import type { GameMap } from '../sim/index.ts';
import { hexDistance } from './ground.ts';
import { worldCentre } from './hex.ts';
import { timberLevel } from './placement.ts';
import type { TreePlace } from './placement.ts';
import { PEOPLE_TILTS } from './rounds.ts';

/** A standing person's height, world units (1.7 m; a hex is 20 m). */
const BODY = 1.7 / 20;
/** Half a body's width beside a crown, world units. */
const BESIDE = 0.02;
/** How far a crown reaches beyond its layout radius as the model set draws it, and from what share of the height it starts. */
const CROWN_REACH = 1.3;
const CROWN_FROM = 0.3;
/** The middle zoom's tilts (from about 40 degrees): where a place hidden only at the closest zoom is still seen. */
const MIDDLE_FROM = (40 * Math.PI) / 180;

/** Whether the things of a hex are drawn for a view (render/explored.ts `shownHex`). */
function shown(map: GameMap, view: GroundView, hex: number): boolean {
  return hex === map.home || hex === map.ark || (map.arkFootprint ?? []).includes(hex) || (view.explored[hex] ?? 0) > 0;
}

interface Cover {
  /** The trees by strips of x a tenth of a hex wide, for a quick look-up. */
  readonly strips: Map<number, TreePlace[]>;
  readonly answers: Map<string, boolean>;
}

const covers = new WeakMap<GameMap, WeakMap<GroundView, Cover>>();

/** The tallest tree of a wood (placement.ts TREE_HEIGHT), and a crown's reach at the planting step, world units. */
const TALLEST = 0.6;
const CROWN = 0.09;

/**
 * The trees the view shows, taken as a wood filling its hex wherever trees still stand (a felled wood,
 * at level 0, hides nothing): planting points on a fine grid over each shown forest hex, as tall as
 * the tallest tree. Where a wood leaves gaps along its edge depends on the land beside it, which may
 * be unexplored, so the gaps are not read: the cover is the hex's whole shape (decision 124).
 */
export function treeCover(map: GameMap, view: GroundView): TreePlace[] {
  const out: TreePlace[] = [];
  for (const f of coverHexes(map, view)) {
    const h = map.hexes[f];
    if (!h) continue;
    const c = worldCentre(h.col, h.row);
    for (let i = -5; i <= 5; i++) {
      for (let j = -5; j <= 5; j++) {
        const x = c.x + i * 0.09;
        const y = c.y + j * 0.09;
        if (hexDistance(x - c.x, y - c.y) > 0.48) continue;
        out.push({ x, y, height: TALLEST, crown: CROWN, lean: 0, leanToward: 0, habit: 'pine', variation: 0, seed: 0 });
      }
    }
  }
  return out;
}

/** The forest hexes whose trees hide what stands behind them (`treeCover`): shown, with trees still standing. */
function coverHexes(map: GameMap, view: GroundView): number[] {
  const timber = new Map(view.timber.map((t) => [t.hex, t.logs]));
  return map.forests.filter((f) => {
    const h = map.hexes[f];
    return h !== undefined && shown(map, view, f) && timberLevel((timber.get(f) ?? 0) / (h.fullTimber || 1)) !== 0;
  });
}

/**
 * All that `hiddenByTrees` reads of a view: which woods stand in it. Two views with the same key
 * hide the same places (for the building ground's layout cache, art/ark.ts `siteKey`).
 */
export function coverKey(map: GameMap, view: GroundView): string {
  return coverHexes(map, view).join(',');
}

function coverOf(map: GameMap, view: GroundView): Cover {
  let byView = covers.get(map);
  if (!byView) covers.set(map, (byView = new WeakMap()));
  let c = byView.get(view);
  if (!c) {
    const strips = new Map<number, TreePlace[]>();
    for (const t of treeCover(map, view)) {
      const k = Math.floor(t.x * 10);
      for (let j = k - 3; j <= k + 3; j++) {
        let list = strips.get(j);
        if (!list) strips.set(j, (list = []));
        list.push(t);
      }
    }
    byView.set(view, (c = { strips, answers: new Map() }));
  }
  return c;
}

/**
 * Whether a tree the view shows hides a figure standing at (x, y) at a tilt the camera takes where
 * people are shown (`all`), or at the middle zoom's tilts only (`middle`).
 */
export function hiddenByTrees(map: GameMap, view: GroundView, x: number, y: number, tilts: 'all' | 'middle' = 'all'): boolean {
  const c = coverOf(map, view);
  const key = `${tilts}:${x.toFixed(4)}:${y.toFixed(4)}`;
  let hit = c.answers.get(key);
  if (hit === undefined) c.answers.set(key, (hit = hidden(c, x, y, tilts)));
  return hit;
}

function hidden(c: Cover, x: number, y: number, tilts: 'all' | 'middle'): boolean {
  const tans = PEOPLE_TILTS.filter((t) => tilts === 'all' || t >= MIDDLE_FROM).map(Math.tan);
  for (const t of c.strips.get(Math.floor(x * 10)) ?? []) {
    const d = t.y - y;
    if (d <= 0 || d * (tans[0] as number) > t.height) continue;
    if (Math.abs(t.x - x) >= t.crown * CROWN_REACH + BESIDE) continue;
    // The line from the body (0 to BODY high) toward the camera crosses the tree at d·tan above the ground.
    if (tans.some((k) => d * k < t.height && d * k + BODY > t.height * CROWN_FROM)) return true;
  }
  return false;
}
