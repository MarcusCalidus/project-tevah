/**
 * The ark and the gear of the building ground, from the art agent's ark kit (tools/blender/
 * ark_build.py and models_ark_gear.py; the contract is the docstring of ark_build.py). Which node of
 * the kit stands where, and what gear and work goes on, comes from the view through art/ark.ts
 * (`arkPlan`, `siteWork`); this layer only loads the kit and places its nodes.
 *
 * Detail by distance: bays near the camera's focus get the full files, the rest the low-detail
 * `*_lod1` files (same node names and origins); at the low quality level every bay is low detail.
 * At the far zooms (from the same zoom at every quality level) the far stand-ins of `ark_far.glb` take the place of
 * every finished part they show. Inside
 * parts that later steps hide from every reachable view are not placed at all (art/ark.ts). All of it
 * is a few batched meshes, one per material, each instance culled on its own.
 *
 * While the outer coat is laid, its step is cut back to the coat's front in the bays the front reaches
 * (art/ark.ts `coatEnds`, `trimCoat`): each course of planking ends its coat at one of its own joints,
 * at every level of detail and from every zoom, as a few small meshes of their own beside the batches.
 *
 * A deck is laid bay by bay (step 26d): the bay at its front shows the floor toward the laid bays, its
 * first step and the west half of the second, or in a mirrored bay that half of the second alone
 * (art/ark.ts `HALF_LO`, `HALF_HI`, `shownNodes`). Each deck's second step of the four bay files is also cut
 * into its two halves once, when the kit loads (`halfGeometry`); they are kit geometry like any node.
 *
 * The ark grows by what changed (`grow`, step 25a): it takes a plain input (the design and the
 * stages' progress: `ArkInput`, which either engine's view gives through `arkInputOf`), works out the
 * pieces a fresh build would place, and places or takes away only those that differ; everything else
 * keeps its instances, and nothing of the kit is built again (a trimmed coat's front only where its
 * cut moved). A piece set while the player watches comes up in place over ARK_FADE_S by a hashed
 * alpha (no movement, no blending: each pixel is there or not), its shadow with it; what it hides
 * goes once it is up, and goes on coming up until then, so that nothing shown ever goes back (the
 * coat's front, cut further along every few tenths of a second, lays each new cut over the last).
 * All of it stands at once: the first ark after the kit came in (a page opened), after `standNext`
 * (a game loaded, a new campaign, a return to an earlier year: the controller says so), a step back
 * or a change of the design, more than FADE_MOST new pieces at once, and for reduced motion or a
 * still map.
 *
 * The finished ark is mostly tar: its material is a touch warmer than the raw tar of a seep (the
 * palette's tar mixed towards its earth). At medium and high its surface (tarcoat.ts) has darker pitch
 * in the seams between the courses and at the planks' joints, a tone and a dull gloss of its own for
 * every plank, brush strokes and a slight swell of each plank that the low sun slides over, so the hull
 * reads as worked wood under a coat, not as a black slab. The low level keeps the plain coat (no extra
 * frame time).
 */

import { BatchedMesh, BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, MeshDepthMaterial, Quaternion, Vector3, Vector4 } from 'three';
import type { Camera, Material, MeshStandardMaterial, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { arkPlan, COAT_STRIDE, coatEnds, courseJoints, HALF_HI, HALF_LO, halfAt, halved, siteWork, stepNode, trimCoat } from '../art/ark.ts';
import { siteFor } from '../art/family.ts';
import { rebound } from './bounds.ts';
import type { PlannedOrders } from '../art/family.ts';
import type { ArkPiece, ArkPlan, ArkView, CoatCuts, CoatFront, CourseJoints, GearKind, SiteBusy, SiteWork } from '../art/ark.ts';
import type { GroundView } from '../art/ground-view.ts';
import { mix, PALETTE, srgbToLinear } from '../art/palette.ts';
import type { GameMap, PlayerView, RtView } from '../sim/index.ts';
import type { Catalog, TextureStore } from './assets.ts';
import { dressMaterial } from './assets.ts';
import type { HeightGrid } from './heights.ts';
import type { HullBox } from './camera.ts';
import { batchable, partsOf } from './modelfiles.ts';
import type { ModelPart } from './models.ts';
import type { Quality } from './quality.ts';
import { addTarSeams, copyTarSeams, patchTarCoat, setTarSurface, tarAcross, tarOrigin } from './tarcoat.ts';
import { evenFloor, shiftGrain } from './arkfloor.ts';
import { matchUpColour, roofTone } from './arkroof.ts';
import { capShine } from './shaders.ts';

/** Metres to world units: a hex is 20 m across. */
const M = 1 / 20;
/** How far the roof's lip and the coat reach out past the hull's sides and ends (world units). */
const HULL_LIP = 0.03;

/**
 * The ceiling on the sun's glint off the ark's coat of tar and its timber (shaders.ts `capShine`, the
 * river's ceiling `WATER_GLINT`): looking towards the sun the roof and the hull no longer wash out
 * pale grey (step 26n; the sweep of 2026-12-15, complete, yaw 135). With the sun behind the camera
 * the glint stays far under it and the look is as before.
 */
export const ARK_GLINT = 0.08;
/**
 * The materials whose glint is eased, by name. The kit shares one material per name between the bay
 * files and the gear files (`loadKit`), so the gear drawn with them is eased too: the scaffolds, the
 * chips, the climbing pole, the hewing log and the ends of the beam and plank stacks. A dwelling's
 * material of the same name is another instance and is left as it is.
 */
export const ARK_SHINE: ReadonlySet<string> = new Set(['tar_coat', 'wood_adzed', 'wood_end']);

/** Eases the sun's glint off one of the ark's materials (ARK_SHINE) under ARK_GLINT; others are left as they are. */
export function shineArk(material: Material): void {
  if (ARK_SHINE.has(material.name)) capShine(material, ARK_GLINT);
}

/** The kit's files. */
export const ARK_FILES = { mid: 'ark_bay_mid', end: 'ark_bay_end', far: 'ark_far' } as const;
const LOW = '_lod1';
/** The gear's files by kind (the staging by level). */
export const GEAR_FILES: Readonly<Record<Exclude<GearKind, 'scaffold'>, string>> = {
  beamStack: 'ark_beam_stack',
  plankStack: 'ark_plank_stack',
  tarPot: 'ark_tar_pot',
  chips: 'ark_chips',
  hewing: 'ark_hewing',
  climbPole: 'ark_climb_pole',
};
const SCAFFOLD_FILE = (level: number): string => `ark_scaffold_${level}`;

/** How far the hull's tar is mixed from the palette's tar towards its earth, and how much more of the sky it takes. */
const TAR_WARMTH = 0.45;
const TAR_SKY = 2.6;
/**
 * The tar's tone where the sky's picture does not light the scene (the low level; lighting.ts), as a
 * share of its tone where it does. The low level's sun and fill are stronger (lighting.ts LOW_RAISE)
 * and the sun lies on the wall towards the viewer there too, so the tar takes its light like the
 * timbers round it; this keeps it as much darker than the land and the timbers as at the high level.
 */
const TAR_WITHOUT_SKY = 0.85;

/**
 * From this zoom on the far stand-ins are used (index.ts: where trees turn to their low-detail shapes),
 * at every quality level: below it the low level draws the low-detail ark (under 7,000 triangles for
 * the commanded design), so a phone shows the ark's build and not a plain box at the opening view.
 */
export const ARK_FAR_FROM = 0.68;

/** Which set of instances a piece belongs to. */
type Set3 = 'full' | 'low' | 'far';

/**
 * What the ark is drawn from: the design and each stage with its progress (amount, built, finished)
 * and the stage being built. Plain data that the season engine's view (`PlayerView`) and the engine
 * in ticks' view (`RtView`) both hold as it is (`arkInputOf`).
 */
export type ArkInput = ArkView;

/** The ark's input from either engine's view. */
export function arkInputOf(view: Pick<PlayerView | RtView, 'design' | 'stages' | 'currentStage'>): ArkInput {
  return { design: view.design, stages: view.stages, currentStage: view.currentStage };
}

/** How long a piece set while the player watches takes to come up, seconds (CONTRIBUTING section 4: nothing brightens faster than 0.4 s). */
export const ARK_FADE_S = 0.45;
/**
 * More new pieces than this at full detail in one change is a jump (a load, a fixture, a season's
 * work told at once): they stand at once. One unit of work places at most a few (a step of the rooms
 * on every storey, a coat's front in the bays it reaches).
 */
export const FADE_MOST = 8;

/** Whether `next` lies behind `last`: a stage built less or no longer finished, or another design (a return, a failure, a change of the design). */
export function steppedBack(last: ArkInput, next: ArkInput): boolean {
  if (last.design !== next.design && JSON.stringify(last.design) !== JSON.stringify(next.design)) return true;
  for (const s of next.stages) {
    const o = last.stages.find((x) => x.stage === s.stage);
    if (!o) return true;
    if (s.built < o.built - 1e-9 || (o.finished && !s.finished) || s.amount !== o.amount) return true;
  }
  return last.stages.length !== next.stages.length;
}

/** Whether two lists of pieces place the same nodes at the same places. */
function samePieces(a: readonly ArkPiece[], b: readonly ArkPiece[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i] as ArkPiece;
    const q = b[i] as ArkPiece;
    if (p.node !== q.node || p.bay !== q.bay || p.file !== q.file || p.mirror !== q.mirror || p.x !== q.x || p.y !== q.y || p.sx !== q.sx || p.sy !== q.sy || p.sz !== q.sz) return false;
  }
  return true;
}

