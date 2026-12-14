/**
 * Timber moved by hand, drawn (step 25c, decision 130): for each of the eight, the log dragged on the
 * ground or the sledge with its logs, and the rope from the hand over the right shoulder to it, where
 * rt-loads.ts says they lie. Everything is built once (the log taken out of the piles' model, the
 * sledge's geometry, eight places with their meshes and a rope each) and only placed in a frame: no
 * geometry, material or mesh is made while the game runs (`builds`, held by the tests).
 *
 * - **The log** is the piles' log (tools/blender/models_trees.py `log_pile`, the model set's
 *   `logStack`): one log of the pile's bottom row, taken out of its geometry with its bark and its cut
 *   ends and drawn in the pile's own materials (`logFrom`), so that a log dragged and a log piled are
 *   plainly the same thing. Its front end is lifted a hand's breadth by the rope, its back end lies on
 *   the ground; it shows its back end's cut face.
 * - **The rope** is a thin swept cord (never a line primitive, which has no width far out and
 *   flickers), at its real thickness close up and never thinner than about half a screen pixel far out.
 *   Its upper end is the right hand's grip as the skeleton is posed in this frame (figures.ts
 *   `ropeHold`), it runs over the right shoulder and off its back, and down with a little sag to the
 *   log's front end, fastened into its cut face with no turn round it (or to the sledge's bridle).
 * - A thing fades in and away with its own materials while it fades (CONTRIBUTING section 4: over
 *   `FADE_S`), and casts a shadow as the figure does (the one sun: all shadows fall one way).
 */

import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LOG_LENGTH, LOG_LIFT, LOG_RADIUS, PULL_SIDE, ROPE_MIN_PX, ROPE_RADIUS, ROPE_SAG, SLEDGE, sledgeGeometry, TOW, sledgeLogHeight, TIE_UP, timberColour } from '../art/rt-timber.ts';
import type { Figures } from './figures.ts';
import type { HeightGrid } from './heights.ts';
import type { ModelLibrary } from './models.ts';
import type { Quality } from './quality.ts';
import type { TowShown } from './rt-loads.ts';
import { patchObject } from './shaders.ts';

/** Scene units per metre. */
const M = 1 / 20;
/** Points of the rope from the shoulder's back down to what it pulls, and the sides of its section. */
const ROPE_RUN = 12;
export const ROPE_SIDES = 6;
/** Where between its ends a log or a sledge's runners are kept clear of the land: at a quarter of the land's grid step (the land is drawn straight between its points), and at most this many spans. */
const RISE_SAMPLES = 64;

/** The rope's points: the hand, over the shoulder, off its back, then the run. */
const ROPE_POINTS = 3 + ROPE_RUN;

/** A log as the layer draws it: its parts (bark and cut ends) in its own frame, metres, the front end's middle at the origin and the log along +z. */
export interface LogParts {
  readonly parts: readonly { readonly geometry: BufferGeometry; readonly material: Material }[];
}

/**
 * One log of the piles' model (`logStack`, variant 0), with its bark and its cut ends, in the frame
 * the layer draws it in (metres; the front end's middle at the origin, the log along +z, its length
 * `LOG_LENGTH` and its radius `LOG_RADIUS` as the pile's are): the triangles of the front log of the
 * pile's bottom row (every one of whose corners lies in it). A stand-in pile (no model file) is a single
 * log already and is only turned and scaled. Null where the library has no pile at all.
 */
/** How far beyond its radius a corner of the front log may lie (its bark is not a true cylinder), metres. */
const LOG_SLACK = 0.035;

