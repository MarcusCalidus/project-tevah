/**
 * The ark on the building ground, put together from the view: which piece of the ark kit stands
 * where, how far each build stage has come, where the work goes on, and the gear and the people at
 * that work. Pure functions of the map and the player's view; nothing is drawn here.
 *
 * The kit (tools/blender/ark_build.py, whose docstring is the contract) cuts the hull into bays of
 * 25 cubits, each with every build step as its own node. A design of N bays stands on the ark's row
 * with its east end at the building ground's `arkEast`, running west. The design's width, height,
 * light gap and deck count are scales and positions of the nodes; nothing else of a design changes a
 * node's shape. Positions are world units (a hex is 20 m; x east, y south, as hex.ts), heights and
 * node positions metres above the ark's base.
 *
 * What the view does not set does not exist here: no hull size, no ark (the pegged outline only);
 * a stage whose design section is not set (its amount is null) shows nothing; a wall height that
 * depends on the light gap uses no gap until the gap is set, so nothing of a commanded value shows
 * before the player has chosen it.
 */

import type { GroundView } from './ground-view.ts';
import type { GameMap, PlayerView, StageId, StageInfo } from '../sim/index.ts';
import { buildingGround, groundModel, MAT, newSample, onBuildingGround, sampleGround } from './ground.ts';
import type { BuildingGround, GroundModel, Sample } from './ground.ts';
import { coverKey, hiddenByTrees } from './sight.ts';
import { pieceVersion, pieceWeight } from './plots.ts';
import { worldCentre } from './hex.ts';
import { hashInts } from './hash.ts';

// ----- The kit's numbers (ark_build.py), metres -----

/** A cubit, metres. */
const C = 0.445;
/** One bay: 25 cubits of the length. */
export const BAY_CUBITS = 25;
export const BAY_M = BAY_CUBITS * C;
/** Top of the walls as built, the top of the lowest deck, and one storey of the commanded design. */
const HW = 12.905;
const Z1 = 0.88;
const STOREY = 4.0083;
/** Where the far file's floor lies above its node's origin, metres: its origin is its own top. */
export const FAR_FLOOR_AT = 0;
/** The width the kit's files are built for (the commanded 50 cubits). */
const FILE_W = 50 * C;
/** The far stand-ins are the whole commanded ark: 12 bays. */
const FAR_BAYS = 12;
/** Metres to world units. */
const M = 1 / 20;

/** Plank courses of a wall (models_ark.py): frame_2 lays 0–8, frame_3 8–19, frame_4 19–30; tar outside by thirds, inside by halves. */
const COURSES = 30;
const FRAME_TOPS = [0, 8, 19, 30];
/** One level of the staging, metres (models_ark_gear.py), and how far a pole's top lies below its platform. */
const LEVEL = 2.8;
const POLE_BELOW = 0.24;
/** Sections of the staging stand this far apart along the hull (each ramp starts at the platform before it). */
const SECTION_STEP = 10;

export type ArkFile = 'mid' | 'end' | 'far';

/**
 * The nodes that differ in the entrance's bay (models_ark.py, WALL_DOOR_NODES and ROOF_DOOR_NODES):
 * their `_door` variant takes their place there. An entrance in the side or at the end has its opening
 * in the walls from the first course of planking; one on top leaves the walls whole and its opening
 * in the roof.
 */
const WALL_DOOR_NODES: ReadonlySet<string> = new Set(['frame_2', 'frame_3', 'frame_4', 'tar_out_1', 'tar_out_2', 'tar_out_3', 'tar_in_1', 'tar_in_2']);
const ROOF_DOOR_NODES: ReadonlySet<string> = new Set(['roof_2', 'roof_3', 'roof_tar']);
export const DOOR_VARIANT = '_door';
/**
 * The walls of the bay at the seam (the entrance's bay, whose east neighbour is mirrored; see
 * `mirrored`) when the entrance is not in the side: their `_seam` variant has the plank joints set for
 * that border (models_ark.py, SEAM_NODES).
 */
const SEAM_NODES: ReadonlySet<string> = new Set(['frame_2', 'frame_3', 'frame_4', 'tar_out_1', 'tar_out_2', 'tar_out_3']);
export const SEAM_VARIANT = '_seam';

/**
 * A deck's second step (`deck<k>_2`) laid in two halves (step 26d). The kit lays a floor in two parts
 * (models_ark.py, REGION_1): the first from beam U[0] to beam U[3], with those four beams, and the
 * second from U[3] on to the next bay's U[0], with U[4] and U[5]. So the second part's node holds two
 * pieces of floor: a strip 0.93 m wide at the bay's own west end (x < 0 in the node's frame, planks
 * that run on from the bay before and rest on this bay's U[0]) and the rest of the bay east of U[3]
 * (x > 0). No triangle of it crosses x = 0. `HALF_LO` is the piece at negative x of the node's own
 * frame, `HALF_HI` the piece at positive x (a mirrored bay turns them round on the ground). The
 * renderer cuts the node in two by the middle of each triangle (`halfAt`).
 */
export const HALF_LO = '_lo';
export const HALF_HI = '_hi';
const HALVED = /^deck[1-4]_2$/;

/** Whether the kit's node is laid in two halves (a deck's second step). */
export function halved(node: string): boolean {
  return HALVED.test(node);
}

/** The half of a halved node a triangle belongs to, by the x of its middle in the node's own frame. */
export function halfAt(x: number): typeof HALF_LO | typeof HALF_HI {
  return x < 0 ? HALF_LO : HALF_HI;
}

/** A node as placed: the kit's node and the half of it shown, or null when it is shown whole. */
export function nodeHalf(node: string): { node: string; half: typeof HALF_LO | typeof HALF_HI | null } {
  for (const h of [HALF_LO, HALF_HI] as const) if (node.endsWith(h) && halved(node.slice(0, -h.length))) return { node: node.slice(0, -h.length), half: h };
  return { node, half: null };
}

/** The build step a node stands for (its `_door` or `_seam` variant stands for the same step). */
export function stepNode(node: string): string {
  for (const v of [DOOR_VARIANT, SEAM_VARIANT]) if (node.endsWith(v)) return node.slice(0, -v.length);
  return node;
}

/** One node of the kit, placed. */
export interface ArkPiece {
  readonly file: ArkFile;
  readonly node: string;
  /** The bay (0 = west), or -1 for a far stand-in of the whole ark. */
  readonly bay: number;
  /** Mirrored along the length (scale x = −1): every bay east of the entrance's bay, the east end bay among them. */
  readonly mirror: boolean;
  /** World x of the bay's middle (or of the ark's, for a far stand-in). */
  readonly x: number;
  /** The node's position above the ark's base, metres. */
  readonly y: number;
  /** Scales of the node: along the length, up, across. */
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly stage: StageId;
}

/** The ark's size and place. */
export interface ArkShape {
  readonly bays: number;
  /** World x of the west and east ends and of the middle; world y of the middle of the row. */
  readonly west: number;
  readonly east: number;
  readonly centreX: number;
  readonly rowY: number;
  /** Half the width, world units. */
  readonly halfWidth: number;
  /** Height of the walls and of the whole hull, metres; the light gap, metres (0 while not set). */
  readonly wallTop: number;
  readonly height: number;
  readonly gap: number;
  /** Deck count, or null while the decks are not set. */
  readonly decks: number | null;
  /** The middle bay with the side entrance or the hatch on top. */
  readonly doorBay: number;
  /** World x of each bay's middle. */
  readonly bayX: readonly number[];
}

/** Where the work goes on: the stage being built, its step and its bay. */
export interface ArkWork {
  readonly stage: StageId;
  /** Step within the stage (0-based) and bay being worked on. */
  readonly step: number;
  readonly bay: number;
  /** World x of that bay's middle. */
  readonly x: number;
  /** Levels of staging needed along the south wall (0: none). */
  readonly level: number;
  /** What kind of work it is. */
  readonly kind: 'carpentry' | 'coat_out' | 'coat_in';
  /** Planks are laid in this work (stacks of planks beside it). */
  readonly planks: boolean;
}

export type GearKind = 'scaffold' | 'beamStack' | 'plankStack' | 'tarPot' | 'chips' | 'hewing' | 'climbPole';

/** A piece of gear of the building ground. `rotation` as placement.ts (0 = the model's own front to the south). */
export interface GearPlace {
  readonly kind: GearKind;
  /** For the staging: its level, 1–4. */
  readonly level: number;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  /** Half its size along x and y (world units), to keep people and other gear clear of it. */
  readonly halfX: number;
  readonly halfY: number;
  /** Drawn larger than the model (a stack of beams holding what a second stack would, where no room for one is in sight); 1 when absent. */
  readonly scale?: number;
}

/** Where a member at a kind of work stands, facing `rotation` (family.ts: facing (sin r, cos r)). */
export interface WorkSpot {
  readonly doing: 'hew' | 'join' | 'coat' | 'boil_tar';
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  /**
   * Whose place it is, 0 to 7: the member at that index of the view's members (family.ts). Each kind of
   * work has a place for each of the eight, so that nobody's place depends on who else works.
   */
  readonly slot: number;
  /** One of the places the layout had before plans reached the map (used without a plan, as then). */
  readonly legacy: boolean;
}

/** Work stations of the building ground: four hewing trestles and four tar pots, two places at each. */
export const STATIONS = 4;

/** Which stations someone works at this season (index 0 to 3): a station's gear stands while it is used. */
export interface SiteBusy {
  readonly hew: readonly boolean[];
  readonly boil: readonly boolean[];
}
export const NOT_BUSY: SiteBusy = { hew: [], boil: [] };

/** A station's room on the ground, whether or not its gear stands (nobody else stands there). */
export interface StationPlace {
  readonly kind: 'hewing' | 'tarPot';
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly halfX: number;
  readonly halfY: number;
}

export interface ArkPlan {
  readonly shape: ArkShape;
  /** Every node shown at full and middle detail, after the culling of what later steps hide. */
  readonly pieces: readonly ArkPiece[];
  /** The same state for the far zooms: far stand-ins for whole finished parts, bay nodes for the rest. */
  readonly far: readonly ArkPiece[];
  readonly work: ArkWork | null;
  /** How much of the design is built, 0–1 (for the planning view). */
  readonly built: number;
  /** While the outer coat is being laid: where its front stands (see `CoatFront`). */
  readonly coat: CoatFront | null;
}

/**
 * The front of the outer coat while it is being laid. The coat goes on a third of the wall's courses
 * at a time, from the west end eastwards; where it has got to, each course of planking stops its coat
 * at one of its own plank joints, a little ahead of or behind its neighbours, so the edge between tar
 * and bare timber is a staircase that follows the planks (`coatEnds`), never one straight line down
 * the wall or a band across it. The renderer trims the step's node in the bays the front can reach.
 */
export interface CoatFront {
  /** The step being laid (`tar_out_1` .. `tar_out_3`, without the entrance's variant suffix). */
  readonly node: string;
  /** Its first course and how many courses it has. */
  readonly first: number;
  readonly count: number;
  /** Where the front stands on average: metres from the ark's west end, matching the coated share. */
  readonly at: number;
  /** The bays the front can reach (the stepped edge lies in them, nowhere else). */
  readonly reach: readonly number[];
  /** The step's pieces in reached bays that are not yet among the plan's pieces (they show only up to the front). */
  readonly pieces: readonly ArkPiece[];
}

