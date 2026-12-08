/**
 * The flat planning view at the farthest zoom: the art's planning picture (flat fills, simple marks,
 * no hex lines) with the ark's outline (filled as far as it is built) and the same fields as on the
 * land over it (the mist and the region washes, shaders.ts PLANNING_FIELDS), seen from straight
 * above. It fades
 * in over the 3D map as the camera reaches the farthest zoom; once it is complete, nothing in 3D is
 * drawn at all.
 */

import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace, Vector3, Vector4 } from 'three';
import type { FieldLook } from '../art/ground.ts';
import { HEX_RADIUS, worldToPixel } from '../art/hex.ts';
import { PIECE_PAST_HEX, pieceBox, pieceVersion } from '../art/plots.ts';
import { sceneColours } from '../art/palette.ts';
import { hexPixelRect } from '../art/painter.ts';
import type { GameMap } from '../sim/index.ts';
import { cellOf } from './coords.ts';
import { OUTLINE_PX } from './groundmarks.ts';
import type { Rect } from './coords.ts';
import { context2d, makeCanvas, PAINTERS, stripJob } from './painting.ts';
import type { PaintJob, PaintQueue } from './painting.ts';
import { PLANNING_FIELDS, planningFieldUniforms } from './shaders.ts';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** The ark's outline is drawn with the marks' measure of it (groundmarks.ts OUTLINE_PX). */
const glsl = (v: number): string => v.toFixed(2);

const FRAGMENT = /* glsl */ `
${PLANNING_FIELDS}
uniform sampler2D uPlan;
uniform vec4 uPlanRect;
uniform float uAlpha;
uniform vec4 uArk;
uniform float uArkOn;
uniform float uArkFill;
uniform vec3 uArkLine;
uniform vec3 uArkWood;
varying vec2 vUv;
void main() {
  vec4 p = texture2D(uPlan, vUv);
  vec3 c = p.rgb;
  if (uArkOn > 0.5) {
    // The ark's outline on the footprint, filled from the west as far as it is built.
    vec2 px = max(fwidth(vUv), vec2(1e-6));
    vec2 a = (vUv - uArk.xy) / px;
    vec2 b = (uArk.zw - vUv) / px;
    float d = min(min(a.x, a.y), min(b.x, b.y));
    float inside = smoothstep(-0.5, 0.5, d);
    float edge = inside * (1.0 - smoothstep(${glsl(OUTLINE_PX.line - 1)}, ${glsl(OUTLINE_PX.line)}, d));
    float filled = inside * smoothstep(${glsl(OUTLINE_PX.fill / 2)}, ${glsl(-OUTLINE_PX.fill / 2)}, (vUv.x - mix(uArk.x, uArk.z, uArkFill)) / px.x);
    c = mix(c, uArkWood, filled * 0.9);
    c = mix(c, uArkLine, edge);
  }
  // The mist and the region washes, as on the land.
  c = planningFields(uPlanRect.xy + vUv * uPlanRect.zw, c, p.a);
  gl_FragColor = vec4(c, uAlpha);
  #include <colorspace_fragment>
}`;

const COLOURS = sceneColours();

export class Planning {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly map: GameMap;
  private readonly rect: Rect;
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
    this.material = new ShaderMaterial({
      uniforms: {
        uPlan: { value: this.texture },
        uPlanRect: { value: new Vector4(rect.x0, rect.z0, rect.x1 - rect.x0, rect.z1 - rect.z0) },
        uAlpha: { value: 0 },
        uArk: { value: new Vector4(0, 0, 0, 0) },
        uArkOn: { value: 0 },
        uArkFill: { value: 0 },
        uArkLine: { value: new Vector3(...COLOURS.bark.deep.linear) },
        uArkWood: { value: new Vector3(...COLOURS.wood.shade.linear) },
        ...planningFieldUniforms(),
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const w = rect.x1 - rect.x0;
    const h = rect.z1 - rect.z0;
    const geo = new PlaneGeometry(w, h);
    // Lying flat, north up: plane y becomes -z; uv v = 0 at the north edge, as the canvas rows run.
    geo.rotateX(-Math.PI / 2);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    this.mesh = new Mesh(geo, this.material);
    this.mesh.position.set(rect.x0 + w / 2, 0, rect.z0 + h / 2);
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

  /** A new set of shown hexes: those that changed are painted again. */
  setShown(shown: (index: number) => boolean, changed: readonly number[]): void {
    this.shown = shown;
    this.repaint(changed);
    // A field's piece that changed with the land explored beside it (art/plots.ts showPlots): its
    // hex and as far round it as any piece reaches, where the old piece lay and the new one lies.
    const moved = this.map.fields.filter((f) => (this.pieces.get(f) ?? 0) !== pieceVersion(this.map, f));
    for (const f of moved) this.pieces.set(f, pieceVersion(this.map, f));
    this.repaint(moved, PIECE_PAST_HEX);
  }

  /** The version of each field's piece as last painted (art/plots.ts pieceVersion). */
  private readonly pieces = new Map<number, number>();

  /** Queues the whole picture, to be painted when the page has time. */
  paint(priority: number): void {
    const job = stripJob(PAINTERS.planning, this.base(), this.px, this.ctx, 0, 0, () => priority, () => {
      this.painted = true;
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
  }

  setFields(looks: ReadonlyMap<number, FieldLook>, changed: readonly number[]): void {
    this.looks = new Map(looks);
    this.repaint(changed);
  }

  private repaint(changed: readonly number[], reach = 0.3): void {
    if (!this.painted) return;
    for (const hex of changed) {
      const { col, row } = cellOf(this.map, hex);
      const r = hexPixelRect(col, row, this.scale);
      // Planning marks of neighbours can reach in: repaint a little more than the hex; a field's
      // piece may reach further (art/plots.ts), and its whole box is painted again.
      const pad = Math.ceil(this.scale * Math.max(0.3, reach));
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
      x0 = Math.max(x0, this.px.x);
      y0 = Math.max(y0, this.px.y);
      x1 = Math.min(x1, this.px.x + this.px.width);
      y1 = Math.min(y1, this.px.y + this.px.height);
      if (x1 <= x0 || y1 <= y0) continue;
      this.queue.add(
        stripJob(PAINTERS.planning, this.base(), { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, this.ctx, x0 - this.px.x, y0 - this.px.y, () => 1, () => {
          this.texture.needsUpdate = true;
          this.changed();
        }),
        'planning',
      );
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
