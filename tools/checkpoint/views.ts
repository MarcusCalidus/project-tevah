import { isAbsolute, relative, resolve } from 'node:path';
import { nephilimOf } from '../../src/art/people.ts';
import { hexAtWorld } from '../../src/art/hex.ts';
import { settlementLayout } from '../../src/art/placement.ts';
import { arkPlan, siteWork } from '../../src/art/ark.ts';
import { FIXTURES, getMap, playerView } from '../../src/sim/index.ts';
import type { FixtureName, GameMap, PlayerView } from '../../src/sim/index.ts';
import { fixtureState } from '../../src/sim/fixtures.ts';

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
  /** A box that scrolls inside itself, scrolled to its middle before the shot (`data-scroll` of the box). */
  readonly scroll?: string;
  /**
   * What the script does on the page before the shot, through the page's own interface (the title's views; step 32e): `stored` plays
   * a new game on the page's own save slot and loads the page again, so that the title stands over a stored game; `credits` presses
   * the title's credits button.
   */
  readonly before?: 'stored' | 'credits';
}

/** Zoom of each view (0 closest, 1 the planning view). */
export const ZOOM = { planning: 1, middle: 0.53, close: 0.24, home: 0, people: 0.06, settlement: 0.1, forest: 0.42, regions: 0.58, ark: 0.62, arkWork: 0.12 } as const;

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
 * The home scene (`npm run checkpoint -- home --fixture <name>`): the closest zoom on the home hex,
 * at every viewport, with the family as the view places it (at work in mid-game, together in the
 * evening at the start); and at the desktop size a settlement's market and smith, and Nephilim in a
 * threatened or unsafe region where the view has any on explored land.
 */
export function homeShots(fixture: FixtureName): MapShot[] {
  const map = getMap();
  const view = playerView(fixtureState(fixture));
  const q = (hex: number, zoom: number): string => `fixture=${fixture}&still=1&quality=high&hex=${hex}&zoom=${zoom}&panel=none`;
  // Framed between home and the work on the building ground beside it (the hewing trestle's hex, or the work's gear).
  const site = siteWork(map, view);
  const gear = site.gear.find((g) => g.kind === 'hewing');
  const at = gear ? hexAtWorld(gear.x, gear.y) : null;
  const work = at ? at.row * map.cols + at.col : -1;
  // Else the building ground's hex beside home on the south side (where the work is set out).
  const beside = (map.arkFootprint ?? []).filter((h) => distance(map, h, map.home) === 1).sort((a, b) => (map.hexes[b]?.row ?? 0) - (map.hexes[a]?.row ?? 0))[0];
  const toward = work >= 0 && distance(map, work, map.home) <= 1 ? work : (beside ?? map.ark);
  const shots: MapShot[] = [{ name: 'home', query: `${q(map.home, ZOOM.home)}&toward=${toward}`, everyViewport: true }];
  const market = marketHex(map, view);
  if (market !== null) shots.push({ name: 'market', query: q(market, ZOOM.people), everyViewport: false });
  const giants = nephilimOf(map, view).filter((p) => explored(view, p.hex));
  const near = giants.sort((a, b) => distance(map, a.hex, map.home) - distance(map, b.hex, map.home))[0];
  if (near) shots.push({ name: 'nephilim', query: q(near.hex, ZOOM.people), everyViewport: false });
  shots.push(playerShot(fixture, false));
  return shots;
}

/** An explored settlement with a smith and the most market stalls. */
export function marketHex(map: GameMap, view: PlayerView): number | null {
  const ranked = map.settlements
    .filter((s) => explored(view, s))
    .map((s) => ({ s, k: (map.smiths.includes(s) ? 10 : 0) + settlementLayout(map, s).stalls.length }))
    .sort((a, b) => b.k - a.k || a.s - b.s);
  return ranked[0]?.s ?? null;
}

