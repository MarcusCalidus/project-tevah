/**
 * What the camera sees, in a few plain numbers: how much of the land in view is forest, water, open
 * land and tar pit, how near the view is, which work of the family goes on in view, and whether a
 * smith at work, a herd or a market is in view. For the controller, which hands it on (the sound's
 * ambience follows it); the renderer itself knows nothing of sound and imports nothing from it.
 *
 * Only what the player can see counts: nothing on a hex under the mist or in its soft edge (the
 * same rules as for drawing, explored.ts and figures.ts `personShown`), nothing that is not drawn
 * (the family, the herds, the smithy and the stalls come with the model set), and nothing of the
 * ground's things in the flat planning view, where they are not drawn.
 *
 * Cheap and without side effects: the land is a grid of rays from the camera to the ground (no
 * pixel is read), the things are a short list made once per player view; nothing here asks the map
 * for a frame. The same camera and the same view give the same numbers.
 */

import { Vector3 } from 'three';
import type { Phase, PlannedOrders } from '../art/family.ts';
import type { GroundView } from '../art/ground-view.ts';
import { villagersOf } from '../art/people.ts';
import { settlementLayout, timberLevel, TIMBER_LEVELS } from '../art/placement.ts';
import type { GameMap, PlayerView } from '../sim/index.ts';
import { PLAN_FULL, ZOOM_CLOSE } from './camera.ts';
import type { CameraRig, CameraState } from './camera.ts';
import { hexAtPoint } from './coords.ts';
import { shownAt, shownAtFor } from './explored.ts';
import { familyOf, personShown } from './figures.ts';
import { shownHerds } from './herds.ts';

/**
 * The kinds of work the family is shown doing (art/family.ts `Doing`, less what is not work at a
 * place: storing, exploring, warning, the smith's visit, staying).
 *
 * Must stay alike with `Work` in src/audio/engine/scene.ts: the same names, so that the controller
 * can pass each share on as it is.
 */
export const WORK_KINDS = ['fell', 'hew', 'join', 'haul', 'gather_tar', 'boil_tar', 'coat', 'farm'] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

/**
 * What is in view, every number a share from 0 (none) to 1.
 *
 * Mirrors `Scene` in src/audio/engine/scene.ts field by field (`land` with `forest`, `water`, `open`,
 * `tarpit`; `nearness`; `work` by kind; `smith`, `herd`, `market`): a change to one is made to the
 * other. Here every field is always given.
 */
export interface SceneReport {
  /**
   * Shares of the land in view, weighted towards the view's middle: forest (as much as still stands),
   * water (the river's hexes and its fords), open land (meadow, hills, fields, yards, the building
   * ground, and forest that has been felled), tar pit. Land under the mist and beyond the map's rim
   * counts for none of them, so they need not add up to 1.
   */
  readonly land: { readonly forest: number; readonly water: number; readonly open: number; readonly tarpit: number };
  /** 0 from where the planning view is complete outwards, 1 at the closest zoom; follows the zoom without a step. */
  readonly nearness: number;
  /** For each kind of work, by how many of the family do it in view and how near the middle (two in the middle make 1). */
  readonly work: Readonly<Record<WorkKind, number>>;
  /** 1 when the smith at his smithy is in view near the middle, less towards the edge, 0 out of view. */
  readonly smith: number;
  /** The same for a herd of animals at a settlement's pen. */
  readonly herd: number;
  /** The same for a market's stalls. */
  readonly market: number;
}

/** What of the ground's things is drawn now (the figures, the herds and these models come with the model set). */
export interface Drawn {
  readonly figures: boolean;
  readonly herds: boolean;
  readonly smithy: boolean;
  readonly stalls: boolean;
}

/** One thing that can be heard, where it stands (scene x, z). */
interface Spot {
  readonly x: number;
  readonly z: number;
}

/** The things of one player view that the report looks for: made once per view and phase. */
export interface Sights {
  readonly work: readonly (Spot & { readonly kind: WorkKind })[];
  readonly smiths: readonly Spot[];
  readonly herd: readonly Spot[];
  readonly stalls: readonly Spot[];
  /** Forest hexes: the share of their trees that still stands (0 cleared to 1 full). */
  readonly standing: ReadonlyMap<number, number>;
}

