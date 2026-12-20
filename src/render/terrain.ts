/**
 * The ground: a mesh with real relief, shaped by the art's height field, in tiles; coloured by the
 * art's ground picture (no light baked in) with its roughness picture. The first view shows a coarse
 * picture painted at once; each tile then gets its sharp picture, the tiles nearest the view first,
 * painted in slices so the page stays responsive. Close up, a still sharper picture is painted
 * round the view. A field whose crop changes is repainted, nothing else.
 */

import { BufferAttribute, BufferGeometry, CanvasTexture, ClampToEdgeWrapping, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, RGBAFormat, SRGBColorSpace } from 'three';
import type { Texture } from 'three';
import type { FieldLook } from '../art/ground.ts';
import { groundModel, MAT, meadowDryness, newSample, sampleGround } from '../art/ground.ts';
import type { GroundModel, Sample } from '../art/ground.ts';
import { landVersion } from '../art/features.ts';
import { HEX_RADIUS, worldToPixel } from '../art/hex.ts';
import { hexPixelRect } from '../art/painter.ts';
import type { GameMap } from '../sim/index.ts';
import { cellOf } from './coords.ts';
import type { Rect } from './coords.ts';
import type { HeightGrid } from './heights.ts';
import { context2d, makeCanvas, PAINTERS, stripJob } from './painting.ts';
import type { PaintQueue } from './painting.ts';
import type { Quality } from './quality.ts';
import { patchGround, shared } from './shaders.ts';

/** Pixels per hex width of the first, coarse picture; of the sharp picture painted round a close view. */
import { PIECE_PAST_HEX, pieceBox, pieceVersion } from '../art/plots.ts';

const COARSE_SCALE = 20;
const DETAIL_SCALE = 384;
/** World size of the sharp picture round a close view. */
const DETAIL_SIZE = 3.6;
/** Tile size in world units (about). */
const TILE = 6;
/** Pixels per hex width of the pictures that say which photo detail lies where. */
const MASK_SCALE = 16;
/** Hollows: the radius (world units) of the land a vertex is compared with, and how much a hollow darkens. */
const CAVITY_RADIUS = 0.22;
const CAVITY_DARK = 3.2;
/** The layer of the coarse copy of the land that only casts shadows (the sun's shadow camera sees it, the view's camera does not). */
export const SHADOW_LAYER = 1;
/** Vertex spacing of that copy, world units, and how far it is sunk so it never shadows its own slope. */
const CASTER_STEP = 0.15;
const CASTER_SINK = 0.012;

/** A rectangle of map pixels (art/hex.ts) and the world rectangle it covers. */
export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly world: Rect;
}

function pixelRect(rect: Rect, scale: number): PixelRect {
  const x = Math.floor((rect.x0 + 0.5) * scale);
  const y = Math.floor((rect.z0 + HEX_RADIUS) * scale);
  const x1 = Math.ceil((rect.x1 + 0.5) * scale);
  const y1 = Math.ceil((rect.z1 + HEX_RADIUS) * scale);
  return { x, y, width: x1 - x, height: y1 - y, world: { x0: x / scale - 0.5, z0: y / scale - HEX_RADIUS, x1: x1 / scale - 0.5, z1: y1 / scale - HEX_RADIUS } };
}

/**
 * The pixels of the close picture round a view at (x, z), and the world rectangle they really cover: always the same width and height,
 * the least that covers DETAIL_SIZE round (x, z) wherever it stands (by the conventions of `pixelRect`). Step 36: `pixelRect` of the
 * wanted square gave 1383 or 1384 pixels a side, by where the view stood; the texture keeps the size of its first upload on the graphics
 * card (three.js allocates immutable storage once), and a later, larger picture was refused there: the card kept the empty first
 * picture (a dark square round the view) or the picture of the place before, shown at the new place.
 */
export function detailPixels(x: number, z: number, size = DETAIL_SIZE, scale = DETAIL_SCALE): PixelRect {
  // floor() puts the first pixel less than one pixel before the wanted edge, so one pixel more than the wanted span always reaches its far edge.
  const n = Math.ceil(size * scale) + 1;
  const px = Math.floor((x - size / 2 + 0.5) * scale);
  const py = Math.floor((z - size / 2 + HEX_RADIUS) * scale);
  return { x: px, y: py, width: n, height: n, world: { x0: px / scale - 0.5, z0: py / scale - HEX_RADIUS, x1: (px + n) / scale - 0.5, z1: (py + n) / scale - HEX_RADIUS } };
}

