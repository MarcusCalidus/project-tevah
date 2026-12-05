import { fixtureState, getMap, playerView } from '../../src/sim/index.ts';
import type { FixtureName, GameMap, PlayerView } from '../../src/sim/index.ts';

/**
 * The pictures of the map checkpoint (`npm run checkpoint -- map --fixture <name>`): for every
 * viewport the whole map in the planning view, a middle zoom round home, a close view of home and
 * the building ground, and the home scene at the closest zoom (`homeShots`; the step `home` shoots
 * only that); and once, at the desktop size, a middle zoom of a settlement with tents and a
 * smithy, of a forest edge, and of a threatened region beside an unsafe one. Hexes are found in the
 * fixture's own map and state, so the pictures follow the map when it changes.
 *
 * Every query asks for the still picture (`still=1`: no animation, everything painted first) at the
 * high quality level; the script then waits for `data-painted` and `data-assets` on the map.
 */

export interface MapShot {
  /** Part of the file name. */
  readonly name: string;
  /** The page query, without the language. */
  readonly query: string;
  /** Shot in every viewport, or once at the desktop size. */
  readonly everyViewport: boolean;
}

/** Zoom of each view (0 closest, 1 the planning view). */
export const ZOOM = { planning: 1, middle: 0.45, close: 0.1, home: 0.04, settlement: 0.08, forest: 0.32, regions: 0.5 } as const;

/** Hexes one step away (axial directions, as the map's own neighbours). */
function neighbours(map: GameMap, index: number): number[] {
  const hex = map.hexes[index];
  if (!hex) return [];
  const out: number[] = [];
  for (const [dq, dr] of [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ] as const) {
    const r = hex.r + dr;
    const col = hex.q + dq + (r - (r & 1)) / 2;
    if (r >= 0 && r < map.rows && col >= 0 && col < map.cols) out.push(r * map.cols + col);
  }
  return out;
}

function distance(map: GameMap, a: number, b: number): number {
  const x = map.hexes[a];
  const y = map.hexes[b];
  if (!x || !y) return Infinity;
  const dq = x.q - y.q;
  const dr = x.r - y.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

const explored = (view: PlayerView, hex: number): boolean => (view.explored[hex] ?? 0) > 0;

/** The settlement to show: one with a smith and tents, else one with either, else any; explored first. */
export function settlementHex(map: GameMap, view: PlayerView): number | null {
  const ranked = [...map.settlements].sort((a, b) => score(b) - score(a) || a - b);
  function score(s: number): number {
    return (map.smiths.includes(s) ? 2 : 0) + (map.tents.includes(s) ? 2 : 0) + (explored(view, s) ? 1 : 0);
  }
  return ranked[0] ?? null;
}

/** A forest hex with most of its timber standing, explored, beside open explored land; the nearest to home. */
export function forestEdgeHex(map: GameMap, view: PlayerView): number | null {
  const logs = new Map(view.timber.map((t) => [t.hex, t.logs]));
  let best: number | null = null;
  let bestD = Infinity;
  for (const f of map.forests) {
    const hex = map.hexes[f];
    if (!hex || !explored(view, f)) continue;
    if ((logs.get(f) ?? 0) < hex.fullTimber * 0.75) continue;
    const open = neighbours(map, f).filter((n) => {
      const t = map.hexes[n]?.terrain;
      return explored(view, n) && t !== 'forest' && t !== 'water' && t !== 'ford';
    });
    if (open.length < 2) continue;
    const d = distance(map, f, map.home);
    if (d < bestD) {
      bestD = d;
      best = f;
    }
  }
  return best;
}

/**
 * The hex that shows a threatened region beside an unsafe one best: explored, with explored hexes of
 * both states within two steps, as many of the scarcer of the two as possible; the nearest to home
 * of the best.
 */
export function regionsHex(map: GameMap, view: PlayerView): number | null {
  const status = new Map(view.regions.map((r) => [r.id, r.status]));
  const of = (i: number): string => status.get(map.hexes[i]?.region ?? 'home_valley') ?? 'safe';
  let best: number | null = null;
  let bestScore = 0;
  let bestD = Infinity;
  for (const h of map.hexes) {
    if (!explored(view, h.index)) continue;
    let threatened = 0;
    let unsafe = 0;
    let open = 0;
    for (const o of map.hexes) {
      if (distance(map, h.index, o.index) > 2) continue;
      if (!explored(view, o.index)) continue;
      open++;
      if (of(o.index) === 'threatened') threatened++;
      if (of(o.index) === 'unsafe') unsafe++;
    }
    if (threatened === 0 || unsafe === 0) continue;
    const score = Math.min(threatened, unsafe) * 4 + open;
    const d = distance(map, h.index, map.home);
    if (score > bestScore || (score === bestScore && d < bestD)) {
      bestScore = score;
      bestD = d;
      best = h.index;
    }
  }
  return best;
}

/**
 * The home scene: the closest zoom on the home hex, with the building ground beside it, at every
 * viewport. The family is shown as the view says: at work (a fixture in mid-game) or together in the
 * evening (a new campaign, art/family.ts eveningShown).
 */
export function homeShots(fixture: FixtureName): MapShot[] {
  const map = getMap();
  return [{ name: 'home', query: `fixture=${fixture}&still=1&quality=high&hex=${map.home}&zoom=${ZOOM.home}`, everyViewport: true }];
}

/** Every picture of the map checkpoint for a fixture. */
export function mapShots(fixture: FixtureName): MapShot[] {
  const map = getMap();
  const view = playerView(fixtureState(fixture));
  const q = (hex: number, zoom: number): string => `fixture=${fixture}&still=1&quality=high&hex=${hex}&zoom=${zoom}`;
  const shots: MapShot[] = [
    { name: 'planning', query: q(map.home, ZOOM.planning), everyViewport: true },
    { name: 'middle', query: q(map.home, ZOOM.middle), everyViewport: true },
    { name: 'close', query: q(map.home, ZOOM.close), everyViewport: true },
    ...homeShots(fixture),
  ];
  const settlement = settlementHex(map, view);
  if (settlement !== null) shots.push({ name: 'settlement', query: q(settlement, ZOOM.settlement), everyViewport: false });
  const forest = forestEdgeHex(map, view);
  if (forest !== null) shots.push({ name: 'forest-edge', query: q(forest, ZOOM.forest), everyViewport: false });
  const regions = regionsHex(map, view);
  if (regions !== null) shots.push({ name: 'regions', query: q(regions, ZOOM.regions), everyViewport: false });
  return shots;
}