/**
 * The ark (`npm run checkpoint -- ark --fixture <name>`; also part of the map checkpoint): the whole
 * building ground at a middle zoom (every viewport once the ark is complete, else at the desktop
 * size), and a close zoom at the bay under work (at the entrance once it is complete), desktop
 * only: a touch above the closest, so the trees south of the building ground stay out of the way. Without a hull size there is no ark: the building ground with its pegged outline is shot.
 */
export function arkShots(fixture: FixtureName): MapShot[] {
  const map = getMap();
  const view = playerView(fixtureState(fixture));
  const q = (hex: number, zoom: number): string => `fixture=${fixture}&still=1&quality=high&hex=${hex}&zoom=${zoom}&panel=none`;
  const index = (x: number, y: number): number => {
    const h = hexAtWorld(x, y);
    return h.row * map.cols + h.col;
  };
  const plan = arkPlan(map, view);
  const complete = plan !== null && plan.work === null && plan.built >= 1;
  const middle = plan ? index(plan.shape.centreX, plan.shape.rowY) : map.ark;
  const shots: MapShot[] = [{ name: 'ark', query: q(middle, ZOOM.ark), everyViewport: complete }];
  if (plan) {
    const x = plan.work ? plan.work.x : (plan.shape.bayX[plan.shape.doorBay] ?? plan.shape.centreX);
    // On the ark's row: the camera looks from the south, over the work and its gear, at the wall.
    shots.push({ name: 'ark-work', query: q(index(x, plan.shape.rowY), ZOOM.arkWork), everyViewport: false });
  }
  shots.push(playerShot(fixture, false));
  return shots;
}

/**
 * The screen as the player gets it, without the hook that closes the plan: the docked plan beside the map, the start
 * texts at the first season, the closing over a finished ark. One view per step (`panel=none` is for the others).
 */
export function playerShot(fixture: FixtureName, everyViewport: boolean): MapShot {
  return { name: 'player', query: `fixture=${fixture}&still=1&quality=high`, everyViewport };
}

/** Every picture of the map checkpoint for a fixture. */
export function mapShots(fixture: FixtureName): MapShot[] {
  const map = getMap();
  const view = playerView(fixtureState(fixture));
  const q = (hex: number, zoom: number): string => `fixture=${fixture}&still=1&quality=high&hex=${hex}&zoom=${zoom}&panel=none`;
  const shots: MapShot[] = [
    { name: 'planning', query: q(map.home, ZOOM.planning), everyViewport: true },
    { name: 'middle', query: q(map.home, ZOOM.middle), everyViewport: true },
    { name: 'close', query: q(map.home, ZOOM.close), everyViewport: true },
    { name: 'home', query: q(map.home, ZOOM.home), everyViewport: true },
  ];
  const settlement = settlementHex(map, view);
  if (settlement !== null) shots.push({ name: 'settlement', query: q(settlement, ZOOM.settlement), everyViewport: false });
  const forest = forestEdgeHex(map, view);
  if (forest !== null) shots.push({ name: 'forest-edge', query: q(forest, ZOOM.forest), everyViewport: false });
  const regions = regionsHex(map, view);
  if (regions !== null) shots.push({ name: 'regions', query: q(regions, ZOOM.regions), everyViewport: false });
  shots.push(...arkShots(fixture).filter((s) => s.name !== 'player'), playerShot(fixture, true));
  return shots;
}

/**
 * The title and its credits (`npm run checkpoint -- title`, step 29e), in every viewport and both languages: the title on its picture
 * with nothing stored, with a stored game (the script plays a new game on the page's own slot and loads the page again: `before: 'stored'`), with the content as not yet
 * checked (the long prototype notice, decision 151), and the credits at their top and scrolled to their middle.
 */
export function titleShots(): MapShot[] {
  return [
    { name: 'title', query: '', everyViewport: true },
    { name: 'title-saved', query: '', everyViewport: true, before: 'stored' },
    { name: 'title-unchecked', query: 'content=unchecked', everyViewport: true },
    { name: 'credits', query: '', everyViewport: true, before: 'credits' },
    { name: 'credits-scrolled', query: '', everyViewport: true, before: 'credits', scroll: 'credits' },
  ];
}