/**
 * What of a view the ark is drawn from: the design and how far each stage has come. The season
 * engine's view and the engine in ticks' view (`RtView`) both have it.
 */
export type ArkView = Pick<PlayerView, 'design' | 'stages' | 'currentStage'>;

/** The design's numbers, or null while the hull's size is not set. */
function sizeOf(view: ArkView): { length: number; width: number; height: number; gap: number; decks: number | null } | null {
  const d = view.design;
  const length = typeof d.hull_length === 'number' ? d.hull_length : null;
  const width = typeof d.hull_width === 'number' ? d.hull_width : null;
  const height = typeof d.hull_height === 'number' ? d.hull_height : null;
  if (!length || !width || !height) return null;
  return { length, width, height, gap: typeof d.window_gap === 'number' ? d.window_gap : 0, decks: typeof d.deck_count === 'number' ? d.deck_count : null };
}

/** The ark's size and place for a view, or null while the hull's size is not set. */
export function arkShape(map: GameMap, view: ArkView): ArkShape | null {
  const size = sizeOf(view);
  const g = buildingGround(map);
  if (!size || !g) return null;
  const bays = Math.max(2, Math.round(size.length / BAY_CUBITS));
  const length = bays * BAY_M * M;
  const east = g.arkEast;
  const west = east - length;
  const centreX = (east + west) / 2;
  const bayX = Array.from({ length: bays }, (_, b) => centreX + (b - (bays - 1) / 2) * BAY_M * M);
  const height = size.height * C;
  const gap = size.gap * C;
  return { bays, west, east, centreX, rowY: g.rowY, halfWidth: (size.width * C * M) / 2, wallTop: height - gap, height, gap, decks: size.decks, doorBay: Math.floor(bays / 2), bayX };
}

/** The nodes a stage shows, step by step, and in which bays each step stands. */
interface StageSteps {
  /** Nodes of each step (a step may place several nodes; `deck` repeats a node on every storey). */
  readonly steps: readonly (readonly string[])[];
  /** The bays a step stands in (all, or the one with the entrance). */
  readonly bays: readonly number[];
  /**
   * Order of the units: step by step over all bays; (the roof) first step everywhere and then bay by
   * bay; or (the decks) bay by bay from the west, every step of a bay before the next bay.
   */
  readonly order: 'steps' | 'roof' | 'bays';
}

function stepsOf(stage: StageId, view: ArkView, shape: ArkShape): StageSteps | null {
  const all = shape.bayX.map((_, b) => b);
  const d = view.design;
  switch (stage) {
    case 'frame':
      return { steps: [['frame_1'], ['frame_2'], ['frame_3'], ['frame_4']], bays: all, order: 'steps' };
    case 'deck_1':
    case 'deck_2':
    case 'deck_3':
    case 'deck_4': {
      const k = Number(stage.slice(5));
      if (shape.decks === null || k > shape.decks) return null;
      // Bay by bay from the west (decks are laid as the frame, the roof and the coat go): behind the
      // front every bay is whole, ahead of it every bay is bare, and the one edge is at the front
      // (`shownNodes`). Step by step over all bays drew an edge in every bay, a ladder (step 26d).
      return { steps: [[`deck${k}_1`], [`deck${k}_2`]], bays: all, order: 'bays' };
    }
    case 'compartments':
      if (shape.decks === null) return null;
      if (d.compartments_layout === 'open_holds') return { steps: [['rooms_b_1']], bays: all, order: 'steps' };
      if (d.compartments_layout === 'compartments') return { steps: [['rooms_a_1'], ['rooms_a_2'], ['rooms_a_3']], bays: all, order: 'steps' };
      return null;
    case 'coating': {
      const out = d.coating_sides === 'outside' || d.coating_sides === 'both';
      const inside = d.coating_sides === 'inside' || d.coating_sides === 'both';
      const steps = [...(out ? [['tar_out_1'], ['tar_out_2'], ['tar_out_3']] : []), ...(inside ? [['tar_in_1'], ['tar_in_2']] : [])];
      return steps.length > 0 ? { steps, bays: all, order: 'steps' } : null;
    }
    case 'window': {
      if (typeof d.window_gap !== 'number') return null;
      const tarred = d.coating_sides === 'outside' || d.coating_sides === 'both';
      return { steps: [['roof_1'], ['roof_2'], tarred ? ['roof_3', 'roof_tar'] : ['roof_3']], bays: all, order: 'roof' };
    }
    case 'door':
      if (d.door_position === 'side') return { steps: [['door_side']], bays: [shape.doorBay], order: 'steps' };
      if (d.door_position === 'end') return { steps: [['door_end']], bays: [0], order: 'steps' };
      if (d.door_position === 'top') return { steps: [['door_top']], bays: [shape.doorBay], order: 'steps' };
      return null;
    default:
      return null;
  }
}

/** Units done of a stage of `units` in all: everything once it is finished, else its share of the amount, rounded down. */
function unitsDone(info: StageInfo, units: number): number {
  if (info.finished) return units;
  if (!info.amount || info.amount <= 0) return 0;
  return Math.max(0, Math.min(units, Math.floor((info.built / info.amount) * units + 1e-9)));
}

/** The unit (0-based) of step `step` in the `i`-th of the stage's bays. */
function unitOf(s: StageSteps, step: number, i: number): number {
  const n = s.bays.length;
  if (s.order === 'roof') return step === 0 ? i : n + i * (s.steps.length - 1) + (step - 1);
  if (s.order === 'bays') return i * s.steps.length + step;
  return step * n + i;
}

/** The step and bay index of unit `u`. */
function atUnit(s: StageSteps, u: number): { step: number; i: number } {
  const n = s.bays.length;
  if (s.order === 'roof') {
    if (u < n) return { step: 0, i: u };
    const k = u - n;
    const per = s.steps.length - 1;
    return { step: 1 + (k % per), i: Math.floor(k / per) };
  }
  if (s.order === 'bays') return { step: u % s.steps.length, i: Math.floor(u / s.steps.length) };
  return { step: Math.floor(u / n), i: u % n };
}

/**
 * The bays whose file is mirrored: every bay east of the entrance's bay, the east end bay with them.
 * So two bays of a kind always meet the same way round, and the walls' plank joints (set in the kit
 * for that) stay staggered across every border; the one border where a bay as it is meets a mirrored
 * one, east of the entrance's bay, is the seam, planned for in that bay's own walls.
 */
function mirrored(shape: ArkShape, b: number): boolean {
  return b > shape.doorBay;
}

/** Position and scales of a bay node (the contract's table); a `_door` variant as its step's node. */
function nodeFrame(fileNode: string, shape: ArkShape, storey: number): { y: number; sy: number } {
  const node = stepNode(fileNode);
  const s = shape.wallTop / HW;
  const n = shape.decks ?? 3;
  const r = (s * (HW - Z1)) / (n * STOREY);
  const storeyAt = (j: number): number => s * Z1 + (j - 1) * ((s * (HW - Z1)) / n);
  const deck = /^deck([1-4])_/.exec(node);
  if (deck) {
    const k = Number(deck[1]);
    return k === 1 ? { y: 0, sy: s } : { y: storeyAt(k), sy: r };
  }
  if (node.startsWith('rooms_')) return { y: storeyAt(storey), sy: r };
  if (node === 'roof_1') return { y: shape.wallTop, sy: Math.max(0.05, shape.gap / C) };
  if (node === 'roof_2' || node === 'roof_3' || node === 'roof_tar' || node === 'door_top') return { y: shape.height, sy: 1 };
  return { y: 0, sy: s };
}

/** The node of the kit's file that stands for `node` in `bay`: in the entrance's bay, its `_door` variant where there is one, else at the seam its `_seam` variant. */
function fileNodeOf(node: string, bay: number, shape: ArkShape, view: ArkView): string {
  const at = view.design.door_position;
  if ((at === 'side' && bay === shape.doorBay) || (at === 'end' && bay === 0)) return WALL_DOOR_NODES.has(node) ? node + DOOR_VARIANT : node;
  if (at === 'top' && bay === shape.doorBay) return ROOF_DOOR_NODES.has(node) ? node + DOOR_VARIANT : SEAM_NODES.has(node) ? node + SEAM_VARIANT : node;
  if (bay === shape.doorBay && bay > 0 && bay < shape.bays - 1) return SEAM_NODES.has(node) ? node + SEAM_VARIANT : node;
  return node;
}

/**
 * Which bay nodes stand, as the view's stages have come, in the stages' own order (the simulation's).
 * The walls are built with the entrance's opening, so nothing stands on the bottom while the entrance
 * is not set: no place for it is guessed. An entrance on top is framed into the roof, so its node
 * stands once the roof over it is on.
 */
function shownNodes(view: ArkView, shape: ArkShape): { stage: StageId; node: string; bay: number }[] {
  const out: { stage: StageId; node: string; bay: number }[] = [];
  const at = view.design.door_position;
  const entrance = at === 'side' || at === 'end' || at === 'top';
  for (const info of view.stages) {
    if (info.amount === null) continue;
    const s = stepsOf(info.stage, view, shape);
    if (!s) continue;
    const units = s.steps.length * s.bays.length;
    const done = unitsDone(info, units);
    s.steps.forEach((nodes, step) => {
      s.bays.forEach((bay, i) => {
        // A deck's bay at the front (its first unit done, its second not) shows the floor from the
        // laid bays (west) on, so that it runs on unbroken and the one edge is at the front, and so
        // that it shows about half the bay, as half its units are done. In a bay as it is: the first
        // step (5.56 m, ending on a beam with its end face) and the half of the second toward the laid
        // bays (`HALF_LO`, 0.93 m): 6.49 m, 0.08 bay ahead of the number. In a mirrored bay the first
        // step lies east of the bay's middle, so the bay shows only the half of the second toward the
        // laid bays (`HALF_HI`, 4.63 m, on its two beams): 0.08 bay behind. Its edge is the second
        // step's open edge, as at every bay border while a deck is laid (round 2 of step 26d).
        let half = '';
        const front = s.order === 'bays' && unitOf(s, 0, i) < done && unitOf(s, s.steps.length - 1, i) >= done;
        if (front && mirrored(shape, bay)) {
          if (step !== s.steps.length - 1) return;
          half = HALF_HI;
        } else if (unitOf(s, step, i) >= done) {
          if (!front) return;
          half = HALF_LO;
        }
        for (const node of nodes) {
          if (!entrance && node !== 'frame_1') continue;
          if (half && !halved(node)) continue;
          out.push({ stage: info.stage, node: fileNodeOf(node, bay, shape, view) + half, bay });
        }
      });
    });
  }
  return out.filter((n) => n.node !== 'door_top' || out.some((m) => m.bay === n.bay && m.node === 'roof_2' + DOOR_VARIANT));
}

/** Whether a bay is closed over: its roof (both halves) is on. */
function roofed(nodes: readonly { node: string; bay: number }[], bay: number): boolean {
  return nodes.some((n) => n.bay === bay && stepNode(n.node) === 'roof_2') && nodes.some((n) => n.bay === bay && stepNode(n.node) === 'roof_3');
}

/** Whether deck k of a bay is laid whole. */
function decked(nodes: readonly { node: string; bay: number }[], bay: number, k: number): boolean {
  return nodes.some((n) => n.bay === bay && n.node === `deck${k}_1`) && nodes.some((n) => n.bay === bay && n.node === `deck${k}_2`);
}

