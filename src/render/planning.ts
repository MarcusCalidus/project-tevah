/**
 * The flat planning view at the farthest zoom: the art's planning picture (flat fills, simple marks,
 * no hex lines) with the ark's outline (filled as far as it is built) and the same fields as on the
 * land over it (the mist and the region washes, shaders.ts PLANNING_FIELDS), seen from straight
 * above. It fades
 * in over the 3D map as the camera reaches the farthest zoom; once it is complete, nothing in 3D is
 * drawn at all.
 *
 * The picture is painted over the map and PLANNING_RIM beyond its rim; the plane it lies on reaches
 * PLANNING_PLANE_PAD further, so that it fills the window at every yaw the camera reaches (a wide
 * map turned across a wide window leaves no empty band beside it: step 26h). Beyond the map's rim
 * the land goes into the mist's own tone over a soft, uneven edge (`rimMist`), as unexplored land
 * does, so nothing is drawn there that the map does not hold.
 *
 * The mist's edge and the plain's are moved a still, uneven way further onto shown land
 * (planningMistReach: waves that run across none of the hexes' rows), so that no run of them stays
 * straight along a row of hexes; it only ever adds mist.
 */

import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace, Vector3, Vector4 } from 'three';
import type { FieldLook } from '../art/ground.ts';
import { HEX_RADIUS, worldToPixel } from '../art/hex.ts';
import { PIECE_PAST_HEX, pieceBox, pieceVersion } from '../art/plots.ts';
import { sceneColours } from '../art/palette.ts';
import { hexPixelRect, planningMarks } from '../art/painter.ts';
import type { GameMap } from '../sim/index.ts';
import { cellOf, mapRect } from './coords.ts';
import { OUTLINE_PX } from './groundmarks.ts';
import type { Rect } from './coords.ts';
import { context2d, makeCanvas, PAINTERS, stripJob } from './painting.ts';
import type { PaintJob, PaintQueue } from './painting.ts';
import { MIST_CLEAR, MIST_FULL, PLAIN_CLEAR, PLAIN_FULL, plainCover, smoothstep } from './fields.ts';
import { PLANNING_FIELDS, PLANNING_MIST_SOFT, planningFieldUniforms } from './shaders.ts';

/** How far beyond the map's rim the picture is painted (world units): the rim's mist is full before its end. */
export const PLANNING_RIM = 0.8;
/**
 * How far round a hex its painting can change when it is told or hidden (world units beyond its
 * border): a mass reaches about 0.23 into its neighbours (art/features.ts MASS_RADIUS) and is read
 * up to PLANNING_WARP off (art/ground.ts).
 */
export const PLANNING_MASS_REACH = 0.45;
/** How far beyond the painted picture the plane reaches (world units): further than the window can show at the farthest zoom at any yaw. */
export const PLANNING_PLANE_PAD = 40;
/** The mist beyond the map's rim: where it starts and where it is full (world units beyond the rim), and how far its edge wanders either way. */
export const RIM_MIST = { from: 0.12, full: 0.42, wander: 0.2 } as const;

/**
 * The still bend of the planning view's mist edge: waves of these heights (world units) and lengths,
 * travelling at these angles (radians from east), with fixed phases: three at each of four lengths,
 * each set's heights about half the last's as its length halves (so the edge wanders as a shore does,
 * at every size), and each travelling within a few degrees of one of the hexes' three rows (0, 60
 * and 120 degrees), so their crests lie across the rows and never along one, and an edge along any
 * row is bent by one of each set at its full height (a wave that travelled square to a row would leave
 * an edge along it straight). Their sum is lifted by PLANNING_MIST_LIFT.
 */
export const PLANNING_MIST_BEND = [
  { height: 0.035, length: 1.6, angle: 0.090, phase: 2.03 },
  { height: 0.035, length: 1.6, angle: 1.137, phase: 0.95 },
  { height: 0.035, length: 1.6, angle: 2.184, phase: 4.09 },
  { height: 0.022, length: 0.8, angle: -0.120, phase: 0.45 },
  { height: 0.022, length: 0.8, angle: 0.927, phase: 3.37 },
  { height: 0.022, length: 0.8, angle: 1.974, phase: 2.3 },
  { height: 0.014, length: 0.4, angle: 0.150, phase: 0.36 },
  { height: 0.014, length: 0.4, angle: 1.197, phase: 3.19 },
  { height: 0.014, length: 0.4, angle: 2.244, phase: 0.24 },
  { height: 0.01, length: 0.24, angle: -0.060, phase: 2.72 },
  { height: 0.01, length: 0.24, angle: 0.987, phase: 0.44 },
  { height: 0.01, length: 0.24, angle: 2.034, phase: 0.57 },
] as const;