/** Whether two plans place the same pieces (the coat's front aside, whose cuts are compared on their own). */
function samePlan(a: ArkPlan | null, b: ArkPlan | null): boolean {
  if (!a || !b) return a === b;
  if (a.shape.west !== b.shape.west || a.shape.rowY !== b.shape.rowY || !samePieces(a.pieces, b.pieces) || !samePieces(a.far, b.far)) return false;
  if (!a.coat || !b.coat) return a.coat === b.coat;
  return a.coat.node === b.coat.node && a.coat.first === b.coat.first && a.coat.count === b.coat.count && samePieces(a.coat.pieces, b.coat.pieces);
}

/** Whether the coat's front ends every course at the same place in every bay it reaches. */
function sameCuts(a: Map<number, CoatCuts> | null, b: Map<number, CoatCuts> | null): boolean {
  if (!a || !b) return a === b;
  if (a.size !== b.size) return false;
  const same = (x: readonly number[], y: readonly number[]): boolean => x.length === y.length && x.every((v, i) => v === y[i]);
  for (const [bay, c] of a) {
    const d = b.get(bay);
    if (!d || !same(c.south, d.south) || !same(c.north, d.north)) return false;
  }
  return true;
}

/** A piece a fresh build places: its set, the kit's node and where, and for the coat's front its cuts. */
interface Wanted {
  readonly set: Set3;
  readonly piece: ArkPiece;
  readonly low: boolean;
  readonly base: number;
  readonly rowY: number;
  readonly cuts: CoatCuts | null;
  readonly front: CoatFront | null;
}

/** A piece as placed: its instances in the batches, or a trimmed coat's meshes of its own. */
interface Live {
  readonly set: Set3;
  readonly bay: number;
  readonly placed: Placed[];
  readonly meshes: Mesh[];
  /** How far it has come up, 0 to 1. */
  alpha: number;
  /**
   * While it waits to go: the keys of the pieces that hide it, which came up with it (it goes once
   * each of them is up or gone); null while it stays.
   */
  waits: string[] | null;
}

let fadeDepthMaterial: MeshDepthMaterial | null = null;
/**
 * The shadow of a batch with a piece that comes up: the depth material three.js uses, with each
 * instance's alpha (its colour's) dropping a share of its pixels, so the shadow comes up with the
 * piece. One for all batches, made once.
 */
function fadeDepth(): MeshDepthMaterial {
  if (fadeDepthMaterial) return fadeDepthMaterial;
  const m = new MeshDepthMaterial();
  m.name = 'ark-fade-depth';
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vArkFade;')
      .replace('#include <batching_vertex>', '#include <batching_vertex>\n#ifdef USE_BATCHING_COLOR\n\tvArkFade = getBatchingColor( getIndirectIndex( gl_DrawID ) ).a;\n#else\n\tvArkFade = 1.0;\n#endif');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vArkFade;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n\tif ( vArkFade < 1.0 && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) >= vArkFade ) discard;');
  };
  m.customProgramCacheKey = () => 'ark-fade-depth';
  fadeDepthMaterial = m;
  return m;
}

/**
 * The depth material of a trimmed coat piece while it comes up: its own alpha as a uniform (it is a
 * mesh of its own, not in a batch), discarded by the same screen hash as `fadeDepth`.
 */
function trimFadeDepth(): MeshDepthMaterial {
  const m = new MeshDepthMaterial();
  m.name = 'ark-trim-fade-depth';
  const fade = { value: 0 };
  m.userData['arkFade'] = fade;
  m.onBeforeCompile = (shader) => {
    shader.uniforms['arkFade'] = fade;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float arkFade;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n\tif ( arkFade < 1.0 && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) >= arkFade ) discard;');
  };
  m.customProgramCacheKey = () => 'ark-trim-fade-depth';
  return m;
}

type NodeParts = Map<string, ModelPart[]>;

interface Kit {
  /** By file key ('mid', 'end', with '~' for the mirrored copy and LOW for the low detail) and node. */
  readonly bays: Map<string, NodeParts>;
  readonly far: NodeParts;
  readonly gear: Map<string, ModelPart[]>;
}

interface Placed {
  readonly mesh: BatchedMesh;
  readonly id: number;
}

/**
 * A coat step's geometry cut back to the coat's front (art/ark.ts `trimCoat`), as a geometry of its
 * own (position, normal, uv, colour), or null when nothing is left.
 */