/**
 * The pieces of the nodes shown, without those that later steps hide from every view the camera can
 * reach: inside a roofed bay nothing of the decks, the rooms or the inside coat; under a whole deck
 * the deck below it and the rooms below it. The walls are whole before any deck is laid (the frame
 * comes first), so what is inside is seen from above only, or through the entrance in its own bay.
 */
function piecesOf(shape: ArkShape, nodes: readonly { stage: StageId; node: string; bay: number }[]): ArkPiece[] {
  const n = shape.decks ?? 3;
  const w = (shape.halfWidth * 2) / M / FILE_W;
  const out: ArkPiece[] = [];
  const doors = new Set(nodes.filter((d) => d.node.startsWith('door')).map((d) => d.bay));
  for (const { stage, node, bay } of nodes) {
    const open = doors.has(bay);
    const inside = /^(deck|rooms_|tar_in)/.test(node);
    if (inside && !open && roofed(nodes, bay)) continue;
    const storeys = node.startsWith('rooms_') ? Array.from({ length: n }, (_, j) => j + 1) : [0];
    for (const storey of storeys) {
      if (!open) {
        const deck = /^deck([1-4])_/.exec(node);
        if (deck && Number(deck[1]) < n && decked(nodes, bay, Number(deck[1]) + 1)) continue;
        if (storey > 0 && storey < n && decked(nodes, bay, storey + 1)) continue;
      }
      const f = nodeFrame(node, shape, storey);
      const file: ArkFile = node === 'door_end' || bay === 0 || bay === shape.bays - 1 ? 'end' : 'mid';
      out.push({ file, node, bay, mirror: mirrored(shape, bay), x: shape.bayX[bay] as number, y: f.y, sx: 1, sy: f.sy, sz: w, stage });
    }
  }
  return out;
}

/**
 * The far version: once the frame is whole, the far stand-ins take the place of the bay nodes they
 * show, each only once its node stands in every bay, and each where the design has it (ark_build.py):
 * the shell for the frame (walls scaled to the design's wall height), the top deck at the design's top
 * storey while the hull is open, the outer coat, the light gap at the walls' top scaled to the design's
 * gap, the roof and its coat at the roof's edge. While no gap is set there is no gap and no roof. What
 * has no stand-in (an entrance, a roof still being laid, the decks below the top, the rooms, the
 * inside coat) stays as bay nodes (the low-detail files).
 */
function farOf(view: ArkView, shape: ArkShape, pieces: readonly ArkPiece[]): ArkPiece[] {
  const finished = (id: StageId): boolean => view.stages.some((s) => s.stage === id && s.finished);
  if (!finished('frame')) return [...pieces];
  const s = shape.wallTop / HW;
  const n = shape.decks;
  const w = (shape.halfWidth * 2) / M / FILE_W;
  const sx = shape.bays / FAR_BAYS;
  const everyBay = (...names: string[]): boolean => names.every((name) => new Set(pieces.filter((p) => stepNode(p.node) === name).map((p) => p.bay)).size === shape.bays);
  const coat = view.design.coating_sides;
  const outside = coat === 'outside' || coat === 'both';
  const gap = shape.gap > 0 && everyBay('roof_1');
  const roof = gap && everyBay('roof_2', 'roof_3');
  const roofTar = roof && everyBay('roof_tar');
  const topDeck = n !== null && finished(`deck_${n}` as StageId) && !roof;
  const coated = outside && everyBay('tar_out_3');
  const far = (node: string, stage: StageId, y = 0, sy = s): ArkPiece => ({ file: 'far', node, bay: -1, mirror: false, x: shape.centreX, y, sx, sy, sz: w, stage });
  const out: ArkPiece[] = [far('far_shell', 'frame')];
  if (topDeck && n !== null) {
    // The floor's origin is its top: at the design's top deck.
    const top = nodeFrame(`deck${n}_1`, shape, 0);
    const at = n === 1 ? s * Z1 : top.y;
    out.push(far('far_floor', `deck_${n}` as StageId, at - FAR_FLOOR_AT, 1));
  }
  if (coated) out.push(far('far_coat', 'coating'));
  if (gap) {
    const f = nodeFrame('roof_1', shape, 0);
    out.push(far('far_gap', 'window', f.y, f.sy));
  }
  // The roof's coat is the roof a little larger every way (ark_build.py): it holds the roof whole, so
  // once it stands the roof under it is left out, which at the farthest zoom had shown through it in a
  // broken pale streak along the ridge (step 26n; the two lie 0.035 m apart).
  if (roof && !roofTar) out.push(far('far_roof', 'window', shape.height, 1));
  if (roofTar) out.push(far('far_roof_tar', 'window', shape.height, 1));
  const replaced = (p: ArkPiece): boolean =>
    p.node.startsWith('frame_') ||
    (topDeck && p.node.startsWith(`deck${n}_`)) ||
    (coated && p.node.startsWith('tar_out')) ||
    (gap && p.node === 'roof_1') ||
    (roof && (stepNode(p.node) === 'roof_2' || stepNode(p.node) === 'roof_3')) ||
    (roofTar && stepNode(p.node) === 'roof_tar');
  for (const p of pieces) if (!replaced(p)) out.push(p);
  return out;
}

/** The work going on: the first unit not yet built of the stage being built. */
function workOf(view: ArkView, shape: ArkShape): ArkWork | null {
  const info = view.stages.find((s) => s.current) ?? view.stages.find((s) => s.stage === view.currentStage);
  if (!info || info.amount === null || info.finished) return null;
  const s = stepsOf(info.stage, view, shape);
  if (!s) return null;
  const units = s.steps.length * s.bays.length;
  const done = unitsDone(info, units);
  if (done >= units) return null;
  const { step, i } = atUnit(s, done);
  const bay = s.bays[i] as number;
  const node = s.steps[step]?.[0] ?? '';
  const scale = shape.wallTop / HW;
  // How tall the wall beside the staging already is, and how high the work reaches (metres).
  let wall = shape.wallTop;
  let reach = 0;
  let kind: ArkWork['kind'] = 'carpentry';
  let planks = true;
  if (info.stage === 'frame') {
    wall = step === 0 ? 0 : (scale * HW * (FRAME_TOPS[step - 1] as number)) / COURSES;
    reach = step === 0 ? 0 : (scale * HW * (FRAME_TOPS[step] as number)) / COURSES;
    planks = step > 0;
  } else if (/^deck_/.test(info.stage)) {
    const f = nodeFrame(node, shape, 0);
    reach = Number(info.stage.slice(5)) > 1 ? f.y : 0;
  } else if (info.stage === 'compartments') {
    reach = 0;
  } else if (info.stage === 'coating') {
    planks = false;
    const outSteps = s.steps.filter((x) => x[0]?.startsWith('tar_out')).length;
    if (step < outSteps) {
      kind = 'coat_out';
      reach = (scale * HW * (step + 1)) / 3;
    } else kind = 'coat_in';
  } else if (info.stage === 'window') {
    reach = shape.wallTop;
  } else if (info.stage === 'door') {
    reach = 0;
  }
  const level = reach < LEVEL ? 0 : Math.max(0, Math.min(4, Math.floor(reach / LEVEL), Math.floor((wall + POLE_BELOW) / LEVEL)));
  return { stage: info.stage, step, bay, x: shape.bayX[bay] as number, level, kind, planks };
}

/** The ark for a view, or null while the hull's size is not set. */
export function arkPlan(map: GameMap, view: ArkView): ArkPlan | null {
  const shape = arkShape(map, view);
  if (!shape) return null;
  const nodes = shownNodes(view, shape);
  const pieces = piecesOf(shape, nodes);
  let amount = 0;
  let built = 0;
  for (const s of view.stages) {
    if (s.amount === null || !stepsOf(s.stage, view, shape)) continue;
    amount += s.amount;
    built += s.finished ? s.amount : Math.min(s.amount, s.built);
  }
  return { shape, pieces, far: farOf(view, shape, pieces), work: workOf(view, shape), built: amount > 0 ? built / amount : 0, coat: coatFrontOf(view, shape) };
}

// ----- The front of the outer coat -----

/** The plank courses in a bay node's own frame (metres; models_ark.py): the first course's foot and one course's height. */
export const COURSE_FOOT = 0.3;
export const COURSE_H = (HW - COURSE_FOOT) / COURSES;
/** How far a course's end may stray from the front's average place before it goes to the nearest joint, metres. */
const COAT_STRAY = 2.4;
/** The longest wall plank, so the longest piece of coat between two joints, metres (models_ark.py: one bay, 13 m at the seam). */
const LONGEST_PLANK = 13;
/** The farthest a course's end can lie from the front: the stray and half the longest piece of coat (the nearest joint is never farther). */
const COAT_REACH = COAT_STRAY + LONGEST_PLANK / 2 + 0.1;
/** The farthest a course's end lies beyond the end of the course below it, metres (where the joints allow). */
export const COAT_STEP = 6.5;
/** Seed of the strays (a fixed number: the same ark gives the same front). */
const COAT_SEED = 0x7a31;

/** The front of the outer coat for a view, or null while no outer coat is being laid. */
function coatFrontOf(view: ArkView, shape: ArkShape): CoatFront | null {
  const info = view.stages.find((s) => s.stage === 'coating');
  if (!info || info.finished || !info.amount || info.amount <= 0 || info.built <= 0) return null;
  const s = stepsOf('coating', view, shape);
  if (!s) return null;
  const units = s.steps.length * s.bays.length;
  const exact = Math.min(units, Math.max(0, (info.built / info.amount) * units));
  const done = unitsDone(info, units);
  if (done >= units) return null;
  const { step, i } = atUnit(s, done);
  const node = s.steps[step]?.[0] ?? '';
  if (!node.startsWith('tar_out')) return null;
  const k = Number(node.slice(-1)) - 1;
  const at = (i + Math.max(0, Math.min(1, exact - done))) * BAY_M;
  const reach = shape.bayX.map((_, b) => b).filter((b) => (b + 1) * BAY_M > at - COAT_REACH && b * BAY_M < at + COAT_REACH);
  // The step's node in the reached bays it does not stand in yet (from the front's own bay on).
  const pending = reach.filter((b) => b >= i).map((bay) => ({ stage: 'coating' as StageId, node: fileNodeOf(node, bay, shape, view), bay }));
  return { node, first: k * 10, count: 10, at, reach, pieces: piecesOf(shape, pending) };
}

/** The plank joints of one wall of a bay node, per course of a coat step: local x, metres, sorted. */
export type CourseJoints = readonly (readonly number[])[];

/**
 * Where each course of the coat's front ends, by reached bay and wall: the local x (metres, east
 * positive, in the bay's own frame) up to which the course is coated; −Infinity where the course has
 * none of this step's coat in that bay, +Infinity where it has all of it. Each course ends at one of
 * its own plank joints (from `joints(bay, wall)`, the joints of the bay's node as placed), or at the
 * ark's end, near the front's place moved by a stray of its own. A course never ends where one of the
 * two courses below it ended, so no end lines up with its neighbours', and lies no more than about
 * COAT_STEP from the course below, so the front steps rather than reaching out in long tongues.
 */
