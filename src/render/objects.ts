/**
 * Everything that stands on the land: trees and stumps, the dwellings of home and of the
 * settlements, their walls, the furniture of the building ground, piles of logs and raw tar, tar
 * seeps, rocks on the hills, stones in the fords. Places come from the art's layout functions
 * (art/placement.ts); shapes come from the model library. All of it is drawn as a few batched meshes
 * (one per material), so the whole map costs a handful of draw calls, and each instance is culled on
 * its own.
 *
 * What the game state changes is rebuilt per hex: the stand of a forest hex when its timber level or
 * its explored flag changes, the piles of a hex when they change. Nothing stands on an unexplored hex.
 *
 * Models from files are in metres (a hex is 20 m across): they are placed at 1/20, scaled only as far
 * as the art's layout asks (a tree's height, a house's footprint, a wall's length).
 */

import { BatchedMesh, Color, Euler, Group, Matrix4, Quaternion, Vector3 } from 'three';
import type { BufferGeometry, Material } from 'three';
import { SEEP } from '../art/ground.ts';
import { hashInts, Variation } from '../art/hash.ts';
import { worldCentre } from '../art/hex.ts';
import { homeLayout, pileLayout, riverCourse, settlementLayout, siteLayout, standAt, timberLevel, TIMBER_LEVELS } from '../art/placement.ts';
import type { BuildingPlace, StumpPlace, TreePlace, WallPlace } from '../art/placement.ts';
import type { GameMap, PlayerView } from '../sim/index.ts';
import { hexAtPoint } from './coords.ts';
import type { HeightGrid } from './heights.ts';
import type { Model, ModelKind, ModelLibrary } from './models.ts';
import type { Quality } from './quality.ts';
import { doorVariant } from './standins.ts';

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

/** Map data the simulation may gain: settlements with a smith, settlements with tents. Read if present. */
interface MapExtras {
  readonly smiths?: readonly number[];
  readonly tents?: readonly number[];
}

export class ObjectLayer {
  readonly group = new Group();
  private readonly map: GameMap;
  private readonly library: ModelLibrary;
  private readonly heights: HeightGrid;
  private quality: Quality;
  private readonly batches = new Map<Material, BatchedMesh>();
  private readonly geometryIds = new Map<BufferGeometry, number>();
  private readonly capacity = new Map<BatchedMesh, { verts: number; index: number }>();
  /** Instances by owner: "hex:<index>" for what the state changes, "static" for the rest. */
  private readonly owners = new Map<string, Placed[]>();
  /** What each hex's instances were built from, to rebuild only what changed. */
  private readonly built = new Map<number, string>();
  private readonly trees: Placed[] = [];
  private nearAt: { x: number; z: number; r: number } = { x: 0, z: 0, r: -1 };
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly tint = new Color();

  constructor(map: GameMap, library: ModelLibrary, heights: HeightGrid, quality: Quality) {
    this.map = map;
    this.library = library;
    this.heights = heights;
    this.quality = quality;
    this.group.name = 'objects';
  }

  // ----- Batches -----

  /** The batch of a material, made on first use, grown when full. */
  private batch(material: Material, geometry: BufferGeometry): BatchedMesh {
    let b = this.batches.get(material);
    if (!b) {
      const verts = Math.max(geometry.getAttribute('position').count * 8, 60000);
      const index = geometry.index ? Math.max(geometry.index.count * 8, 120000) : 0;
      b = new BatchedMesh(2048, verts, index, material);
      this.capacity.set(b, { verts, index });
      b.castShadow = this.quality.shadowMap > 0;
      b.receiveShadow = true;
      b.sortObjects = false;
      b.perObjectFrustumCulled = true;
      b.name = `batch-${material.name || material.uuid.slice(0, 6)}`;
      this.batches.set(material, b);
      this.group.add(b);
    }
    return b;
  }

  private geometryId(mesh: BatchedMesh, geometry: BufferGeometry): number {
    let id = this.geometryIds.get(geometry);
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
    this.geometryIds.set(geometry, id);
    return id;
  }