/** Sets a texture's transform so that a tile's own uv (0–1 over `tile`) reads the texture over `tex`. */
function fitTexture(texture: Texture, tile: Rect, tex: Rect): void {
  const tw = tex.x1 - tex.x0;
  const th = tex.z1 - tex.z0;
  texture.repeat.set((tile.x1 - tile.x0) / tw, (tile.z1 - tile.z0) / th);
  texture.offset.set((tile.x0 - tex.x0) / tw, (tile.z0 - tex.z0) / th);
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
}

function canvasTexture(canvas: HTMLCanvasElement, colour: boolean, anisotropy: number): CanvasTexture {
  const t = new CanvasTexture(canvas);
  t.flipY = false;
  t.colorSpace = colour ? SRGBColorSpace : '';
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = anisotropy;
  return t;
}

interface Tile {
  readonly mesh: Mesh;
  readonly material: MeshStandardMaterial;
  readonly rect: Rect;
  readonly centre: { x: number; z: number };
  colour: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: CanvasTexture; px: PixelRect } | null;
  rough: { canvas: HTMLCanvasElement; texture: CanvasTexture } | null;
  painting: boolean;
  /** The mesh's triangles at full detail and at a quarter (far out). */
  readonly fine: BufferAttribute;
  readonly coarseIndex: BufferAttribute;
}

/** Zoom from which the land is drawn with a quarter of its triangles. */
const COARSE_FROM = 0.62;

/**
 * Triangles over an nx by nz grid of vertices, using every `stride`th vertex (and always the last
 * row and column). The diagonals alternate so that no long straight seam runs across the relief.
 */
function gridIndex(nx: number, nz: number, stride: number, parity: number): Uint32Array {
  const pick = (n: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < n - 1; i += stride) out.push(i);
    out.push(n - 1);
    return out;
  };
  const xs = pick(nx);
  const zs = pick(nz);
  const index = new Uint32Array((xs.length - 1) * (zs.length - 1) * 6);
  let n = 0;
  for (let j = 0; j + 1 < zs.length; j++) {
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = (zs[j] as number) * nx + (xs[i] as number);
      const b = (zs[j] as number) * nx + (xs[i + 1] as number);
      const c = (zs[j + 1] as number) * nx + (xs[i] as number);
      const d = (zs[j + 1] as number) * nx + (xs[i + 1] as number);
      if (((parity + i + j) & 1) === 0) index.set([a, c, b, b, c, d], n);
      else index.set([a, c, d, a, d, b], n);
      n += 6;
    }
  }
  return index;
}