export function coatEnds(front: CoatFront, bays: number, joints: (bay: number, wall: 'south' | 'north') => CourseJoints | null): Map<number, { south: number[]; north: number[] }> {
  const total = bays * BAY_M;
  const out = new Map<number, { south: number[]; north: number[] }>();
  for (const b of front.reach) out.set(b, { south: [], north: [] });
  const atEnd = (c: number): boolean => c <= 1e-6 || c >= total - 1e-6;
  const same = (p: number, q: number): boolean => Math.abs(p - q) < 0.05 && !atEnd(p);
  for (const wall of ['south', 'north'] as const) {
    // Each course's places: its own joints in the reached bays, and the ark's ends where reached.
    const places: number[][] = [];
    const targets: number[] = [];
    for (let j = 0; j < front.count; j++) {
      const c: number[] = [];
      if (front.reach.includes(0)) c.push(0);
      if (front.reach.includes(bays - 1)) c.push(total);
      for (const b of front.reach) for (const x of joints(b, wall)?.[j] ?? []) c.push((b + 0.5) * BAY_M + x);
      places.push(c.length > 0 ? c : [front.at]);
      targets.push(front.at + ((hashInts(front.first + j, COAT_SEED) >>> 8) / 16777216 - 0.5) * 2 * COAT_STRAY);
    }
    // The whole wall's ends at once (by course, keeping the two below): each course as near its own
    // place as it can be (squared, so no one course strays far and the front keeps to the coated
    // share), never where one of the two courses below ended, and never more than COAT_STEP from the
    // course below (either only where nothing else can be had, at a high price).
    type State = { cost: number; path: number[] };
    let states = new Map<string, State>([['', { cost: 0, path: [] }]]);
    for (let j = 0; j < front.count; j++) {
      const next = new Map<string, State>();
      const here = places[j] as number[];
      const target = targets[j] as number;
      for (const st of states.values()) {
        const p1 = st.path.length > 0 ? (places[j - 1] as number[])[st.path.at(-1) as number] : undefined;
        const p2 = st.path.length > 1 ? (places[j - 2] as number[])[st.path.at(-2) as number] : undefined;
        here.forEach((x, i) => {
          let cost = st.cost + (x - target) ** 2;
          if ((p1 !== undefined && same(x, p1)) || (p2 !== undefined && same(x, p2))) cost += 1e6;
          if (p1 !== undefined) cost += 1e3 * Math.max(0, Math.abs(x - p1) - COAT_STEP);
          const key = `${st.path.at(-1) ?? ''},${i}`;
          const old = next.get(key);
          if (!old || cost < old.cost - 1e-9) next.set(key, { cost, path: [...st.path, i] });
        });
      }
      states = next;
    }
    let best: State | undefined;
    for (const st of states.values()) if (!best || st.cost < best.cost - 1e-9) best = st;
    (best?.path ?? []).forEach((i, j) => {
      const cut = (places[j] as number[])[i] as number;
      for (const b of front.reach) {
        const local = cut - (b + 0.5) * BAY_M;
        const ends = out.get(b);
        if (!ends) continue;
        ends[wall].push(cut <= 1e-6 || local <= -BAY_M / 2 + 1e-6 ? -Infinity : cut >= total - 1e-6 || local >= BAY_M / 2 - 1e-6 ? Infinity : local);
      }
    });
  }
  return out;
}

/**
 * The entrance's open leaf (models_ark.py, leaf_coat): every corner of its coat stands more than this
 * out of the bay's walls, metres (at least 0.46); the walls' coat, the corner timbers' with it, no more
 * than 0.34.
 */
const LEAF_OFF = 0.4;

/**
 * The plank joints of a coat step's node, read from its geometry (positions in the node's own frame:
 * x along the hull, y up, z across, south positive; triangles by `index`, or in order): for each wall
 * and each course from `first`, the x of the ends of its pieces of coat inside the bay (the bay's own
 * ends and corners left out). The kit splits the coat at the planks' joints, so these are the joints.
 * The coat of the entrance's open leaf, which stands out of the wall, has none of the wall's joints.
 */
export function courseJoints(pos: ArrayLike<number>, index: ArrayLike<number> | null, first: number, count: number): { south: number[][]; north: number[][] } {
  const out = { south: Array.from({ length: count }, () => new Set<number>()), north: Array.from({ length: count }, () => new Set<number>()) };
  const tris = (index ? index.length : pos.length / 3) / 3;
  const v = (t: number, k: number): number => (index ? (index[t * 3 + k] as number) : t * 3 + k);
  // Joints lie at least 0.93 m inside a bay's ends (models_ark.py, SIDE_SLOTS): what ends nearer is the
  // bay's own end or the coat round a corner timber.
  const inner = BAY_M / 2 - 0.5;
  // The walls' coat stands within a hair of the hull's side; the open leaf's from half a metre out.
  const wall = FILE_W / 2 + LEAF_OFF;
  for (let t = 0; t < tris; t++) {
    const a = v(t, 0);
    const b = v(t, 1);
    const c = v(t, 2);
    const ys = [pos[a * 3 + 1] as number, pos[b * 3 + 1] as number, pos[c * 3 + 1] as number];
    if (Math.max(...ys) - Math.min(...ys) < 1e-4) continue;
    const z = ((pos[a * 3 + 2] as number) + (pos[b * 3 + 2] as number) + (pos[c * 3 + 2] as number)) / 3;
    if (Math.abs(z) > wall) continue;
    const yc = ((ys[0] as number) + (ys[1] as number) + (ys[2] as number)) / 3;
    const j = Math.floor((yc - COURSE_FOOT) / COURSE_H) - first;
    if (j < 0 || j >= count) continue;
    const set = (z > 0 ? out.south : out.north)[j] as Set<number>;
    for (const i of [a, b, c]) {
      const x = pos[i * 3] as number;
      if (Math.abs(x) < inner) set.add(Math.round(x * 1000) / 1000);
    }
  }
  const sorted = (l: Set<number>[]): number[][] => l.map((s) => [...s].sort((p, q) => p - q));
  return { south: sorted(out.south), north: sorted(out.north) };
}

// ----- The gear and the people at the work -----

/** Sizes of the gear models (metres, from the files): half length along x and half depth across. */
const GEAR_SIZE: Readonly<Record<Exclude<GearKind, 'scaffold'>, { x: number; y: number }>> = {
  beamStack: { x: 4.75, y: 0.7 },
  plankStack: { x: 3.2, y: 0.5 },
  tarPot: { x: 1.2, y: 1.2 },
  chips: { x: 1.6, y: 1.2 },
  hewing: { x: 3.6, y: 1.1 },
  climbPole: { x: 0.7, y: 0.15 },
};
/** A pile of four or five logs (the map's log pile at its scale), half length and depth, metres. */
const LOGS_SIZE = { x: 2.4, y: 1.4 };
/** Where the staging stands off the wall (its middle, metres), and the row of the stacks and trestles. */
const STAGING_OFF = 1.0;
const GEAR_ROW = 3.7;
/** Without a hull, how far the row of gear stands in from the building ground's south edge, metres. */
const GEAR_EDGE = 3.5;
/** Room left between two pieces of gear in the row, metres. */
const GEAR_GAP = 2.2;
/** The heap of raw tar's room in the row (half length and depth, metres, at its largest step). */
const TAR_HEAP_SIZE = { x: 1.45, y: 1.2 };

/**
 * The stocks at the site as the map shows them, in a few clear steps (decision 129, phase 1). An
 * amount counts as there once the stock strip shows it (to a tenth: `shown`), so a pile is gone
 * exactly when the strip says 0.
 *
 * Logs: one small pile, one full pile, a second pile beside it in the row, a third north of the
 * hull. Beams: one stack, then a second beside it in the row. Raw tar: a heap in three sizes. Pitch has no pile of
 * its own (it would be jars, which the model set has not got): with raw tar or pitch at the site the
 * tar pot stands in the row, where the tar is boiled.
 */
export const LOG_STEPS = [10, 30, 60] as const;
export const BEAM_STEPS = [40] as const;
export const TAR_STEPS = [10, 20] as const;
const shown = (amount: number): boolean => Math.round(amount * 10) / 10 > 0;

/** How many logs each pile at the site shows (the map's pile model is drawn larger with more): none at nothing. */
export function logPiles(logs: number): number[] {
  if (!shown(logs)) return [];
  if (logs < LOG_STEPS[0]) return [3];
  if (logs < LOG_STEPS[1]) return [6];
  if (logs < LOG_STEPS[2]) return [6, 5];
  return [6, 5, 6];
}

/** How many stacks of hewn beams stand at the site. */
export function beamStacks(beams: number): number {
  if (!shown(beams)) return 0;
  return beams < BEAM_STEPS[0] ? 1 : 2;
}

/** The scale of the heap of raw tar at the site, 0 for none. */
export function tarHeapSize(rawTar: number): number {
  if (!shown(rawTar)) return 0;
  if (rawTar < TAR_STEPS[0]) return 0.55;
  if (rawTar < TAR_STEPS[1]) return 0.8;
  return 1.05;
}

/** The room of a pile of logs beside the row (half length and depth, metres). */
const EXTRA_LOGS_SIZE = { x: 1.6, y: 1.1 };
/** How far from the bay under work (in bays, either way) the joiners and coaters stand. */
export const NEAR_WORK = 1.5;
/** Room left between two rooms beside the row, metres (a station's room holds its workers already). */
const EXTRA_GAP = 0.45;
/** The room a worker takes off the end of a trestle's log (for the stations' rooms), and how far one stands off a wall, metres. */
const AT_END = 0.9;
const OFF_WALL = 0.8;
/**
 * Where a hewer stands at the end of a log (step 26f, rounds 2 and 3): HEW_STAND past its end along its
 * axis and HEW_SIDE off the axis, the axis on the right, looking along it, so that the hewing clip's adze
 * (0.62 m in front of the feet, 0.08 m right of the middle: tools/blender/figures_moves.py `hew`) comes
 * down on the log's hewn top, 0.12 m inside its end. The same place as the real-time one
 * (render/rt-spots.ts `HEW_END`, `HEW_ASIDE`; tests/unit/render/rt-hew-cross.test.ts holds them equal).
 * Until round 2 a hewer stood AT_END past the end on the axis, and the adze came down 0.28 m short of it.
 * In round 3 the log's west end, round, lay 0.20 m from a head on the screen from yaw 225: the log is
 * hewn along its whole length since (models_ark_gear.py `hewing`). Standing nearer (0.4 m past, 0.1 m
 * aside) would have cleared it too, but puts the hewer inside the round the walkers keep from the log's
 * end (render/rt-spots.ts TRESTLE_KEEP), and the routes cost more than their bound
 * (tests/unit/render/rt-work.test.ts).
 */
export const HEW_STAND = 0.5;
export const HEW_SIDE = 0.2;

/** A pile of logs from the forest, waiting to be hewn (drawn by the map's objects, as every log pile). */
export interface LogsPlace {
  readonly x: number;
  readonly y: number;
  readonly count: number;
  readonly rotation: number;
}

/** A tool laid by at the hewing trestle (none since step 26f: `layOutSite`). */
export interface ToolPlace {
  readonly kind: 'axe' | 'adze' | 'mallet';
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
}

/** The heap of raw tar brought to the site (drawn by the map's objects, as the tar pits' heaps): its size is a scale of the heap model. */
export interface TarHeapPlace {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly rotation: number;
}

export interface SiteWork {
  readonly gear: readonly GearPlace[];
  /** Every station's room (its gear stands only while it is used, or as the work's own gear). */
  readonly stations: readonly StationPlace[];
  readonly logs: readonly LogsPlace[];
  /** The raw tar at the site, or null when there is none. */
  readonly tar: TarHeapPlace | null;
  readonly tools: readonly ToolPlace[];
  readonly spots: readonly WorkSpot[];
  /** The hull's rectangle on the ground (world), where nobody stands; null without an ark. */
  readonly hull: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number } | null;
}