/**
 * The waves' sum lies above minus this everywhere the map and the planning picture reach (its
 * lowest there, about -0.19, with room: planning-marks.test.ts samples it), so lifted by it the reach
 * is never below 0; it is held at 0 as well, should it ever dip.
 */
export const PLANNING_MIST_LIFT = 0.22;

/** How much further onto shown land the planning view's mist and plain reach at a ground point (world units of the field's value, never below 0). */
export function planningMistReach(x: number, z: number): number {
  let r = PLANNING_MIST_LIFT;
  for (const w of PLANNING_MIST_BEND) {
    const k = (2 * Math.PI) / w.length;
    r += w.height * Math.sin(k * (Math.cos(w.angle) * x + Math.sin(w.angle) * z) + w.phase);
  }
  return Math.max(0, r);
}

/**
 * How much the planning view's mist covers at a ground point, for a mist value with its drift
 * (fields.ts mistValue plus the drift): as PLANNING_FIELDS draws it, its edge softer than the land's
 * (PLANNING_MIST_SOFT) and moved planningMistReach further onto shown land.
 */
export function planningMistCover(value: number, x: number, z: number): number {
  return 1 - smoothstep(MIST_FULL, MIST_CLEAR + PLANNING_MIST_SOFT, value - planningMistReach(x, z));
}

/** How plain the planning view's ground is at a ground point, for a frontier value (fields.ts frontierValue): as PLANNING_FIELDS draws it. */
export function planningPlainCover(frontier: number, x: number, z: number): number {
  return Math.max(plainCover(frontier), 1 - smoothstep(PLAIN_FULL, PLAIN_CLEAR, frontier - planningMistReach(x, z)));
}

/** The mist beyond the map's rim at a ground point (0 to 1), without its noise (for tests: the shader adds a wander of at most RIM_MIST.wander either way). */
export function rimMistPlain(rect: Rect, x: number, z: number): number {
  const d = Math.max(rect.x0 - x, x - rect.x1, rect.z0 - z, z - rect.z1);
  const t = Math.min(1, Math.max(0, (d - RIM_MIST.from) / (RIM_MIST.full - RIM_MIST.from)));
  return t * t * (3 - 2 * t);
}

const glslReach = (): string =>
  `float planningMistReach(vec2 p) {
  float r = ${PLANNING_MIST_LIFT.toFixed(4)};
${PLANNING_MIST_BEND.map((w) => `  r += ${w.height.toFixed(4)} * sin(${((2 * Math.PI) / w.length).toFixed(5)} * dot(p, vec2(${Math.cos(w.angle).toFixed(5)}, ${Math.sin(w.angle).toFixed(5)})) + ${w.phase.toFixed(4)});`).join('\n')}
  return max(0.0, r);
}`;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** The ark's outline is drawn with the marks' measure of it (groundmarks.ts OUTLINE_PX). */
const glsl = (v: number): string => v.toFixed(2);