export function logFrom(library: ModelLibrary): LogParts | null {
  const model = library.get('logStack', 0);
  if (!model) return null;
  const v = new Vector3();
  const pick: { geometry: BufferGeometry; material: Material }[] = [];
  for (const part of model.parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (model.metric) {
      // The pile lies along x; its bottom row's logs lie side by side across z, the next row in their
      // hollows. Keep the triangles of the front one of the bottom row: every corner within its radius
      // (and a little) of its axis. The logs next to it and above it touch it along a line only, so none
      // of their triangles is kept whole.
      const pos = g.getAttribute('position');
      const keep: number[] = [];
      const ay = model.min.y + LOG_RADIUS;
      const az = model.min.z + model.size.z - LOG_RADIUS;
      for (let t = 0; t < pos.count; t += 3) {
        let inside = true;
        for (let k = 0; k < 3 && inside; k++) {
          v.fromBufferAttribute(pos, t + k);
          if (Math.hypot(v.y - ay, v.z - az) > LOG_RADIUS + LOG_SLACK) inside = false;
        }
        if (inside) keep.push(t, t + 1, t + 2);
      }
      const out = new BufferGeometry();
      for (const name of Object.keys(g.attributes)) {
        const a = g.getAttribute(name);
        const data = new Float32Array(keep.length * a.itemSize);
        keep.forEach((src, i) => {
          for (let c = 0; c < a.itemSize; c++) data[i * a.itemSize + c] = a.getComponent(src, c);
        });
        out.setAttribute(name, new BufferAttribute(data, a.itemSize, a.normalized));
      }
      g.dispose();
      if (keep.length > 0) pick.push({ geometry: out, material: part.material });
      else out.dispose();
    } else pick.push({ geometry: g, material: part.material });
  }
  if (pick.length === 0) return null;
  // The log's box, its long axis, and the frame: the axis to +z from the front end (the end towards +x, or +z for a stand-in), scaled to the pile's size.
  const box = { min: new Vector3(Infinity, Infinity, Infinity), max: new Vector3(-Infinity, -Infinity, -Infinity) };
  for (const p of pick) {
    p.geometry.computeBoundingBox();
    const b = p.geometry.boundingBox;
    if (!b) continue;
    box.min.min(b.min);
    box.max.max(b.max);
  }
  const size = new Vector3().subVectors(box.max, box.min);
  const alongX = size.x >= size.z;
  const length = alongX ? size.x : size.z;
  const scale = model.metric ? 1 : LOG_LENGTH / Math.max(1e-6, length);
  const cy = (box.min.y + box.max.y) / 2;
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  const m = new Matrix4();
  if (alongX) {
    // x (front end at max x) to +z: the front end at the origin, the log behind it along +z.
    m.set(0, 0, scale, -scale * cz, 0, scale, 0, -scale * cy, -scale, 0, 0, scale * box.max.x, 0, 0, 0, 1);
  } else m.set(scale, 0, 0, -scale * cx, 0, scale, 0, -scale * cy, 0, 0, -scale, scale * box.max.z, 0, 0, 0, 1);
  for (const p of pick) {
    p.geometry.applyMatrix4(m);
    p.geometry.computeBoundingSphere();
  }
  return { parts: pick };
}

/** One member's things: the log, the sledge with its logs, the rope, and the materials they fade with. */
interface Place {
  readonly log: Group;
  readonly sledge: Group;
  readonly sledgeLogs: Group;
  readonly rope: Mesh;
  readonly ropePos: Float32Array;
  /** The rope's points in this frame (kept, so that a frame makes none). */
  readonly ropePts: Vector3[];
  /** Each mesh's own material (a clone of the shared one), so that one member's things fade alone. */
  readonly own: Map<Mesh, MeshStandardMaterial>;
  faded: number;
}

/** What the layer draws everyone's things from, made once. */
interface Kit {
  readonly log: LogParts;
  readonly sledge: BufferGeometry;
  readonly sledgeMaterial: MeshStandardMaterial;
  readonly ropeMaterial: MeshStandardMaterial;
  /** The three logs on a sledge, merged by part. */
  readonly load: readonly { readonly geometry: BufferGeometry; readonly material: Material }[];
}

export class RtLoadsLayer {
  readonly group = new Group();
  private readonly heights: HeightGrid;
  private quality: Quality;
  private kit: Kit | null = null;
  private readonly places = new Map<string, Place>();
  /** For the tests and the numbers: geometries, materials and meshes made (only with a new kit, never in a frame). */
  readonly counts = { builds: 0, frames: 0 };
  private readonly hold = { hand: new Vector3(), over: new Vector3(), off: new Vector3() };
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly lie = new Vector3();
  private readonly side = new Vector3();