/**
 * The gear of the building ground and the places of the people at the work, following the work:
 * staging along the south wall at the bay where walls, upper decks, the roof or the outer coat are
 * worked on (a climbing way of sections, its top at that bay, gone when the work is done); stacks of
 * planks, a hewing trestle with its chips, a tar pot beside it. Without an ark, or with no work going
 * on, the hewing trestle waits at the east end. The logs, the hewn beams and the raw tar at the site
 * follow the view's stocks in a few steps (`logPiles`, `beamStacks`, `tarHeapSize`), and the tar
 * pot stands while there is tar at the site or the hull is coated.
 *
 * People: hewers and joiners at the ends of a hewing trestle, looking along its log (never in front
 * of or behind it), more joiners and the coaters at the foot of the wall just past the staging's
 * top, facing the wall (never in front of the staging's rails); the tar boilers on both sides of the
 * pot.
 */
export function siteWork(map: GameMap, view: GroundView, busy: SiteBusy = NOT_BUSY): SiteWork {
  // A pure function of the map, what `siteKey` reads of the view and the stations in use: worked out
  // once per key (a new view object each tick of the engine in ticks finds the layout it already has).
  let keys = siteKeys.get(map);
  if (!keys) siteKeys.set(map, (keys = new WeakMap()));
  let viewKey = keys.get(view);
  if (viewKey === undefined) keys.set(view, (viewKey = siteKey(map, view)));
  let byKey = siteCache.get(map);
  if (!byKey) siteCache.set(map, (byKey = new Map()));
  let byBusy = byKey.get(viewKey);
  if (byBusy) byKey.delete(viewKey);
  else byBusy = new Map();
  // The latest keys first out last: a few kept (a step back, a plan given and taken back).
  byKey.set(viewKey, byBusy);
  for (const old of byKey.keys()) {
    if (byKey.size <= SITE_KEYS_KEPT) break;
    byKey.delete(old);
  }
  const key = `${busy.hew.map(Number).join('')}:${busy.boil.map(Number).join('')}`;
  let hit = byBusy.get(key);
  if (!hit) {
    // The layout does not depend on who works where: the stations in use only add their gear.
    let bare = byBusy.get('');
    if (!bare) byBusy.set('', (bare = layOutSite(map, view)));
    hit = withBusy(bare, busy);
    byBusy.set(key, hit);
  }
  return hit;
}

/** The layout with the gear of the stations in use added. */
function withBusy(bare: SiteWork, busy: SiteBusy): SiteWork {
  const shownAlready = (q: StationPlace): boolean => bare.gear.some((g) => g.kind === q.kind && g.x === q.x && g.y === q.y);
  const used = bare.stations.filter((q) => (q.kind === 'hewing' ? busy.hew[q.index] : busy.boil[q.index]) === true && !shownAlready(q));
  return used.length === 0 ? bare : { ...bare, gear: [...bare.gear, ...used.map((q): GearPlace => ({ kind: q.kind, level: 0, x: q.x, y: q.y, rotation: 0, halfX: q.halfX, halfY: q.halfY }))] };
}

const siteCache = new WeakMap<GameMap, Map<string, Map<string, SiteWork>>>();
const siteKeys = new WeakMap<GameMap, WeakMap<GroundView, string>>();
/** How many layouts (by key) are kept. */
const SITE_KEYS_KEPT = 8;

/**
 * Everything the building ground's layout (`siteWork`, without the stations in use) reads of a view,
 * as a key: two views with the same key are laid out alike. The design (the hull's size and place,
 * the entrance); of the stages only what the plan makes of them that the layout uses (the work going
 * on: stage, step, bay, staging level, kind; whether the side entrance stands; whether every stage
 * is done); the stocks in the steps the layout shows them in, not as amounts (the piles of logs, the
 * stacks of beams, the size of the raw tar's heap, whether pitch is at the site to a tenth, as the
 * strip shows it); and which woods stand where they could hide a place from the camera. Nothing else
 * of the view is read: not the members, the season or the fields. In the engine in ticks the stocks
 * and the stages' progress change on every tick; the key changes only when one of them crosses a
 * step the layout shows.
 */
export function siteKey(map: GameMap, view: GroundView): string {
  const plan = arkPlan(map, view);
  const stock = view.stock;
  const door = plan?.pieces.some((p) => p.node === 'door_side') ?? false;
  return JSON.stringify([view.design, plan ? plan.work : null, door, view.currentStage, logPiles(stock.logs), beamStacks(stock.beams), tarHeapSize(stock.rawTar), shown(stock.pitch), coverKey(map, view)]);
}

/**
 * Whether a room beside the row lies on trodden earth all round (`layOutSite`'s 21 samples of the
 * ground), kept per room by its exact numbers: the rooms are tried at the same points from one key of
 * the layout to the next (the cursors move only with the design and the work), and the ground there
 * changes only with the map and the plots shown near it (art/plots.ts: a field's piece may reach the
 * ground). This was most of the layout's cost (step 25b: 100 to 370 ms each time the key changed).
 */
const siteGrounds = new WeakMap<GameMap, { stamp: string; memo: Map<string, boolean> }>();
let siteGroundOn = true;

/** For the unit test that holds the kept answers to the fresh ones: off, every room is sampled afresh. */
export function keepSiteGround(on: boolean): void {
  siteGroundOn = on;
}

/** The hexes whose field's piece could reach the building ground (within a hex and a half of it), per map. */
const nearGround = new WeakMap<GameMap, readonly number[]>();

function siteGround(map: GameMap): Map<string, boolean> | null {
  if (!siteGroundOn) return null;
  let near = nearGround.get(map);
  if (!near) {
    const g = buildingGround(map);
    const r = 1.5;
    const inBox = (x: number, y: number): boolean => !!g && x > Math.min(g.x0, g.strip.x0) - r && x < Math.max(g.x1, g.strip.x1) + r && y > Math.min(g.y0, g.strip.y0) - r && y < Math.max(g.y1, g.strip.y1) + r;
    near = map.hexes.filter((h) => inBox(worldCentre(h.col, h.row).x, worldCentre(h.col, h.row).y)).map((h) => h.index);
    nearGround.set(map, near);
  }
  // Keyed on what `plotAt` reads near the ground: each piece's version (its kind round it) and its
  // weight exactly (a weight may move by less than the version tells: art/plots.ts `pieceWeight`).
  let stamp = '';
  for (const i of near) stamp += `${pieceVersion(map, i)}:${pieceWeight(map, i)},`;
  let e = siteGrounds.get(map);
  if (!e || e.stamp !== stamp || e.memo.size > 200_000) siteGrounds.set(map, (e = { stamp, memo: new Map() }));
  return e.memo;
}

/** How often the layout was worked out, and how many rooms' ground was sampled afresh (for the test that counts the work of step 25b). */
export const siteCounts = { layouts: 0, rooms: 0 };

/** Trodden earth all round a room (21 samples of the ground), kept in `memo` when given. */
function troddenKept(memo: Map<string, boolean> | null, g: BuildingGround, model: GroundModel, sample: Sample, cx: number, cy: number, hx: number, hy: number): boolean {
  const key = memo ? `${cx},${cy},${hx},${hy}` : '';
  const known = memo?.get(key);
  if (known !== undefined) return known;
  siteCounts.rooms++;
  let ok = true;
  for (let i = 0; i <= 6 && ok; i++) {
    for (let j = 0; j <= 2 && ok; j++) {
      const px = cx + (i / 3 - 1) * (hx + 0.015);
      const py = cy + (j - 1) * (hy + 0.015);
      if (!onBuildingGround(g, px, py)) ok = false;
      else {
        sampleGround(model, px, py, 64, sample);
        if (sample.mat !== MAT.site) ok = false;
      }
    }
  }
  memo?.set(key, ok);
  return ok;
}

/**
 * Where the last layout of a map looked for rooms beside the row (its lines, where on each it began,
 * the sizes of the rooms, the ground's ends): `warmSiteGround` samples those rooms ahead of need.
 */
interface SiteScan {
  readonly lines: readonly { readonly y: number; readonly from: number; readonly east1: boolean }[];
  readonly rooms: readonly { readonly w: number; readonly hy: number }[];
  readonly east: number;
  readonly west: number;
}
const scans = new WeakMap<GameMap, { scan: SiteScan; key: string; next: Generator<void, void, void> | null }>();

/**
 * Samples, in slices of about `budgetMs`, the ground of every room the last layout's search could try
 * next (every room size on every line, from where the line begins to the ground's end), as the search
 * itself would (the same numbers, so the same keys): when the trees near the site are felled and the
 * places in sight move, the layout finds the ground already known. Returns true when nothing is left.
 * The layout is the same with or without it (the memo only keeps answers).
 */
export function warmSiteGround(map: GameMap, budgetMs: number, now: () => number = () => performance.now()): boolean {
  const e = scans.get(map);
  if (!e?.next) return true;
  const start = now();
  // The generator holds its place between slices; the memo it fills is the map's (a new one when the plots near change).
  for (let n = 1; ; n++) {
    if (e.next.next().done) {
      e.next = null;
      return true;
    }
    if (n % 8 === 0 && now() - start > budgetMs) return false;
  }
}

function* scanRooms(map: GameMap, scan: SiteScan): Generator<void, void, void> {
  const g = buildingGround(map);
  if (!g) return;
  const model = groundModel(map);
  const sample = newSample();
  for (const { w, hy } of scan.rooms) {
    for (const { y, from, east1 } of scan.lines) {
      for (let c = from; east1 ? c + w <= scan.east : c - w >= scan.west; c += east1 ? 0.02 : -0.02) {
        const memo = siteGround(map);
        if (!memo) return;
        troddenKept(memo, g, model, sample, east1 ? c + w / 2 : c - w / 2, y, w / 2, hy);
        yield;
      }
    }
  }
}

/** The layout worked out afresh, without the cache (for the unit tests: the cache gives the same). */
export function siteWorkFresh(map: GameMap, view: GroundView, busy: SiteBusy = NOT_BUSY): SiteWork {
  return withBusy(layOutSite(map, view), busy);
}