/**
 * The checkpoint from all round (`npm run checkpoint -- round`, step 26a; docs/rtwp-plan.md section 5, "All round"): the map's scenes
 * from eight directions with the view turned (`yaw=<degrees>`: since step 26k the view turns without another hook), to see from behind and from the side what the rules of
 * CONTRIBUTING section 3 ask for "from every angle the camera can reach". Per fixture and scene at the desktop size one sheet of the
 * eight pictures, four across and two down, each labelled with its direction (`directionLabel`); and for the tablet and the phone held
 * sideways the planning view and the middle zoom from the north and from the east as plain pictures.
 */

/** The eight directions the camera faces, degrees: 0 north, 90 east (clockwise seen from above, as the page's `yaw` hook). */
export const ROUND_YAWS = [0, 45, 90, 135, 180, 225, 270, 315] as const;

/** The fixtures of the round: part way, nearly done and done. */
export const ROUND_FIXTURES = ['midgame', 'late', 'complete'] as const;

/** The scenes of a sheet, in the order of the sheets (the names are those of `mapShots` and `homeShots`). */
export const ROUND_SCENES = ['planning', 'middle', 'close', 'home', 'player', 'settlement', 'forest-edge', 'regions', 'ark', 'ark-work', 'market', 'nephilim'] as const;

/** The scenes that a tablet and a phone held sideways get, from the north and the east only. */
export const ROUND_PLAIN_SCENES = ['planning', 'middle'] as const;
export const ROUND_PLAIN_YAWS = [0, 90] as const;
/** Where the plain pictures are shot (the viewport names of the checkpoint script). */
export const ROUND_PLAIN_VIEWPORTS = ['tablet', 'phone-landscape'] as const;

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/** The caption of a picture: "yaw 135° · faces south-east". */
export function directionLabel(yaw: number): string {
  return `yaw ${yaw}° · faces ${POINTS[Math.round((((yaw % 360) + 360) % 360) / 45) % 8]}`;
}

/** The page query of a scene with the view turned, without the language: the scene's own query, then the hook that turns the view. */
export function roundQuery(sceneQuery: string, yaw: number): string {
  return `${sceneQuery}&yaw=${yaw}`;
}

/** One picture of a sheet: a direction, the page query that gives it, and the name it gets as a single full-size file (`--single`). */
export interface RoundPicture {
  readonly yaw: number;
  readonly query: string;
  readonly single: string;
}

/** One sheet: a scene of a fixture from the directions asked for (all eight by default). */
export interface RoundSheet {
  readonly fixture: FixtureName;
  readonly scene: string;
  /** The file name, with its extension. */
  readonly file: string;
  /** The pictures in the order of the sheet (left to right, top to bottom). */
  readonly pictures: readonly RoundPicture[];
}

/** One plain picture of a tablet or a phone held sideways. */
export interface RoundPlain {
  readonly viewport: (typeof ROUND_PLAIN_VIEWPORTS)[number];
  readonly yaw: number;
  readonly query: string;
  readonly file: string;
}

/** The yaw as part of a file name: whole degrees to three digits, a fraction after a point ("090", "022.5"). */
function yawPart(yaw: number): string {
  const [whole = '0', fraction] = String(yaw).split('.');
  return whole.padStart(3, '0') + (fraction !== undefined ? `.${fraction}` : '');
}

/** The scenes of a fixture, found as `mapShots` and `homeShots` find them (a scene the fixture has no place for is left out). */
function roundScenes(fixture: FixtureName): MapShot[] {
  const pool = [...mapShots(fixture), ...homeShots(fixture).filter((s) => s.name === 'market' || s.name === 'nephilim')];
  const out: MapShot[] = [];
  for (const name of ROUND_SCENES) {
    const shot = pool.find((s) => s.name === name);
    if (shot) out.push(shot);
  }
  return out;
}