  constructor(heights: HeightGrid, quality: Quality) {
    this.heights = heights;
    this.quality = quality;
    this.group.name = 'rt-loads';
  }

  /** The pile's log from the library (its model file once loaded, a stand-in before): the kit and the eight places are made again. */
  useLog(library: ModelLibrary, members: readonly string[]): void {
    const log = logFrom(library);
    if (!log) return;
    this.disposeKit();
    const sledgeMaterial = new MeshStandardMaterial({ name: 'sledge', vertexColors: true, roughness: 0.88, metalness: 0, flatShading: true });
    patchObject(sledgeMaterial, 'sledge');
    const ropeMaterial = new MeshStandardMaterial({ name: 'rope', color: timberColour('rope'), roughness: 0.95, metalness: 0 });
    patchObject(ropeMaterial, 'rope');
    // The three logs on the sledge, merged by part, in the sledge's frame (SLEDGE.logs).
    const load = log.parts.map((p) => {
      const copies = SLEDGE.logs.map(([x, z], i) => p.geometry.clone().applyMatrix4(new Matrix4().makeTranslation(x, sledgeLogHeight(i), z)));
      const merged = mergeGeometries(copies, false) ?? p.geometry.clone();
      for (const c of copies) c.dispose();
      return { geometry: merged, material: p.material };
    });
    this.kit = { log, sledge: sledgeGeometry(), sledgeMaterial, ropeMaterial, load };
    this.counts.builds += 3 + load.length + log.parts.length;
    for (const key of members) this.place(key);
  }