function layOutSite(map: GameMap, view: GroundView): SiteWork {
  siteCounts.layouts++;
  const g = buildingGround(map);
  if (!g) return { gear: [], stations: [], logs: [], tar: null, tools: [], spots: [], hull: null };
  const plan = arkPlan(map, view);
  const shape = plan?.shape ?? null;
  // With a hull: the row of gear stands off its south wall. Without one, nothing of a width is known:
  // the gear stands along the building ground's own south edge, the same for every design.
  const wallY = shape ? g.rowY + shape.halfWidth : g.y1 - GEAR_EDGE * M - GEAR_ROW * M;
  const rowY = shape ? wallY + GEAR_ROW * M : g.y1 - GEAR_EDGE * M;
  const work = plan?.work ?? null;
  const west = Math.max(g.x0, shape ? shape.west : g.x0) + 0.03;
  const east = g.x1 - 0.03;
  const gear: GearPlace[] = [];
  const spots: WorkSpot[] = [];

  // The staging: sections 1..L along the south wall, the top one at the bay under work.
  let stagingEast = -Infinity;
  if (work && shape && work.level > 0) {
    const span = (work.level - 1) * SECTION_STEP * M;
    const lo = shape.west + span + 8.4 * M + 0.02;
    const hi = shape.east - 1.9 * M - 0.02;
    const top = Math.min(hi, Math.max(lo, work.x));
    for (let k = 1; k <= work.level; k++) {
      gear.push({ kind: 'scaffold', level: k, x: top - (work.level - k) * SECTION_STEP * M, y: wallY + STAGING_OFF * M, rotation: 0, halfX: 5 * M, halfY: 0.9 * M });
    }
    stagingEast = top + 1.9 * M;
  }

  // The row of stacks and trestles, packed along x round the work (or the east end): the work's own
  // gear, as it has stood since the ark was first drawn. The place of one stack of beams and of one
  // pile of logs is kept whether or not the stocks fill it, so the row does not shift with them.
  const stock = view.stock;
  const tarShown = tarHeapSize(stock.rawTar);
  const tarAtSite = tarShown > 0 || shown(stock.pitch);
  const stacks = beamStacks(stock.beams);
  const piles = logPiles(stock.logs);
  const carpentry = !work || work.kind === 'carpentry';
  const row: (Exclude<GearKind, 'scaffold'> | 'logs')[] = [];
  if (carpentry) row.push(...(work?.planks ? (['plankStack'] as const) : []), 'beamStack', 'hewing', 'chips', 'logs');
  else row.push('tarPot', 'logs');
  // Cleared away once every stage is finished; while the next stage waits for its design, the
  // ground keeps its gear and its piles (hewing needs no design).
  const complete = plan !== null && !work && view.currentStage === null;
  if (complete) row.length = 0;
  const sizeOfItem = (k: (typeof row)[number]): { x: number; y: number } => (k === 'logs' ? LOGS_SIZE : GEAR_SIZE[k]);
  const widths = row.map((k) => sizeOfItem(k).x * 2 * M);
  const total = widths.reduce((a, b) => a + b, 0) + Math.max(0, row.length - 1) * GEAR_GAP * M;
  // The entrance's ramp reaches out over the gear's row: the row keeps east of it once it stands.
  const doorShown = plan?.pieces.some((p) => p.node === 'door_side') ?? false;
  const doorX = shape && doorShown ? (shape.bayX[shape.doorBay] as number) + BAY_M * M * 0.5 : -Infinity;
  let start = work ? work.x + 0.15 - total / 2 : east - total;
  start = Math.max(start, doorX + 0.02);
  start = Math.min(start, east - total);
  start = Math.max(start, west);
  let x = start;
  const logs: LogsPlace[] = [];
  const stations: StationPlace[] = [];
  let tar: TarHeapPlace | null = null;
  let coreHewing: GearPlace | null = null;
  let coreLogs: { x: number; y: number } | null = null;
  let corePot: GearPlace | null = null;
  row.forEach((kind, i) => {
    const w = widths[i] as number;
    const mx = x + w / 2;
    if (kind === 'logs') {
      coreLogs = { x: mx, y: rowY };
      const count = piles[0];
      if (count !== undefined) logs.push({ x: mx, y: rowY, count, rotation: 0.3 });
    } else {
      const size = GEAR_SIZE[kind];
      const q: GearPlace = { kind, level: 0, x: mx, y: rowY + (kind === 'hewing' ? 0.4 * M : 0), rotation: 0, halfX: size.x * M, halfY: size.y * M };
      // The beams' place is kept in the row; a stack stands there only while there are beams.
      if (kind !== 'beamStack' || stacks > 0) gear.push(q);
      if (kind === 'hewing') coreHewing = q;
      if (kind === 'tarPot') corePot = q;
    }
    x += w + GEAR_GAP * M;
  });
  const coreEnd = start + total;

  // Beside the row, each in a room of its own that is kept whether or not it is filled (so nothing
  // moves when a stock or an order changes): the second stack of beams, the heap of raw tar, the
  // second pile of logs, and the stations beyond the work's own: hewing trestles and tar pots, two
  // workers at each, so that every member ordered to that work has a place at it.
  type Extra = { id: string; kind: 'beamStack' | 'tarHeap' | 'logs' | 'hewing' | 'tarPot'; index: number };
  const extras: Extra[] = [];
  if (!complete) {
    // The stations first, each where the camera sees its workers; then the piles.
    for (let k = 0; k < STATIONS; k++) extras.push({ id: 'hew', kind: 'hewing', index: k });
    for (let k = 0; k < STATIONS; k++) extras.push({ id: 'pot', kind: 'tarPot', index: k });
    if (!carpentry) extras.push({ id: 'beams', kind: 'beamStack', index: 0 });
    extras.push({ id: 'beams', kind: 'beamStack', index: 1 }, { id: 'heap', kind: 'tarHeap', index: 0 }, { id: 'logs', kind: 'logs', index: 1 }, { id: 'logs', kind: 'logs', index: 2 });
  }
  // A pile of logs beside the row: the pile model at its largest step is about 2.7 m long and 1.8 m deep.
  const half = (k: Extra['kind']): { x: number; y: number } => (k === 'logs' ? EXTRA_LOGS_SIZE : k === 'tarHeap' ? TAR_HEAP_SIZE : GEAR_SIZE[k]);
  // Room for a worker at each end of a station (AT_END and a body) besides the gap between rooms.
  const room = (k: Extra['kind']): number => (half(k).x + (k === 'hewing' ? AT_END + 0.35 : k === 'tarPot' ? 1.05 : 0)) * 2 * M;
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const q of gear) taken.push({ x0: q.x - q.halfX - 1.6 * M, x1: q.x + q.halfX + 1.6 * M, y0: q.y - q.halfY, y1: q.y + q.halfY });
  // Nothing stands in front of the staging: a level beam before its posts would make crosses.
  for (const q of gear) if (q.kind === 'scaffold') taken.push({ x0: q.x - q.halfX - 2 * M, x1: q.x + q.halfX + 2 * M, y0: q.y, y1: Infinity });
  // The first pile of logs' place in the row, filled or not.
  if (coreLogs) {
    const l = coreLogs as { x: number; y: number };
    taken.push({ x0: l.x - LOGS_SIZE.x * M, x1: l.x + LOGS_SIZE.x * M, y0: l.y - LOGS_SIZE.y * M, y1: l.y + LOGS_SIZE.y * M });
  }
  // The strip at the wall's foot by the bay under work is the joiners' and coaters': no room there.
  if (work && shape) taken.push({ x0: work.x - NEAR_WORK * BAY_M * M - 0.05, x1: work.x + NEAR_WORK * BAY_M * M + 0.05, y0: wallY, y1: wallY + 2.0 * M });
  // The ground south of the work's trestle, where its tools lay until step 26f: kept free, so that the
  // rooms beside the row stay where they were.
  if (coreHewing) {
    const t = coreHewing as GearPlace;
    taken.push({ x0: t.x - 2.6 * M, x1: t.x + 2.6 * M, y0: t.y + 1.4 * M, y1: t.y + 3.2 * M });
  }
  const model = groundModel(map);
  const sample = newSample();
  // The rooms beside the row may lie anywhere on the ground, also west of a short hull.
  const groundWest = g.x0 + 0.03;
  const fits = (cx: number, cy: number, hx: number, hy: number): boolean => {
    if (cx - hx < groundWest || cx + hx > east) return false;
    if (shape && cx + hx > shape.west - 0.02 && cx - hx < shape.east + 0.02 && cy + hy > shape.rowY - shape.halfWidth - 0.03 && cy - hy < shape.rowY + shape.halfWidth + 0.03) return false;
    if (taken.some((r) => cx + hx > r.x0 && cx - hx < r.x1 && cy + hy > r.y0 && cy - hy < r.y1)) return false;
    return trodden(cx, cy, hx, hy);
  };
  /** Trodden earth all round a room, a little beyond its edge (the ground's edge wanders): the map's ground only, kept (`siteGround`). */
  const memo = siteGround(map);
  const trodden = (cx: number, cy: number, hx: number, hy: number): boolean => troddenKept(memo, g, model, sample, cx, cy, hx, hy);
  // The entrance's ramp reaches out over the row: nothing stands in front of it.
  if (shape && doorShown) taken.push({ x0: (shape.bayX[shape.doorBay] as number) - BAY_M * M * 0.5 - 0.02, x1: doorX + 0.02, y0: -Infinity, y1: Infinity });
  // Lines to fill, in order, all in sight of the camera (which looks north): the row east of the
  // work's gear, the row west of it, a second line on the hull's side away from it, the ark's own
  // line west of a short hull; last, where nothing else is left, the strip north of the hull.
  const northY = shape ? (g.y0 + shape.rowY - shape.halfWidth) / 2 : g.y0 + 0.13;
  // West of a short hull the ground is open from edge to edge: lines across it there too.
  const west1 = shape ? shape.west - 0.05 : groundWest;
  // Then, by a wide hull that leaves little room, a line between the wall's foot and the row.
  const lineY = [rowY, rowY, shape ? rowY + 2.9 * M : rowY - 2.9 * M, shape ? shape.rowY : northY, ...(shape ? [shape.rowY + 5.5 * M, shape.rowY - 5.5 * M, shape.rowY + 11 * M, shape.rowY - 11 * M, wallY + 2.1 * M, rowY + 2.0 * M] : []), northY];
  const cursor = [coreEnd + EXTRA_GAP * M, start - EXTRA_GAP * M, east, west1, ...(shape ? [west1, west1, west1, west1, east, east] : []), east];
  const LINES = lineY.length;
  const rooms = new Map<string, { x: number; y: number }>();
  /** A station's workers stand at its two ends: both in the camera's sight, past the trees. */
  const inSight = (e: Extra, cx: number, cy: number, tilts: 'all' | 'middle'): boolean => {
    if (e.kind !== 'hewing' && e.kind !== 'tarPot') return !hiddenByTrees(map, view, cx, cy, tilts);
    const reach = (half(e.kind).x + (e.kind === 'hewing' ? AT_END : 0.7)) * M;
    const y = cy + (e.kind === 'hewing' ? 0.4 * M : 0.2 * M);
    return !hiddenByTrees(map, view, cx - reach, y, tilts) && !hiddenByTrees(map, view, cx + reach, y, tilts);
  };
  // Where this search looks, for `warmSiteGround` (a new search when the lines or the sizes moved).
  {
    const scan: SiteScan = {
      lines: lineY.slice(0, LINES - 1).map((y, line) => ({ y, from: cursor[line] as number, east1: line === 0 })),
      rooms: [...new Map(extras.map((e) => { const w = room(e.kind); const hy = half(e.kind).y * M + (e.kind === 'hewing' ? 0.4 * M : 0); return [`${w},${hy}`, { w, hy }] as const; })).values()],
      east,
      west: groundWest,
    };
    const key = JSON.stringify(scan);
    const was = scans.get(map);
    if (!was || was.key !== key) scans.set(map, { scan, key, next: scanRooms(map, scan) });
  }
  for (const e of extras) {
    const w = room(e.kind);
    // A trestle stands a little south of the row's line (as the work's own): its room reaches that far.
    const hy = half(e.kind).y * M + (e.kind === 'hewing' ? 0.4 * M : 0);
    let at: { x: number; y: number } | null = null;
    // First where the camera sees the place at every tilt where people are shown; then where it sees
    // it from the middle zoom on (the longest and widest hulls leave little open ground in front of
    // the trees); where even that leaves no room, on the open ground in front of the hull all the same.
    // Never behind the hull: a pile that finds no room at all is shown with the one before it, a
    // station without a room leaves its workers at the work's first place.
    for (let pass = 0; pass < 3 && !at; pass++) {
      for (let line = 0; line < LINES - 1 && !at; line++) {
        const y = lineY[line] as number;
        const east1 = line === 0;
        for (let c = cursor[line] as number; east1 ? c + w <= east : c - w >= groundWest; c += east1 ? 0.02 : -0.02) {
          const cx = east1 ? c + w / 2 : c - w / 2;
          if (!fits(cx, y, w / 2, hy) || (pass < 2 && !inSight(e, cx, y, pass === 0 ? 'all' : 'middle'))) continue;
          at = { x: cx, y };
          break;
        }
      }
    }
    if (!at) {
      // No room in sight for this pile (the largest hull): the pile before it holds what it would have
      // held and is drawn larger, so every step of the stock is still seen.
      if (e.kind === 'logs' && piles[e.index] !== undefined && logs.length > 0) {
        const last = logs[logs.length - 1] as LogsPlace;
        logs[logs.length - 1] = { ...last, count: last.count + (piles[e.index] as number) };
      }
      if (e.kind === 'beamStack' && e.index < stacks) {
        const i = gear.findIndex((g) => g.kind === 'beamStack');
        const first = gear[i];
        if (first) gear[i] = { ...first, scale: (first.scale ?? 1) * 1.3 };
      }
      continue;
    }
    taken.push({ x0: at.x - w / 2 - EXTRA_GAP * M * 0.5, x1: at.x + w / 2 + EXTRA_GAP * M * 0.5, y0: at.y - hy, y1: at.y + hy });
    rooms.set(`${e.id}:${e.kind}:${e.index}`, at);
    const size = half(e.kind);
    if (e.kind === 'beamStack' && e.index < stacks) gear.push({ kind: 'beamStack', level: 0, x: at.x, y: at.y, rotation: 0, halfX: size.x * M, halfY: size.y * M });
    else if (e.kind === 'tarHeap' && tarShown > 0) tar = { x: at.x, y: at.y, size: tarShown, rotation: 0.7 };
    else if (e.kind === 'logs' && piles[e.index] !== undefined) logs.push({ x: at.x, y: at.y, count: piles[e.index] as number, rotation: 0.3 });
    else if (e.kind === 'hewing' || e.kind === 'tarPot') {
      const y = at.y + (e.kind === 'hewing' ? 0.4 * M : 0);
      stations.push({ kind: e.kind, index: e.index, x: at.x, y, halfX: size.x * M, halfY: size.y * M });
      // The first pot also stands while there is tar at the site and no pot of the work's own.
      const used = e.kind === 'tarPot' && e.index === 0 && tarAtSite && carpentry;
      if (used) gear.push({ kind: e.kind, level: 0, x: at.x, y, rotation: 0, halfX: size.x * M, halfY: size.y * M });
    }
  }
  stations.sort((a, b) => (a.kind === b.kind ? a.index - b.index : a.kind < b.kind ? -1 : 1));
  // No tool lies by itself (step 26f; CONTRIBUTING section 3): a head stands square to its handle, and a
  // camera that turns all round sees any tool laid by itself square across from some side, a T, however
  // it slants (tests/unit/art/tools-lying.test.ts). The hewers hold their adzes; the axe, the adze and
  // the mallet that lay by the work's trestle are left out.
  const tools: ToolPlace[] = [];
  if (work && work.kind === 'coat_in' && shape) {
    gear.push({ kind: 'climbPole', level: 0, x: Math.min(shape.east - 0.04, work.x + 0.6 * M), y: wallY + 0.15 * M, rotation: 0, halfX: GEAR_SIZE.climbPole.x * M, halfY: GEAR_SIZE.climbPole.y * M });
  }

  // People at the trestles' ends, looking along the log: two at each station, the work's own first.
  // Without a plan, at the work's own trestle, as before plans reached the map; with one, at the stations.
  if (coreHewing) {
    const t = coreHewing as GearPlace;
    for (const side of [1, -1]) spots.push({ doing: 'hew', x: t.x + side * (t.halfX + HEW_STAND * M), y: t.y + side * HEW_SIDE * M, rotation: side > 0 ? -Math.PI / 2 : Math.PI / 2, slot: -1, legacy: true });
  }
  for (const t of stations.filter((q) => q.kind === 'hewing')) {
    [1, -1].forEach((side, k) => {
      spots.push({ doing: 'hew', x: t.x + side * (t.halfX + HEW_STAND * M), y: t.y + side * HEW_SIDE * M, rotation: side > 0 ? -Math.PI / 2 : Math.PI / 2, slot: t.index * 2 + k, legacy: false });
    });
  }
  // At the entrance in the end wall, while it is built: off the west end, facing the wall (east).
  const atEndDoor = work !== null && shape !== null && work.stage === 'door' && view.design.door_position === 'end';
  if (atEndDoor && shape) {
    const across = [-1, 0, 1, -2, 2, -3, 3, 4];
    across.forEach((a, k) => spots.push({ doing: 'join', x: shape.west - OFF_WALL * M, y: shape.rowY + a * 1.3 * M, rotation: Math.PI / 2, slot: k, legacy: k < 3 }));
  }
  // At the wall just past the staging's top (or at the bay under work), facing the wall; where the
  // wall runs out to the east, further places west of the staging's foot, never in front of it.
  if (!atEndDoor && work && shape && (work.kind !== 'carpentry' || work.level > 0 || work.stage !== 'frame' || work.step >= 2)) {
    const base = Number.isFinite(stagingEast) ? stagingEast + 1.2 * M : work.x;
    // The westmost section's ramp reaches 8.2 m west of its platform's middle (models_ark_gear.py: 1.8 m of platform, 6.4 m of ramp; step 26l, it was taken as 5 m).
    const stagingWest = Number.isFinite(stagingEast) ? stagingEast - 1.9 * M - (work.level - 1) * SECTION_STEP * M - 8.2 * M : base;
    const doing = work.kind === 'carpentry' ? 'join' : 'coat';
    // One place for each of the eight, never two in one place, nearest the bay under work: in the
    // camera's sight past the trees, never against the staging nor under the entrance's ramp.
    const stagingFrom = Number.isFinite(stagingEast) ? stagingWest - 1.2 * M : Infinity;
    const stagingTo = Number.isFinite(stagingEast) ? stagingEast + 1.2 * M - 0.001 : -Infinity;
    const rampFrom = doorShown ? (shape.bayX[shape.doorBay] as number) - BAY_M * M * 0.5 - 0.03 : Infinity;
    const rampTo = doorShown ? doorX + 0.03 : -Infinity;
    // The three places the layout had before plans reached the map (used without a plan); one that
    // would stand on the entrance's ramp moves east of it (step 26l).
    for (let k = 0; k < 3; k++) {
      let x = Math.min(shape.east - 0.03, base + k * 1.3 * M);
      if (x > rampFrom && x < rampTo) x = Math.min(shape.east - 0.03, rampTo + k * 1.3 * M);
      spots.push({ doing, x, y: wallY + OFF_WALL * M, rotation: Math.PI, slot: -1, legacy: true });
    }
    const wy = wallY + OFF_WALL * M;
    // Clear of every station's room (a pot or a trestle may stand between the wall's foot and the row).
    const byStation = (x: number): boolean => stations.some((q) => Math.abs(q.x - x) < q.halfX + 1.6 * M && Math.abs(q.y - wy) < q.halfY + 1.0 * M);
    // A joiner works at the part being joined, a coater at the course being coated: within the bay
    // under work and its neighbours (`NEAR_WORK`). Places there in sight first; where the trees hide
    // that stretch, the places there all the same (the truth of the work comes before the view).
    const near = (x: number): boolean => Math.abs(x - work.x) <= NEAR_WORK * BAY_M * M;
    const free = (x: number, sight: boolean): boolean => near(x) && !byStation(x) && x >= shape.west + 0.03 && x <= shape.east - 0.03 && !(x > stagingFrom && x < stagingTo) && !(x > rampFrom && x < rampTo) && (!sight || !hiddenByTrees(map, view, x, wy));
    const xs: number[] = [];
    const step = 1.3 * M;
    for (const sight of [true, false]) {
      for (let k = 0; xs.length < 8 && k < 60; k++) {
        for (const x of k === 0 ? [base] : [base + k * step, base - k * step]) if (xs.length < 8 && free(x, sight) && !xs.some((q) => Math.abs(q - x) < 1e-9)) xs.push(x);
      }
    }
    xs.forEach((wx, k) => spots.push({ doing, x: wx, y: wallY + OFF_WALL * M, rotation: Math.PI, slot: k, legacy: false }));
  }
  if (corePot) {
    const p = corePot as GearPlace;
    for (const side of [1, -1]) spots.push({ ...boilerAt(p, side), slot: -1, legacy: true });
  }
  for (const p of stations.filter((q) => q.kind === 'tarPot')) {
    [1, -1].forEach((side, k) => spots.push({ ...boilerAt(p, side), slot: p.index * 2 + k, legacy: false }));
  }
  const hull = shape ? { x0: shape.west, x1: shape.east, y0: shape.rowY - shape.halfWidth, y1: shape.rowY + shape.halfWidth } : null;
  return { gear, stations, logs, tar, tools, spots, hull };
}

