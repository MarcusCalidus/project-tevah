/**
 * Everything that stands on the land: trees and stumps, the dwellings of home and of the
 * settlements, their walls, the furniture of the building ground, piles of logs and raw tar, tar
 * seeps, rocks on the hills, stones in the fords. Places come from the art's layout functions
 * (art/placement.ts); shapes come from the model library. All of it is drawn as a few batched meshes
 * (one per material; the stumps and their far blocks, which sink and rise as a whole, have their own:
 * one per stump kind and material), so the whole map costs a handful of draw calls, and each instance
 * is culled on its own.
 *
 * What the game state changes is rebuilt per hex: the stand of a forest hex when its timber level or
 * its explored flag changes, the piles of a hex when they change. Nothing stands on an unexplored hex.
 *
 * Models from files are in metres (a hex is 20 m across): they are placed at 1/20, scaled only as far
 * as the art's layout asks (a tree's height, a house's footprint, a wall's length).
 */

import type { GroundView } from '../art/ground-view.ts';
import { BatchedMesh, Color, Euler, Group, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { keepInBounds } from './bounds.ts';
import type { BufferGeometry, Material } from 'three';
import { groundModel, newSample, sampleGround, SEEP } from '../art/ground.ts';
import { hashInts, Variation } from '../art/hash.ts';
import { worldCentre } from '../art/hex.ts';
import type { Point } from '../art/hex.ts';
import { piecesAround } from '../art/plots.ts';
import { BERM_SECTION, BermCache, bermStones, clearPieces } from './berms.ts';
import { patchObject } from './shaders.ts';
import { arkOutline, BERM_HEIGHT, coverAt, fieldEdgeLayout, homeLayout, pileLayout, riverCourse, scatterAt, settlementLayout, sheafLayout, STAND_STEP, keptTree, standAt, timberLevel, TIMBER_LEVELS } from '../art/placement.ts';
import type { BuildingPlace, CoverPlace, FencePlace, ScatterPlace, StumpPlace, ThingPlace, TreePlace, WallPlace } from '../art/placement.ts';
import { fenceMeetsStall } from '../art/rounds.ts';
import type { FieldLook } from '../art/ground.ts';
import { siteWork } from '../art/ark.ts';
import type { GameMap } from '../sim/index.ts';
import { hexAtPoint, neighbourOf } from './coords.ts';
import { shownAt, shownHex, shownKey } from './explored.ts';
import type { HeightGrid } from './heights.ts';
import type { Model, ModelKind, ModelLibrary } from './models.ts';
import type { Quality } from './quality.ts';
import { fittedScale } from './rt-home.ts';
import { doorVariant } from './standins.ts';
import { posedTool } from './tools.ts';
import type { ToolKind } from './tools.ts';

/** Metres to world units: a hex is 20 m across. */
const M = 1 / 20;

interface Placed {
  readonly mesh: BatchedMesh;
  readonly id: number;
  /** For trees: the geometry ids of the close and the far shape. */
  readonly near?: number;
  readonly far?: number;
  readonly x?: number;
  readonly z?: number;
}

/** Direction of a turn on the ground, 0 = south, a quarter turn = west (clockwise seen from above, north up). */
function groundDir(angle: number): { x: number; z: number } {
  return { x: -Math.sin(angle), z: Math.cos(angle) };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Materials of small things whose shadows are left out far out (setShadowDetail). */
const LIGHT_CASTERS = /^(rock|stone|shrub|thatch|grass|soil)$/;
/**
 * Grass is drawn this much lighter than its palette tone (recolour.ts): the terrain's shader lights
 * its picture more than a card is lit, so without it a patch reads as a dark spot on the sward.
 * Measured on screenshots of lush and dry meadow.
 */
const GRASS_LIGHT = 1.45;
/** The same for low scrub, whose sprigs also shade one another. */
const SCRUB_LIGHT = 1.7;
/** The file name's mark of the dry grass patch, drawn on hills. */
const DRY_PATCH = 'grass_patch_c';
/** Materials of things too small to see beyond the close zooms, which shrink into the ground there (setGrassFade): the grass tufts. */
const CLOSE_ONLY = /^grass_card$/;

/**
 * The band of zoom over which the grass tufts shrink into the ground (0 closest, 1 farthest): fully up
 * before it, gone beyond it, where a tuft is a pixel or two and a field of them reads as speckle.
 */
export const GRASS_FADE = { from: 0.35, to: 0.44 } as const;

/**
 * How much of the grass stands at a zoom: 1 before the band, 0 beyond it, and a smooth step between
 * (no jump, flat at both ends), so the tufts shrink and grow with the zoom and never pop.
 */
export function grassFade(zoom: number): number {
  const t = Math.min(1, Math.max(0, (zoom - GRASS_FADE.from) / (GRASS_FADE.to - GRASS_FADE.from)));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * How far below its foot a tuft ends up as it is pressed flat, in the model's own units (a tuft
 * stands about half a unit high, its foot a little under the ground): what is left of it lies under the sward.
 */
const SINK_BASE = 0.06;

/** Materials already given the squash (one batch per material, but never twice). */
const squashed = new WeakSet<Material>();

/**
 * How much of the grass stands (0 to 1): one uniform for every grass material, kept here and not in a
 * layer, because the materials outlive a layer (a change of quality builds a new one).
 */
const grassUniform = { value: 1 };

/**
 * Lets a material's shape shrink into the ground in its own frame: its height is scaled by `grassUniform`
 * and it sinks by the rest of SINK_BASE, so the whole tuft gets lower and less of it shows, evenly,
 * rather than only its sparse tips staying. After the additions every object gets (shaders.ts
 * patchObject). One uniform for every batch: no instance is touched, and a still view stays still.
 */
function patchSquash(material: Material): void {
  if (squashed.has(material)) return;
  squashed.add(material);
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-squash`;
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms['uGrassUp'] = grassUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uGrassUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed.y = transformed.y * uGrassUp - (1.0 - uGrassUp) * ${SINK_BASE.toFixed(3)};`);
  };
  material.needsUpdate = true;
}

/**
 * The band over which a stump gives way to its far stand-in, in CSS pixels of a cut face's width at
 * the view's middle: the model above it, a square block below it. A pale round face of two or three
 * pixels is drawn as a small plus sign (CONTRIBUTING section 3). The band ends above that, but not by
 * much for the stumps towards the view's top edge, which are further off: on a phone a face there is
 * about 3 by 0.7 pixels halfway through the band, too flat for a plus sign. It is in pixels and not in zoom
 * because one zoom shows a stump more than twice as large on a desktop as on a phone.
 */
export const STUMP_FADE = { from: 7, to: 5 } as const;

/** How much of the stump models stands where a cut face is `px` CSS pixels wide: 1 above the band, 0 below it, a smooth step between. The blocks stand by the rest. */
export function stumpFade(px: number): number {
  const t = Math.min(1, Math.max(0, (px - STUMP_FADE.to) / (STUMP_FADE.from - STUMP_FADE.to)));
  return t * t * (3 - 2 * t);
}

/**
 * The stumps that change over (world units): the width of the smallest one's cut face, and how deep the
 * tallest one sinks to be gone; `side` and `top` are the block's side and height in metres of the
 * model. `stump` is what felling leaves, `oldStump` the forest floor's broken ones.
 */