  /** The things of one member, made once (with the kit). */
  private place(key: string): Place | null {
    const kit = this.kit;
    if (!kit) return null;
    let p = this.places.get(key);
    if (p) return p;
    const own = new Map<Mesh, MeshStandardMaterial>();
    const mesh = (geometry: BufferGeometry, material: Material): Mesh => {
      const m = new Mesh(geometry, material);
      const mine = ownOf(material);
      if (mine) own.set(m, mine);
      m.receiveShadow = true;
      return m;
    };
    const log = new Group();
    for (const part of kit.log.parts) log.add(mesh(part.geometry, part.material));
    log.scale.setScalar(M);
    const sledge = new Group();
    sledge.add(mesh(kit.sledge, kit.sledgeMaterial));
    const sledgeLogs = new Group();
    for (const part of kit.load) sledgeLogs.add(mesh(part.geometry, part.material));
    sledge.add(sledgeLogs);
    sledge.scale.setScalar(M);
    const ropePos = new Float32Array(ROPE_POINTS * ROPE_SIDES * 3);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(ropePos, 3));
    g.setIndex(ropeIndex());
    const rope = mesh(g, kit.ropeMaterial);
    rope.frustumCulled = false;
    rope.receiveShadow = false;
    log.visible = false;
    sledge.visible = false;
    rope.visible = false;
    this.group.add(log, sledge, rope);
    p = { log, sledge, sledgeLogs, rope, ropePos, ropePts: Array.from({ length: ROPE_POINTS }, () => new Vector3()), own, faded: 1 };
    this.places.set(key, p);
    this.counts.builds += 4 + own.size;
    return p;
  }

  setQuality(q: Quality): void {
    this.quality = q;
  }

  /**
   * One frame: each member's things where rt-loads.ts says, the rope from the hand as the figure is
   * posed now (`figures.ropeHold`), at least `ROPE_MIN_PX` wide at `pxPerUnit` (CSS pixels per scene unit).
   */
  frame(tows: readonly TowShown[], figures: Pick<Figures, 'ropeHold' | 'drivenNear' | 'dragWeight'>, pxPerUnit: number): void {
    this.counts.frames++;
    for (const t of tows) {
      const p = this.places.get(t.key);
      if (!p) continue;
      // As far as it and its figure are faded in (a figure on land the map does not show fades, and what it pulls with it).
      const alpha = t.alpha * t.seen;
      const on = t.prop !== null && alpha > 0;
      p.log.visible = on && t.prop === 'log';
      p.sledge.visible = on && t.prop === 'sledge';
      p.sledgeLogs.visible = p.sledge.visible && t.laden > 0;
      const held = on && figures.ropeHold(t.key, this.hold);
      p.rope.visible = held;
      if (!on) continue;
      const cast = this.quality.shadowMap > 0 && figures.drivenNear(t.key) && alpha >= 1;
      this.fade(p, alpha, t.laden, cast);
      // It trails behind the right shoulder that pulls it (PULL_SIDE to the right of the way it goes), so
      // that the rope runs back along the line of travel, beside the body and never across it.
      const ax = t.fx - t.bx;
      const ay = t.fy - t.by;
      const al = Math.hypot(ax, ay) || 1;
      const sx = (-ay / al) * PULL_SIDE * M;
      const sy = (ax / al) * PULL_SIDE * M;
      const fx = t.fx + sx;
      const fy = t.fy + sy;
      const bx = t.bx + sx;
      const by = t.by + sy;
      const hf = this.heights.at(fx, fy);
      const hb = this.heights.at(bx, by);
      // The tie: where the rope reaches the thing, world units.
      const tie = this.a;
      if (t.prop === 'log') {
        // Lifted at the front, lying at the back, and over any rise of the land between, which would
        // otherwise show through it as a pale band across the log.
        const rise = this.rise(fx, fy, hf + (LOG_RADIUS + LOG_LIFT) * M, bx, by, hb + LOG_RADIUS * M, LOG_RADIUS * M);
        const yf = hf + (LOG_RADIUS + LOG_LIFT) * M + rise;
        const yb = hb + LOG_RADIUS * M + rise;
        p.log.position.set(fx, yf, fy);
        p.log.lookAt(bx, yb, by);
        p.log.updateMatrixWorld(true);
        // Into the front end's cut face, a little above its middle (a hair inside, so that the rope's end does not show).
        tie.set(0, TIE_UP, 0.01).applyMatrix4(p.log.matrixWorld);
      } else {
        // The runners lie on the land from where they are level to their end; the bridle's point is in the air ahead.
        const level = SLEDGE.level / SLEDGE.end;
        const lx = fx + (bx - fx) * level;
        const ly = fy + (by - fy) * level;
        const hl = this.heights.at(lx, ly);
        const run = (SLEDGE.end - SLEDGE.level) * M;
        const slope = (hl - hb) / run;
        // The runners stay over any rise of the land between where they are level and their end.
        const rise = this.rise(lx, ly, hl, bx, by, hb, 0);
        const y0 = hl + slope * SLEDGE.level * M + rise;
        p.sledge.position.set(fx, y0, fy);
        p.sledge.lookAt(bx, y0 - slope * SLEDGE.end * M, by);
        p.sledge.updateMatrixWorld(true);
        tie.set(0, SLEDGE.tipHeight * 0.8, 0).applyMatrix4(p.sledge.matrixWorld);
      }
      // The rope is at the hand only as far as the figure is in the pulling movement over a half: a hand
      // that has let go (laid down) or not yet taken hold (taken up) holds none, and the rope lies on the
      // ground from the thing towards the figure, its upper end coming down from the hand or going up to it.
      if (held) this.rope(p, t, tie, pxPerUnit, Math.min(1, Math.max(0, (figures.dragWeight(t.key) - 0.5) / 0.5)));
    }
  }

  /**
   * How far a straight thing from (x0, z0) at height y0 to (x1, z1) at y1 must rise so that its
   * underside, `under` below its line, clears the land everywhere between (world units, at least 0).
   */
  private rise(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, under: number): number {
    let most = 0;
    const n = Math.min(RISE_SAMPLES, Math.max(4, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (this.heights.step / 4))));
    for (let i = 1; i < n; i++) {
      const s = i / n;
      const ground = this.heights.at(x0 + (x1 - x0) * s, z0 + (z1 - z0) * s);
      most = Math.max(most, ground - (y0 + (y1 - y0) * s - under));
    }
    return most;
  }

  /**
   * The rope: the hand, over the shoulder, off its back, then down with a little sag to the tie, never
   * below the land; with `grip` under 1 its upper end comes down towards where it lies on the ground
   * (`lying`), all of it there at 0. Where the tie lies ahead of the figure (it turned back towards what
   * it pulls), the rope runs down its right side to the ground (`SIDE_DROP`) and on along the ground to
   * the tie, never through the body; the way bends over from the one to the other as the tie comes round.
   */
  private rope(p: Place, t: TowShown, tie: Vector3, pxPerUnit: number, grip: number): void {
    const { hand, over, off } = this.hold;
    const radius = Math.max(ROPE_RADIUS * M, (ROPE_MIN_PX / Math.max(1e-6, pxPerUnit)) / 2);
    const pts = p.ropePts;
    // The figure's facing and its right, and how far the tie lies ahead of it (0: well behind, 1: ahead).
    const ux = Math.sin(t.rot);
    const uz = Math.cos(t.rot);
    const ahead = (tie.x - t.px) * ux + (tie.z - t.py) * uz;
    const round = Math.min(1, Math.max(0, (ahead - AHEAD_FROM * M) / ((AHEAD_TO - AHEAD_FROM) * M)));
    const side = this.side;
    side.set(t.px - uz * SIDE_DROP[0] * M + ux * SIDE_DROP[1] * M, 0, t.py + ux * SIDE_DROP[0] * M + uz * SIDE_DROP[1] * M);
    side.y = this.heights.at(side.x, side.z) + radius;
    if (grip < 1) {
      // Where the rope's upper end lies on the ground: from the tie towards the figure, short of its feet;
      // beside its right foot where the tie lies ahead.
      const lie = this.lie;
      lie.set(hand.x - tie.x, 0, hand.z - tie.z);
      const reach = lie.length();
      const l = Math.min(TOW * M, Math.max(0.2 * M, reach - 0.4 * M));
      if (reach > 1e-9) lie.multiplyScalar(l / reach);
      else lie.set(0, 0, l);
      lie.add(tie);
      lie.y = this.heights.at(lie.x, lie.z) + radius;
      lie.lerp(side, round);
      for (const [i, from] of [hand, over, off].entries()) (pts[i] as Vector3).lerpVectors(lie, from, grip);
    } else {
      (pts[0] as Vector3).copy(hand);
      (pts[1] as Vector3).copy(over);
      (pts[2] as Vector3).copy(off);
    }
    const top = pts[2] as Vector3;
    const span = top.distanceTo(tie);
    // Taut at a rope's length, sagging more as it slackens (the thing lies still while the figure comes back towards it).
    const slack = Math.min(1, Math.max(0, 1 - span / ((TOW + 0.3) * M)));
    const sag = (0.03 + (ROPE_SAG - 0.03) * slack) * M * (1 - round);
    // Round the right side: down to `side`, then along the ground to the tie, split by length.
    const down = top.distanceTo(side);
    const split = down / Math.max(1e-9, down + side.distanceTo(tie));
    const via = this.b;
    for (let i = 1; i <= ROPE_RUN; i++) {
      const s = i / ROPE_RUN;
      const q = (pts[2 + i] as Vector3).lerpVectors(top, tie, s);
      q.y -= sag * Math.sin(Math.PI * s);
      if (round > 0) {
        if (s <= split) via.lerpVectors(top, side, split > 0 ? s / split : 1);
        else via.lerpVectors(side, tie, (s - split) / (1 - split));
        q.lerp(via, round);
      }
      const ground = this.heights.at(q.x, q.z) + radius;
      if (q.y < ground) q.y = ground;
    }
    writeTube(p.ropePos, pts, radius, this.b);
    const g = p.rope.geometry;
    (g.getAttribute('position') as BufferAttribute).needsUpdate = true;
    g.computeVertexNormals();
  }

  /** How far one member's things are faded in (their own materials, transparent only while they fade); the logs on a sledge by `laden`. */
  private fade(p: Place, alpha: number, laden: number, cast: boolean): void {
    for (const [mesh, mat] of p.own) {
      const a = p.sledgeLogs.children.includes(mesh) ? Math.min(alpha, laden) : alpha;
      const clear = a < 1;
      if (mat.transparent !== clear) {
        mat.transparent = clear;
        mat.depthWrite = !clear;
        mat.needsUpdate = true;
      }
      mat.opacity = a;
      mesh.material = mat;
      mesh.castShadow = cast && mesh !== p.rope;
    }
  }

  dispose(): void {
    this.disposeKit();
  }

  private disposeKit(): void {
    for (const p of this.places.values()) {
      for (const m of p.own.values()) m.dispose();
      p.rope.geometry.dispose();
      this.group.remove(p.log, p.sledge, p.rope);
    }
    this.places.clear();
    const k = this.kit;
    if (!k) return;
    for (const part of k.log.parts) part.geometry.dispose();
    for (const part of k.load) part.geometry.dispose();
    k.sledge.dispose();
    k.sledgeMaterial.dispose();
    k.ropeMaterial.dispose();
    this.kit = null;
  }
}