const weightStep = (e0: number, e1: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Which photo detail lies at a ground point (assets.ts GROUND_LAYERS), as bytes into `out`: soil,
 * trodden earth, sand and gravel, rock, dry grass, and last a tar pool, which takes no photo detail
 * (shaders.ts patchGround); lush grass where none of them is. Read from the ground model given (the
 * land as told: art/features.ts).
 */
export function groundWeightsAt(model: GroundModel, x: number, z: number, s: Sample, out: number[]): void {
  sampleGround(model, x, z, MASK_SCALE * 4, s);
  let soil = 0;
  let trodden = 0;
  let sand = 0;
  let rock = 0;
  let dry = 0;
  if (s.mat === MAT.soil) soil = 1;
  else if (s.mat === MAT.clay || s.mat === MAT.site || s.mat === MAT.cut || s.mat === MAT.stain) trodden = 1;
  else if (s.mat === MAT.sand || s.mat === MAT.wet || s.mat === MAT.bed) sand = 1;
  else if (s.mat === MAT.bank) dry = 0.6;
  else if (s.mat === MAT.forest) {
    soil = 0.55;
    dry = 0.45;
  } else if (s.mat === MAT.hill) {
    rock = weightStep(0.4, 0.95, s.slope);
    dry = (1 - rock) * 0.85;
  } else if (s.mat === MAT.meadow) dry = meadowDryness(x, z);
  // A worn path is trodden earth in its middle.
  const worn = Math.min(1, s.wear * s.wear * 1.4);
  const keep = 1 - worn;
  out[0] = Math.round(soil * keep * 255);
  out[1] = Math.round(Math.min(1, trodden * keep + worn) * 255);
  out[2] = Math.round(sand * keep * 255);
  out[3] = Math.round(rock * keep * 255);
  out[4] = Math.round(dry * keep * 255);
  out[5] = s.mat === MAT.tar ? 255 : 0;
}

export class Terrain {
  readonly group = new Group();
  private readonly map: GameMap;
  private readonly heights: HeightGrid;
  private readonly queue: PaintQueue;
  private quality: Quality;
  private readonly tiles: Tile[] = [];
  private readonly looks = new Map<number, FieldLook>();
  private coarse: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: CanvasTexture; px: PixelRect } | null = null;
  private detail: { canvas: HTMLCanvasElement; back: HTMLCanvasElement; texture: CanvasTexture; rect: Rect | null; px: PixelRect | null; pending: Rect | null; pendingAt: { x: number; z: number } | null; cancel: (() => void) | null; picture: number } | null = null;
  private focus: { x: number; z: number } = { x: 0, z: 0 };
  private anisotropy = 4;
  private readonly changed: () => void;
  private cavity: Float32Array;

  constructor(map: GameMap, heights: HeightGrid, quality: Quality, queue: PaintQueue, overlayRect: Rect, changed: () => void) {
    this.map = map;
    this.heights = heights;
    this.quality = quality;
    this.queue = queue;
    this.changed = changed;
    this.group.name = 'terrain';
    // Painted from the land as it is told now (art/features.ts): what changes after this is painted again.
    for (let h = 0; h < map.hexes.length; h++) this.lands.set(h, landVersion(map, h));
    this.groundWeights(overlayRect);
    this.cavity = heights.cavity(CAVITY_RADIUS);
  }

  setAnisotropy(n: number): void {
    this.anisotropy = n;
  }

  /** The base for every painter call: the map, the scale, and the crop of each field as it is now. */
  private base(scale: number): { map: GameMap; scale: number; fields: (index: number) => FieldLook; shown: (index: number) => boolean } {
    return { map: this.map, scale, fields: (i) => this.looks.get(i) ?? 'bare', shown: this.shown };
  }

  /** Which hexes may be told (explored, home, the building ground): the others are painted in one plain tone. */
  private shown: (index: number) => boolean = () => true;

  /** A new set of shown hexes: those that changed are painted again. */
  setShown(shown: (index: number) => boolean, changed: readonly number[]): void {
    this.shown = shown;
    // The land's features on a hex that changed with what is told (art/features.ts landVersion, step
    // 26i: a mass of a newly told hill, the river running on, a path to a newly told place): the hex is
    // painted again, and its photo detail worked out again.
    const lands = new Set<number>();
    for (let h = 0; h < this.map.hexes.length; h++) {
      const v = landVersion(this.map, h);
      if ((this.lands.get(h) ?? 0) === v) continue;
      this.lands.set(h, v);
      lands.add(h);
      this.reweigh(h, 0);
    }
    for (const hex of new Set([...changed, ...lands])) this.repaintHex(hex);
    // A field's piece that changed with the land explored beside it (art/plots.ts showPlots): its
    // hex and as far round it as any piece reaches, where the old piece lay and the new one lies.
    for (const f of this.map.fields) {
      const v = pieceVersion(this.map, f);
      if ((this.pieces.get(f) ?? 0) === v) continue;
      this.pieces.set(f, v);
      this.repaintHex(f, PIECE_PAST_HEX);
      this.reweigh(f, PIECE_PAST_HEX);
    }
  }

  /** The version of each hex's land as last painted (art/features.ts landVersion). */
  private readonly lands = new Map<number, number>();

  /** The version of each field's piece as last painted (art/plots.ts pieceVersion). */
  private readonly pieces = new Map<number, number>();

  /** Builds the tiles and paints the coarse picture (at once), then queues the sharp ones. */
  build(): void {
    const g = this.heights;
    const k = Math.max(4, Math.round(TILE / g.step));
    const coarsePx = pixelRect(g.rect, COARSE_SCALE);
    const canvas = makeCanvas(coarsePx.width, coarsePx.height);
    const ctx = context2d(canvas);
    PAINTERS.colour(ctx, { ...this.base(COARSE_SCALE), x: coarsePx.x, y: coarsePx.y, width: coarsePx.width, height: coarsePx.height });
    const texture = canvasTexture(canvas, true, this.anisotropy);
    this.coarse = { canvas, ctx, texture, px: coarsePx };
    for (let j0 = 0; j0 < g.nz - 1; j0 += k) {
      for (let i0 = 0; i0 < g.nx - 1; i0 += k) {
        const i1 = Math.min(g.nx - 1, i0 + k);
        const j1 = Math.min(g.nz - 1, j0 + k);
        this.tiles.push(this.tile(i0, j0, i1, j1));
      }
    }
    for (const t of this.tiles) this.refine(t);
    this.group.add(this.caster());
  }

  /**
   * A coarse copy of the land that only casts shadows, so hills shade the land behind them at a
   * ninth of the fine mesh's cost in the shadow pass. It lives on SHADOW_LAYER.
   */
  private caster(): Mesh {
    const g = this.heights;
    const r = g.rect;
    const nx = Math.ceil((r.x1 - r.x0) / CASTER_STEP) + 1;
    const nz = Math.ceil((r.z1 - r.z0) / CASTER_STEP) + 1;
    const pos = new Float32Array(nx * nz * 3);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = Math.min(r.x1, r.x0 + i * CASTER_STEP);
        const z = Math.min(r.z1, r.z0 + j * CASTER_STEP);
        pos.set([x, g.at(x, z) - CASTER_SINK, z], (j * nx + i) * 3);
      }
    }
    const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
    let n = 0;
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        index.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], n);
        n += 6;
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setIndex(new BufferAttribute(index, 1));
    geo.computeBoundingSphere();
    const mesh = new Mesh(geo, new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    mesh.name = 'ground-shadow';
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.layers.set(SHADOW_LAYER);
    this.casterMesh = mesh;
    return mesh;
  }

  private casterMesh: Mesh | null = null;
  private coarseMesh = false;

  private tile(i0: number, j0: number, i1: number, j1: number): Tile {
    const g = this.heights;
    const nx = i1 - i0 + 1;
    const nz = j1 - j0 + 1;
    const rect = { x0: g.xAt(i0), z0: g.zAt(j0), x1: g.xAt(i1), z1: g.zAt(j1) };
    const pos = new Float32Array(nx * nz * 3);
    const nor = new Float32Array(nx * nz * 3);
    const uv = new Float32Array(nx * nz * 2);
    // Hollows a little darker, rises a touch lighter: what the sky's light reaches less or more.
    const col = new Float32Array(nx * nz * 3);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const gi = i0 + i;
        const gj = j0 + j;
        pos[k * 3] = g.xAt(gi);
        pos[k * 3 + 1] = g.vertex(gi, gj);
        pos[k * 3 + 2] = g.zAt(gj);
        // Normals from the whole grid, so neighbouring tiles join without a seam in the light.
        const dx = (g.vertex(gi + 1, gj) - g.vertex(gi - 1, gj)) / (2 * g.step);
        const dz = (g.vertex(gi, gj + 1) - g.vertex(gi, gj - 1)) / (2 * g.step);
        const len = Math.hypot(dx, 1, dz);
        nor[k * 3] = -dx / len;
        nor[k * 3 + 1] = 1 / len;
        nor[k * 3 + 2] = -dz / len;
        uv[k * 2] = i / (nx - 1);
        uv[k * 2 + 1] = j / (nz - 1);
        const cav = this.cavity[Math.min(g.nz - 1, gj) * g.nx + Math.min(g.nx - 1, gi)] ?? 0;
        const ao = Math.min(1.04, Math.max(0.7, 1 + cav * CAVITY_DARK));
        col.fill(ao, k * 3, k * 3 + 3);
      }
    }
    const index = gridIndex(nx, nz, 1, i0 + j0);
    // Far out the same vertices, every other one: a quarter of the triangles, and since every tile
    // switches at once (setFocus), their edges still meet.
    const coarseIndex = gridIndex(nx, nz, 2, 0);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('normal', new BufferAttribute(nor, 3));
    geo.setAttribute('uv', new BufferAttribute(uv, 2));
    geo.setAttribute('color', new BufferAttribute(col, 3));
    const fine = new BufferAttribute(index, 1);
    geo.setIndex(fine);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const map = (this.coarse as NonNullable<typeof this.coarse>).texture.clone();
    fitTexture(map, rect, (this.coarse as NonNullable<typeof this.coarse>).px.world);
    const material = new MeshStandardMaterial({ map, roughness: 0.95, metalness: 0, vertexColors: true });
    if (this.quality.name !== 'low') material.defines = { TEVAH_RICH: '' };
    patchGround(material);
    const mesh = new Mesh(geo, material);
    mesh.receiveShadow = true;
    // The fine mesh receives shadows; the coarse caster (caster()) throws the hills' shadows.
    mesh.castShadow = false;
    mesh.name = 'ground';
    this.group.add(mesh);
    return { mesh, material, rect, centre: { x: (rect.x0 + rect.x1) / 2, z: (rect.z0 + rect.z1) / 2 }, colour: null, rough: null, painting: false, fine, coarseIndex: new BufferAttribute(coarseIndex, 1) };
  }

  /**
   * The land's shape again from the height grid (after `HeightGrid.reveal`: hexes explored since,
   * or hidden ones laid level under the mist): every tile's positions, normals and hollows, and the
   * shadow caster. The pictures are not painted again here. With `rect` (heights.ts `lastWindow`: where
   * the land changed), only the tiles within reach of it (the hollows' blur and the normals) are.
   */
  reshape(rect: Rect | null = null): void {
    const g = this.heights;
    this.cavity = g.cavity(CAVITY_RADIUS);
    const reach = (4 * Math.max(1, Math.round(CAVITY_RADIUS / g.step)) + 2) * g.step;
    for (const t of this.tiles) {
      if (rect && (t.rect.x1 < rect.x0 - reach || t.rect.x0 > rect.x1 + reach || t.rect.z1 < rect.z0 - reach || t.rect.z0 > rect.z1 + reach)) continue;
      const geo = t.mesh.geometry;
      const pos = geo.getAttribute('position') as BufferAttribute;
      const nor = geo.getAttribute('normal') as BufferAttribute;
      const col = geo.getAttribute('color') as BufferAttribute;
      const i0 = Math.round((t.rect.x0 - g.rect.x0) / g.step);
      const j0 = Math.round((t.rect.z0 - g.rect.z0) / g.step);
      const nx = Math.round((t.rect.x1 - t.rect.x0) / g.step) + 1;
      for (let k = 0; k < pos.count; k++) {
        const gi = i0 + (k % nx);
        const gj = j0 + Math.floor(k / nx);
        pos.setY(k, g.vertex(gi, gj));
        const dx = (g.vertex(gi + 1, gj) - g.vertex(gi - 1, gj)) / (2 * g.step);
        const dz = (g.vertex(gi, gj + 1) - g.vertex(gi, gj - 1)) / (2 * g.step);
        const len = Math.hypot(dx, 1, dz);
        nor.setXYZ(k, -dx / len, 1 / len, -dz / len);
        const cav = this.cavity[Math.min(g.nz - 1, gj) * g.nx + Math.min(g.nx - 1, gi)] ?? 0;
        const ao = Math.min(1.04, Math.max(0.7, 1 + cav * CAVITY_DARK));
        col.setXYZ(k, ao, ao, ao);
      }
      pos.needsUpdate = true;
      nor.needsUpdate = true;
      col.needsUpdate = true;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
    }
    const caster = this.casterMesh;
    if (caster) {
      const pos = caster.geometry.getAttribute('position') as BufferAttribute;
      for (let k = 0; k < pos.count; k++) pos.setY(k, g.at(pos.getX(k), pos.getZ(k)) - CASTER_SINK);
      pos.needsUpdate = true;
      caster.geometry.computeBoundingSphere();
    }
  }

  /** Queues the sharp colour picture of a tile, then its roughness. */
  private refine(t: Tile): void {
    if (t.painting) return;
    t.painting = true;
    const scale = this.quality.groundScale;
    const px = pixelRect(t.rect, scale);
    const canvas = makeCanvas(px.width, px.height);
    const ctx = context2d(canvas);
    const priority = (): number => Math.hypot(t.centre.x - this.focus.x, t.centre.z - this.focus.z) + 10;
    this.queue.add(
      stripJob(PAINTERS.colour, this.base(scale), px, ctx, 0, 0, priority, () => {
        const texture = canvasTexture(canvas, true, this.anisotropy);
        fitTexture(texture, t.rect, px.world);
        const old = t.material.map;
        t.material.map = texture;
        old?.dispose();
        t.colour?.texture.dispose();
        t.colour = { canvas, ctx, texture, px };
        this.changed();
        this.roughness(t);
      }),
    );
  }

  private roughness(t: Tile): void {
    const scale = Math.max(24, Math.round(this.quality.groundScale / 2));
    const px = pixelRect(t.rect, scale);
    const canvas = makeCanvas(px.width, px.height);
    const ctx = context2d(canvas);
    const priority = (): number => Math.hypot(t.centre.x - this.focus.x, t.centre.z - this.focus.z) + 40;
    this.queue.add(
      stripJob(PAINTERS.roughness, this.base(scale), px, ctx, 0, 0, priority, () => {
        const texture = canvasTexture(canvas, false, this.anisotropy);
        fitTexture(texture, t.rect, px.world);
        t.rough?.texture.dispose();
        t.material.roughnessMap = texture;
        t.material.roughness = 1;
        t.material.needsUpdate = true;
        t.rough = { canvas, texture };
        t.painting = false;
        this.changed();
      }),
    );
  }

  /** Where the camera looks: the tiles nearest to it are painted first; close up, the sharp picture follows it. */
  setFocus(x: number, z: number, zoom: number): void {
    this.focus = { x, z };
    const coarse = zoom >= COARSE_FROM;
    if (coarse !== this.coarseMesh) {
      this.coarseMesh = coarse;
      for (const t of this.tiles) t.mesh.geometry.setIndex(coarse ? t.coarseIndex : t.fine);
    }
    if (!this.quality.closeDetail) return;
    if (zoom > 0.42) return;
    const d = this.detail;
    const inner = 0.9;
    const covered = (r: Rect | null): boolean => r !== null && x > r.x0 + inner && x < r.x1 - inner && z > r.z0 + inner && z < r.z1 - inner;
    if (d && (covered(d.rect) || covered(d.pending))) return;
    this.paintDetail(x, z);
  }

  private paintDetail(x: number, z: number): void {
    // One size at every place (detailPixels): the canvas of a texture that is already on the graphics card never changes size.
    const px = detailPixels(x, z);
    if (!this.detail) {
      const canvas = makeCanvas(px.width, px.height);
      const back = makeCanvas(px.width, px.height);
      const texture = canvasTexture(canvas, true, this.anisotropy);
      this.detail = { canvas, back, texture, rect: null, px: null, pending: null, pendingAt: null, cancel: null, picture: 0 };
      shared.uDetail.value = texture;
    }
    const d = this.detail;
    d.cancel?.();
    let cancelled = false;
    d.cancel = () => {
      cancelled = true;
    };
    d.pending = px.world;
    d.pendingAt = { x, z };
    const job = stripJob(PAINTERS.colour, this.base(DETAIL_SCALE), px, context2d(d.back), 0, 0, () => 5, () => {
      if (cancelled) return;
      context2d(d.canvas).drawImage(d.back, 0, 0);
      d.texture.needsUpdate = true;
      d.rect = px.world;
      d.px = px;
      d.picture++;
      d.pending = null;
      d.pendingAt = null;
      d.cancel = null;
      shared.uDetailRect.value.set(px.world.x0, px.world.z0, px.world.x1 - px.world.x0, px.world.z1 - px.world.z0);
      shared.uDetailOn.value = 1;
      this.changed();
    });
    this.queue.add({ priority: job.priority, step: () => cancelled || job.step() }, 'detail');
  }

  /** Sets the crop of each field; repaints only the fields whose look changed. */
  setFields(looks: ReadonlyMap<number, FieldLook>): void {
    const changed: number[] = [];
    for (const [hex, look] of looks) {
      if ((this.looks.get(hex) ?? 'bare') !== look) changed.push(hex);
      this.looks.set(hex, look);
    }
    for (const hex of changed) this.repaintHex(hex);
  }

  /** Paints a field's hex again (its crop changed), with the margin its piece may reach past it. */
  private repaintHex(index: number, reach = 0): void {
    const { col, row } = cellOf(this.map, index);
    const targets: { ctx: CanvasRenderingContext2D; px: PixelRect; scale: number; texture: CanvasTexture; live?: () => boolean }[] = [];
    if (this.coarse) targets.push({ ...this.coarse, scale: COARSE_SCALE });
    for (const t of this.tiles) if (t.colour) targets.push({ ctx: t.colour.ctx, px: t.colour.px, texture: t.colour.texture, scale: this.quality.groundScale });
    // The close picture: the hex's part of it painted again (step 25b, round 2: it was painted again
    // whole, some seconds of the painter's slices, each time a field's crop changed while the game ran);
    // one being painted for a new place of the camera starts again, so that it shows the crop as it is.
    const d = this.detail;
    if (d?.pendingAt) this.paintDetail(d.pendingAt.x, d.pendingAt.z);
    else if (d?.rect && d.px) {
      // Only into the picture it was queued for (step 36): a close picture for another place that lands first is painted from the
      // looks as they are now, and this job's offsets belong to the one before. Today the hex jobs (priority 0) always end before a
      // close picture (priority 5) can land; this keeps it so if the priorities change.
      const picture = d.picture;
      targets.push({ ctx: context2d(d.canvas), px: d.px, texture: d.texture, scale: DETAIL_SCALE, live: () => this.detail === d && d.picture === picture });
    }
    const box = this.map.hexes[index]?.terrain === 'field' ? pieceBox(this.map, index) : null;
    for (const target of targets) {
      // A field's piece may reach a little past its hex (art/plots.ts): its crop is painted there too.
      const r = hexPixelRect(col, row, target.scale);
      if (reach > 0) {
        const pad = Math.ceil(target.scale * reach);
        r.x -= pad;
        r.y -= pad;
        r.width += 2 * pad;
        r.height += 2 * pad;
      }
      if (box) {
        const a = worldToPixel(box.x0, box.y0, target.scale);
        const b = worldToPixel(box.x1, box.y1, target.scale);
        r.width = Math.max(r.x + r.width, Math.ceil(b.x) + 1);
        r.height = Math.max(r.y + r.height, Math.ceil(b.y) + 1);
        r.x = Math.min(r.x, Math.floor(a.x) - 1);
        r.y = Math.min(r.y, Math.floor(a.y) - 1);
        r.width -= r.x;
        r.height -= r.y;
      }
      const x0 = Math.max(r.x, target.px.x);
      const y0 = Math.max(r.y, target.px.y);
      const x1 = Math.min(r.x + r.width, target.px.x + target.px.width);
      const y1 = Math.min(r.y + r.height, target.px.y + target.px.height);
      if (x1 <= x0 || y1 <= y0) continue;
      const job = stripJob(PAINTERS.colour, this.base(target.scale), { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, target.ctx, x0 - target.px.x, y0 - target.px.y, () => 0, () => {
        target.texture.needsUpdate = true;
        // Tiles that still show the coarse picture read it through their own copy of the texture.
        if (this.coarse && target.texture === this.coarse.texture) for (const t of this.tiles) if (!t.colour && t.material.map) t.material.map.needsUpdate = true;
        this.changed();
      });
      const live = target.live;
      this.queue.add(live ? { priority: job.priority, step: () => !live() || job.step() } : job, 'hex');
    }
  }

  /** The pictures that say which photo detail lies where (assets.ts groundLayers), over `rect`. */
  private groundWeights(rect: Rect): void {
    const w = Math.ceil((rect.x1 - rect.x0) * MASK_SCALE);
    const h = Math.ceil((rect.z1 - rect.z0) * MASK_SCALE);
    shared.uWeightsRect.value.set(rect.x0, rect.z0, rect.x1 - rect.x0, rect.z1 - rect.z0);
    const layers = new Uint8Array(w * h * 4);
    const more = new Uint8Array(w * h * 4);
    this.weights = { rect, w, h, layers, more };
    this.weighIn(0, 0, w - 1, h - 1);
    this.moreWeights = new DataTexture(more, w, h, RGBAFormat);
    this.moreWeights.magFilter = LinearFilter;
    this.moreWeights.minFilter = LinearFilter;
    this.moreWeights.needsUpdate = true;
    shared.uGWeights2.value = this.moreWeights;
    this.layerWeights = new DataTexture(layers, w, h, RGBAFormat);
    this.layerWeights.magFilter = LinearFilter;
    this.layerWeights.minFilter = LinearFilter;
    this.layerWeights.needsUpdate = true;
    shared.uGWeights.value = this.layerWeights;
  }

  /** The photo detail's pictures and what they cover (groundWeights). */
  private weights: { rect: Rect; w: number; h: number; layers: Uint8Array; more: Uint8Array } | null = null;

  /** Works the photo detail out again over pixels i0 to i1, j0 to j1 of its pictures (the land as told now: art/features.ts). */
  private weighIn(i0: number, j0: number, i1: number, j1: number): void {
    const wt = this.weights;
    if (!wt) return;
    const model = groundModel(this.map);
    const s = newSample();
    const out = [0, 0, 0, 0, 0, 0];
    for (let j = Math.max(0, j0); j <= Math.min(wt.h - 1, j1); j++) {
      for (let i = Math.max(0, i0); i <= Math.min(wt.w - 1, i1); i++) {
        const x = wt.rect.x0 + ((i + 0.5) / wt.w) * (wt.rect.x1 - wt.rect.x0);
        const z = wt.rect.z0 + ((j + 0.5) / wt.h) * (wt.rect.z1 - wt.rect.z0);
        groundWeightsAt(model, x, z, s, out);
        const o = (j * wt.w + i) * 4;
        wt.layers[o] = out[0] as number;
        wt.layers[o + 1] = out[1] as number;
        wt.layers[o + 2] = out[2] as number;
        wt.layers[o + 3] = out[3] as number;
        wt.more[o] = out[4] as number;
        wt.more[o + 1] = out[5] as number;
      }
    }
  }

  /** Works the photo detail out again round hex `index` (`reach` past it), and uploads it. */
  private reweigh(index: number, reach: number): void {
    const wt = this.weights;
    if (!wt) return;
    const { col, row } = cellOf(this.map, index);
    const c = { x: col + (row & 1 ? 0.5 : 0), z: row * 1.5 * HEX_RADIUS };
    const r = HEX_RADIUS + reach + 0.05;
    // Beyond the rim the land goes with its rim hex (art/ground.ts): to the pictures' edge on that side,
    // and beyond the top or bottom rim, whose rows are set off by half a hex each in turn, up to a whole
    // hex to its side (as render/heights.ts hexBox).
    const last = { col: this.map.cols - 1, row: this.map.rows - 1 };
    const rx = row === 0 || row === last.row ? r + 0.6 : r;
    const x0 = col === 0 ? wt.rect.x0 : c.x - rx;
    const x1 = col === last.col ? wt.rect.x1 : c.x + rx;
    const z0 = row === 0 ? wt.rect.z0 : c.z - r;
    const z1 = row === last.row ? wt.rect.z1 : c.z + r;
    const at = (v: number, v0: number, v1: number, n: number): number => ((v - v0) / (v1 - v0)) * n;
    this.weighIn(Math.floor(at(x0, wt.rect.x0, wt.rect.x1, wt.w)), Math.floor(at(z0, wt.rect.z0, wt.rect.z1, wt.h)), Math.ceil(at(x1, wt.rect.x0, wt.rect.x1, wt.w)), Math.ceil(at(z1, wt.rect.z0, wt.rect.z1, wt.h)));
    if (this.layerWeights) this.layerWeights.needsUpdate = true;
    if (this.moreWeights) this.moreWeights.needsUpdate = true;
  }

  private layerWeights: DataTexture | null = null;
  private moreWeights: DataTexture | null = null;

  /** Changes the quality: a new ground scale repaints every tile. */
  setQuality(q: Quality): void {
    const repaint = q.groundScale !== this.quality.groundScale;
    this.quality = q;
    for (const t of this.tiles) {
      const rich = q.name !== 'low';
      if (rich === (t.material.defines?.['TEVAH_RICH'] !== undefined)) continue;
      t.material.defines = rich ? { TEVAH_RICH: '' } : {};
      t.material.needsUpdate = true;
    }
    if (!q.closeDetail) shared.uDetailOn.value = 0;
    if (repaint) for (const t of this.tiles) this.refine(t);
  }

  /** Whether every tile has its sharp picture. */
  get refined(): boolean {
    return this.tiles.every((t) => t.colour !== null && t.rough !== null);
  }

  stats(): { triangles: number; textureBytes: number; tiles: number } {
    let triangles = 0;
    let textureBytes = 0;
    for (const t of this.tiles) {
      triangles += (t.mesh.geometry.index?.count ?? 0) / 3;
      if (t.colour) textureBytes += t.colour.px.width * t.colour.px.height * 4 * 1.34;
      if (t.rough) textureBytes += t.rough.canvas.width * t.rough.canvas.height * 4 * 1.34;
    }
    if (this.coarse) textureBytes += this.coarse.px.width * this.coarse.px.height * 4 * 1.34;
    if (this.detail) textureBytes += this.detail.canvas.width * this.detail.canvas.height * 4 * 1.34;
    return { triangles, textureBytes, tiles: this.tiles.length };
  }

  dispose(): void {
    for (const t of this.tiles) {
      t.mesh.geometry.dispose();
      t.material.map?.dispose();
      t.material.roughnessMap?.dispose();
      t.material.dispose();
    }
    this.coarse?.texture.dispose();
    this.detail?.texture.dispose();
    this.casterMesh?.geometry.dispose();
    (this.casterMesh?.material as MeshBasicMaterial | undefined)?.dispose();
    this.layerWeights?.dispose();
    this.moreWeights?.dispose();
  }
}