  /** Adds an instance of every part of a model with one transform. */
  private add(owner: string, model: Model, matrix: Matrix4, colour: Color | null, tree?: { x: number; z: number; far: Model | null }): void {
    const list = this.owners.get(owner) ?? [];
    model.parts.forEach((part, i) => {
      const mesh = this.batch(part.material, part.geometry);
      const nearId = this.geometryId(mesh, part.geometry);
      const farPart = tree?.far?.parts[i];
      const farId = farPart && farPart.material === part.material ? this.geometryId(mesh, farPart.geometry) : nearId;
      if (mesh.instanceCount >= mesh.maxInstanceCount) mesh.setInstanceCount(Math.ceil(mesh.maxInstanceCount * 1.6));
      const useNear = !tree || this.isNear(tree.x, tree.z);
      const id = mesh.addInstance(useNear ? nearId : farId);
      mesh.setMatrixAt(id, matrix);
      mesh.setColorAt(id, colour ?? this.tint.setRGB(1, 1, 1));
      const placed: Placed = tree && farId !== nearId ? { mesh, id, near: nearId, far: farId, x: tree.x, z: tree.z } : { mesh, id };
      list.push(placed);
      if (tree && farId !== nearId) this.trees.push(placed);
    });
    this.owners.set(owner, list);
  }