/** The fragment shader's text (exported for its tests). */
export const PLANNING_FRAGMENT = /* glsl */ `
${PLANNING_FIELDS}
uniform sampler2D uPlan;
uniform vec4 uPlanRect;
uniform vec4 uPlaneRect;
uniform vec4 uMapBox;
uniform float uAlpha;
uniform vec4 uArk;
uniform float uArkOn;
uniform float uArkFill;
uniform vec3 uArkLine;
uniform vec3 uArkWood;
varying vec2 vUv;
${glslReach()}
// Beyond the map's rim: 0 on the map, rising to 1 a little beyond it, over a soft, uneven edge.
float rimMist(vec2 p) {
  vec2 a = uMapBox.xy - p;
  vec2 b = p - uMapBox.zw;
  float d = max(max(a.x, b.x), max(a.y, b.y));
  d += (vnoise(p * 0.8 + 5.1) * 0.6 + vnoise(p * 2.1 + 1.7) * 0.4 - 0.5) * ${(2 * RIM_MIST.wander).toFixed(4)};
  return smoothstep(${RIM_MIST.from.toFixed(4)}, ${RIM_MIST.full.toFixed(4)}, d);
}
void main() {
  // The ground point, and where it lies on the painted picture (which ends PLANNING_RIM beyond the rim).
  vec2 p = uPlaneRect.xy + vUv * uPlaneRect.zw;
  vec2 uv = (p - uPlanRect.xy) / uPlanRect.zw;
  vec4 tex = texture2D(uPlan, clamp(uv, vec2(0.0), vec2(1.0)));
  vec3 c = tex.rgb;
  if (uArkOn > 0.5) {
    // The ark's outline on the footprint, filled from the west as far as it is built.
    vec2 px = max(fwidth(uv), vec2(1e-6));
    vec2 a = (uv - uArk.xy) / px;
    vec2 b = (uArk.zw - uv) / px;
    float d = min(min(a.x, a.y), min(b.x, b.y));
    float inside = smoothstep(-0.5, 0.5, d);
    float edge = inside * (1.0 - smoothstep(${glsl(OUTLINE_PX.line - 1)}, ${glsl(OUTLINE_PX.line)}, d));
    float filled = inside * smoothstep(${glsl(OUTLINE_PX.fill / 2)}, ${glsl(-OUTLINE_PX.fill / 2)}, (uv.x - mix(uArk.x, uArk.z, uArkFill)) / px.x);
    c = mix(c, uArkWood, filled * 0.9);
    c = mix(c, uArkLine, edge);
  }
  // The mist and the region washes, as on the land, the mist's edge bent further onto shown land.
  c = planningFields(p, c, tex.a, planningMistReach(p));
  // Beyond the rim the land goes into the mist's tone.
  c = mix(c, uMist, rimMist(p));
  gl_FragColor = vec4(c, uAlpha);
  #include <colorspace_fragment>
}`;

const COLOURS = sceneColours();

export class Planning {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly map: GameMap;
  private readonly rect: Rect;
  /** The plane's ground rectangle: the picture's and PLANNING_PLANE_PAD round it. */
  readonly plane: Rect;
  private readonly scale: number;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  private readonly queue: PaintQueue;
  private looks: ReadonlyMap<number, FieldLook> = new Map();
  private pending: PaintJob[] = [];
  private painted = false;
  private readonly changed: () => void;
  private readonly px: { x: number; y: number; width: number; height: number };