export function trimCoatGeometry(geo: BufferGeometry, cuts: CoatCuts, first: number, count: number): BufferGeometry | null {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  const col = geo.getAttribute('color');
  const index = geo.index;
  const vertex = (t: number, k: number): number[] => {
    const i = index ? index.getX(t * 3 + k) : t * 3 + k;
    return [
      pos.getX(i),
      pos.getY(i),
      pos.getZ(i),
      nor ? nor.getX(i) : 0,
      nor ? nor.getY(i) : 1,
      nor ? nor.getZ(i) : 0,
      uv ? uv.getX(i) : 0,
      uv ? uv.getY(i) : 0,
      col ? col.getX(i) : 1,
      col && col.itemSize > 1 ? col.getY(i) : 1,
      col && col.itemSize > 2 ? col.getZ(i) : 1,
      col && col.itemSize > 3 ? col.getW(i) : 1,
    ];
  };
  const out = trimCoat((index ? index.count : pos.count) / 3, vertex, cuts, first, count);
  if (out.length === 0) return null;
  const n = out.length / COAT_STRIDE;
  const attr = (from: number, size: number): BufferAttribute => {
    const a = new Float32Array(n * size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) a[i * size + k] = out[i * COAT_STRIDE + from + k] as number;
    return new BufferAttribute(a, size);
  };
  const g = new BufferGeometry();
  g.setAttribute('position', attr(0, 3));
  g.setAttribute('normal', attr(3, 3));
  g.setAttribute('uv', attr(6, 2));
  g.setAttribute('color', attr(8, 4));
  copyTarSeams(g, geo);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * The triangles of a node's geometry (indexed, as `batchable` leaves it) whose middle lies in one half
 * of the node's own frame (art/ark.ts `halfAt`), as a geometry of their own with only the vertices
 * they use; null when none does.
 */
export function halfGeometry(geo: BufferGeometry, half: string): BufferGeometry | null {
  const pos = geo.getAttribute('position');
  const index = geo.index;
  const count = index ? index.count : pos.count;
  const at = (k: number): number => (index ? index.getX(k) : k);
  const keep: number[] = [];
  for (let t = 0; t + 2 < count; t += 3) {
    const x = (pos.getX(at(t)) + pos.getX(at(t + 1)) + pos.getX(at(t + 2))) / 3;
    if (halfAt(x) === half) keep.push(at(t), at(t + 1), at(t + 2));
  }
  if (keep.length === 0) return null;
  const remap = new Map<number, number>();
  const order: number[] = [];
  const tris = keep.map((v) => {
    let n = remap.get(v);
    if (n === undefined) {
      n = order.length;
      remap.set(v, n);
      order.push(v);
    }
    return n;
  });
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(geo.attributes)) {
    const src = a as BufferAttribute;
    const Kind = src.array.constructor as new (n: number) => typeof src.array;
    const array = new Kind(order.length * src.itemSize);
    order.forEach((v, i) => {
      for (let k = 0; k < src.itemSize; k++) array[i * src.itemSize + k] = src.array[v * src.itemSize + k] as number;
    });
    g.setAttribute(name, new BufferAttribute(array, src.itemSize, src.normalized));
  }
  g.setIndex(new BufferAttribute(new Uint32Array(tris), 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** A node's parts in its own frame (without the node's translation: the plan sets the position). */
function nodesOf(root: Object3D): NodeParts {
  const out: NodeParts = new Map();
  for (const child of [...root.children]) {
    child.removeFromParent();
    child.position.set(0, 0, 0);
    out.set(child.name, partsOf(child));
  }
  return out;
}

/** A copy mirrored along x (the kit's east end bay, and every bay east of the entrance's bay), its faces turned the right way round again. */
function mirrorGeometry(geo: BufferGeometry): BufferGeometry {
  const g = geo.clone();
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setX(i, -pos.getX(i));
  const nor = g.getAttribute('normal');
  if (nor) for (let i = 0; i < nor.count; i++) nor.setX(i, -nor.getX(i));
  const index = g.index;
  if (index) {
    const a = Array.from(index.array);
    for (let i = 0; i + 2 < a.length; i += 3) {
      const t = a[i + 1] as number;
      a[i + 1] = a[i + 2] as number;
      a[i + 2] = t;
    }
    g.setIndex(new BufferAttribute(new Uint32Array(a), 1));
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export class ArkLayer {
  readonly group = new Group();
  private readonly map: GameMap;
  private heights: HeightGrid;
  private quality: Quality;
  private kit: Kit | null = null;
  private readonly batches = new Map<Material, BatchedMesh>();
  private readonly geometryIds = new Map<BufferGeometry, number>();
  private readonly materials: Material[] = [];
  /** Every piece placed, by what and where it is (`wanted`). */
  private readonly live = new Map<string, Live>();
  /** Pieces coming up, and pieces waiting to go once those are up (by key). */
  private readonly fading = new Set<string>();
  private readonly leaving = new Set<string>();
  /** The alpha a trimmed coat's vertices had before it came up. */
  private readonly ownAlpha = new WeakMap<Mesh, Float32Array>();
  /** Seconds of coming up so far (step); a still map's clock does not run. */
  private clock = 0;
  private still = false;
  /** An ark has been grown since the kit came in: the next change may come up, the first stands at once. */
  private primed = false;
  private input: ArkInput | null = null;
  private trimMade = 0;
  /** The keys of the pieces wanted, in the order a fresh build places them, and each instance's place in that order, by batch. */
  private order: string[] = [];
  private readonly rank = new Map<BatchedMesh, Int32Array>();
  /** What the ark was last grown to: the plan, its base and the coat front's cuts. */
  private grown: { plan: ArkPlan | null; base: number; cuts: Map<number, CoatCuts> | null } | null = null;
  /** Pieces that began to come up since the last step (their first step is one frame's at most). */
  private readonly fresh = new Set<string>();
  /** The gear's orders as last given (`update`, `updateGear`). */
  private orders: PlannedOrders | null = null;
  /** The trimmed coat's own depth materials (its shadow fades with it), by mesh. */
  private readonly trimDepth = new WeakMap<Mesh, MeshDepthMaterial>();
  /** Each geometry of the kit by its file and node (for `drawn`), and the material it is drawn with. */
  private readonly labels = new WeakMap<BufferGeometry, string>();
  private readonly materialOf = new Map<BufferGeometry, Material>();
  private readonly tint = new Vector4(1, 1, 1, 1);
  private readonly joints = new Map<string, { south: CourseJoints; north: CourseJoints }>();
  private gearPlaced: Placed[] = [];
  private plan: ArkPlan | null = null;
  private site: SiteWork | null = null;
  private view: PlayerView | null = null;
  private far = false;
  private near: { x: number; z: number; r: number } = { x: 0, z: 0, r: -1 };
  private nearBays = new Set<number>();
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();

  constructor(map: GameMap, heights: HeightGrid, quality: Quality) {
    this.map = map;
    this.heights = heights;
    this.quality = quality;
    this.group.name = 'ark';
  }

  // ----- Loading -----

  /**
   * Loads the kit and the gear (the files the catalog lists). Materials of one name are shared,
   * dressed with their textures and prepared by `prepare` as every other model's. A file that fails
   * is left out: without the bays there is no ark, only the pegged outline.
   */
  async load(catalog: Catalog, store: TextureStore, prepare: (material: Material, mean: number | null) => void): Promise<void> {
    const loader = new GLTFLoader();
    const file = async (name: string): Promise<Object3D | null> => {
      const url = catalog.models.get(name);
      if (!url) return null;
      try {
        return (await loader.loadAsync(url)).scene;
      } catch {
        return null;
      }
    };
    await this.loadKit(file, async (material) => {
      const d = await dressMaterial(material, store);
      this.tune(material);
      prepare(material, d ? d.mean : null);
      if (material.name === 'tar_coat') patchTarCoat(material, this.quality.name !== 'low');
      shineArk(material);
      material.needsUpdate = true;
    });
  }

  /**
   * Takes the kit from `file` (a file's scene by name, or null where there is none) and dresses each
   * shared material once with `dress`. `load` reads the files from the catalog; the unit tests read
   * them from `assets/models` without textures.
   */
  async loadKit(file: (name: string) => Promise<Object3D | null>, dress: (material: Material) => Promise<void>): Promise<void> {
    const shared = new Map<string, Material>();
    const dressing: Promise<void>[] = [];
    // The coat's faces are measured once (tarcoat.ts); `banded`: the file draws several courses as one face.
    const share = (parts: ModelPart[], banded = false): ModelPart[] =>
      parts.map((p) => {
        const name = p.material.name || p.material.uuid;
        let m = shared.get(name);
        if (!m) {
          m = p.material;
          shared.set(name, m);
          const material = m;
          dressing.push(dress(material));
        } else if (m !== p.material) p.material.dispose();
        const geometry = batchable(p.geometry);
        if (m.name === 'tar_coat') addTarSeams(geometry, banded);
        return { geometry, material: m };
      });
    const bays = new Map<string, NodeParts>();
    const jobs: Promise<void>[] = [];
    for (const key of ['mid', 'end'] as const) {
      for (const low of ['', LOW]) {
        jobs.push(
          file(ARK_FILES[key] + low).then((scene) => {
            if (!scene) return;
            const nodes = nodesOf(scene);
            const plain: NodeParts = new Map();
            const mirror: NodeParts = new Map();
            for (const [node, parts] of nodes) plain.set(node, share(parts, low === LOW));
            // The floors' pieces take tones close round each floor's mean (arkfloor.ts): the bottom, and
            // each deck with both its steps. The low-detail files draw a floor in one tone already.
            if (low === '') {
              const planks = (node: string): BufferGeometry[] => (plain.get(node) ?? []).filter((p) => p.material.name === 'wood_adzed').map((p) => p.geometry);
              // Each piece's grain slides by a length of its own, so the texture's tile does not show (arkfloor.ts shiftGrain).
              shiftGrain(evenFloor(planks('frame_1')));
              for (let k = 1; plain.has(`deck${k}_1`); k++) shiftGrain(evenFloor([...planks(`deck${k}_1`), ...planks(`deck${k}_2`)]));
            }
            for (const [node, own] of [...plain]) {
              // A deck's second step also as its two halves (art/ark.ts `HALF_LO`, `HALF_HI`).
              if (halved(node)) {
                for (const half of [HALF_LO, HALF_HI]) {
                  const cut = own.flatMap((p) => {
                    const geometry = halfGeometry(p.geometry, half);
                    return geometry ? [{ geometry, material: p.material }] : [];
                  });
                  if (cut.length > 0) plain.set(node + half, cut);
                }
              }
            }
            for (const [node, own] of plain) {
              mirror.set(
                node,
                own.map((p) => ({ geometry: mirrorGeometry(p.geometry), material: p.material })),
              );
            }
            for (const [node, parts] of plain) parts.forEach((p, i) => this.labels.set(p.geometry, `${key}${low}|${node}|${i}`));
            for (const [node, parts] of mirror) parts.forEach((p, i) => this.labels.set(p.geometry, `${key}~${low}|${node}|${i}`));
            bays.set(key + low, plain);
            bays.set(`${key}~${low}`, mirror);
          }),
        );
      }
    }
    let far: NodeParts = new Map();
    jobs.push(
      file(ARK_FILES.far).then((scene) => {
        if (!scene) return;
        far = new Map([...nodesOf(scene)].map(([n, parts]) => [n, share(parts, true)]));
        for (const [node, parts] of far) parts.forEach((p, i) => this.labels.set(p.geometry, `far|${node}|${i}`));
      }),
    );
    const gear = new Map<string, ModelPart[]>();
    const gearNames = [...Object.values(GEAR_FILES), ...[1, 2, 3, 4].map(SCAFFOLD_FILE)];
    for (const name of gearNames) {
      jobs.push(
        file(name).then((scene) => {
          if (!scene) return;
          const parts = share(partsOf(scene));
          parts.forEach((p, i) => this.labels.set(p.geometry, `${name}|${i}`));
          gear.set(name, parts);
        }),
      );
    }
    await Promise.all(jobs);
    // The roof's coat in the low-detail and far files takes the near roof's tone (arkroof.ts): the middle
    // bay's, else the end bay's, else the tone as measured.
    const coat = (parts: NodeParts | undefined, near: boolean): BufferGeometry[] =>
      [...(parts ?? new Map<string, ModelPart[]>())].filter(([node]) => (near ? node === 'roof_tar' : node.startsWith('roof_tar') || node === 'far_roof_tar')).flatMap(([, list]) => list.filter((p) => p.material.name === 'tar_coat').map((p) => p.geometry));
    matchUpColour(
      roofTone(coat(bays.get('mid'), true), coat(bays.get('end'), true)),
      [...[...bays].filter(([key]) => key.endsWith(LOW)).flatMap(([, parts]) => coat(parts, false)), ...coat(far, false)],
    );
    await Promise.all(dressing);
    this.materials.push(...shared.values());
    this.kit = { bays, far, gear };
    this.primed = false;
    this.grown = null;
    // The newest ark input, whoever gave it (`setView`'s view or a later `setArk`), and the gear of the last view.
    if (this.input) this.grow(this.input);
    if (this.view) this.updateGear(this.view, this.orders);
    else if (this.busyGround) this.setGear(this.busyGround.ground, this.busyGround.busy);
  }

  /** The tar of the hull: a touch warmer than raw tar; its gloss is set plank by plank (tarcoat.ts). */
  private tune(material: Material): void {
    const m = material as MeshStandardMaterial;
    if (m.name !== 'tar_coat' || !('roughness' in m)) return;
    const raw = PALETTE.tar.base;
    const warm = mix(raw, PALETTE.earth.base, TAR_WARMTH);
    const ch = (c: number, s: number): number => srgbToLinear(((c >> s) & 0xff) / 255);
    // The vertex colours carry the tar's own tone: the material's colour shifts it towards the warmer one.
    this.tarTone = new Color(ch(warm, 16) / ch(raw, 16), ch(warm, 8) / ch(raw, 8), ch(warm, 0) / ch(raw, 0));
    this.tar = m;
    m.color = this.tarTone.clone().multiplyScalar(TAR_WITHOUT_SKY + (1 - TAR_WITHOUT_SKY) * this.skyShare);
    m.roughness = 0.45;
    m.metalness = 0;
    // The sky lights the coat a little more than it lights raw wood, as it would a glossy coat.
    m.envMapIntensity = TAR_SKY;
  }

  private tar: MeshStandardMaterial | null = null;
  private tarTone = new Color(1, 1, 1);
  private skyShare = 1;

  /**
   * How much of the sky's environment lights the scene (0 to 1; lighting.ts fades it in and out).
   * Where it does not (the low level), the tar's tone is set to TAR_WITHOUT_SKY of its own, in step
   * with the fade.
   */
  setSkyLit(share: number): void {
    const k = Math.min(1, Math.max(0, share));
    if (k === this.skyShare) return;
    this.skyShare = k;
    if (this.tar) this.tar.color.copy(this.tarTone).multiplyScalar(TAR_WITHOUT_SKY + (1 - TAR_WITHOUT_SKY) * k);
  }

  // ----- Batches -----

  private batch(material: Material): BatchedMesh {
    let b = this.batches.get(material);
    if (!b) {
      // Every geometry of this material, once: the batch holds them all from the start.
      let verts = 0;
      let index = 0;
      const seen = new Set<BufferGeometry>();
      const count = (parts: readonly ModelPart[]): void => {
        for (const p of parts) {
          if (p.material !== material || seen.has(p.geometry)) continue;
          seen.add(p.geometry);
          verts += p.geometry.getAttribute('position').count;
          index += p.geometry.index?.count ?? 0;
        }
      };
      const kit = this.kit;
      if (kit) {
        for (const nodes of kit.bays.values()) for (const parts of nodes.values()) count(parts);
        for (const parts of kit.far.values()) count(parts);
        for (const parts of kit.gear.values()) count(parts);
      }
      b = new BatchedMesh(512, Math.max(verts, 64), Math.max(index, 64), material);
      b.castShadow = this.quality.shadowMap > 0;
      b.receiveShadow = true;
      // Drawn in the order a fresh build would have placed the instances (`reorder`), whatever ids they
      // got: where two faces lie at one depth, the same one shows as after a rebuild.
      b.sortObjects = true;
      const batch = b;
      b.customSort = (list) => {
        const rank = this.rank.get(batch);
        // Each item also carries its instance's id (three.js's typings leave it out).
        const id = (item: object): number => (item as { index?: number }).index ?? 0;
        if (rank) list.sort((x, y) => (rank[id(x)] ?? 0) - (rank[id(y)] ?? 0));
      };
      b.perObjectFrustumCulled = true;
      b.name = `ark-${material.name || material.uuid.slice(0, 6)}`;
      this.batches.set(material, b);
      this.group.add(b);
    }
    return b;
  }

  private place(parts: readonly ModelPart[], matrix: Matrix4, visible: boolean, alpha = 1): Placed[] {
    const out: Placed[] = [];
    for (const part of parts) {
      const mesh = this.batch(part.material);
      let gid = this.geometryIds.get(part.geometry);
      if (gid === undefined) {
        gid = mesh.addGeometry(part.geometry);
        this.geometryIds.set(part.geometry, gid);
        this.materialOf.set(part.geometry, part.material);
      }
      if (mesh.instanceCount >= mesh.maxInstanceCount) mesh.setInstanceCount(Math.ceil(mesh.maxInstanceCount * 1.6));
      const id = mesh.addInstance(gid);
      mesh.setMatrixAt(id, matrix);
      // The colour's alpha is the piece's share come up (a freed id keeps the alpha it last had).
      mesh.setColorAt(id, this.tint.set(1, 1, 1, alpha));
      mesh.setVisibleAt(id, visible);
      out.push({ mesh, id });
    }
    return out;
  }

  // ----- Growing from what is built -----

  /**
   * Brings the ark and the gear in line with a view: the ark as `grow`, the gear placed again when it
   * changed. The view is the whole state: its stages win over an earlier `grow` (the map's `setArk`),
   * also when they are older.
   */
  update(view: PlayerView, orders: PlannedOrders | null = null): void {
    this.grow(arkInputOf(view));
    this.updateGear(view, orders);
  }

  /**
   * Brings only the gear in line with a view and the orders (a new plan): the ark's progress stays as
   * it was last grown, which may be later than the view's (a `setArk` after it).
   */
  updateGear(view: PlayerView, orders: PlannedOrders | null = null): void {
    this.view = view;
    this.orders = orders;
    this.busyGround = null;
    // The gear follows the work and the stocks, and a station stands while someone is ordered to it.
    this.placeGear(siteFor(this.map, view, orders));
  }

  /**
   * The game in real time (step 25b): the gear for a ground and the stations someone works at in the
   * view (render/rt-poses.ts `busy`). The layout is found by its key (art/ark.ts `siteWork`), so a
   * call in which neither changed places nothing. Returns whether the gear was laid again.
   */
  setGear(ground: GroundView, busy: SiteBusy): boolean {
    this.view = null;
    this.busyGround = { ground, busy: { hew: [...busy.hew], boil: [...busy.boil] } };
    const before = this.gearBuilds;
    this.placeGear(siteWork(this.map, ground, busy));
    return this.gearBuilds !== before;
  }

  /** The ground and the stations of the last `setGear`, so that the kit's arrival lays the gear again. */
  private busyGround: { ground: GroundView; busy: SiteBusy } | null = null;
  /** How often the gear was laid again (for the tests and the numbers). */
  gearBuilds = 0;

  private placeGear(site: SiteWork): void {
    // The layout is the same object as long as nothing it reads changed (art/ark.ts siteKey).
    if (site === this.site && this.kit && this.gearKey !== '') return;
    this.site = site;
    if (!this.kit) return;
    const gearKey = JSON.stringify(site.gear);
    if (gearKey === this.gearKey) return;
    this.gearKey = gearKey;
    this.gearBuilds++;
    for (const p of this.gearPlaced) p.mesh.deleteInstance(p.id);
    this.gearPlaced = [];
    this.buildGear(site);
    this.reorder();
    // A batch keeps the bounds it had when first drawn: with gear set up elsewhere, they are made
    // again, or the new gear outside the old bounds would be culled as out of view.
    this.rebound();
    this.counted = null;
  }

  /** The next change of the ark stands at once, however small (a game loaded, a new campaign, a return). */
  standNext(): void {
    this.primed = false;
  }

  /**
   * Brings the ark in line with what is built (the stages, their progress and the design: `ArkInput`).
   * Only the pieces that differ from what stands are placed or taken away; the rest keeps its
   * instances, and nothing of the kit is built again. A piece set while the player watches comes up
   * in place over ARK_FADE_S (`step`); after a jump (the first ark shown, a step back, a change of
   * the design, more than FADE_MOST pieces at once) and for a still map it stands at once. What a new
   * piece hides from every view (art/ark.ts) is taken away once the piece is up; on a jump at once.
   * Returns whether anything drawn changed.
   */
  grow(input: ArkInput): boolean {
    const plan = arkPlan(this.map, input);
    this.plan = plan;
    const last = this.input;
    this.input = input;
    if (!this.kit) return false;
    // The first ark after the kit came in (a page opened) or after `standNext` stands at once.
    // Cleared only once a change is placed: a grow that changes nothing does not use it up.
    const first = !this.primed;
    // Most changes of progress change nothing drawn (a unit is many ticks of work): found without
    // making a key for every piece.
    const base = plan ? this.base(plan) : 0;
    const cuts = plan?.coat ? this.coatCuts(plan, plan.coat) : null;
    const before = this.grown;
    this.grown = { plan, base, cuts };
    if (!first && before && samePlan(before.plan, plan) && before.base === base && sameCuts(before.cuts, cuts)) return false;
    const wanted = plan ? this.wanted(plan, base, cuts) : new Map<string, Wanted>();
    const added: [string, Wanted][] = [];
    for (const entry of wanted) if (!this.live.has(entry[0])) added.push(entry);
    let gone = false;
    for (const [key, e] of this.live) if (!wanted.has(key) ? e.waits === null : e.waits !== null) gone = true;
    if (added.length === 0 && !gone) return false;
    this.primed = true;
    const jump = first || this.still || last === null || steppedBack(last, input) || added.filter(([, w]) => w.set === 'full').length > FADE_MOST;
    const fade = !jump && added.length > 0;
    const comingUp = added.map(([key]) => key);
    for (const [key, e] of this.live) {
      if (wanted.has(key)) {
        // Wanted again before it went: it stays.
        if (e.waits !== null) {
          e.waits = null;
          this.leaving.delete(key);
        }
        continue;
      }
      // Already waiting to go: it goes when what hides it is up, or at once on a jump.
      if (e.waits !== null) {
        if (jump) this.drop(key, e);
        continue;
      }
      // Hidden by what comes up (a coat's front cut further along is a new piece over the old one):
      // it stays, and goes on coming up if it was, until what comes up with this change is up; what
      // is shown never goes back. On a jump at once; and at once if nothing comes up and it is up
      // (nothing of it fades away).
      if (!jump && (fade || e.alpha < 1)) {
        // With nothing new coming up, it waits for what is still coming up of the ark as wanted.
        e.waits = fade ? comingUp : [...this.fading].filter((k) => wanted.has(k));
        this.leaving.add(key);
      } else this.drop(key, e);
    }
    // On a jump, what was still coming up stands at once too.
    if (jump && this.fading.size > 0) this.settle();
    for (const [key, w] of added) {
      const e = this.make(w, fade ? 0 : 1);
      this.live.set(key, e);
      this.showEntry(e);
      if (fade) {
        this.fading.add(key);
        this.fresh.add(key);
      }
    }
    this.order = [...wanted.keys()];
    this.reorder();
    if (fade) this.flagFades();
    if (added.length > 0) this.rebound();
    this.counted = null;
    return true;
  }

  /**
   * Moves the pieces that come up on by `dt` seconds, and takes away what they hid once they are up.
   * Returns whether anything is still under way (the map then asks for the next frame).
   */
  step(dt: number): boolean {
    if (this.fading.size === 0 && this.leaving.size === 0) return false;
    if (this.still) {
      this.settle();
      return false;
    }
    this.clock += dt;
    for (const key of this.fading) {
      const e = this.live.get(key);
      if (!e) {
        this.fading.delete(key);
        continue;
      }
      // The first frame after a piece was set may come long after the frame before it: the piece's
      // time starts with it, so its first step is one frame's at most.
      const d = this.fresh.has(key) ? Math.min(dt, 1 / 60) : dt;
      e.alpha = Math.min(1, e.alpha + d / ARK_FADE_S);
      this.applyAlpha(e);
      if (e.alpha >= 1) this.fading.delete(key);
    }
    this.fresh.clear();
    // What waits goes once every piece that hides it is up (or itself gone).
    const up = (k: string): boolean => {
      const h = this.live.get(k);
      return !h || h.alpha >= 1;
    };
    for (const key of [...this.leaving]) {
      const e = this.live.get(key);
      if (!e || e.waits === null) {
        this.leaving.delete(key);
        continue;
      }
      if (e.waits.every(up)) this.drop(key, e);
    }
    this.flagFades();
    this.counted = null;
    return this.fading.size > 0 || this.leaving.size > 0;
  }

  /**
   * A still map, or a player who asks for reduced motion: what is coming up stands at once, and
   * every later piece too.
   */
  setStill(still: boolean): void {
    this.still = still;
    if (still && (this.fading.size > 0 || this.leaving.size > 0)) this.settle();
  }

  /** Every piece that is coming up stands, and what it hides is gone. */
  private settle(): void {
    for (const key of this.fading) {
      const e = this.live.get(key);
      if (!e) continue;
      e.alpha = 1;
      this.applyAlpha(e);
    }
    this.fading.clear();
    this.fresh.clear();
    for (const key of [...this.leaving]) {
      const e = this.live.get(key);
      if (e) this.drop(key, e);
    }
    this.leaving.clear();
    this.flagFades();
    this.counted = null;
  }

  /**
   * The pieces a fresh build of the plan places, by a key that says what and where each one is (so
   * that an unchanged piece is found again), in the order a fresh build places them.
   */
  private wanted(plan: ArkPlan, base: number, cuts: Map<number, CoatCuts> | null): Map<string, Wanted> {
    const out = new Map<string, Wanted>();
    tarOrigin.value.set(plan.shape.west, plan.shape.rowY);
    // The kit's metres across the hull in world units (every piece has the plan's width scale).
    const across = plan.far[0]?.sz ?? plan.pieces[0]?.sz;
    if (across !== undefined) tarAcross.value = across * M;
    const front = plan.coat;
    const pending = front?.pieces ?? [];
    const cutsOf = (p: ArkPiece): CoatCuts | null => (front && cuts && stepNode(p.node) === front.node ? (cuts.get(p.bay) ?? null) : null);
    const want = (set: Set3, p: ArkPiece, low: boolean): void => {
      const c = cutsOf(p);
      let key = `${set}|${low ? 'l' : 'f'}|${p.file}${p.mirror ? '~' : ''}|${p.node}|${p.bay}|${p.x}|${p.y}|${p.sx}|${p.sy}|${p.sz}|${base}`;
      if (c && front) key += `|${front.first}:${front.count}|${c.south.join(',')}|${c.north.join(',')}`;
      // The same piece twice is placed twice, as a fresh build would.
      let k = key;
      for (let n = 1; out.has(k); n++) k = `${key}#${n}`;
      out.set(k, { set, piece: p, low, base, rowY: plan.shape.rowY, cuts: c, front: c ? front : null });
    };
    for (const p of plan.pieces) {
      want('full', p, false);
      want('low', p, true);
    }
    for (const p of pending) {
      want('full', p, false);
      want('low', p, true);
    }
    for (const p of plan.far) want('far', p, p.file !== 'far');
    for (const p of pending) want('far', p, true);
    return out;
  }

  /** Places a wanted piece (hidden: `showEntry` shows it as the detail by distance asks), `alpha` of it come up. */
  private make(w: Wanted, alpha: number): Live {
    const e: Live = { set: w.set, bay: w.piece.bay, placed: [], meshes: [], alpha, waits: null };
    const parts = this.partsOf(w.piece, w.low);
    if (!parts) return e;
    const m = this.matrixOf(w.piece, w.base, w.rowY);
    if (w.cuts && w.front) e.meshes.push(...this.placeTrimmed(w.piece, parts, w.cuts, w.front, m));
    else e.placed.push(...this.place(parts, m, false, alpha));
    if (alpha < 1) this.applyAlpha(e);
    return e;
  }

  /** Takes a piece away: its instances are freed for the next piece, a trimmed coat's own geometry is disposed. */
  private drop(key: string, e: Live): void {
    for (const p of e.placed) p.mesh.deleteInstance(p.id);
    for (const mesh of e.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      this.trimDepth.get(mesh)?.dispose();
    }
    this.live.delete(key);
    this.fading.delete(key);
    this.fresh.delete(key);
    this.leaving.delete(key);
  }

  /** Sets how far a piece has come up: the alpha of its instances' colour, or of a trimmed coat's vertex colours. */
  private applyAlpha(e: Live): void {
    for (const p of e.placed) p.mesh.setColorAt(p.id, this.tint.set(1, 1, 1, e.alpha));
    for (const mesh of e.meshes) {
      const col = mesh.geometry.getAttribute('color') as BufferAttribute;
      let own = this.ownAlpha.get(mesh);
      if (!own) {
        own = new Float32Array(col.count);
        for (let i = 0; i < col.count; i++) own[i] = col.getW(i);
        this.ownAlpha.set(mesh, own);
      }
      for (let i = 0; i < col.count; i++) col.setW(i, (own[i] as number) * e.alpha);
      col.needsUpdate = true;
      if (e.alpha >= 1) this.ownAlpha.delete(mesh);
      // Its shadow comes up with it, by the same rule as a batch's (`fadeDepth`).
      let depth = this.trimDepth.get(mesh);
      if (e.alpha < 1 && !depth) this.trimDepth.set(mesh, (depth = trimFadeDepth()));
      if (depth) (depth.userData['arkFade'] as { value: number }).value = e.alpha;
      const want = e.alpha < 1 ? depth : undefined;
      if (mesh.customDepthMaterial !== want) mesh.customDepthMaterial = want;
      // Up: its shadow is the batch's plain one again, and the fade's depth material is let go.
      if (e.alpha >= 1 && depth) {
        depth.dispose();
        this.trimDepth.delete(mesh);
      }
    }
  }

  /**
   * A material whose pieces come up draws by a hashed alpha (each pixel shown or not, more of them
   * as the alpha rises: no blending, no change of draw order), and a batch with such a piece throws
   * its shadow by the same rule; once nothing of it comes up, both are as before.
   */
  private flagFades(): void {
    const materials = new Set<Material>();
    const batches = new Set<BatchedMesh>();
    for (const key of this.fading) {
      const e = this.live.get(key);
      if (!e) continue;
      for (const p of e.placed) {
        batches.add(p.mesh);
        materials.add(p.mesh.material as Material);
      }
      for (const mesh of e.meshes) materials.add(mesh.material as Material);
    }
    for (const m of this.materials) {
      const on = materials.has(m);
      if (m.alphaHash !== on) {
        m.alphaHash = on;
        m.needsUpdate = true;
      }
    }
    for (const b of this.batches.values()) {
      const depth = batches.has(b) ? fadeDepth() : undefined;
      if (b.customDepthMaterial !== depth) b.customDepthMaterial = depth;
    }
  }

  /**
   * Each instance's place in the order a fresh build places them: the ark's pieces as `wanted` lists
   * them, then what waits to go, then the gear (a rebuild placed the gear after the ark).
   */
  private reorder(): void {
    let r = 0;
    const put = (p: Placed): void => {
      let a = this.rank.get(p.mesh);
      if (!a || a.length <= p.id) {
        const b = new Int32Array(Math.max(64, p.mesh.maxInstanceCount, p.id + 1));
        if (a) b.set(a);
        a = b;
        this.rank.set(p.mesh, a);
      }
      a[p.id] = r++;
    };
    for (const key of this.order) for (const p of this.live.get(key)?.placed ?? []) put(p);
    for (const key of this.leaving) for (const p of this.live.get(key)?.placed ?? []) put(p);
    for (const p of this.gearPlaced) put(p);
  }

  /** Each batch's bounds made again from what it now holds (a batch keeps the bounds it was first drawn with: bounds.ts). */
  private rebound(): void {
    rebound(this.batches.values());
  }

  private gearKey = '';

  /** The ark's base: the lowest ground under its hull, so it never stands off the ground. */
  private base(plan: ArkPlan): number {
    const s = plan.shape;
    let low = Infinity;
    for (let i = 0; i <= 8; i++) for (const dz of [-1, 0, 1]) low = Math.min(low, this.heights.at(s.west + ((s.east - s.west) * i) / 8, s.rowY + dz * s.halfWidth));
    return low - 0.002;
  }

  private matrixOf(p: ArkPiece, base: number, rowY: number): Matrix4 {
    return this.m.compose(new Vector3(p.x, base + p.y * M, rowY), this.q.identity(), new Vector3(p.sx * M, p.sy * M, p.sz * M));
  }

  private partsOf(p: ArkPiece, low: boolean): ModelPart[] | null {
    const kit = this.kit;
    if (!kit) return null;
    if (p.file === 'far') return kit.far.get(p.node) ?? null;
    const key = `${p.file}${p.mirror ? '~' : ''}${low ? LOW : ''}`;
    return kit.bays.get(key)?.get(p.node) ?? (low ? this.partsOf(p, false) : null);
  }

  /** The coat front's ends, course by course, in the bays it reaches (at the planks' joints of the full-detail files). */
  private coatCuts(plan: ArkPlan, front: CoatFront): Map<number, CoatCuts> {
    const byBay = new Map<number, ArkPiece>();
    for (const p of [...plan.pieces, ...front.pieces]) if (stepNode(p.node) === front.node && front.reach.includes(p.bay)) byBay.set(p.bay, p);
    return coatEnds(front, plan.shape.bays, (bay, wall) => {
      const p = byBay.get(bay);
      if (!p) return null;
      const key = `${p.file}${p.mirror ? '~' : ''}|${p.node}`;
      let j = this.joints.get(key);
      if (!j) {
        const geo = this.partsOf(p, false)?.find((part) => part.material.name === 'tar_coat')?.geometry;
        if (!geo) return null;
        const at = geo.getAttribute('position');
        const pos = new Float32Array(at.count * 3);
        for (let i = 0; i < at.count; i++) pos.set([at.getX(i), at.getY(i), at.getZ(i)], i * 3);
        j = courseJoints(pos, geo.index?.array ?? null, front.first, front.count);
        this.joints.set(key, j);
      }
      return j[wall];
    });
  }

  /** A coat step's node cut back to the front, as meshes of their own that share the batches' materials. */
  private placeTrimmed(p: ArkPiece, parts: readonly ModelPart[], cuts: CoatCuts, front: CoatFront, matrix: Matrix4): Mesh[] {
    const out: Mesh[] = [];
    for (const part of parts) {
      const geo = trimCoatGeometry(part.geometry, cuts, front.first, front.count);
      if (!geo) continue;
      this.trimMade++;
      const mesh = new Mesh(geo, part.material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(matrix);
      mesh.castShadow = this.quality.shadowMap > 0;
      mesh.receiveShadow = true;
      mesh.visible = false;
      mesh.name = `ark-coat-front-${p.bay}`;
      this.group.add(mesh);
      out.push(mesh);
    }
    return out;
  }

  private buildGear(site: SiteWork): void {
    const kit = this.kit;
    if (!kit) return;
    for (const g of site.gear) {
      const parts = kit.gear.get(g.kind === 'scaffold' ? SCAFFOLD_FILE(g.level) : GEAR_FILES[g.kind]);
      if (!parts) continue;
      const y = this.heights.at(g.x, g.y) - 0.002;
      this.q.setFromAxisAngle(new Vector3(0, 1, 0), -g.rotation);
      const k = M * (g.scale ?? 1);
      this.m.compose(new Vector3(g.x, y, g.y), this.q, new Vector3(k, k, k));
      this.gearPlaced.push(...this.place(parts, this.m, true));
    }
    this.q.identity();
  }

  // ----- Detail by distance -----

  /** Whether a piece of a set shows as things stand: the far set at the far zooms, else full detail near the focus and low beyond. */
  private shows(set: Set3, bay: number): boolean {
    const far = this.far;
    if (set === 'far') return far;
    const fine = this.quality.name !== 'low' && this.nearBays.has(bay);
    return set === 'full' ? !far && fine : !far && !fine;
  }

  private showEntry(e: Live): void {
    const on = this.shows(e.set, e.bay);
    for (const p of e.placed) p.mesh.setVisibleAt(p.id, on);
    for (const mesh of e.meshes) mesh.visible = on;
  }

  /**
   * Which set shows: the far one at the far zooms (from ARK_FAR_FROM, at every level), else full
   * detail near the focus and low beyond; at the low level the low detail everywhere (the whole ark
   * in it is a few thousand triangles).
   */
  private show(): void {
    this.counted = null;
    for (const e of this.live.values()) this.showEntry(e);
  }

  /**
   * The camera's focus and zoom: bays within `radius` of the focus get full detail (none for a
   * negative radius); from ARK_FAR_FROM on the far stand-ins show. Call when the camera moved.
   */
  setFocus(x: number, z: number, zoom: number, radius: number): void {
    const far = zoom >= ARK_FAR_FROM;
    const before = this.near;
    const moved = Math.abs(before.x - x) + Math.abs(before.z - z) > Math.max(0.02, radius * 0.1) || Math.abs(before.r - radius) > Math.max(0.02, radius * 0.1);
    if (!moved && far === this.far) return;
    const farChanged = far !== this.far;
    this.far = far;
    let baysChanged = false;
    if (moved) {
      this.near = { x, z, r: radius };
      const bays = this.baysNear(x, z, radius);
      baysChanged = bays.size !== this.nearBays.size || [...bays].some((b) => !this.nearBays.has(b));
      this.nearBays = bays;
    }
    if (farChanged || baysChanged) this.show();
  }

  private baysNear(x: number, z: number, radius: number): Set<number> {
    const bays = new Set<number>();
    const plan = this.plan;
    if (!plan || radius <= 0) return bays;
    const halfBay = (plan.shape.east - plan.shape.west) / plan.shape.bays / 2;
    plan.shape.bayX.forEach((bx, b) => {
      const dx = Math.max(0, Math.abs(x - bx) - halfBay);
      const dz = Math.max(0, Math.abs(z - plan.shape.rowY) - plan.shape.halfWidth);
      if (Math.hypot(dx, dz) < radius) bays.add(b);
    });
    return bays;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    for (const b of this.batches.values()) b.castShadow = quality.shadowMap > 0;
    for (const e of this.live.values()) for (const mesh of e.meshes) mesh.castShadow = quality.shadowMap > 0;
    if (this.tar) setTarSurface(this.tar, quality.name !== 'low');
    this.show();
  }

  setHeights(heights: HeightGrid): void {
    this.heights = heights;
  }

  // ----- For tests and the report -----

  /** The plan last built from a view (art/ark.ts). */
  get current(): ArkPlan | null {
    return this.plan;
  }

  get siteWork(): SiteWork | null {
    return this.site;
  }

  /** Whether the kit is in. */
  get loaded(): boolean {
    return this.kit !== null && this.kit.bays.size > 0;
  }

  /** Whether a piece is still coming up, or one it hides still waits to go. */
  get growing(): boolean {
    return this.fading.size > 0 || this.leaving.size > 0;
  }

  /** A node's parts in a file of the kit as loaded ('mid', 'end~', 'mid_lod1', ..., 'far' for the far stand-ins), with their material's name and the material they are drawn with (for the unit tests). */
  kitNode(file: string, node: string): { material: string; geometry: BufferGeometry; drawnWith: Material }[] {
    return ((file === 'far' ? this.kit?.far : this.kit?.bays.get(file))?.get(node) ?? []).map((p) => ({ material: p.material.name, geometry: p.geometry, drawnWith: p.material }));
  }

  /**
   * What the ark draws now, piece by piece, in no particular order: for each instance its batch's
   * material, its geometry, its matrix, whether it shows and its alpha; for each trimmed coat its
   * material, its vertices and whether it shows; for an instance also its place in the draw order
   * of its batch (-1 for a trimmed coat). (For the unit tests: the same ark, however reached.)
   */
  drawn(): { material: string; geometry: string; matrix: readonly number[]; visible: boolean; alpha: number; rank: number }[] {
    const out: { material: string; geometry: string; matrix: readonly number[]; visible: boolean; alpha: number; rank: number }[] = [];
    // A batch's geometry by its id there, named as the kit names it (ids follow the order of first use).
    const named = new Map<string, string>();
    for (const [g, id] of this.geometryIds) named.set(`${this.batch(this.materialOf.get(g) as Material).uuid}:${id}`, this.labels.get(g) ?? '?');
    const mat = new Matrix4();
    const col = new Vector4();
    for (const e of this.live.values()) {
      for (const p of e.placed) {
        p.mesh.getMatrixAt(p.id, mat);
        p.mesh.getColorAt(p.id, col);
        out.push({ material: (p.mesh.material as Material).name, geometry: named.get(`${p.mesh.uuid}:${p.mesh.getGeometryIdAt(p.id)}`) ?? '?', matrix: [...mat.elements], visible: p.mesh.getVisibleAt(p.id), alpha: col.w, rank: this.rank.get(p.mesh)?.[p.id] ?? -2 });
      }
      for (const mesh of e.meshes) {
        const pos = mesh.geometry.getAttribute('position');
        const col4 = mesh.geometry.getAttribute('color');
        let sum = 0;
        for (let i = 0; i < pos.count; i++) sum += pos.getX(i) * 1.7 + pos.getY(i) * 3.1 + pos.getZ(i) * 5.3;
        let alpha = 1;
        for (let i = 0; i < col4.count; i++) alpha = Math.min(alpha, col4.getW(i));
        out.push({ material: (mesh.material as Material).name, geometry: `trim:${pos.count}:${sum.toFixed(4)}`, matrix: [...mesh.matrix.elements], visible: mesh.visible, alpha, rank: -1 });
      }
    }
    return out;
  }

  /**
   * What each batch draws for a camera, in the order it draws it (three.js's own draw-order update,
   * as a frame runs it, sort and culling included): each instance as its material, kit geometry and
   * matrix (for the unit tests: the order where two faces lie at one depth).
   */
  drawOrder(camera: Camera): string[][] {
    const named = new Map<string, string>();
    for (const [g, id] of this.geometryIds) named.set(`${this.batch(this.materialOf.get(g) as Material).uuid}:${id}`, this.labels.get(g) ?? '?');
    const mat = new Matrix4();
    const out: string[][] = [];
    this.group.updateMatrixWorld(true);
    for (const b of [...this.batches.values()].sort((x, y) => (x.material as Material).name.localeCompare((y.material as Material).name))) {
      const inner = b as unknown as { _updateDrawParameters(c: Camera, g: BufferGeometry, m: Material): void; _multiDrawCount: number; _indirectTexture: { image: { data: Uint32Array } } };
      inner._updateDrawParameters(camera, b.geometry, b.material as Material);
      const list: string[] = [];
      for (let i = 0; i < inner._multiDrawCount; i++) {
        const id = inner._indirectTexture.image.data[i] as number;
        b.getMatrixAt(id, mat);
        list.push(`${(b.material as Material).name}|${named.get(`${b.uuid}:${b.getGeometryIdAt(id)}`) ?? '?'}|${mat.elements.map((v) => v.toFixed(5)).join(',')}`);
      }
      out.push(list);
    }
    return out;
  }

  /** Each trimmed coat mesh with its alpha and the depth material its shadow is drawn with (for the unit tests). */
  trimShadows(): { alpha: number; depth: Material | undefined; fade: number | null }[] {
    const out: { alpha: number; depth: Material | undefined; fade: number | null }[] = [];
    for (const e of this.live.values()) {
      for (const mesh of e.meshes) {
        const depth = mesh.customDepthMaterial;
        const fade = depth ? ((depth.userData['arkFade'] as { value: number } | undefined)?.value ?? null) : null;
        out.push({ alpha: e.alpha, depth, fade });
      }
    }
    return out;
  }

  /** The names of the materials that draw by a hashed alpha now (for the unit tests). */
  get hashed(): string[] {
    return this.materials.filter((m) => m.alphaHash).map((m) => m.name);
  }

  /** The gear drawn, in the order it was placed (for the unit tests: as `drawn`, for the building ground's gear). */
  gearDrawn(): { material: string; geometry: string; matrix: readonly number[]; visible: boolean; rank: number }[] {
    const named = new Map<string, string>();
    for (const [g, id] of this.geometryIds) named.set(`${this.batch(this.materialOf.get(g) as Material).uuid}:${id}`, this.labels.get(g) ?? '?');
    const mat = new Matrix4();
    return this.gearPlaced.map((p) => {
      p.mesh.getMatrixAt(p.id, mat);
      return { material: (p.mesh.material as Material).name, geometry: named.get(`${p.mesh.uuid}:${p.mesh.getGeometryIdAt(p.id)}`) ?? '?', matrix: [...mat.elements], visible: p.mesh.getVisibleAt(p.id), rank: this.rank.get(p.mesh)?.[p.id] ?? -2 };
    });
  }

  /**
   * For the unit tests: the geometries the layer has put into its batches (each kit geometry once, at
   * its first use) or built (a trimmed coat), and the materials it holds (the kit's, and the shadow's
   * of a piece coming up once made). A change of progress adds none but a trimmed coat's.
   */
  get made(): { batched: number; built: number; materials: number } {
    return { batched: this.geometryIds.size, built: this.trimMade, materials: this.materials.length + (fadeDepthMaterial ? 1 : 0) };
  }

  /**
   * The hull the camera keeps clear of (camera.ts HullBox), or null while none of it stands: the footprint of the hull as designed
   * (with its roof's lip) and the height of the highest piece standing, so at each stage of the build the hull as it stands
   * (step 26k, round 2). Null too until the kit is in, while no ark is drawn.
   */
  hullBox(): HullBox | null {
    const plan = this.plan;
    if (!plan || !this.kit) return null;
    if (this.hullMade?.plan === plan) return this.hullMade.box;
    let high = -Infinity;
    for (const p of plan.pieces)
      for (const part of this.partsOf(p, false) ?? []) {
        const g = part.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        const b = g.boundingBox;
        if (!b) continue;
        high = Math.max(high, p.y + Math.max(b.max.y * p.sy, b.min.y * p.sy));
      }
    const s = plan.shape;
    const base = this.base(plan);
    const box = Number.isFinite(high) && high > 0 ? { x0: s.west - HULL_LIP, z0: s.rowY - s.halfWidth - HULL_LIP, x1: s.east + HULL_LIP, z1: s.rowY + s.halfWidth + HULL_LIP, top: base + high * M } : null;
    this.hullMade = { plan, box };
    return box;
  }

  /** The last hullBox worked out, for the plan it was worked out for. */
  private hullMade: { plan: ArkPlan; box: HullBox | null } | null = null;

  /** Instances shown and their triangles, by set. */
  stats(): { shown: number; triangles: number; far: boolean; nearBays: number } {
    if (this.counted) return this.counted;
    let shown = 0;
    let triangles = 0;
    for (const e of this.live.values()) {
      for (const p of e.placed) {
        if (!p.mesh.getVisibleAt(p.id)) continue;
        shown++;
        const gid = p.mesh.getGeometryIdAt(p.id);
        const range = p.mesh.getGeometryRangeAt(gid);
        triangles += (range?.count ?? 0) / 3;
      }
      for (const mesh of e.meshes) {
        if (!mesh.visible) continue;
        shown++;
        triangles += mesh.geometry.getAttribute('position').count / 3;
      }
    }
    this.counted = { shown, triangles: Math.round(triangles), far: this.far, nearBays: this.quality.name === 'low' ? 0 : this.nearBays.size };
    return this.counted;
  }

  private counted: { shown: number; triangles: number; far: boolean; nearBays: number } | null = null;

  dispose(): void {
    for (const [key, e] of [...this.live]) this.drop(key, e);
    for (const p of this.gearPlaced) p.mesh.deleteInstance(p.id);
    this.gearPlaced = [];
    for (const b of this.batches.values()) b.dispose();
    this.batches.clear();
    const kit = this.kit;
    if (kit) {
      for (const nodes of kit.bays.values()) for (const parts of nodes.values()) for (const p of parts) p.geometry.dispose();
      for (const parts of kit.far.values()) for (const p of parts) p.geometry.dispose();
      for (const parts of kit.gear.values()) for (const p of parts) p.geometry.dispose();
    }
    for (const m of this.materials) m.dispose();
    this.group.clear();
  }
}