export const STUMPS = { stump: { face: 0.0135, sink: 0.018, side: 0.67, top: 0.5 }, oldStump: { face: 0.021, sink: 0.062, side: 0.55, top: 0.7 } } as const;
type StumpKind = keyof typeof STUMPS;
/** The stumps' own batches: each kind's models and its blocks. */
type StumpBatch = StumpKind | `${StumpKind}Block`;
const STUMP_BATCHES = ['stump', 'stumpBlock', 'oldStump', 'oldStumpBlock'] as const satisfies readonly StumpBatch[];

/** A crown's width in a full stand, as a share of the art's planting step: neighbouring crowns just touch. */
const CROWN_FILL = 1.3;

/**
 * What the things of one hex are built from: `ObjectLayer.update` builds a hex again only when this
 * changes, so everything a hex's trees, berm, stones, rows or scatter depend on must be in it. The hex
 * and the mist over it (with the hidden neighbours: a hex whose neighbour is hidden again, in an
 * earlier year, is placed anew); a wood's timber level; a field's look; the pieces of the fields on
 * and round it (their banks, and the scatter that keeps off them); for a field its neighbours' mist
 * too, because its piece, its berm and its rows reach over them; and a pile's size.
 */
export function hexBuildKey(map: GameMap, view: GroundView, index: number, level: number, look: FieldLook | undefined, pile: { readonly logs: number; readonly rawTar: number } | undefined): string {
  const terrain = map.hexes[index]?.terrain;
  let key = shownKey(map, view, index);
  if (terrain === 'forest') key += `:t${level}`;
  if (terrain === 'field') key += `:f${look ?? 'bare'}`;
  key += `:v${piecesAround(map, index)}`;
  if (terrain === 'field') for (let d = 0; d < 6; d++) {
    const n = neighbourOf(map, index, d);
    if (n >= 0) key += `:n${shownKey(map, view, n)}`;
  }
  if (pile) key += `:p${Math.ceil(pile.logs / 5)},${Math.ceil(pile.rawTar / 5)}`;
  return key;
}

/** A tree with a low-detail version: both sets of instances, one of them shown. */
interface LodTree {
  readonly x: number;
  readonly z: number;
  readonly near: Placed[];
  readonly far: Placed[];
  shown: 'near' | 'far';
}

export class ObjectLayer {
  readonly group = new Group();
  private readonly map: GameMap;
  private readonly library: ModelLibrary;
  private readonly heights: HeightGrid;
  private quality: Quality;
  private readonly batches = new Map<Material, BatchedMesh>();
  /** The stumps' own batches: they share materials with trees and logs, and sink as a whole (setStumpFade). */
  private readonly stumpBatches: Record<StumpBatch, Map<Material, BatchedMesh>> = { stump: new Map(), stumpBlock: new Map(), oldStump: new Map(), oldStumpBlock: new Map() };
  private readonly geometryIds = new Map<BatchedMesh, Map<BufferGeometry, number>>();
  private readonly capacity = new Map<BatchedMesh, { verts: number; index: number }>();
  /** Instances by owner: "hex:<index>" for what the state changes, "static" for the rest. */
  private readonly owners = new Map<string, Placed[]>();
  /** What each hex's instances were built from, to rebuild only what changed. */
  private readonly built = new Map<number, string>();
  private readonly trees: Placed[] = [];
  private readonly lodTrees: LodTree[] = [];
  private nearAt: { x: number; z: number; r: number } = { x: 0, z: 0, r: -1 };
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly tint = new Color();
  private readonly sample = newSample();

  constructor(map: GameMap, library: ModelLibrary, heights: HeightGrid, quality: Quality) {
    this.map = map;
    this.library = library;
    this.heights = heights;
    this.quality = quality;
    this.group.name = 'objects';
    // The grass's uniform outlives a layer: a fresh one starts with its grass standing.
    grassUniform.value = 1;
  }

  // ----- Batches -----

  /** The batch of a material, made on first use, grown when full. */
  private batch(material: Material, geometry: BufferGeometry, stump?: StumpBatch): BatchedMesh {
    const batches = stump ? this.stumpBatches[stump] : this.batches;
    let b = batches.get(material);
    if (!b) {
      const verts = Math.max(geometry.getAttribute('position').count * 8, stump ? 0 : 60000);
      const index = geometry.index ? Math.max(geometry.index.count * 8, stump ? 0 : 120000) : 0;
      b = new BatchedMesh(2048, verts, index, material);
      this.capacity.set(b, { verts, index });
      b.castShadow = this.casts(material);
      if (CLOSE_ONLY.test(material.name)) {
        patchSquash(material);
        b.visible = this.grassUp > 0;
      }
      b.receiveShadow = true;
      b.sortObjects = false;
      b.perObjectFrustumCulled = true;
      b.name = `batch-${stump ? `${stump}-` : ''}${material.name || material.uuid.slice(0, 6)}`;
      if (stump) this.sinkStumps(stump, b);
      batches.set(material, b);
      this.group.add(b);
    }
    return b;
  }

  private geometryId(mesh: BatchedMesh, geometry: BufferGeometry): number {
    const ids = this.geometryIds.get(mesh) ?? new Map<BufferGeometry, number>();
    this.geometryIds.set(mesh, ids);
    let id = ids.get(geometry);
    if (id !== undefined) return id;
    const verts = geometry.getAttribute('position').count;
    const index = geometry.index?.count ?? 0;
    if (mesh.unusedVertexCount < verts || mesh.unusedIndexCount < index) {
      const cap = this.capacity.get(mesh) ?? { verts: 0, index: 0 };
      const next = {
        verts: Math.ceil((cap.verts - mesh.unusedVertexCount + verts) * 1.6),
        index: cap.index > 0 ? Math.ceil((cap.index - mesh.unusedIndexCount + index) * 1.6) : 0,
      };
      mesh.setGeometrySize(Math.max(cap.verts, next.verts), Math.max(cap.index, next.index));
      this.capacity.set(mesh, { verts: Math.max(cap.verts, next.verts), index: Math.max(cap.index, next.index) });
    }
    id = mesh.addGeometry(geometry);
    ids.set(geometry, id);
    return id;
  }

  /** The view the layer was last brought in line with (exploration). */
  private view: GroundView | null = null;

  /**
   * Adds an instance of every part of a model with one transform; returns what was placed. The one
   * gate for everything placed: nothing stands on a hex that is not shown (explored.ts), whatever
   * placed it and whichever hex it was placed for.
   */
  private add(owner: string, model: Model, matrix: Matrix4, colour: Color | null, tree?: { x: number; z: number; far: Model | null }, stump?: StumpBatch): Placed[] {
    const e = matrix.elements;
    if (!shownAt(this.map, this.view, e[12] as number, e[14] as number)) return [];
    const list = this.owners.get(owner) ?? [];
    const placedNow: Placed[] = [];
    model.parts.forEach((part, i) => {
      const mesh = this.batch(part.material, part.geometry, stump);
      const nearId = this.geometryId(mesh, part.geometry);
      const farPart = tree?.far?.parts[i];
      const farId = farPart && farPart.material === part.material ? this.geometryId(mesh, farPart.geometry) : nearId;
      if (mesh.instanceCount >= mesh.maxInstanceCount) mesh.setInstanceCount(Math.ceil(mesh.maxInstanceCount * 1.6));
      const useNear = !tree || this.isNear(tree.x, tree.z);
      const id = mesh.addInstance(useNear ? nearId : farId);
      mesh.setMatrixAt(id, matrix);
      mesh.setColorAt(id, colour ?? this.tint.setRGB(1, 1, 1));
      // A batch keeps the bounds it was first drawn with: one placed outside them (a pile at the site
      // in a later season) would be culled as out of view. Dropping them has them made again once.
      keepInBounds(mesh, e[12] as number, e[13] as number, e[14] as number);
      const placed: Placed = tree && farId !== nearId ? { mesh, id, near: nearId, far: farId, x: tree.x, z: tree.z } : { mesh, id };
      list.push(placed);
      placedNow.push(placed);
      if (tree && farId !== nearId) this.trees.push(placed);
    });
    this.owners.set(owner, list);
    return placedNow;
  }

