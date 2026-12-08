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
 * The finished ark is mostly tar: its material is a touch warmer than the raw tar of a seep (the
 * palette's tar mixed towards its earth). At medium and high its surface (tarcoat.ts) has darker pitch
 * in the seams between the courses and at the planks' joints, a tone and a dull gloss of its own for
 * every plank, brush strokes and a slight swell of each plank that the low sun slides over, so the hull
 * reads as worked wood under a coat, not as a black slab. The low level keeps the plain coat (no extra
 * frame time).
 */

import { BatchedMesh, BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import type { Material, MeshStandardMaterial, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { arkPlan, COAT_STRIDE, coatEnds, courseJoints, stepNode, trimCoat } from '../art/ark.ts';
import { siteFor } from '../art/family.ts';
import { rebound } from './bounds.ts';
import type { PlannedOrders } from '../art/family.ts';
import type { ArkPiece, ArkPlan, CoatCuts, CoatFront, CourseJoints, GearKind, SiteWork } from '../art/ark.ts';
import { mix, PALETTE, srgbToLinear } from '../art/palette.ts';
import type { GameMap, PlayerView } from '../sim/index.ts';
import type { Catalog, TextureStore } from './assets.ts';
import { dressMaterial } from './assets.ts';
import type { HeightGrid } from './heights.ts';
import { batchable, partsOf } from './modelfiles.ts';
import type { ModelPart } from './models.ts';
import type { Quality } from './quality.ts';
import { addTarSeams, copyTarSeams, patchTarCoat, setTarSurface, tarOrigin } from './tarcoat.ts';

/** Metres to world units: a hex is 20 m across. */
const M = 1 / 20;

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
  private readonly sets: Record<Set3, { bay: number; placed: Placed[] }[]> = { full: [], low: [], far: [] };
  /** The coat's front: its step cut back plank by plank, as meshes of their own (by bay and set). */
  private readonly trimmed: Record<Set3, { bay: number; mesh: Mesh }[]> = { full: [], low: [], far: [] };
  private readonly joints = new Map<string, { south: CourseJoints; north: CourseJoints }>();
  private gearPlaced: Placed[] = [];
  private plan: ArkPlan | null = null;
  private site: SiteWork | null = null;
  private key = '';
  private view: PlayerView | null = null;
  private far = false;
  private near: { x: number; z: number; r: number } = { x: 0, z: 0, r: -1 };
  private nearBays = new Set<number>();
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly white = new Color(1, 1, 1);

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
            for (const [node, parts] of nodes) {
              const own = share(parts, low === LOW);
              plain.set(node, own);
              mirror.set(
                node,
                own.map((p) => ({ geometry: mirrorGeometry(p.geometry), material: p.material })),
              );
            }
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
      }),
    );
    const gear = new Map<string, ModelPart[]>();
    const gearNames = [...Object.values(GEAR_FILES), ...[1, 2, 3, 4].map(SCAFFOLD_FILE)];
    for (const name of gearNames) {
      jobs.push(
        file(name).then((scene) => {
          if (scene) gear.set(name, share(partsOf(scene)));
        }),
      );
    }
    await Promise.all(jobs);
    await Promise.all(dressing);
    this.materials.push(...shared.values());
    this.kit = { bays, far, gear };
    this.key = '';
    if (this.view) this.update(this.view);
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
      b.sortObjects = false;
      b.perObjectFrustumCulled = true;
      b.name = `ark-${material.name || material.uuid.slice(0, 6)}`;
      this.batches.set(material, b);
      this.group.add(b);
    }
    return b;
  }

  private place(parts: readonly ModelPart[], matrix: Matrix4, visible: boolean): Placed[] {
    const out: Placed[] = [];
    for (const part of parts) {
      const mesh = this.batch(part.material);
      let gid = this.geometryIds.get(part.geometry);
      if (gid === undefined) {
        gid = mesh.addGeometry(part.geometry);
        this.geometryIds.set(part.geometry, gid);
      }
      if (mesh.instanceCount >= mesh.maxInstanceCount) mesh.setInstanceCount(Math.ceil(mesh.maxInstanceCount * 1.6));
      const id = mesh.addInstance(gid);
      mesh.setMatrixAt(id, matrix);
      mesh.setColorAt(id, this.white);
      mesh.setVisibleAt(id, visible);
      out.push({ mesh, id });
    }
    return out;
  }

  private clear(): void {
    for (const list of Object.values(this.sets)) {
      for (const s of list) for (const p of s.placed) p.mesh.deleteInstance(p.id);
      list.length = 0;
    }
    for (const p of this.gearPlaced) p.mesh.deleteInstance(p.id);
    this.gearPlaced = [];
    for (const list of Object.values(this.trimmed)) {
      for (const t of list) {
        t.mesh.removeFromParent();
        t.mesh.geometry.dispose();
      }
      list.length = 0;
    }
  }

  // ----- Building from the view -----

  /** Brings the ark and the gear in line with a view (rebuilt only when what they show changed). */
  update(view: PlayerView, orders: PlannedOrders | null = null): void {
    this.view = view;
    const plan = arkPlan(this.map, view);
    // The gear follows the work and the stocks, and a station stands while someone is ordered to it.
    const site = siteFor(this.map, view, orders);
    this.plan = plan;
    this.site = site;
    if (!this.kit) return;
    const coat = plan?.coat ? `${plan.coat.node}:${plan.coat.at.toFixed(3)}` : '';
    const key = JSON.stringify([plan?.pieces.map((p) => `${p.node}:${p.bay}:${p.y.toFixed(3)}:${p.sy.toFixed(3)}:${p.sz.toFixed(3)}`), plan?.far.map((p) => `${p.node}:${p.bay}`), coat]);
    const gearKey = JSON.stringify(site.gear);
    if (key === this.key && gearKey === this.gearKey) return;
    if (key === this.key) {
      // Only the gear changed (an order given or taken back): the ark stays, the gear is placed again.
      this.gearKey = gearKey;
      for (const p of this.gearPlaced) p.mesh.deleteInstance(p.id);
      this.gearPlaced = [];
      this.buildGear(site);
      // A batch keeps the bounds it had when first drawn: with gear set up elsewhere, they are made
      // again, or the new gear outside the old bounds would be culled as out of view.
      this.rebound();
      this.counted = null;
      return;
    }
    this.key = key;
    this.gearKey = gearKey;
    this.clear();
    if (plan) this.build(plan);
    this.buildGear(site);
    this.nearBays = this.baysNear(this.near.x, this.near.z, this.near.r);
    this.show();
    this.rebound();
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

  private build(plan: ArkPlan): void {
    const base = this.base(plan);
    tarOrigin.value.set(plan.shape.west, plan.shape.rowY);
    const rowY = plan.shape.rowY;
    const front = plan.coat;
    const pending = front?.pieces ?? [];
    const cuts = front ? this.coatCuts(plan, front) : null;
    const cutsOf = (p: ArkPiece): CoatCuts | null => (front && cuts && stepNode(p.node) === front.node ? (cuts.get(p.bay) ?? null) : null);
    const put = (set: Set3, p: ArkPiece, low: boolean): void => {
      const parts = this.partsOf(p, low);
      if (!parts) return;
      const m = this.matrixOf(p, base, rowY);
      const c = cutsOf(p);
      if (c && front) this.placeTrimmed(set, p, parts, c, front, m);
      else this.sets[set].push({ bay: p.bay, placed: this.place(parts, m, false) });
    };
    for (const p of [...plan.pieces, ...pending]) {
      put('full', p, false);
      put('low', p, true);
    }
    for (const p of [...plan.far, ...pending]) put('far', p, p.file !== 'far');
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
  private placeTrimmed(set: Set3, p: ArkPiece, parts: readonly ModelPart[], cuts: CoatCuts, front: CoatFront, matrix: Matrix4): void {
    for (const part of parts) {
      const geo = trimCoatGeometry(part.geometry, cuts, front.first, front.count);
      if (!geo) continue;
      const mesh = new Mesh(geo, part.material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(matrix);
      mesh.castShadow = this.quality.shadowMap > 0;
      mesh.receiveShadow = true;
      mesh.visible = false;
      mesh.name = `ark-coat-front-${p.bay}`;
      this.group.add(mesh);
      this.trimmed[set].push({ bay: p.bay, mesh });
    }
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

  /**
   * Which set shows: the far one at the far zooms (from ARK_FAR_FROM, at every level), else full
   * detail near the focus and low beyond; at the low level the low detail everywhere (the whole ark
   * in it is a few thousand triangles).
   */
  private show(): void {
    this.counted = null;
    const far = this.far;
    for (const s of this.sets.far) for (const p of s.placed) p.mesh.setVisibleAt(p.id, far);
    const fine = (bay: number): boolean => this.quality.name !== 'low' && this.nearBays.has(bay);
    for (const s of this.sets.full) for (const p of s.placed) p.mesh.setVisibleAt(p.id, !far && fine(s.bay));
    for (const s of this.sets.low) for (const p of s.placed) p.mesh.setVisibleAt(p.id, !far && !fine(s.bay));
    for (const t of this.trimmed.far) t.mesh.visible = far;
    for (const t of this.trimmed.full) t.mesh.visible = !far && fine(t.bay);
    for (const t of this.trimmed.low) t.mesh.visible = !far && !fine(t.bay);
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
    for (const list of Object.values(this.trimmed)) for (const t of list) t.mesh.castShadow = quality.shadowMap > 0;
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

  /** Instances shown and their triangles, by set. */
  stats(): { shown: number; triangles: number; far: boolean; nearBays: number } {
    if (this.counted) return this.counted;
    let shown = 0;
    let triangles = 0;
    for (const list of Object.values(this.sets)) {
      for (const s of list) {
        for (const p of s.placed) {
          if (!p.mesh.getVisibleAt(p.id)) continue;
          shown++;
          const gid = p.mesh.getGeometryIdAt(p.id);
          const range = p.mesh.getGeometryRangeAt(gid);
          triangles += (range?.count ?? 0) / 3;
        }
      }
    }
    for (const list of Object.values(this.trimmed)) {
      for (const t of list) {
        if (!t.mesh.visible) continue;
        shown++;
        triangles += t.mesh.geometry.getAttribute('position').count / 3;
      }
    }
    this.counted = { shown, triangles: Math.round(triangles), far: this.far, nearBays: this.quality.name === 'low' ? 0 : this.nearBays.size };
    return this.counted;
  }

  private counted: { shown: number; triangles: number; far: boolean; nearBays: number } | null = null;

  dispose(): void {
    this.clear();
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
