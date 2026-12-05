/**
 * The flat planning view at the farthest zoom: the art's planning picture (flat fills, one simple
 * mark per hex, the grid) with the fog and region overlays on it, seen from straight above. It fades
 * in over the 3D map as the camera reaches the farthest zoom; once it is complete, nothing in 3D is
 * drawn at all.
 */

import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace } from 'three';
import type { Texture } from 'three';
import type { FieldLook } from '../art/ground.ts';
import { HEX_RADIUS } from '../art/hex.ts';
import { hexPixelRect } from '../art/painter.ts';
import type { GameMap } from '../sim/index.ts';
import { cellOf } from './coords.ts';
import type { Rect } from './coords.ts';
import { context2d, makeCanvas, PAINTERS, stripJob } from './painting.ts';
import type { PaintJob, PaintQueue } from './painting.ts';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uPlan;
uniform sampler2D uOverlay;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  vec4 p = texture2D(uPlan, vUv);
  vec4 o = texture2D(uOverlay, vUv);
  gl_FragColor = vec4(mix(p.rgb, o.rgb, o.a), uAlpha);
  #include <colorspace_fragment>
}`;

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

  constructor(map: GameMap, rect: Rect, scale: number, overlay: Texture, queue: PaintQueue, changed: () => void) {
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
      uniforms: { uPlan: { value: this.texture }, uOverlay: { value: overlay }, uAlpha: { value: 0 } },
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

  private base(): { map: GameMap; scale: number; fields: (i: number) => FieldLook } {
    return { map: this.map, scale: this.scale, fields: (i) => this.looks.get(i) ?? 'bare' };
  }

  /** Queues the whole picture, to be painted when the page has time. */
  paint(priority: number): void {
    const job = stripJob(PAINTERS.planning, this.base(), this.px, this.ctx, 0, 0, () => priority, () => {
      this.painted = true;
      this.texture.needsUpdate = true;
      this.pending = this.pending.filter((j) => j !== job);
      this.changed();
    });
    this.pending.push(job);
    this.queue.add(job);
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
    if (!this.painted) return;
    for (const hex of changed) {
      const { col, row } = cellOf(this.map, hex);
      const r = hexPixelRect(col, row, this.scale);
      // Planning marks of neighbours can reach in: repaint a little more than the hex.
      const pad = Math.ceil(this.scale * 0.3);
      const x0 = Math.max(r.x - pad, this.px.x);
      const y0 = Math.max(r.y - pad, this.px.y);
      const x1 = Math.min(r.x + r.width + pad, this.px.x + this.px.width);
      const y1 = Math.min(r.y + r.height + pad, this.px.y + this.px.height);
      if (x1 <= x0 || y1 <= y0) continue;
      this.queue.add(
        stripJob(PAINTERS.planning, this.base(), { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, this.ctx, x0 - this.px.x, y0 - this.px.y, () => 1, () => {
          this.texture.needsUpdate = true;
          this.changed();
        }),
      );
    }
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