/**
 * A tar boiler's place at a pot, on its east (`side` 1) or west (−1) side (step 26f, rounds 2 and 3):
 * BOIL_OUT from the pot's middle, BOIL_TURN off the line through it from east to west (the east one north
 * of that line, the west one south: two people at a fire do not stand exactly opposite each other),
 * facing the pot. BOIL_TURN lies halfway between two of the eight directions the camera is tested from,
 * so that no one of them looks straight past a boiler's head at the round pot
 * (tests/unit/art/tar-pot.test.ts). Until round 2 both stood 0.2 m south of that line, facing along it,
 * and from yaw 90 and 270 the pot lay round a stooped head; in round 2 0.6 m aside (17.5 degrees).
 */
function boilerAt(p: GearPlace | StationPlace, side: number): { doing: 'boil_tar'; x: number; y: number; rotation: number } {
  const dx = side * BOIL_OUT * Math.cos(BOIL_TURN) * M;
  const dy = -side * BOIL_OUT * Math.sin(BOIL_TURN) * M;
  return { doing: 'boil_tar', x: p.x + dx, y: p.y + dy, rotation: Math.atan2(-dx, -dy) };
}

/** How far a tar boiler's feet stand from the pot's middle, metres (`boilerAt`): as since round 2 (1.9 m along, 0.6 m aside). */
export const BOIL_OUT = Math.hypot(1.9, 0.6);
/** How far a tar boiler stands turned off the east–west line through the pot's middle, radians (`boilerAt`). */
export const BOIL_TURN = Math.PI / 8;

/**
 * How far the ark's drawn parts stand out of the hull's outer faces at the foot, metres
 * (tools/blender/models_ark.py): the blocks under the long walls and the end walls (BLOCK_OUT), the
 * corner timbers on their blocks at the four corners (CORNER_OUT + 0.08), and the entrance's ramp of
 * earth (4.6 m long from 0.2 m out of the face, the 4 m opening with its banks spreading 1.6 m to each
 * side).
 */