  private clearOwner(owner: string): void {
    const list = this.owners.get(owner);
    if (!list) return;
    for (const p of list) p.mesh.deleteInstance(p.id);
    const gone = new Set(list);
    for (let i = this.trees.length - 1; i >= 0; i--) if (gone.has(this.trees[i] as Placed)) this.trees.splice(i, 1);
    for (let i = this.lodTrees.length - 1; i >= 0; i--) if (gone.has((this.lodTrees[i] as LodTree).far[0] as Placed)) this.lodTrees.splice(i, 1);
    this.owners.delete(owner);
  }

  private compose(x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, tilt?: { angle: number; toward: number }): Matrix4 {
    this.e.set(0, yaw, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    if (tilt && tilt.angle !== 0) {
      const d = groundDir(tilt.toward);
      const lean = new Quaternion().setFromAxisAngle(new Vector3(d.z, 0, -d.x).normalize(), tilt.angle);
      this.q.premultiply(lean);
    }
    return this.m.compose(new Vector3(x, y, z), this.q, new Vector3(sx, sy, sz));
  }

  /** Places a model at real size (×`k`), standing on the land. */
  private real(owner: string, kind: ModelKind | Model, variant: number, x: number, z: number, yaw: number, k = 1, sink = 0.002, seat: 'lowest' | 'between' = 'lowest', colour: Color | null = null): void {
    const model = typeof kind === 'string' ? this.library.get(kind, variant) : kind;
    if (!model) return;
    const r = Math.max(model.size.x, model.size.z) * M * k * 0.35;
    const s = (model.metric ? M : 1) * k;
    // A model whose lowest point is above its origin (some rocks) is set down onto the land. A wide,
    // low thing (the pen) is seated between its lowest point and its middle: it neither sinks on its
    // uphill side nor stands off the slope on its downhill side.
    const low = this.heights.lowest(x, z, r);
    const ground = seat === 'between' ? (low + this.heights.at(x, z)) / 2 : low;
    const y = ground - sink - Math.max(0, model.min.y) * s;
    this.add(owner, model, this.compose(x, y, z, yaw, s, s, s), colour);
  }

  /** Places a model of the set whole, as a layout's ThingPlace says (its real size times the place's scale). */
  private thing(owner: string, kind: ModelKind, variant: number, t: ThingPlace, sink = 0.002): void {
    this.real(owner, kind, variant, t.x, t.y, -t.rotation, t.scale, sink);
  }

  /** A variant of `kind` whose file name passes `test`, chosen by `pick` (0–1); any variant if none does. */
  private variantWhere(kind: ModelKind, test: (name: string) => boolean, pick: number): number {
    const n = this.library.variants(kind);
    const fitting: number[] = [];
    for (let i = 0; i < n; i++) {
      const name = this.library.get(kind, i)?.name;
      if (name !== undefined && test(name)) fitting.push(i);
    }
    return fitting.length > 0 ? (fitting[Math.floor(pick * fitting.length) % fitting.length] as number) : Math.floor(pick * Math.max(1, n));
  }

  // ----- Static things: built once -----

  buildStatic(): void {
    const owner = 'static';
    this.clearOwner(owner);
    const home = homeLayout(this.map);
    for (const b of home.buildings) this.building(owner, b, b.role === 'store' ? 'store' : 'dwelling');
    // The model set's home has its own courtyard walls; the layout's short wall is for the stand-in.
    if (!this.library.fromFile('dwelling')) for (const w of home.walls) this.wall(owner, w);
    for (const p of home.props) {
      if (p.kind === 'logStack') this.logs(owner, p.x, p.y, p.count, p.rotation, 0.13);
      else {
        const block = this.library.get('choppingBlock', 0);
        if (block) this.add(owner, block, this.compose(p.x, this.heights.at(p.x, p.y) - 0.004, p.y, -p.rotation, 0.024, 0.032, 0.024), null);
      }
    }
    if (this.library.fromFile('fence')) for (const f of home.fences) this.fence(owner, f);
  }

  private siteKey = '';

  /** The model set's tool of a kind with its handle set at a slant (tools.ts), made once. */
  private tool(kind: ToolKind): Model | null {
    const hit = this.tools.get(kind);
    if (hit !== undefined) return hit;
    const file: ModelKind = kind === 'axe' ? 'toolAxe' : kind === 'adze' ? 'toolAdze' : 'toolMallet';
    const model = this.library.fromFile(file) ? this.library.get(file, 0) : null;
    const posed = model ? posedTool(model, kind) : null;
    if (posed) this.toolGeometries.push(...posed.made);
    this.tools.set(kind, posed?.model ?? null);
    return posed?.model ?? null;
  }

  private readonly tools = new Map<ToolKind, Model | null>();
  private readonly toolGeometries: BufferGeometry[] = [];

  /** A wattle fence along a layout's points: straight pieces end to end, each fitted to its stretch; none through a market stall (`stalls`). */
  private fence(owner: string, f: FencePlace, stalls: readonly ThingPlace[] = []): void {
    const model = this.library.get('fence', 0);
    if (!model) return;
    let piece = 0;
    for (let i = 0; i + 1 < f.points.length; i++) {
      const a = f.points[i] as { x: number; y: number };
      const b = f.points[i + 1] as { x: number; y: number };
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const yaw = Math.atan2(-(b.y - a.y), b.x - a.x);
      const n = Math.max(1, Math.round(len / (model.size.x * M)));
      // Only stretches that run within 30 degrees of east and west. Since step 26e the fence is one
      // woven band with its stakes inside, no row of crosses from any side (tests/unit/art/fence.test.ts),
      // but the steep stretches at a settlement's ends stay out: the family's places there (family.ts)
      // do not keep off a fence's line, and one warning at settlement 187 would stand in it.
      if (Math.abs(Math.sin(yaw)) > Math.sin((30 * Math.PI) / 180)) {
        piece += n;
        continue;
      }
      for (let k = 0; k < n; k++, piece++) {
        if (piece === f.gap) continue;
        const t = (k + 0.5) / n;
        const x = a.x + (b.x - a.x) * t;
        const z = a.y + (b.y - a.y) * t;
        // Never through a market stall: the stall stands in the gap (rounds.ts `fenceMeetsStall`).
        if (fenceMeetsStall({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }, { x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n }, stalls)) continue;
        // Never across a path: a piece where a way runs is left out.
        sampleGround(groundModel(this.map), x, z, 64, this.sample);
        if (this.sample.wear > 0.02) continue;
        const y = this.heights.lowest(x, z, len / n / 2) - 0.002;
        this.add(owner, model, this.compose(x, y, z, yaw, len / n / model.size.x, M * 0.9, M), null);
      }
    }
  }

  private building(owner: string, b: BuildingPlace, kind: ModelKind): void {
    const variant = this.library.fromFile(kind) ? Math.floor(b.variation * 997) : doorVariant(b.door);
    const model = this.library.get(kind, variant);
    if (!model) return;
    const base = this.heights.lowest(b.x, b.y, Math.max(b.width, b.depth) * 0.55) - 0.012;
    if (model.metric) {
      // Uniform scale: the house keeps its shape; it fits the layout's footprint, within reason.
      // (rt-home.ts keeps the eight off the house as this draws it.)
      const s = M * fittedScale(b, model.size.x, model.size.z, kind === 'house' ? 'house' : 'dwelling');
      this.add(owner, model, this.compose(b.x, base + 0.012 * 0.6, b.y, -b.rotation, s, s, s), null);
      return;
    }
    const top = this.heights.at(b.x, b.y) + b.height;
    this.add(owner, model, this.compose(b.x, base, b.y, -b.rotation, b.width, top - base, b.depth), null);
  }

  private wall(owner: string, w: WallPlace): void {
    const model = this.library.get('wall', 0);
    if (!model) return;
    for (let i = 0; i + 1 < w.points.length; i++) {
      const a = w.points[i] as { x: number; y: number };
      const b = w.points[i + 1] as { x: number; y: number };
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const yaw = Math.atan2(-(b.y - a.y), b.x - a.x);
      if (model.metric) {
        // Pieces end to end along the line, each stretched a little to fit; the wall stays low.
        const piece = model.size.x * M * 0.95;
        const n = Math.max(1, Math.round(len / piece));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const x = a.x + (b.x - a.x) * t;
          const z = a.y + (b.y - a.y) * t;
          const y = this.heights.lowest(x, z, len / n / 2) - 0.003;
          this.add(owner, model, this.compose(x, y, z, yaw, len / n / model.size.x, M * 0.75, M), null);
        }
        continue;
      }
      const pieceLen = w.thickness * 2.6;
      const n = Math.max(1, Math.ceil(len / (pieceLen * 0.55)));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const x = a.x + (b.x - a.x) * t;
        const z = a.y + (b.y - a.y) * t;
        const v = new Variation(hashInts(Math.round(x * 1000), Math.round(z * 1000), 77));
        const y = this.heights.at(x, z) - w.height * 0.1;
        this.add(owner, model, this.compose(x, y, z, yaw + v.range(-0.1, 0.1), pieceLen, w.height * v.range(0.85, 1.1), w.thickness * v.range(0.9, 1.1)), null);
      }
    }
  }

  /** A stack of logs lying with one end to the front: the model file's pile or the stand-in's stack. */
  private logs(owner: string, x: number, z: number, count: number, rotation: number, size: number): void {
    const file = this.library.fromFile('logStack');
    const model = this.library.get('logStack', file ? 0 : Math.max(0, Math.min(5, count - 1)));
    if (!model) return;
    const y = this.heights.at(x, z) - 0.004;
    if (model.metric) {
      // The pile's logs lie along its x; turned a little, so one end of each shows to the viewer.
      const s = M * clamp(0.3 + count * 0.06, 0.36, 0.7);
      this.add(owner, model, this.compose(x, y, z, -rotation - 0.35, s, s, s), null);
      return;
    }
    this.add(owner, model, this.compose(x, y, z, -rotation, size, size, size), null);
  }

  /**
   * The furniture of the building ground that does not follow the work: the logs and the raw tar
   * brought to the site, in steps that follow the stocks (art/ark.ts), and the tools laid by. The gear at the work (trestles, stacks, staging, the tar pot) is
   * the ark layer's (ark.ts), as the work moves along the hull.
   */
  private site(view: GroundView): void {
    const s = siteWork(this.map, view);
    const key = JSON.stringify([s.logs, s.tar, s.tools]);
    if (key === this.siteKey) return;
    this.siteKey = key;
    const owner = 'site';
    this.clearOwner(owner);
    for (const l of s.logs) this.logs(owner, l.x, l.y, l.count, l.rotation, 0.11);
    // The raw tar brought to the site: the tar pits' heap, at the size of its step (art/ark.ts tarHeapSize).
    const heap = s.tar ? this.library.get('tarHeap', 0) : null;
    if (s.tar && heap) this.add(owner, heap, this.compose(s.tar.x, this.heights.at(s.tar.x, s.tar.y) - 0.002, s.tar.y, s.tar.rotation, M * s.tar.size, M * s.tar.size, M * s.tar.size), null);
    for (const tool of s.tools) {
      // Tools are shown a little larger than life, so they read on the map, their handles set at a
      // slant (tools.ts), never level and never upright.
      const model = this.tool(tool.kind);
      if (model) this.real(owner, model, 0, tool.x, tool.y, -tool.rotation, 1.6);
    }
  }

  /** The ark's outline on the building ground, as the view's design sets it, until the frame's first timbers lie (rebuilt when the design's size changes). */
  private outline(view: GroundView): void {
    const begun = view.stages.some((s) => s.stage === 'frame' && (s.built > 0 || s.finished));
    const length = typeof view.design.hull_length === 'number' && !begun ? view.design.hull_length : null;
    const width = typeof view.design.hull_width === 'number' ? view.design.hull_width : null;
    const key = `${length}x${width}`;
    if (this.outlineKey === key) return;
    this.outlineKey = key;
    this.clearOwner('ark-outline');
    const o = arkOutline(this.map, length, width);
    if (o) this.standInLines('ark-outline', o);
  }

  private outlineKey = '';

  /** Pegs leaning away from their lines, and a cord from peg top to peg top (stand-in shapes: the lines are longer than any piece of the model set). */
  private standInLines(owner: string, s: { lines: readonly { from: Point; to: Point }[]; pegs: readonly { x: number; y: number; leanToward: number; height: number }[] }): void {
    const pegTop = new Map<string, Vector3>();
    const peg = this.library.get('peg', 0);
    const line = this.library.get('line', 0);
    if (!peg || !line) return;
    for (const p of s.pegs) {
      const y = this.heights.at(p.x, p.y) - 0.01;
      const angle = 0.22;
      const d = groundDir(p.leanToward);
      const h = p.height + 0.01;
      this.add(owner, peg, this.compose(p.x, y, p.y, 0, h, h, h, { angle, toward: p.leanToward }), null);
      pegTop.set(`${p.x},${p.y}`, new Vector3(p.x + d.x * Math.sin(angle) * h * 0.9, y + Math.cos(angle) * h * 0.9, p.y + d.z * Math.sin(angle) * h * 0.9));
    }
    for (const l of s.lines) {
      const a = pegTop.get(`${l.from.x},${l.from.y}`);
      const b = pegTop.get(`${l.to.x},${l.to.y}`);
      if (!a || !b) continue;
      const dir = b.clone().sub(a);
      const len = dir.length();
      const q = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), dir.normalize());
      this.m.compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(len, 0.0028, 0.0028));
      this.add(owner, line, this.m, null);
    }
  }

  /** The stones across the ford of hex `index` (fords in the order of the map's hexes, as riverCourse lists them). */
  private fordStones(owner: string, index: number): void {
    const course = riverCourse(this.map);
    const which = this.map.hexes.filter((h) => h.terrain === 'ford').findIndex((h) => h.index === index);
    for (const [f, ford] of course.fords.entries()) {
      if (f !== which) continue;
      let best: { x: number; y: number; width: number } | null = null;
      let dir = { x: 1, z: 0 };
      let bd = Infinity;
      for (const river of course.rivers) {
        river.forEach((p, i) => {
          const d = Math.hypot(p.x - ford.x, p.y - ford.y);
          if (d < bd) {
            bd = d;
            best = p;
            const a = river[Math.max(0, i - 2)] as { x: number; y: number };
            const b = river[Math.min(river.length - 1, i + 2)] as { x: number; y: number };
            const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            dir = { x: (b.x - a.x) / len, z: (b.y - a.y) / len };
          }
        });
      }
      if (!best) continue;
      const centre = best as { x: number; y: number; width: number };
      const across = { x: -dir.z, z: dir.x };
      const v = new Variation(hashInts(f, 311));
      const half = centre.width * 0.62;
      for (let lane = -1; lane <= 1; lane++) {
        for (let t = -half; t <= half; t += 0.034) {
          if (lane !== 0 && v.next() < 0.6) continue;
          const o = lane * 0.05 + v.range(-0.012, 0.012);
          const x = centre.x + across.x * (t + v.range(-0.008, 0.008)) + dir.x * o;
          const z = centre.y + across.z * (t + v.range(-0.008, 0.008)) + dir.z * o;
          const r = v.range(0.011, 0.02);
          const stone = this.library.get('stone', v.int(0, 2));
          if (stone) this.add(owner, stone, this.compose(x, this.heights.at(x, z) - r * 0.2, z, v.range(0, 6.28), r * 1.2, r * 1.1, r), null);
        }
      }
    }
  }

  // ----- What the state changes -----

  /** Brings trees, stumps, settlements and piles in line with a view; only hexes whose look changed are rebuilt. */
  update(view: GroundView, looks: ReadonlyMap<number, FieldLook> = new Map()): void {
    this.view = view;
    this.outline(view);
    this.site(view);
    const timber = new Map(view.timber.map((t) => [t.hex, t.logs]));
    const piles = new Map(view.piles.map((p) => [p.hex, p]));
    this.looks = looks;
    for (const hex of this.map.hexes) {
      const explored = shownHex(this.map, view, hex.index);
      const level = hex.terrain === 'forest' ? timberLevel((timber.get(hex.index) ?? hex.fullTimber) / (hex.fullTimber || 1)) : 0;
      const pile = piles.get(hex.index);
      const key = hexBuildKey(this.map, view, hex.index, level, looks.get(hex.index), pile);
      if (this.built.get(hex.index) === key) continue;
      this.built.set(hex.index, key);
      const owner = `hex:${hex.index}`;
      this.clearOwner(owner);
      if (!explored) continue;
      if (hex.terrain === 'forest') this.stand(owner, hex.index, level);
      if (hex.terrain === 'settlement') this.settlement(owner, hex.index);
      if (hex.terrain === 'field') this.field(owner, hex.index, this.looks.get(hex.index) ?? 'bare');
      if (hex.terrain === 'tarpit') this.seep(owner, hex.index);
      if (hex.terrain === 'ford') this.fordStones(owner, hex.index);
      if (hex.terrain === 'hill') this.rocks(owner, hex.index);
      this.scatter(owner, hex.index);
      this.cover(owner, hex.index);
      if (pile) this.pile(owner, hex.index, pile.logs, pile.rawTar);
    }
  }

  private looks: ReadonlyMap<number, FieldLook> = new Map();

  /** A settlement: with the model set its cluster, dwellings, smithy and tents; the stand-ins otherwise. */
  private settlement(owner: string, index: number): void {
    const s = settlementLayout(this.map, index);
    if (!this.library.fromFile('cluster') && !this.library.fromFile('house')) {
      for (const b of s.buildings) this.building(owner, b, 'house');
      for (const w of s.walls) this.wall(owner, w);
      return;
    }
    for (const c of s.clusters) this.thing(owner, this.library.fromFile('cluster') ? 'cluster' : 'house', Math.floor(c.variation * 97), c, 0.006);
    for (const d of s.dwellings) this.thing(owner, 'house', Math.floor(d.variation * 89), d, 0.006);
    if (s.fences.length > 0 && this.library.fromFile('fence')) for (const f of s.fences) this.fence(owner, f, s.stalls);
    else for (const w of s.walls) this.wall(owner, w);
    if (s.smithy && this.library.fromFile('smithy')) this.thing(owner, 'smithy', 0, s.smithy, 0.004);
    if (s.wares && this.library.fromFile('wares')) this.thing(owner, 'wares', 0, s.wares);
    if (this.library.fromFile('tent')) for (const t of s.tents) this.thing(owner, 'tent', Math.floor(t.variation * 31), t, 0.004);
    if (this.library.fromFile('stall')) for (const t of s.stalls) this.thing(owner, 'stall', Math.floor(t.variation * 37), t, 0.004);
    if (s.pen && this.library.fromFile('pen')) this.real(owner, 'pen', 0, s.pen.x, s.pen.y, -s.pen.rotation, s.pen.scale, 0.002, 'between');
  }

  /**
   * A field's bound: its runs of berm (render/berms.ts, made again whenever its pieces that lie clear of
   * the mist or the land under them change) with stones set in them in clumps, and on a ripe field,
   * sheaves.
   */
  private field(owner: string, index: number, look: FieldLook): void {
    const view = this.view;
    const pieces = clearPieces(fieldEdgeLayout(this.map, index), (x, z) => shownAt(this.map, view, x, z));
    const centre = worldCentre(index % this.map.cols, Math.floor(index / this.map.cols));
    const ground = (x: number, z: number): number => this.heights.at(x, z);
    const { geometry, fresh } = this.bermMeshes.get(index, pieces, ground, { x: centre.x, z: centre.y });
    let model = this.berms.get(index) ?? null;
    if (fresh || !this.berms.has(index)) {
      model = geometry ? { parts: [{ geometry, material: this.bermMaterial() }], metric: false, size: new Vector3(1, 1, 1), min: new Vector3() } : null;
      this.berms.set(index, model);
    }
    if (model) this.add(owner, model, this.compose(centre.x, 0, centre.y, 0, 1, 1, 1), null);
    for (const st of bermStones(pieces, index)) {
      const stone = this.library.get('stone', st.kind);
      if (!stone) break;
      this.add(owner, stone, this.compose(st.x, ground(st.x, st.z) + st.height * BERM_HEIGHT * BERM_SECTION.low * 0.4 - st.r * 0.35, st.z, st.turn, st.r * st.sx, st.r, st.r * st.sz), null);
    }
    if (look === 'ripe' && this.library.fromFile('sheaves')) for (const t of sheafLayout(this.map, index)) this.thing(owner, 'sheaves', 0, t, 0.001);
  }

  /** Each field's berm mesh, for what it was made from (berms.ts BermCache), and its model. */
  private readonly bermMeshes = new BermCache();
  private readonly berms = new Map<number, Model | null>();
  private bermMade: MeshStandardMaterial | null = null;

  /** The berms' one material: earth and grass in the vertices' colours, matt. */
  private bermMaterial(): MeshStandardMaterial {
    if (!this.bermMade) {
      this.bermMade = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
      this.bermMade.name = 'berm';
      patchObject(this.bermMade, 'berm', 0.3, null, true);
    }
    return this.bermMade;
  }

  /** Rocks, low stones, shrubs and lone conifers on open ground (art placement's scatter). */
  private scatter(owner: string, index: number): void {
    const places = scatterAt(this.map, index);
    if (places.length === 0) return;
    const files = this.library.fromFile('rock');
    for (const p of places) {
      if (p.kind === 'conifer') {
        this.loneTree(owner, p);
        continue;
      }
      if (p.kind === 'shrub' && this.library.fromFile('scrub')) {
        // Low scrub of the model set; turned only a little, as its sprigs face the map's camera.
        const model = this.library.get('scrub', Math.floor(p.variation * 997));
        if (!model) continue;
        const k = p.size * 2.2;
        const turn = ((p.rotation / (Math.PI * 2)) % 1) - 0.5;
        this.real(owner, model, 0, p.x, p.y, turn, k, 0.004, 'lowest', this.tint.setRGB(SCRUB_LIGHT, SCRUB_LIGHT, SCRUB_LIGHT));
        continue;
      }
      if (p.kind === 'shrub') {
        const shrub = this.library.get('hedge', 0);
        if (!shrub || !this.library.fromFile('hedge')) continue;
        // A short piece of hedge reads as one shrub: shortened along its length, kept in height.
        const s = M * p.size;
        const y = this.heights.lowest(p.x, p.y, 0.02) - 0.004;
        this.add(owner, shrub, this.compose(p.x, y, p.y, p.rotation, s * 0.9, s * 1.9, s * 1.8), this.tint.setRGB(0.92 + 0.16 * p.variation, 0.92 + 0.16 * p.variation, 0.92 + 0.16 * p.variation));
        continue;
      }
      if (p.kind === 'rock' && files) {
        this.real(owner, 'rock', Math.floor(p.variation * 5), p.x, p.y, p.rotation, p.size, 0.008);
        continue;
      }
      // Low stones: two or three small lumps (cheap; the model set's rocks are for the larger ones).
      const v = new Variation(p.seed);
      const n = v.int(2, 3);
      for (let i = 0; i < n; i++) {
        const stone = this.library.get('stone', v.int(0, 2));
        if (!stone) break;
        const r = 0.006 * p.size * v.range(0.7, 1.3);
        const x = p.x + v.range(-0.018, 0.018);
        const z = p.y + v.range(-0.018, 0.018);
        this.add(owner, stone, this.compose(x, this.heights.at(x, z) - r * 0.3, z, v.range(0, 6.28), r * 1.3, r, r * 1.1), null);
      }
    }
  }

  /**
   * The ground's dressing (art placement's coverAt): grass on open ground, ferns, mossy rocks and old
   * stumps on a forest's floor, reeds and pebbles on the river's banks. Thinned by the quality level
   * (`groundCover`), grass most. Each plant a little lighter or darker along its own ramp.
   */
  private cover(owner: string, index: number): void {
    if (!this.library.fromFile('grass') && !this.library.fromFile('fern') && !this.library.fromFile('reeds')) return;
    const share = this.quality.groundCover;
    const rest = Math.sqrt(share);
    const view = this.view;
    for (const p of coverAt(this.map, index, (hex) => shownHex(this.map, view, hex))) {
      const keep = (hashInts(Math.round(p.x * 4096), Math.round(p.y * 4096), 61) % 1000) / 1000;
      if (keep >= (p.kind === 'grass' ? share : rest)) continue;
      this.coverOne(owner, p);
    }
  }

  private coverOne(owner: string, p: CoverPlace): void {
    if (!this.library.fromFile(p.kind)) return;
    const pick = p.variation;
    // Grass of a hill is the dry patch (grass_patch_c); elsewhere one of the others, whatever their order.
    const variant = p.kind === 'grass' ? this.variantWhere('grass', (name) => name.includes(DRY_PATCH) === p.dry, pick) : Math.floor(pick * 997);
    const model = this.library.get(p.kind, variant);
    if (!model) return;
    const s = M * p.size;
    const plant = p.kind === 'grass' || p.kind === 'fern' || p.kind === 'reeds';
    const r = Math.max(model.size.x, model.size.z) * s * 0.3;
    const y = this.heights.lowest(p.x, p.y, r) - (p.kind === 'pebbles' ? 0.0015 : 0.003);
    const k = plant ? 0.9 + 0.2 * ((pick * 7.3) % 1) : 1;
    const tint = plant ? this.tint.setRGB(k, k, k) : null;
    if (tint && p.kind === 'grass') tint.setRGB(k * GRASS_LIGHT, k * GRASS_LIGHT, k * GRASS_LIGHT);
    this.add(owner, model, this.compose(p.x, y, p.y, -p.rotation, s, s, s), p.kind === 'scrub' ? this.tint.setRGB(SCRUB_LIGHT, SCRUB_LIGHT, SCRUB_LIGHT) : tint, undefined, p.kind === 'oldStump' ? 'oldStump' : undefined);
    if (p.kind === 'oldStump') this.stumpBlock(owner, 'oldStump', p.x, y, p.y, STUMPS.oldStump.side * s, STUMPS.oldStump.top * s);
  }

  /** A lone conifer on open ground: its natural crown, not narrowed to a stand's spacing. */
  private loneTree(owner: string, p: ScatterPlace): void {
    const v = new Variation(hashInts(p.seed, 29));
    // Lone trees are mostly of the narrow, cypress-like habit.
    const pine = v.next() < 0.3;
    const young = v.next() < 0.35;
    const kind: ModelKind = young && this.library.fromFile(pine ? 'pineYoung' : 'cypressYoung') ? (pine ? 'pineYoung' : 'cypressYoung') : pine ? 'pine' : 'cypress';
    const t: TreePlace = { x: p.x, y: p.y, height: p.size, crown: p.size * 0.22, lean: v.range(0, 0.1), leanToward: v.range(0, Math.PI * 2), habit: pine ? 'pine' : 'cypress', variation: p.variation, seed: p.seed };
    this.placeTree(owner, t, kind, Math.floor(v.next() * 1000), 1, false);
  }

  /** Share of pines in a forest: some forests are mostly cypresses, others mostly pines, by their region. */
  private pineShare(index: number): number {
    const region = this.map.hexes[index]?.region ?? '';
    let h = 0;
    for (let i = 0; i < region.length; i++) h = hashInts(h, region.charCodeAt(i));
    return 0.2 + 0.6 * ((h % 1000) / 1000);
  }

  private stand(owner: string, index: number, level: number): void {
    const view = this.view;
    const { trees, stumps } = standAt(this.map, index, Math.min(TIMBER_LEVELS - 1, level), (hex) => shownHex(this.map, view, hex));
    const share = this.quality.treeShare;
    const fuller = 1 / Math.pow(share, 0.35);
    const pines = this.pineShare(index);
    for (const t of trees) {
      // The thinning of the quality level keeps the trees at the wood's edge toward the camera, where
      // the fellers work (art/family.ts), and every tree of a wood nearly felled (art/placement.ts).
      if (!keptTree(trees, t, level, share)) continue;
      this.tree(owner, t, fuller, pines);
    }
    for (const s of stumps) this.stump(owner, s);
  }

  private tree(owner: string, t: TreePlace, fuller: number, pines: number): void {
    const v = new Variation(hashInts(t.seed, 23));
    const files = this.library.fromFile('pine') || this.library.fromFile('cypress');
    // With the model set, the forest's own mix of habits; the stand-ins keep the art's habit.
    const pine = files ? v.next() < pines : t.habit === 'pine';
    const young = files && v.next() < 0.12 && this.library.fromFile(pine ? 'pineYoung' : 'cypressYoung');
    const kind: ModelKind = young ? (pine ? 'pineYoung' : 'cypressYoung') : pine ? 'pine' : 'cypress';
    this.placeTree(owner, t, kind, Math.floor(v.next() * 1000), fuller, true, young);
  }

  /**
   * Places one tree. A model of the set stands at the layout's height; in a stand (`inStand`) its
   * crown is scaled to the stand's planting step, so neighbouring crowns just touch and a wood is
   * neither a gappy orchard nor one solid mass. Where the manifest lists a low-detail version
   * (`<model>_lod1`), it is placed too and shown beyond a distance, or always at the low level.
   */
  private placeTree(owner: string, t: TreePlace, kind: ModelKind, variant: number, fuller: number, inStand: boolean, young = false): void {
    const v = new Variation(hashInts(t.seed, 41));
    const model = this.library.get(kind, variant);
    if (!model) return;
    const y = this.heights.at(t.x, t.y) - 0.012;
    // Each tree its own shade, along the needles' own ramp (lighter or darker, never another hue).
    const k = 0.86 + 0.26 * t.variation;
    this.tint.setRGB(k, k, k);
    if (model.metric) {
      // Needles in a mass of crowns read darker than one tree alone: lift them a little along their ramp.
      this.tint.multiplyScalar(1.15);
      const sy = young ? M * v.range(0.9, 1.15) : t.height / (model.size.y * M) * M;
      const wide = Math.max(model.size.x, model.size.z) * sy;
      const want = inStand ? STAND_STEP * CROWN_FILL * fuller * (young ? 0.8 : 1) : wide;
      const sxz = sy * clamp(want / wide, 0.55, 1.15);
      // A cypress grows nearly straight: it leans a good deal less than a pine.
      const lean = t.lean * (kind === 'cypress' || kind === 'cypressYoung' ? 0.2 : 0.4);
      const m = this.compose(t.x, y, t.y, v.range(0, Math.PI * 2), sxz, sy, sxz, { angle: lean, toward: t.leanToward }).clone();
      const lod = this.library.lod(model);
      const coarse = this.quality.treeDetail === 'coarse';
      if (!lod || (coarse && !lod.fromFile)) {
        this.add(owner, model, m, this.tint);
        return;
      }
      // A core without its cards is darker than the whole crown: lift it along the same ramp.
      const far = this.add(owner, lod.model, m, lod.fromFile ? this.tint : this.tint.clone().multiplyScalar(1.5));
      if (coarse) return;
      const near = this.add(owner, model, m, this.tint);
      const entry: LodTree = { x: t.x, z: t.y, near, far, shown: 'near' };
      this.lodTrees.push(entry);
      this.showLod(entry, this.isNear(t.x, t.y) ? 'near' : 'far');
      return;
    }
    const spread = (t.crown / 0.2) * fuller;
    const m = this.compose(t.x, y, t.y, v.range(0, Math.PI * 2), spread, t.height * (0.96 + 0.08 * fuller - 0.04), spread, { angle: t.lean, toward: t.leanToward });
    this.add(owner, model, m, this.tint, { x: t.x, z: t.y, far: this.library.get(kind, variant, 'far') });
  }

  private showLod(t: LodTree, which: 'near' | 'far'): void {
    t.shown = which;
    for (const p of t.near) p.mesh.setVisibleAt(p.id, which === 'near');
    for (const p of t.far) p.mesh.setVisibleAt(p.id, which === 'far');
  }

  private stump(owner: string, s: StumpPlace): void {
    const model = this.library.get('stump', Math.floor(s.variation * 2));
    if (!model) return;
    const y = this.heights.at(s.x, s.y) - 0.004;
    if (model.metric) {
      const k = (2 * s.radius * 0.8) / (Math.max(model.size.x, model.size.z) * M);
      const sc = M * clamp(k, 0.4, 1.2);
      this.add(owner, model, this.compose(s.x, y, s.y, s.variation * 6.28, sc, sc, sc), null, undefined, 'stump');
      this.stumpBlock(owner, 'stump', s.x, y, s.y, STUMPS.stump.side * sc, STUMPS.stump.top * sc);
      return;
    }
    this.add(owner, model, this.compose(s.x, y, s.y, s.variation * 6.28, s.radius * 0.75, s.height, s.radius * 0.75), null, undefined, 'stump');
    this.stumpBlock(owner, 'stump', s.x, y, s.y, s.radius * 1.25, s.height);
  }

  private pile(owner: string, index: number, logs: number, rawTar: number): void {
    const p = pileLayout(this.map, index, logs, rawTar);
    if (p.logs) this.logs(owner, p.logs.x, p.logs.y, p.logs.count, p.logs.rotation, 0.14);
    if (p.tar) {
      const heap = this.library.get('tarHeap', 0);
      if (heap) {
        const k = clamp(0.5 + p.tar.lumps.length * 0.12, 0.6, 1.3);
        this.add(owner, heap, this.compose(p.tar.x, this.heights.at(p.tar.x, p.tar.y) - 0.002, p.tar.y, index * 1.3, M * k, M * k, M * k), null);
        return;
      }
      p.tar.lumps.forEach((l, i) => {
        const lump = this.library.get('tarLump', i % 3);
        if (lump) this.add(owner, lump, this.compose(l.x, this.heights.at(l.x, l.y) - l.r * 0.3, l.y, i * 1.7, l.r, l.r * 0.9, l.r * 0.95), null);
      });
    }
  }

  /** A tar seep's glossy film where the art paints the seep. */
  private seep(owner: string, index: number): void {
    const model = this.library.get('tarSeep', 0);
    const hex = this.map.hexes[index];
    if (!model || !hex) return;
    const c = worldCentre(hex.col, hex.row);
    const x = c.x + SEEP.x;
    const z = c.y + SEEP.y;
    const y = this.heights.at(x, z) - 0.004;
    this.add(owner, model, this.compose(x, y, z, 0, (2 * SEEP.rx * 0.9) / model.size.x, M, (2 * SEEP.ry * 0.9) / model.size.z), null);
  }

  /** A few rocks on a hill's flanks, never at its middle (where a figure stands), and now and then an outcrop. */
  private rocks(owner: string, index: number): void {
    const hex = this.map.hexes[index];
    if (!hex || !this.library.fromFile('rock')) return;
    const c = worldCentre(hex.col, hex.row);
    const v = new Variation(hashInts(hex.col, hex.row, 177));
    const n = v.int(1, 3);
    for (let i = 0; i < n; i++) {
      const a = v.range(0, Math.PI * 2);
      const r = v.range(0.17, 0.4);
      this.real(owner, 'rock', v.int(0, 9), c.x + Math.cos(a) * r, c.y + Math.sin(a) * r * 0.9, v.range(0, 6.28), v.range(0.9, 1.6), 0.006);
    }
    if (v.next() < 0.22 && this.library.fromFile('outcrop')) {
      const a = v.range(0, Math.PI * 2);
      this.real(owner, 'outcrop', 0, c.x + Math.cos(a) * 0.27, c.y + Math.sin(a) * 0.24, v.range(0, 6.28), v.range(0.8, 1.0), 0.012);
    }
  }

  // ----- Detail by distance -----

  private isNear(x: number, z: number): boolean {
    if (this.quality.treeDetail === 'coarse') return false;
    const n = this.nearAt;
    return n.r > 0 && Math.hypot(x - n.x, z - n.z) < n.r;
  }

  /** Trees within `radius` of a point get their close shape, the others their far one. Call when the camera moved. */
  setNear(x: number, z: number, radius: number): void {
    const before = this.nearAt;
    if (Math.abs(before.x - x) + Math.abs(before.z - z) < radius * 0.15 && Math.abs(before.r - radius) < radius * 0.15) return;
    this.nearAt = { x, z, r: radius };
    for (const t of this.trees) {
      if (t.near === undefined || t.far === undefined || t.x === undefined || t.z === undefined) continue;
      const want = this.isNear(t.x, t.z) ? t.near : t.far;
      if (t.mesh.getGeometryIdAt(t.id) !== want) t.mesh.setGeometryIdAt(t.id, want);
    }
    for (const t of this.lodTrees) {
      const want = this.isNear(t.x, t.z) ? 'near' : 'far';
      if (t.shown !== want) this.showLod(t, want);
    }
  }

  /**
   * Whether a batch casts a shadow. The trees' foliage cards never do: the dense core mass under them
   * throws nearly the same shadow at a third of the cost, and the shadow map is the costliest pass.
   * Far out (`fullShadows` false) small things (stones, rocks, shrubs, sheaves) stop casting too:
   * their shadows are a pixel or two there.
   */
  private casts(material: Material): boolean {
    if (this.quality.shadowMap <= 0) return false;
    if ((material as { alphaTest?: number }).alphaTest) return false;
    return this.fullShadows || !LIGHT_CASTERS.test(material.name);
  }

  setShadowDetail(full: boolean): void {
    if (full === this.fullShadows) return;
    this.fullShadows = full;
    for (const [material, b] of this.allBatches()) b.castShadow = this.casts(material);
  }

  /**
   * How much of the grass tufts stands (grassFade of the zoom): 1 up, 0 shrunk into the ground and not
   * drawn at all. Further out a tuft is a pixel or two, and a field of them reads as speckle, not as
   * grass; over the band between, the tufts shrink with the zoom rather than switch off in one frame.
   */
  setGrassFade(up: number): void {
    const v = Math.min(1, Math.max(0, up));
    if (v === this.grassUp) return;
    this.grassUp = v;
    grassUniform.value = v;
    for (const [material, b] of this.batches) if (CLOSE_ONLY.test(material.name)) b.visible = v > 0;
  }

  /** How much of the grass stands (setGrassFade; the shader reads the module's uniform). */
  private grassUp = 1;

  /**
   * How large a world unit is on screen, in CSS pixels: as their cut faces get small (stumpFade) the
   * stump models sink into the ground and the square blocks rise in their places. A batch moves as a
   * whole, shadow and all: no instance and no shader is touched.
   */
  setStumpFade(pxPerUnit: number): void {
    if (pxPerUnit === this.stumpPx) return;
    this.stumpPx = pxPerUnit;
    for (const kind of STUMP_BATCHES) for (const b of this.stumpBatches[kind].values()) this.sinkStumps(kind, b);
  }

  private sinkStumps(batch: StumpBatch, b: BatchedMesh): void {
    const block = batch === 'stumpBlock' || batch === 'oldStumpBlock';
    const { face, sink } = STUMPS[batch === 'stump' || batch === 'stumpBlock' ? 'stump' : 'oldStump'];
    const model = stumpFade(face * this.stumpPx);
    const up = block ? 1 - model : model;
    b.position.y = up === 1 ? 0 : (up - 1) * sink;
    b.visible = up > 0;
  }

  /** A stump's far stand-in: a square block, never turned, so that it stays a square on screen (the camera keeps north up). */
  private stumpBlock(owner: string, kind: StumpKind, x: number, y: number, z: number, side: number, height: number): void {
    // Its top is as light as what it stands in for: a felled tree's fresh cut, or an old stump's dark wood.
    const block = this.library.get('stumpBlock', kind === 'oldStump' ? 1 : 0);
    if (block) this.add(owner, block, this.compose(x, y, z, 0, side, height, side), null, undefined, `${kind}Block`);
  }

  /** What is drawn of the stumps now: the models, their far blocks, both (within the band), or '' where no stump stands. */
  get stumpsShown(): '' | 'models' | 'both' | 'blocks' {
    const drawn = (kinds: readonly StumpBatch[]): boolean => kinds.some((k) => [...this.stumpBatches[k].values()].some((b) => b.visible && b.instanceCount > 0));
    const models = drawn(['stump', 'oldStump']);
    const blocks = drawn(['stumpBlock', 'oldStumpBlock']);
    return models ? (blocks ? 'both' : 'models') : blocks ? 'blocks' : '';
  }

  /** CSS pixels per world unit (setStumpFade); a fresh layer starts with its stumps standing. */
  private stumpPx = Infinity;

  /** Every batch with its material, the stumps' own too. */
  private allBatches(): [Material, BatchedMesh][] {
    return [this.batches, ...STUMP_BATCHES.map((k) => this.stumpBatches[k])].flatMap((m) => [...m]);
  }

  private fullShadows = true;

  setQuality(quality: Quality, view: GroundView | null): void {
    const rebuild = quality.treeShare !== this.quality.treeShare || quality.treeDetail !== this.quality.treeDetail || quality.groundCover !== this.quality.groundCover;
    this.quality = quality;
    for (const [material, b] of this.allBatches()) b.castShadow = this.casts(material);
    if (rebuild && view) {
      this.built.clear();
      this.nearAt = { x: 0, z: 0, r: -1 };
      this.update(view, this.looks);
    }
  }

  /** Where every instance stands (scene x, z), for tests. */
  positions(): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (const list of this.owners.values()) {
      for (const p of list) {
        p.mesh.getMatrixAt(p.id, this.m);
        out.push({ x: this.m.elements[12] as number, z: this.m.elements[14] as number });
      }
    }
    return out;
  }

  /** Numbers for the report. */
  stats(): { instances: number; batches: number } {
    let instances = 0;
    for (const list of this.owners.values()) instances += list.length;
    return { instances, batches: this.allBatches().length };
  }

  dispose(): void {
    for (const [, b] of this.allBatches()) b.dispose();
    this.batches.clear();
    for (const k of STUMP_BATCHES) this.stumpBatches[k].clear();
    this.owners.clear();
    // The posed tools' geometries are this layer's own (the library keeps the model set's).
    for (const g of this.toolGeometries) g.dispose();
    this.toolGeometries.length = 0;
    this.tools.clear();
    this.bermMeshes.clear();
    this.berms.clear();
    this.bermMade?.dispose();
    this.bermMade = null;
  }

  /** The hex a point stands on (for tests). */
  hexAt(x: number, z: number): number {
    return hexAtPoint(this.map, x, z);
  }
}