function makeSheet(fixture: FixtureName, scene: string, sceneQuery: string, yaws: readonly number[], allEight: boolean): RoundSheet {
  return {
    fixture,
    scene,
    file: allEight ? `${fixture}-${scene}-round.png` : `${fixture}-${scene}-round-${yaws.map((y) => `yaw${yawPart(y)}`).join('-')}.png`,
    pictures: yaws.map((yaw) => ({ yaw, query: roundQuery(sceneQuery, yaw), single: `${fixture}-${scene}-yaw${yawPart(yaw)}.png` })),
  };
}

/** The sheets of a fixture at the desktop size: every scene it has, from the eight directions. */
export function roundSheets(fixture: FixtureName): RoundSheet[] {
  return roundScenes(fixture).map((s) => makeSheet(fixture, s.name, s.query, ROUND_YAWS, true));
}

/** The plain pictures of a fixture for the tablet and the phone held sideways: planning and middle, from the north and the east. */
export function roundPlain(fixture: FixtureName): RoundPlain[] {
  const scenes = roundScenes(fixture).filter((s) => (ROUND_PLAIN_SCENES as readonly string[]).includes(s.name));
  const out: RoundPlain[] = [];
  for (const viewport of ROUND_PLAIN_VIEWPORTS) {
    for (const s of scenes) {
      for (const yaw of ROUND_PLAIN_YAWS) out.push({ viewport, yaw, query: roundQuery(s.query, yaw), file: `${fixture}-${s.name}-${viewport}-yaw${yawPart(yaw)}.png` });
    }
  }
  return out;
}

/** A refusal of the round mode's options (an unknown name, `--at` without a fixture, ...). */
export class RoundError extends Error {}

/**
 * What the round mode is asked for (`--fixture`, `--scene`, `--yaw`, `--at` with `--zoom` and `--query`, `--plain`). Nothing set
 * is the whole run: the three fixtures, every scene, the eight directions, and the plain tablet and phone pictures.
 */
export interface RoundOptions {
  /** Known fixtures, in the order asked; default the three of the round. */
  readonly fixtures?: readonly string[];
  /** Scenes of `ROUND_SCENES`; default all of them. */
  readonly scenes?: readonly string[];
  /** Directions in degrees, wrapped into [0, 360) as the page's hook does; default the eight. */
  readonly yaws?: readonly number[];
  /** A hex to look at (an ad hoc scene `at-<hex>`), needs a fixture; with no `scenes` it is the only scene. */
  readonly at?: number;
  /** The zoom of the aimed scene, 0 closest to 1 farthest; default the zoom of the people scenes. */
  readonly zoom?: number;
  /** Extra page hooks for the aimed scene (`"foo=1&bar=2"`), only with `at`. */
  readonly query?: string;
  /** The plain pictures too, in a filtered run (an unfiltered run has them anyway). */
  readonly plain?: boolean;
}

export interface RoundPlan {
  /** Whether any filter was given. */
  readonly filtered: boolean;
  readonly sheets: RoundSheet[];
  readonly plain: RoundPlain[];
}

/** A yaw as the page's hook reads it: wrapped into [0, 360), at most four decimals. */
export function wrapYaw(degrees: number): number {
  const round = (v: number): number => Math.round(v * 10000) / 10000;
  const wrapped = round(((degrees % 360) + 360) % 360);
  return wrapped >= 360 ? 0 : wrapped;
}

/** The page hooks the round mode sets itself on every picture: `--query` may not carry any of them (the first one wins on the page, so the caption would lie). */
export const ROUND_OWN_HOOKS = ['lang', 'nosave', 'fixture', 'still', 'quality', 'hex', 'zoom', 'panel', 'yaw'] as const;

/** Where the round mode writes: `TEVAH_CHECKPOINT_DIR` if set, else `tools/out/checkpoint-round`; never under `docs/` (the sheets of a full run are ~190 MiB). */
export const ROUND_OUT_DEFAULT = ['tools', 'out', 'checkpoint-round'] as const;