  private clearOwner(owner: string): void {
    const list = this.owners.get(owner);
    if (!list) return;
    for (const p of list) p.mesh.deleteInstance(p.id);
    const gone = new Set(list);
    for (let i = this.trees.length - 1; i >= 0; i--) if (gone.has(this.trees[i] as Placed)) this.trees.splice(i, 1);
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
  private real(owner: string, kind: ModelKind, variant: number, x: number, z: number, yaw: number, k = 1, sink = 0.002): void {
    const model = this.library.get(kind, variant);
    if (!model) return;
    const r = Math.max(model.size.x, model.size.z) * M * k * 0.35;
    const s = (model.metric ? M : 1) * k;
    // A model whose lowest point is above its origin (some rocks) is set down onto the land.
    const y = this.heights.lowest(x, z, r) - sink - Math.max(0, model.min.y) * s;
    this.add(owner, model, this.compose(x, y, z, yaw, s, s, s), null);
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
    this.site(owner);
    this.fordStones(owner);
  }

  private building(owner: string, b: BuildingPlace, kind: ModelKind): void {
    const variant = this.library.fromFile(kind) ? Math.floor(b.variation * 997) : doorVariant(b.door);
    const model = this.library.get(kind, variant);
    if (!model) return;
    const base = this.heights.lowest(b.x, b.y, Math.max(b.width, b.depth) * 0.55) - 0.012;
    if (model.metric) {
      // Uniform scale: the house keeps its shape; it fits the layout's footprint, within reason.
      const fit = Math.min(b.width / (model.size.x * M), b.depth / (model.size.z * M));
      const k = kind === 'house' ? clamp(fit, 0.5, 1.15) : clamp(fit, 0.85, 1.15);
      const s = M * k;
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

  private site(owner: string): void {
    const s = siteLayout(this.map);
    const pegsLine = this.library.get('pegsLine', 0);
    if (pegsLine) {
      // The model file's line: a cord between stakes that lean away from it, along each long side.
      for (const l of s.lines) {
        const len = Math.hypot(l.to.x - l.from.x, l.to.y - l.from.y);
        const x = (l.from.x + l.to.x) / 2;
        const z = (l.from.y + l.to.y) / 2;
        const yaw = Math.atan2(-(l.to.y - l.from.y), l.to.x - l.from.x);
        this.add(owner, pegsLine, this.compose(x, this.heights.at(x, z), z, yaw, len / pegsLine.size.x, M, M), null);
      }
    } else {
      this.standInLines(owner, s);
    }
    for (const t of s.trestles) {
      const model = this.library.get('trestle', 0);
      if (!model) continue;
      const y = this.heights.at(t.x, t.y) - 0.003;
      if (model.metric) {
        const k = t.length / (model.size.x * M);
        this.add(owner, model, this.compose(t.x, y, t.y, -t.rotation, M * k, M * k, M * k), null);
      } else this.add(owner, model, this.compose(t.x, y, t.y, -t.rotation, t.length, t.height, t.length * 0.9), null);
    }
    const bm = s.beams;
    const stack = this.library.get('beamStack', 0);
    if (stack) {
      const k = bm.length / (stack.size.x * M);
      this.add(owner, stack, this.compose(bm.x, this.heights.at(bm.x, bm.y) - 0.002, bm.y, -bm.rotation, M * k, M * k, M * k), null);
    } else {
      // Squared beams, staggered: two below, one above between them.
      const rows = bm.count <= 1 ? [1] : [Math.ceil(bm.count / 2), Math.floor(bm.count / 2)];
      const yaw = -bm.rotation;
      rows.forEach((n, row) => {
        for (let i = 0; i < n; i++) {
          const off = (i - (n - 1) / 2) * bm.size * 1.08;
          const x = bm.x + Math.sin(yaw) * off;
          const z = bm.y + Math.cos(yaw) * off;
          const y = this.heights.at(bm.x, bm.y) + bm.size * (0.5 + row * 0.98);
          const beam = this.library.get('beam', i + row);
          if (beam) this.add(owner, beam, this.compose(x, y, z, yaw, bm.length, bm.size, bm.size), null);
        }
      });
    }
    this.logs(owner, s.logs.x, s.logs.y, s.logs.count, s.logs.rotation, 0.11);
  }

  private standInLines(owner: string, s: ReturnType<typeof siteLayout>): void {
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

  private fordStones(owner: string): void {
    const course = riverCourse(this.map);
    for (const [f, ford] of course.fords.entries()) {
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
  update(view: PlayerView): void {
    const timber = new Map(view.timber.map((t) => [t.hex, t.logs]));
    const piles = new Map(view.piles.map((p) => [p.hex, p]));
    const extras = this.map as GameMap & MapExtras;
    for (const hex of this.map.hexes) {
      const explored = (view.explored[hex.index] ?? 0) > 0 || hex.index === this.map.home || hex.index === this.map.ark;
      let key = explored ? 'e' : 'u';
      const level = hex.terrain === 'forest' ? timberLevel((timber.get(hex.index) ?? hex.fullTimber) / (hex.fullTimber || 1)) : 0;
      if (hex.terrain === 'forest') key += `:t${level}`;
      const pile = piles.get(hex.index);
      if (pile) key += `:p${Math.ceil(pile.logs / 5)},${Math.ceil(pile.rawTar / 5)}`;
      if (this.built.get(hex.index) === key) continue;
      this.built.set(hex.index, key);
      const owner = `hex:${hex.index}`;
      this.clearOwner(owner);
      if (!explored) continue;
      if (hex.terrain === 'forest') this.stand(owner, hex.index, level);
      if (hex.terrain === 'settlement') {
        const s = settlementLayout(this.map, hex.index);
        for (const b of s.buildings) this.building(owner, b, 'house');
        for (const w of s.walls) this.wall(owner, w);
        this.settlementEdge(owner, hex.index, extras.smiths?.includes(hex.index) ?? false, extras.tents?.includes(hex.index) ?? false);
      }
      if (hex.terrain === 'tarpit') this.seep(owner, hex.index);
      if (hex.terrain === 'hill') this.rocks(owner, hex.index);
      if (pile) this.pile(owner, hex.index, pile.logs, pile.rawTar);
    }
  }

  /** Share of pines in a forest: some forests are mostly cypresses, others mostly pines, by their region. */
  private pineShare(index: number): number {
    const region = this.map.hexes[index]?.region ?? '';
    let h = 0;
    for (let i = 0; i < region.length; i++) h = hashInts(h, region.charCodeAt(i));
    return 0.2 + 0.6 * ((h % 1000) / 1000);
  }

  private stand(owner: string, index: number, level: number): void {
    const { trees, stumps } = standAt(this.map, index, Math.min(TIMBER_LEVELS - 1, level));
    const share = this.quality.treeShare;
    const fuller = 1 / Math.pow(share, 0.35);
    const pines = this.pineShare(index);
    for (const t of trees) {
      if (share < 1 && (hashInts(t.seed, 17) % 1000) / 1000 >= share) continue;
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
    const model = this.library.get(kind, Math.floor(v.next() * 1000));
    if (!model) return;
    const y = this.heights.at(t.x, t.y) - 0.012;
    // Each tree its own shade, along the needles' own ramp (lighter or darker, never another hue).
    const k = 0.86 + 0.26 * t.variation;
    this.tint.setRGB(k, k, k);
    if (model.metric) {
      // The model set's needles are dark: lift them a little along their own ramp, so a wood is not a black mass.
      this.tint.multiplyScalar(1.3);
      // Height as the layout asks (young trees keep their own size); the crown narrowed, never
      // widened, towards the layout's crown, so a dense stand does not become one mass.
      const sy = young ? M * v.range(0.9, 1.15) : t.height / (model.size.y * M) * M;
      const wide = Math.max(model.size.x, model.size.z) * sy;
      const sxz = sy * clamp((2.6 * t.crown * fuller) / wide, 0.62, 1);
      const m = this.compose(t.x, y, t.y, v.range(0, Math.PI * 2), sxz, sy, sxz, { angle: t.lean * 0.4, toward: t.leanToward });
      this.add(owner, model, m, this.tint);
      return;
    }
    const spread = (t.crown / 0.2) * fuller;
    const m = this.compose(t.x, y, t.y, v.range(0, Math.PI * 2), spread, t.height * (0.96 + 0.08 * fuller - 0.04), spread, { angle: t.lean, toward: t.leanToward });
    this.add(owner, model, m, this.tint, { x: t.x, z: t.y, far: this.library.get(kind, Math.floor(t.seed % 1000), 'far') });
  }

  private stump(owner: string, s: StumpPlace): void {
    const model = this.library.get('stump', Math.floor(s.variation * 2));
    if (!model) return;
    const y = this.heights.at(s.x, s.y) - 0.004;
    if (model.metric) {
      const k = (2 * s.radius * 0.8) / (Math.max(model.size.x, model.size.z) * M);
      const sc = M * clamp(k, 0.4, 1.2);
      this.add(owner, model, this.compose(s.x, y, s.y, s.variation * 6.28, sc, sc, sc), null);
      return;
    }
    this.add(owner, model, this.compose(s.x, y, s.y, s.variation * 6.28, s.radius * 0.75, s.height, s.radius * 0.75), null);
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
    const n = v.int(2, 5);
    for (let i = 0; i < n; i++) {
      const a = v.range(0, Math.PI * 2);
      const r = v.range(0.17, 0.4);
      this.real(owner, 'rock', v.int(0, 9), c.x + Math.cos(a) * r, c.y + Math.sin(a) * r * 0.9, v.range(0, 6.28), v.range(0.9, 1.6), 0.006);
    }
    if (v.next() < 0.35 && this.library.fromFile('outcrop')) {
      const a = v.range(0, Math.PI * 2);
      this.real(owner, 'outcrop', 0, c.x + Math.cos(a) * 0.27, c.y + Math.sin(a) * 0.24, v.range(0, 6.28), v.range(0.8, 1.0), 0.012);
    }
  }

  /**
   * At the edge of a settlement that has them (map data, when the simulation has it): a smithy with
   * its wares beside it; tents and a stone pen with a few animals standing still.
   */
  private settlementEdge(owner: string, index: number, smith: boolean, tents: boolean): void {
    const hex = this.map.hexes[index];
    if (!hex) return;
    const c = worldCentre(hex.col, hex.row);
    const v = new Variation(hashInts(hex.col, hex.row, 191));
    if (smith && this.library.fromFile('smithy')) {
      this.real(owner, 'smithy', 0, c.x + 0.33, c.y - 0.27, 0);
      if (this.library.fromFile('wares')) this.real(owner, 'wares', 0, c.x + 0.33, c.y - 0.12, 0);
    }
    if (tents && this.library.fromFile('tent')) {
      this.real(owner, 'tent', v.int(0, 9), c.x - 0.36, c.y - 0.22, v.range(-0.2, 0.2));
      this.real(owner, 'tent', v.int(0, 9), c.x - 0.18, c.y - 0.36, v.range(-0.2, 0.2));
      if (this.library.fromFile('pen')) {
        const px = c.x - 0.34;
        const pz = c.y + 0.2;
        this.real(owner, 'pen', 0, px, pz, 0);
        for (let i = 0; i < 4; i++) this.real(owner, 'animal', v.int(0, 9), px + v.range(-0.15, 0.15), pz + v.range(-0.1, 0.1), v.next() < 0.5 ? 0 : Math.PI, 1, 0.002);
      }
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
  }

  setQuality(quality: Quality, view: PlayerView | null): void {
    const rebuild = quality.treeShare !== this.quality.treeShare || quality.treeDetail !== this.quality.treeDetail;
    this.quality = quality;
    for (const b of this.batches.values()) b.castShadow = quality.shadowMap > 0;
    if (rebuild && view) {
      this.built.clear();
      this.nearAt = { x: 0, z: 0, r: -1 };
      this.update(view);
    }
  }

  /** Numbers for the report. */
  stats(): { instances: number; batches: number } {
    let instances = 0;
    for (const list of this.owners.values()) instances += list.length;
    return { instances, batches: this.batches.size };
  }

  dispose(): void {
    for (const b of this.batches.values()) b.dispose();
    this.batches.clear();
    this.owners.clear();
  }

  /** The hex a point stands on (for tests). */
  hexAt(x: number, z: number): number {
    return hexAtPoint(this.map, x, z);
  }
}