export const HULL_PROUD = { side: 0.18, corner: 0.38, rampOut: 5.0, rampHalf: 3.6 } as const;
/** Half a standing figure's width, metres: a figure's middle keeps this far off whatever stands there. */
export const BODY_HALF = 0.25;

/**
 * Where no figure of the family may stand (world units, as rectangles): the hull with its blocks and
 * corner timbers, the entrance's ramp once the entrance is built, and the staging's sections, each
 * grown by half a figure's width (step 26l: a member stood 0.4 m off the east end wall, half behind
 * its corner timbers from the north and the south).
 */
export function arkKeepOut(map: GameMap, view: GroundView, site: SiteWork = siteWork(map, view)): { x0: number; x1: number; y0: number; y1: number }[] {
  const out: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const hull = site.hull;
  if (hull) {
    const s = (HULL_PROUD.side + BODY_HALF) * M;
    out.push({ x0: hull.x0 - s, x1: hull.x1 + s, y0: hull.y0 - s, y1: hull.y1 + s });
    const k = (HULL_PROUD.corner + BODY_HALF) * M;
    const w = HULL_PROUD.corner * M;
    for (const cx of [hull.x0, hull.x1]) for (const cy of [hull.y0, hull.y1]) out.push({ x0: cx - k - (cx === hull.x1 ? w : 0), x1: cx + k + (cx === hull.x0 ? w : 0), y0: cy - k - (cy === hull.y1 ? w : 0), y1: cy + k + (cy === hull.y0 ? w : 0) });
    const plan = arkPlan(map, view);
    const shape = plan?.shape ?? null;
    if (shape && plan) {
      const half = (HULL_PROUD.rampHalf + BODY_HALF) * M;
      const reach = (HULL_PROUD.rampOut + BODY_HALF) * M;
      if (plan.pieces.some((p) => p.node === 'door_side')) {
        const x = shape.bayX[shape.doorBay] as number;
        out.push({ x0: x - half, x1: x + half, y0: hull.y1, y1: hull.y1 + reach });
      }
      if (plan.pieces.some((p) => p.node === 'door_end')) out.push({ x0: hull.x0 - reach, x1: hull.x0, y0: shape.rowY - half, y1: shape.rowY + half });
    }
  }
  // A section of staging as drawn (tools/blender/models_ark_gear.py `scaffold`): its platform 3.6 m by
  // 1.6 m round its place, its ramp running 6.4 m west of the platform.
  for (const q of site.gear) {
    if (q.kind !== 'scaffold') continue;
    const b = BODY_HALF * M;
    out.push({ x0: q.x - 8.2 * M - b, x1: q.x + 1.8 * M + b, y0: q.y - 0.8 * M - b, y1: q.y + 0.8 * M + b });
  }
  return out;
}

/** The footprints of the gear and the hull as round blocks and a rectangle (for the people's layout). */
export function gearBlocks(site: SiteWork): { x: number; y: number; r: number }[] {
  return site.gear.map((q) => ({ x: q.x, y: q.y, r: Math.max(q.halfX, q.halfY) * (q.kind === 'scaffold' ? 0.9 : 0.75) }));
}

/** The outline of an ark of a given size as placed (for the pegs before the frame stands). */
export function arkExtent(map: GameMap, lengthCubits: number, widthCubits: number): { x0: number; x1: number; rowY: number; half: number } | null {
  const g = buildingGround(map);
  if (!g) return null;
  const bays = Math.max(2, Math.round(lengthCubits / BAY_CUBITS));
  return { x0: g.arkEast - bays * BAY_M * M, x1: g.arkEast, rowY: g.rowY, half: (widthCubits * C * M) / 2 };
}

/** Where each course of a coat step ends in one bay, by wall (local x, metres; see `coatEnds`). */
export type CoatCuts = { readonly south: readonly number[]; readonly north: readonly number[] };

/** Numbers of a vertex for `trimCoat`: position, normal, uv, colour (rgba). */
export const COAT_STRIDE = 12;

/** The corner timbers' coat (models_ark.py, corner_coat): within this of a bay's end and of the hull's side, metres. */
const CORNER_X = 0.45;
const CORNER_Z = 0.2;

/**
 * A coat step's triangles cut back to the coat's front (`coatEnds`): each course of the step keeps its
 * coat up to its own end, so the edge between tar and bare timber steps from course to course at the
 * planks' joints. Triangles are clipped to each course's band of height (a band of the low-detail
 * file, which draws several courses as one, is cut into its courses) and to the course's end; a level
 * face (a course's lip, the step's top edge) goes with the course it belongs to. The end wall of an
 * end bay is coated once its course has started (west) or has reached it (east); a corner timber's
 * coat once every course of the step is coated past it (whole or not at all). The coat of the
 * entrance's open leaf (models_ark.py, leaf_coat), which stands out of the wall, is one piece too:
 * whole once every course of the step at the leaf's height is coated past the leaf's far end (a leaf
 * in the side) or has started on both walls (a leaf at the end, as the end wall beside it), else not
 * at all, so no bands of tar and bare wood run across its planks. `vertex(t, k)` gives
 * corner k of triangle t (COAT_STRIDE numbers, in the node's own frame); the result is the kept
 * triangles' corners, flat.
 */
export function trimCoat(triangles: number, vertex: (t: number, k: number) => readonly number[], cuts: CoatCuts, first: number, count: number): number[] {
  const out: number[] = [];
  /** Keeps the part of a polygon where component `k` times `sign` is at most `limit`. */
  const clip = (poly: number[][], k: number, sign: number, limit: number): number[][] => {
    const res: number[][] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i] as number[];
      const b = poly[(i + 1) % poly.length] as number[];
      const da = sign * (a[k] as number) - limit;
      const db = sign * (b[k] as number) - limit;
      if (da <= 0) res.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const t = da / (da - db);
        res.push(a.map((v, m) => v + ((b[m] as number) - v) * t));
      }
    }
    return res;
  };
  const emit = (all: number[][]): void => {
    // A clip that passes within a hair of a corner (joints are read to the millimetre) leaves two
    // points that are one: merged, so the fan makes no needle of a triangle between them.
    const near = (a: number[], b: number[]): boolean => Math.hypot((a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number), (a[2] as number) - (b[2] as number)) < 1e-3;
    const poly = all.filter((v, i) => i === 0 || !near(v, all[i - 1] as number[]));
    while (poly.length > 1 && near(poly[0] as number[], poly[poly.length - 1] as number[])) poly.pop();
    for (let i = 1; i + 1 < poly.length; i++) for (const v of [poly[0], poly[i], poly[i + 1]] as number[][]) out.push(...v);
  };
  const half = BAY_M / 2;
  const bandOf = (j: number): [number, number] => [j === 0 ? -Infinity : COURSE_FOOT + (first + j) * COURSE_H, j === count - 1 ? Infinity : COURSE_FOOT + (first + j + 1) * COURSE_H];
  // The open leaf's coat: every triangle whose corners all stand out of the bay's walls (LEAF_OFF past
  // the hull's side, or past the bay's end). Its reach is taken over the whole leaf, so that it is
  // kept or left out as one piece.
  const leafOf = (tri: number[][]): 'side' | 'end' | null => {
    if (tri.every((v) => Math.abs(v[2] as number) > FILE_W / 2 + LEAF_OFF)) return 'side';
    if (tri.every((v) => Math.abs(v[0] as number) > half + LEAF_OFF)) return 'end';
    return null;
  };
  const leaf = { lo: Infinity, hi: -Infinity, far: -Infinity, z: 0, x: 0 };
  for (let t = 0; t < triangles; t++) {
    const tri = [0, 1, 2].map((k) => [...vertex(t, k)]);
    if (!leafOf(tri)) continue;
    for (const v of tri) {
      leaf.lo = Math.min(leaf.lo, v[1] as number);
      leaf.hi = Math.max(leaf.hi, v[1] as number);
      leaf.far = Math.max(leaf.far, v[0] as number);
      leaf.z += v[2] as number;
      leaf.x += v[0] as number;
    }
  }
  const leafCourses = Array.from({ length: count }, (_, j) => j).filter((j) => {
    const [lo, hi] = bandOf(j);
    return leaf.hi > lo + 1e-4 && leaf.lo < hi - 1e-4;
  });
  const started = (cut: number): boolean => (leaf.x < 0 ? cut > -Infinity : cut === Infinity);
  const leafSide = leaf.z > 0 ? cuts.south : cuts.north;
  const leafWhole = {
    side: leafCourses.every((j) => (leafSide[j] ?? Infinity) >= leaf.far - 1e-6),
    end: leafCourses.every((j) => started(cuts.south[j] ?? Infinity) && started(cuts.north[j] ?? Infinity)),
  };
  for (let t = 0; t < triangles; t++) {
    const tri = [0, 1, 2].map((k) => [...vertex(t, k)]);
    const inLeaf = leafOf(tri);
    if (inLeaf) {
      if (leafWhole[inLeaf]) emit(tri);
      continue;
    }
    const xs = tri.map((v) => v[0] as number);
    const ys = tri.map((v) => v[1] as number);
    const endWall = Math.max(...xs) - Math.min(...xs) < 0.2 && Math.min(...xs.map(Math.abs)) > half - 0.1;
    const cz = tri.reduce((sum, v) => sum + (v[2] as number), 0) / 3;
    const ends = cz > 0 ? cuts.south : cuts.north;
    const keepEnd = (cut: number): boolean => ((xs[0] as number) < 0 ? cut > -Infinity : cut === Infinity);
    // The coat of a corner timber (end bay) is one piece from foot to top: whole once every course of
    // the step is coated past it, else not at all, so no bands of tar and bare wood run across it.
    // (every corner of the face near the same end and the same side: a top edge runs past both)
    const zs = tri.map((v) => (v[2] as number) * Math.sign(cz));
    const ax = xs.map((x) => x * Math.sign(xs[0] as number));
    if (Math.min(...ax) > half - CORNER_X && Math.min(...zs) > FILE_W / 2 - CORNER_Z) {
      const far = Math.max(...xs);
      if (Array.from({ length: count }, (_, j) => ends[j] ?? Infinity).every((cut) => cut >= far - 1e-6)) emit(tri);
      continue;
    }
    if (Math.max(...ys) - Math.min(...ys) < 1e-4) {
      // A level face: the course it lies on (a lip under its course, the top edge over it).
      const y = (ys[0] as number) - (tri[0]?.[4] as number) * 0.01;
      const j = Math.max(0, Math.min(count - 1, Math.floor((y - COURSE_FOOT) / COURSE_H) - first));
      const cut = ends[j] ?? Infinity;
      if (endWall) {
        if (keepEnd(cut)) emit(tri);
      } else if (cut === Infinity) emit(tri);
      else if (cut > -Infinity) emit(clip(tri, 0, 1, cut));
      continue;
    }
    for (let j = 0; j < count; j++) {
      const [lo, hi] = bandOf(j);
      // A band it only touches is left out (a sliver of no height).
      if (Math.max(...ys) <= lo + 1e-4 || Math.min(...ys) >= hi - 1e-4) continue;
      const cut = ends[j] ?? Infinity;
      if (endWall ? !keepEnd(cut) : cut === -Infinity) continue;
      let poly = tri;
      if (lo > -Infinity) poly = clip(poly, 1, -1, -lo);
      if (hi < Infinity) poly = clip(poly, 1, 1, hi);
      if (!endWall && cut < Infinity) poly = clip(poly, 0, 1, cut);
      if (poly.length >= 3) emit(poly);
    }
  }
  return out;
}