/**
 * The rope's way round a figure that turned back towards what it pulls: from how far behind the figure's
 * middle (metres, negative) to how far ahead the tie lies the way bends over from straight to round its
 * right side, and the point on the ground it runs down to (metres to the figure's right, and forward).
 */
const AHEAD_FROM = -0.45;
const AHEAD_TO = -0.05;
const SIDE_DROP = [0.4, -0.13] as const;

/** A material of a member's own, made from a shared one with its shader's additions (figures.ts does the same to fade a figure). */
function ownOf(material: Material): MeshStandardMaterial | null {
  if (!(material instanceof MeshStandardMaterial)) return null;
  const own = material.clone();
  own.onBeforeCompile = material.onBeforeCompile;
  own.customProgramCacheKey = material.customProgramCacheKey;
  return own;
}

/** The rope's triangles: ROPE_POINTS rings of ROPE_SIDES, joined side by side. */
function ropeIndex(): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < ROPE_POINTS; i++) {
    for (let k = 0; k < ROPE_SIDES; k++) {
      const a = i * ROPE_SIDES + k;
      const b = i * ROPE_SIDES + ((k + 1) % ROPE_SIDES);
      const c = (i + 1) * ROPE_SIDES + k;
      const d = (i + 1) * ROPE_SIDES + ((k + 1) % ROPE_SIDES);
      out.push(a, c, d, a, d, b);
    }
  }
  return out;
}