export function roundOutRoot(envDir: string | undefined, cwd: string): { readonly root: string; readonly fromDefault: boolean } {
  if (envDir === undefined || envDir === '') return { root: resolve(cwd, ...ROUND_OUT_DEFAULT), fromDefault: true };
  const root = resolve(cwd, envDir);
  const inDocs = relative(resolve(cwd, 'docs'), root);
  if (inDocs === '' || (!inDocs.startsWith('..') && !isAbsolute(inDocs))) {
    throw new RoundError(`the round mode never writes under docs/ (TEVAH_CHECKPOINT_DIR is ${envDir}); leave the variable out to write to tools/out/checkpoint-round/.`);
  }
  return { root, fromDefault: false };
}

/** What the round mode shoots for its options; throws a `RoundError` for what it refuses. */
export function roundPlan(options: RoundOptions = {}): RoundPlan {
  const fixtures = options.fixtures ?? ROUND_FIXTURES;
  for (const f of fixtures) if (!(FIXTURES as readonly string[]).includes(f)) throw new RoundError(`unknown fixture "${f}" (known: ${FIXTURES.join(', ')}).`);
  const names = [...new Set(fixtures)] as FixtureName[];
  const scenes = options.scenes;
  if (scenes !== undefined) for (const s of scenes) if (!(ROUND_SCENES as readonly string[]).includes(s)) throw new RoundError(`unknown scene "${s}" (known: ${ROUND_SCENES.join(', ')}).`);
  if (options.query !== undefined && options.at === undefined) throw new RoundError('--query goes with --at: it adds hooks to the aimed scene.');
  if (options.zoom !== undefined && options.at === undefined) throw new RoundError('--zoom goes with --at.');
  if (options.at !== undefined) {
    if (options.fixtures === undefined) throw new RoundError('--at needs --fixture: the hex is looked at in that fixture.');
    if (!Number.isInteger(options.at) || options.at < 0 || options.at >= getMap().hexes.length) throw new RoundError(`--at needs a hex id from 0 to ${getMap().hexes.length - 1}.`);
    if (options.zoom !== undefined && !(options.zoom >= 0 && options.zoom <= 1)) throw new RoundError('--zoom needs a number from 0 (closest) to 1 (the planning view).');
  }
  if (options.yaws !== undefined && options.yaws.length === 0) throw new RoundError('--yaw needs at least one direction.');
  const yaws = options.yaws === undefined ? [...ROUND_YAWS] : [...new Set(options.yaws.map(wrapYaw))];
  const allEight = options.yaws === undefined;
  const filtered = options.fixtures !== undefined || scenes !== undefined || options.yaws !== undefined || options.at !== undefined;
  const wanted = scenes ?? (options.at !== undefined ? [] : [...ROUND_SCENES]);
  const sheets: RoundSheet[] = [];
  for (const fixture of names) {
    for (const s of roundScenes(fixture)) if (wanted.includes(s.name)) sheets.push(makeSheet(fixture, s.name, s.query, yaws, allEight));
    if (options.at !== undefined) {
      const zoom = Math.round((options.zoom ?? ZOOM.people) * 10000) / 10000;
      const extra = (options.query ?? '').replace(/^[?&]+/, '');
      for (const key of new URLSearchParams(extra).keys()) {
        if ((ROUND_OWN_HOOKS as readonly string[]).includes(key)) throw new RoundError(`--query cannot set "${key}": the round mode sets ${ROUND_OWN_HOOKS.join(', ')} itself (the first one on the page wins, so the captions would lie).`);
      }
      const base = `fixture=${fixture}&still=1&quality=high&hex=${options.at}&zoom=${zoom}&panel=none`;
      sheets.push(makeSheet(fixture, `at-${options.at}`, extra ? `${base}&${extra}` : base, yaws, allEight));
    }
  }
  if (sheets.length === 0) throw new RoundError('nothing to shoot: none of the scenes asked for exists in the fixtures asked for.');
  const withPlain = !filtered || options.plain === true;
  return { filtered, sheets, plain: withPlain ? names.flatMap((f) => roundPlain(f)) : [] };
}