const isWork = (doing: string): doing is WorkKind => (WORK_KINDS as readonly string[]).includes(doing);

/**
 * The things of a view that the report looks for, each only where it is drawn for that view. The
 * family's work is that of the figures as figures.ts draws them (the same view, phase and plan): a
 * member who is drawn standing by, with no place to work at, does no work that is heard.
 */
export function sightsOf(map: GameMap, view: PlayerView | null, phase: Phase, plan: PlannedOrders | null = null): Sights {
  if (!view) return { ...groundSights(map, null), work: [] };
  const work = familyOf(map, view, phase, plan)
    .filter((p) => isWork(p.doing) && p.move !== 'stand' && personShown(map, view, p))
    .map((p) => ({ x: p.x, z: p.y, kind: p.doing as WorkKind }));
  return { ...groundSights(map, view), work };
}

/**
 * The game in real time (step 29b): the things of a ground view that the report looks for, with the
 * family's work as the map draws the eight (`work`: where each figure stands, scene x and z, and the
 * work its doing shows at a place). Only work that is drawn where the land is shown counts.
 */
export function rtSightsOf(map: GameMap, ground: GroundView, work: readonly { readonly x: number; readonly z: number; readonly show: string }[]): Sights {
  const shown = shownAtFor(map, ground);
  return { ...groundSights(map, ground), work: work.filter((w) => isWork(w.show) && shown(w.x, w.z)).map((w) => ({ x: w.x, z: w.z, kind: w.show as WorkKind })) };
}

/** What a view shows of the ground's things: the trees that stand, the smith at work, the herds and the stalls (none without a view). */
function groundSights(map: GameMap, view: GroundView | null): Omit<Sights, 'work'> {
  const standing = new Map<number, number>();
  const timber = new Map((view?.timber ?? []).map((t) => [t.hex, t.logs]));
  for (const h of map.hexes) {
    if (h.terrain !== 'forest') continue;
    // The trees drawn on the hex, as objects.ts draws them: the level of the timber that is left.
    standing.set(h.index, timberLevel((timber.get(h.index) ?? h.fullTimber) / (h.fullTimber || 1)) / (TIMBER_LEVELS - 1));
  }
  if (!view) return { smiths: [], herd: [], stalls: [], standing };
  // The smith works at his smithy: both must be drawn.
  const smiths = villagersOf(map)
    .filter((p) => p.move === 'smith' && personShown(map, view, p))
    .filter((p) => {
      const s = settlementLayout(map, p.hex).smithy;
      return s !== null && shownAt(map, view, s.x, s.y);
    })
    .map((p) => ({ x: p.x, z: p.y }));
  const herd = shownHerds(map, view).map((a) => ({ x: (a.spots[0] ?? { x: 0 }).x, z: (a.spots[0] ?? { y: 0 }).y }));
  const stalls = map.settlements.flatMap((s) => settlementLayout(map, s).stalls.filter((t) => shownAt(map, view, t.x, t.y)).map((t) => ({ x: t.x, z: t.y })));
  return { smiths, herd, stalls, standing };
}

/** The grid of rays cast at the ground: columns and rows across the view. */
const GRID_X = 12;
const GRID_Y = 8;
/** How much less a ray at the view's corner weighs than one at its middle (the land: never nothing). */
const LAND_EDGE = 0.6;
/** Within this share of the half view from the middle (the larger of across and up) a thing counts whole; at the edge, nothing. */
const MIDDLE = 0.3;
/** Working figures of one kind that make a share of 1 when they stand in the middle. */
const WORK_FULL = 2;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** The zoom (0 closest, 1 farthest) at which the planning view is complete (camera.ts planningOf). */
export const PLANNING_ZOOM = ZOOM_CLOSE + (1 - ZOOM_CLOSE) * PLAN_FULL;

/** How near the view is: 1 at the closest zoom, 0 from where the planning view is complete. */
export function nearnessOf(zoom: number): number {
  return clamp01(1 - zoom / PLANNING_ZOOM);
}