/** Writes a tube of `radius` round the points into `pos` (ROPE_SIDES a ring). */
const tubeT = new Vector3();
const tubeU = new Vector3();
const UP = new Vector3(0, 1, 0);
function writeTube(pos: Float32Array, pts: readonly Vector3[], radius: number, side: Vector3): void {
  const t = tubeT;
  const u = tubeU;
  const up = UP;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)] as Vector3;
    const b = pts[Math.min(pts.length - 1, i + 1)] as Vector3;
    t.subVectors(b, a);
    if (t.lengthSq() < 1e-14) t.set(0, 0, 1);
    t.normalize();
    side.crossVectors(Math.abs(t.y) > 0.95 ? u.set(1, 0, 0) : up, t).normalize();
    u.crossVectors(t, side).normalize();
    const p = pts[i] as Vector3;
    for (let k = 0; k < ROPE_SIDES; k++) {
      const ang = ((k + 0.5) / ROPE_SIDES) * Math.PI * 2;
      const c = Math.cos(ang) * radius;
      const s = Math.sin(ang) * radius;
      const o = (i * ROPE_SIDES + k) * 3;
      pos[o] = p.x + side.x * c + u.x * s;
      pos[o + 1] = p.y + side.y * c + u.y * s;
      pos[o + 2] = p.z + side.z * c + u.z * s;
    }
  }
}