  constructor(map: GameMap, rect: Rect, scale: number, queue: PaintQueue, changed: () => void) {
    this.map = map;
    this.rect = rect;
    this.scale = scale;
    this.queue = queue;
    this.changed = changed;
    // The overlay's rectangle in map pixels at this scale (art/hex.ts: pixel 0 is the left edge of column 0 and the top corner of row 0).
    this.px = { x: Math.round((rect.x0 + 0.5) * scale), y: Math.round((rect.z0 + HEX_RADIUS) * scale), width: Math.round((rect.x1 - rect.x0) * scale), height: Math.round((rect.z1 - rect.z0) * scale) };
    this.canvas = makeCanvas(this.px.width, this.px.height);
    this.ctx = context2d(this.canvas);
    this.texture = new CanvasTexture(this.canvas);
    this.texture.flipY = false;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    const map0 = mapRect(map);
    const plane = { x0: rect.x0 - PLANNING_PLANE_PAD, z0: rect.z0 - PLANNING_PLANE_PAD, x1: rect.x1 + PLANNING_PLANE_PAD, z1: rect.z1 + PLANNING_PLANE_PAD };
    this.plane = plane;
    this.material = new ShaderMaterial({
      uniforms: {
        uPlan: { value: this.texture },
        uPlanRect: { value: new Vector4(rect.x0, rect.z0, rect.x1 - rect.x0, rect.z1 - rect.z0) },
        uPlaneRect: { value: new Vector4(plane.x0, plane.z0, plane.x1 - plane.x0, plane.z1 - plane.z0) },
        uMapBox: { value: new Vector4(map0.x0, map0.z0, map0.x1, map0.z1) },
        uAlpha: { value: 0 },
        uArk: { value: new Vector4(0, 0, 0, 0) },
        uArkOn: { value: 0 },
        uArkFill: { value: 0 },
        uArkLine: { value: new Vector3(...COLOURS.bark.deep.linear) },
        uArkWood: { value: new Vector3(...COLOURS.wood.shade.linear) },
        ...planningFieldUniforms(),
      },
      vertexShader: VERTEX,
      fragmentShader: PLANNING_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const w = plane.x1 - plane.x0;
    const h = plane.z1 - plane.z0;
    const geo = new PlaneGeometry(w, h);
    // Lying flat, north up: plane y becomes -z; uv v = 0 at the north edge, as the canvas rows run.
    geo.rotateX(-Math.PI / 2);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    this.mesh = new Mesh(geo, this.material);
    this.mesh.position.set(plane.x0 + w / 2, 0, plane.z0 + h / 2);
    this.mesh.renderOrder = 15;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'planning';
  }

  private base(): { map: GameMap; scale: number; fields: (i: number) => FieldLook; shown: (i: number) => boolean } {
    return { map: this.map, scale: this.scale, fields: (i) => this.looks.get(i) ?? 'bare', shown: this.shown };
  }

  /** Which hexes may be told: the others are painted in one plain tone, with no mark. */
  private shown: (index: number) => boolean = () => true;

  /** A new set of shown hexes: those that changed are painted again, and every mark that came or went with them. */
  setShown(shown: (index: number) => boolean, changed: readonly number[]): void {
    this.shown = shown;
    this.repaint(changed, PLANNING_MASS_REACH);
    // The marks are scattered over the masses as they may be told (art/painter.ts planningMarks): a
    // mark that came, went or changed is painted again where it stands, also beyond the changed hexes.
    // Working them out takes some milliseconds, so it waits for the painter's time, never the tick's.
    if (this.painted && !this.marksDue) {
      this.marksDue = true;
      this.queue.add({ priority: () => 1, step: () => this.markChanges() }, 'planning');
    }
    // A field's piece that changed with the land explored beside it (art/plots.ts showPlots): its
    // hex and as far round it as any piece reaches, where the old piece lay and the new one lies.
    const moved = this.map.fields.filter((f) => (this.pieces.get(f) ?? 0) !== pieceVersion(this.map, f));
    for (const f of moved) this.pieces.set(f, pieceVersion(this.map, f));
    this.repaint(moved, PIECE_PAST_HEX);
  }

  /** What may be told as the marks were last painted (the whole picture, or markChanges). */
  private markedWith: ((index: number) => boolean) | null = null;

  /** Whether markChanges is queued. */
  private marksDue = false;

  /** Paints again where a mark came, went or changed since the marks were last painted. */
  private markChanges(): boolean {
    this.marksDue = false;
    const was = this.markedWith;
    const shown = this.shown;
    this.markedWith = shown;
    if (!was || was === shown) return true;
    // Both are kept per `shown` (planningMarks), and a mark that stays is the same object.
    const before = planningMarks(this.map, was);
    const marks = planningMarks(this.map, shown);
    const old = new Map(before.map((m) => [m.id, m]));
    const now = new Map(marks.map((m) => [m.id, m]));
    for (const m of [...before, ...marks]) if (old.get(m.id) !== now.get(m.id)) this.repaintAround(m.x, m.y, m.reach);
    return true;
  }

  /** The version of each field's piece as last painted (art/plots.ts pieceVersion). */
  private readonly pieces = new Map<number, number>();

  /** Queues the whole picture, to be painted when the page has time. */
  paint(priority: number): void {
    const shown = this.shown;
    const job = stripJob(PAINTERS.planning, this.base(), this.px, this.ctx, 0, 0, () => priority, () => {
      this.painted = true;
      this.markedWith = shown;
      this.texture.needsUpdate = true;
      this.pending = this.pending.filter((j) => j !== job);
      this.changed();
    });
    this.pending.push(job);
    this.queue.add(job, 'planning');
  }

  /** Finishes painting at once (when the planning view is about to show). */
  ensure(): void {
    if (this.painted) return;
    for (const job of this.pending) while (!job.step());
    this.pending = [];
    this.painted = true;
    this.markedWith ??= this.shown;
  }

  setFields(looks: ReadonlyMap<number, FieldLook>, changed: readonly number[]): void {
    this.looks = new Map(looks);
    this.repaint(changed);
  }

  /** Paints again the square of `reach` round a ground point. */
  private repaintAround(x: number, z: number, reach: number): void {
    const a = worldToPixel(x - reach, z - reach, this.scale);
    const b = worldToPixel(x + reach, z + reach, this.scale);
    this.repaintPixels(Math.floor(a.x) - 2, Math.floor(a.y) - 2, Math.ceil(b.x) + 2, Math.ceil(b.y) + 2);
  }

  /** Queues a rectangle of map pixels to be painted again (clipped to the picture). */
  private repaintPixels(x0: number, y0: number, x1: number, y1: number): void {
    x0 = Math.max(x0, this.px.x);
    y0 = Math.max(y0, this.px.y);
    x1 = Math.min(x1, this.px.x + this.px.width);
    y1 = Math.min(y1, this.px.y + this.px.height);
    if (x1 <= x0 || y1 <= y0) return;
    this.queue.add(
      stripJob(PAINTERS.planning, this.base(), { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, this.ctx, x0 - this.px.x, y0 - this.px.y, () => 1, () => {
        this.texture.needsUpdate = true;
        this.changed();
      }),
      'planning',
    );
  }

  private repaint(changed: readonly number[], reach = PLANNING_MASS_REACH): void {
    if (!this.painted) return;
    for (const hex of changed) {
      const { col, row } = cellOf(this.map, hex);
      const r = hexPixelRect(col, row, this.scale);
      // The masses of a hex reach past its border (art/features.ts MASS_RADIUS, art/ground.ts
      // PLANNING_WARP): repaint a little more than the hex; a field's piece may reach further
      // (art/plots.ts), and its whole box is painted again. The marks are painted again by setShown.
      const pad = Math.ceil(this.scale * Math.max(PLANNING_MASS_REACH, reach));
      let x0 = r.x - pad;
      let y0 = r.y - pad;
      let x1 = r.x + r.width + pad;
      let y1 = r.y + r.height + pad;
      if (this.map.hexes[hex]?.terrain === 'field') {
        const box = pieceBox(this.map, hex);
        const a = worldToPixel(box.x0, box.y0, this.scale);
        const b = worldToPixel(box.x1, box.y1, this.scale);
        x0 = Math.min(x0, Math.floor(a.x) - 1);
        y0 = Math.min(y0, Math.floor(a.y) - 1);
        x1 = Math.max(x1, Math.ceil(b.x) + 1);
        y1 = Math.max(y1, Math.ceil(b.y) + 1);
      }
      this.repaintPixels(x0, y0, x1, y1);
    }
  }

  /**
   * The ark on the planning view: its outline on the footprint (world rectangle), filled from the
   * west as far as it is built (0–1); null while the hull has no size.
   */
  setArk(ark: { x0: number; z0: number; x1: number; z1: number; built: number } | null): void {
    const u = this.material.uniforms;
    if (!u['uArkOn'] || !u['uArk'] || !u['uArkFill']) return;
    u['uArkOn'].value = ark ? 1 : 0;
    if (!ark) return;
    const w = this.rect.x1 - this.rect.x0;
    const h = this.rect.z1 - this.rect.z0;
    (u['uArk'].value as Vector4).set((ark.x0 - this.rect.x0) / w, (ark.z0 - this.rect.z0) / h, (ark.x1 - this.rect.x0) / w, (ark.z1 - this.rect.z0) / h);
    u['uArkFill'].value = Math.min(1, Math.max(0, ark.built));
  }

  /** How much of the planning view shows, 0 to 1. */
  setAmount(a: number): void {
    if (a > 0) this.ensure();
    const u = this.material.uniforms['uAlpha'];
    if (u) u.value = a;
    this.mesh.visible = a > 0;
  }

  get bytes(): number {
    return this.canvas.width * this.canvas.height * 4 * 1.34;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
    this.mesh.geometry.dispose();
  }
}
