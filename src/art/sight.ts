/**
 * What the camera sees of a place on the ground (CONTRIBUTING section 4: a member at work is shown at
 * work). The camera looks north and only tilts with the zoom (render/camera.ts: no turn, ever), from
 * 26 degrees above the ground at the closest zoom to about 48 at the middle zoom (`PEOPLE_TILTS`,
 * rounds.ts). A tree stands between the camera and a figure when it stands south of the figure,
 * across it within its crown, and near enough that the line from the figure's body up to the camera
 * passes through the crown at one of those tilts. The forest is taken at its full stand, so a place
 * chosen with this stays in sight however much is felled.
 */

import type { GameMap } from '../sim/index.ts';
import { standAt, TIMBER_LEVELS } from './placement.ts';
import type { TreePlace } from './placement.ts';
import { PEOPLE_TILTS } from './rounds.ts';

/** A standing person's height, world units (1.7 m; a hex is 20 m). */
const BODY = 1.7 / 20;
/** Half a body's width beside a crown, world units. */
const BESIDE = 0.02;
/** How far a crown reaches beyond its layout radius as the model set draws it, and from what share of the height it starts. */
const CROWN_REACH = 1.3;
const CROWN_FROM = 0.3;

const cache = new WeakMap<GameMap, readonly TreePlace[]>();

/** Every tree of every wood at its full stand. */
export function treeCover(map: GameMap): readonly TreePlace[] {
  let trees = cache.get(map);
  if (!trees) cache.set(map, (trees = map.forests.flatMap((f) => standAt(map, f, TIMBER_LEVELS - 1).trees)));
  return trees;
}

/** The middle zoom's tilts (from about 40 degrees): where a place hidden only at the closest zoom is still seen. */
const MIDDLE_FROM = (40 * Math.PI) / 180;

/**
 * Whether a tree of the full forest hides a figure standing at (x, y) at a tilt the camera takes where
 * people are shown (`all`), or at the middle zoom's tilts only (`middle`).
 */
export function hiddenByTrees(map: GameMap, x: number, y: number, tilts: 'all' | 'middle' = 'all'): boolean {
  let memo = answers.get(map);
  if (!memo) answers.set(map, (memo = new Map()));
  const key = `${tilts}:${x.toFixed(4)}:${y.toFixed(4)}`;
  let hit = memo.get(key);
  if (hit === undefined) memo.set(key, (hit = hidden(map, x, y, tilts)));
  return hit;
}

/** Answers already worked out, per map (the trees are those of the full stand, so they never change). */
const answers = new WeakMap<GameMap, Map<string, boolean>>();
/** The trees by strips of x a tenth of a hex wide, for a quick look-up. */
const strips = new WeakMap<GameMap, Map<number, TreePlace[]>>();

function hidden(map: GameMap, x: number, y: number, tilts: 'all' | 'middle'): boolean {
  let byStrip = strips.get(map);
  if (!byStrip) {
    strips.set(map, (byStrip = new Map()));
    for (const t of treeCover(map)) {
      const k = Math.floor(t.x * 10);
      for (let j = k - 3; j <= k + 3; j++) {
        let list = byStrip.get(j);
        if (!list) byStrip.set(j, (list = []));
        list.push(t);
      }
    }
  }
  const tans = PEOPLE_TILTS.filter((t) => tilts === 'all' || t >= MIDDLE_FROM).map(Math.tan);
  for (const t of byStrip.get(Math.floor(x * 10)) ?? []) {
    const d = t.y - y;
    if (d <= 0 || d * (tans[0] as number) > t.height) continue;
    if (Math.abs(t.x - x) >= t.crown * CROWN_REACH + BESIDE) continue;
    // The line from the body (0 to BODY high) toward the camera crosses the tree at d·tan above the ground.
    if (tans.some((k) => d * k < t.height && d * k + BODY > t.height * CROWN_FROM)) return true;
  }
  return false;
}