export interface ReportInput {
  readonly map: GameMap;
  readonly view: GroundView | null;
  /** The camera rig, sized to the view; its camera is placed at `cam` here (as `screenOf` does). */
  readonly rig: CameraRig;
  readonly cam: CameraState;
  /** The land's height at a ground point (scene x, z). */
  readonly heightAt: (x: number, z: number) => number;
  readonly sights: Sights;
  readonly drawn: Drawn;
}

const origin = new Vector3();
const dir = new Vector3();
const point = new Vector3();

/** What the camera sees now. */
export function sceneReport(input: ReportInput): SceneReport {
  const { map, view, rig, cam, heightAt, sights, drawn } = input;
  rig.place(cam);
  const camera = rig.camera;
  const { width, height } = rig.size;
  const plan = rig.planningOf(cam.dist);
  // In the planning view the land lies flat; on the way there it sinks with the camera's target (camera.ts place).
  const ground = (x: number, z: number): number => heightAt(x, z) * (1 - plan);
  origin.setFromMatrixPosition(camera.matrixWorld);

  // ----- The land: rays through a grid over the view, each to the ground it meets -----
  let total = 0;
  let forest = 0;
  let water = 0;
  let open = 0;
  let tarpit = 0;
  const level = rig.target(cam).y;
  for (let j = 0; j < GRID_Y; j++) {
    const ny = 1 - (2 * (j + 0.5)) / GRID_Y;
    for (let i = 0; i < GRID_X; i++) {
      const nx = (2 * (i + 0.5)) / GRID_X - 1;
      const r2 = (nx * nx + ny * ny) / 2;
      const w = 1 - LAND_EDGE * r2;
      total += w;
      dir.set(nx, ny, 0.5).unproject(camera).sub(origin);
      if (dir.y >= -1e-6) continue;
      // To the level of the view's middle, then once more to the ground's height there.
      let t = (level - origin.y) / dir.y;
      const gx = origin.x + dir.x * t;
      const gz = origin.z + dir.z * t;
      t = (ground(gx, gz) - origin.y) / dir.y;
      if (!(t > 0)) continue;
      const x = origin.x + dir.x * t;
      const z = origin.z + dir.z * t;
      const hex = hexAtPoint(map, x, z);
      if (hex < 0 || !shownAt(map, view, x, z)) continue;
      const terrain = map.hexes[hex]?.terrain;
      if (terrain === 'water' || terrain === 'ford') water += w;
      else if (terrain === 'tarpit') tarpit += w;
      else if (terrain === 'forest') {
        const s = sights.standing.get(hex) ?? 1;
        forest += w * s;
        open += w * (1 - s);
      } else open += w;
    }
  }
  const land = total > 0 ? { forest: forest / total, water: water / total, open: open / total, tarpit: tarpit / total } : { forest: 0, water: 0, open: 0, tarpit: 0 };

  // ----- The things on the ground: how near the middle of the view each one stands -----
  // Not drawn in the planning view; fading with it on the way there.
  const things = 1 - plan;
  const middleness = (s: Spot): number => {
    if (things <= 0) return 0;
    point.set(s.x, ground(s.x, s.z), s.z);
    const p = rig.project(point);
    if (!p.inFront || p.x < 0 || p.y < 0 || p.x > width || p.y > height) return 0;
    const off = Math.max(Math.abs((2 * p.x) / width - 1), Math.abs((2 * p.y) / height - 1));
    return things * (1 - smoothstep(MIDDLE, 1, off));
  };
  const most = (spots: readonly Spot[], shown: boolean): number => (shown ? spots.reduce((m, s) => Math.max(m, middleness(s)), 0) : 0);

  const sums = Object.fromEntries(WORK_KINDS.map((k) => [k, 0])) as Record<WorkKind, number>;
  if (drawn.figures) for (const f of sights.work) sums[f.kind] += middleness(f);
  const work = Object.fromEntries(WORK_KINDS.map((k) => [k, clamp01(sums[k] / WORK_FULL)])) as Record<WorkKind, number>;

  return {
    land,
    nearness: nearnessOf(rig.zoomOf(cam.dist)),
    work,
    smith: most(sights.smiths, drawn.figures && drawn.smithy),
    herd: most(sights.herd, drawn.herds),
    market: most(sights.stalls, drawn.stalls),
  };
}
