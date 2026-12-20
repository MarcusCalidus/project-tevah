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
import { hexEdgeDistance } from '../art/ground.ts';
import type { FieldLook } from '../art/ground.ts';
import { HEX_RADIUS, hexAtWorld, worldCentre, worldToPixel } from '../art/hex.ts';
import { PIECE_PAST_HEX, pieceBox, pieceVersion } from '../art/plots.ts';
import { sceneColours } from '../art/palette.ts';
import { hexPixelRect, planningMarks, planningMarksReady, stepPlanningMarks } from '../art/painter.ts';
import type { PaintRequest } from '../art/painter.ts';
import type { GameMap } from '../sim/index.ts';
import { cellOf, mapRect } from './coords.ts';
import { OUTLINE_PX } from './groundmarks.ts';
import type { Rect } from './coords.ts';
import { context2d, makeCanvas, PAINTERS } from './painting.ts';
import type { PaintJob, PaintQueue, Painter } from './painting.ts';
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
/**
 * The world's rim in the planning view: one line just outside the outermost hexes' corners (`margin`
 * beyond the map's rectangle, coords.ts mapRect), wandering outward by RIM_WANDER; the land is
 * painted on up to it (the notches between the rows' ends in the ground's plain colour, art/ground.ts
 * samplePlanning), and from it the rim's mist rises to full over `full` (world units).
 */
export const RIM = { margin: 0.04, full: 0.25 } as const;
/**
 * The rim line's wander outward along each side: waves of these heights and lengths (world units),
 * each side with its own phases, every height counted twice (each wave is lifted by its height, so
 * the wander is never below 0). The map's top and bottom run along a row of hexes, so a straight rim
 * there would be a straight run along a row (step 26h). No wave is short and high: a rim bent more
 * sharply than these reads as a row of teeth.
 */
export const RIM_WANDER = [
  { height: 0.07, length: 1.6 },
  { height: 0.045, length: 0.9 },
  { height: 0.025, length: 0.5 },
] as const;
const RIM_PHASES = [
  [0.4, 2.9, 5.1, 1.7],
  [3.3, 0.8, 2.2, 4.6],
  [1.9, 4.4, 0.3, 3.8],
  [5.6, 1.2, 3.7, 0.9],
] as const;
/**
 * In a notch between the rows' ends beside a hidden hex, the mist reaches this much further (field
 * units), rising over NOTCH_RISE off the map's hexes: hidden rows hide their notches too. Enough to
 * cover the clearest land the field holds (fields.ts MIST_RANGE, with the drift): off the map the
 * field reads the rows' end hexes, told and hidden by turns, and a reach of 1 left faint streaks there.
 */
export const NOTCH_REACH = 1.5;
export const NOTCH_RISE = 0.3;
export const NOTCH_NEAR = [0.5, 1] as const;

/** How far the rim line wanders outward at `t` along side `side` (0 west, 1 east, 2 north, 3 south). */
export function rimWander(t: number, side: 0 | 1 | 2 | 3): number {
  let w = 0;
  RIM_WANDER.forEach((v, i) => {
    w += v.height * (1 + Math.sin(((2 * Math.PI) / v.length) * t + (RIM_PHASES[side][i] as number)));
  });
  return w;
}

/** The rim's mist at a ground point, 0 to 1, as the planning view draws it (`rect`: coords.ts mapRect). */
export function rimMistAt(rect: Rect, x: number, z: number): number {
  const m = RIM.margin;
  const dx = Math.max(rect.x0 - m - rimWander(z, 0) - x, x - rect.x1 - m - rimWander(z, 1));
  const dz = Math.max(rect.z0 - m - rimWander(x, 2) - z, z - rect.z1 - m - rimWander(x, 3));
  const d = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
  return smoothstep(0, RIM.full, d);
}

/**
 * The notch's mist at a ground point (0 to 1): off the map's hexes only, rising from their edge over
 * NOTCH_RISE, and as strong as a hidden hex of the map is near (full within NOTCH_NEAR[0] of it,
 * none from NOTCH_NEAR[1]); 0 on the map. `hidden` says which of the map's hexes are hidden. So the notches between the
 * rows' ends beside hidden land are mist as that land is, and those beside told land are ground.
 */
export function planningNotch(map: Pick<GameMap, 'cols' | 'rows'>, hidden: (index: number) => boolean, x: number, z: number): number {
  const { col, row } = hexAtWorld(x, z);
  if (col >= 0 && row >= 0 && col < map.cols && row < map.rows) return 0;
  const c0 = Math.min(map.cols - 1, Math.max(0, col));
  const r0 = Math.min(map.rows - 1, Math.max(0, row));
  let near = 0;
  let off = Infinity;
  // Two columns either way: below or above the map the clamped hex sits half a hex off the point's
  // (its row is shifted), and a hidden hex within NOTCH_NEAR must not drop out of the search at a
  // column's border (it would cut the notch's mist with a straight line there).
  for (let r = r0 - 1; r <= r0 + 1; r++) {
    for (let c = c0 - 2; c <= c0 + 2; c++) {
      if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) continue;
      const w = worldCentre(c, r);
      const d = hexEdgeDistance(x, z, w.x, w.y);
      off = Math.min(off, d);
      if (hidden(r * map.cols + c)) near = Math.max(near, 1 - smoothstep(NOTCH_NEAR[0], NOTCH_NEAR[1], d));
    }
  }
  return off === Infinity ? 0 : near * smoothstep(0, NOTCH_RISE, off);
}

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
  { height: 0.0245, length: 1.6, angle: 0.090, phase: 2.03 },
  { height: 0.0245, length: 1.6, angle: 1.137, phase: 0.95 },
  { height: 0.0245, length: 1.6, angle: 2.184, phase: 4.09 },
  { height: 0.0154, length: 0.8, angle: -0.120, phase: 0.45 },
  { height: 0.0154, length: 0.8, angle: 0.927, phase: 3.37 },
  { height: 0.0154, length: 0.8, angle: 1.974, phase: 2.3 },
  { height: 0.0098, length: 0.4, angle: 0.150, phase: 0.36 },
  { height: 0.0098, length: 0.4, angle: 1.197, phase: 3.19 },
  { height: 0.0098, length: 0.4, angle: 2.244, phase: 0.24 },
  { height: 0.007, length: 0.24, angle: -0.060, phase: 2.72 },
  { height: 0.007, length: 0.24, angle: 0.987, phase: 0.44 },
  { height: 0.007, length: 0.24, angle: 2.034, phase: 0.57 },
] as const;

/**
 * The waves' sum lies above minus this everywhere the map and the planning picture reach (its
 * lowest there, about -0.13, with room: planning-marks.test.ts samples it), so lifted by it the reach
 * is never below 0; it is held at 0 as well, should it ever dip. The waves and the lift were made 0.7
 * of what they were at first, which with PLANNING_MIDDLE_CLEAR hides at most about 0.28 of a hex more
 * than the unbent edge (step 26h, round 2).
 */
export const PLANNING_MIST_LIFT = 0.154;

/**
 * The bend never reaches a hex's middle: it is nothing within the first of these distances of the
 * middle of the hex a point lies in and full from the second (world units), so a told hex's middle
 * and its mark stay as clear as the land's own mist leaves them, and the bend hides less (step 26h,
 * measured over the fixtures: with the waves at 0.7, 2.1 per cent of told land's area at half cover
 * and at most 0.28 of a hex deep, against 5.6 per cent and 0.44 of the first bend).
 */
export const PLANNING_MIDDLE_CLEAR = [0.3, 0.5] as const;

/** Whether the hex a ground point lies in is hidden; off the map, the nearest of the map's hexes (as the fields read land there). */
export function planningHiddenAt(map: Pick<GameMap, 'cols' | 'rows'>, hidden: (index: number) => boolean, x: number, z: number): boolean {
  const { col, row } = hexAtWorld(x, z);
  return hidden(Math.min(map.rows - 1, Math.max(0, row)) * map.cols + Math.min(map.cols - 1, Math.max(0, col)));
}

/**
 * How much further onto shown land the planning view's mist and plain reach at a ground point (world
 * units of the field's value, never below 0). `hidden`: whether the point's hex is hidden
 * (planningHiddenAt); only a told hex's middle is kept clear (PLANNING_MIDDLE_CLEAR), a hidden one's
 * mist is left whole.
 */
export function planningMistReach(x: number, z: number, hidden = false): number {
  let r = PLANNING_MIST_LIFT;
  for (const w of PLANNING_MIST_BEND) {
    const k = (2 * Math.PI) / w.length;
    r += w.height * Math.sin(k * (Math.cos(w.angle) * x + Math.sin(w.angle) * z) + w.phase);
  }
  if (hidden) return Math.max(0, r);
  const { col, row } = hexAtWorld(x, z);
  const c = worldCentre(col, row);
  return Math.max(0, r) * smoothstep(PLANNING_MIDDLE_CLEAR[0], PLANNING_MIDDLE_CLEAR[1], Math.hypot(x - c.x, z - c.y));
}

/**
 * How much the planning view's mist covers at a ground point, for a mist value with its drift
 * (fields.ts mistValue plus the drift): as PLANNING_FIELDS draws it, its edge softer than the land's
 * (PLANNING_MIST_SOFT) and moved planningMistReach further onto shown land.
 */
export function planningMistCover(value: number, x: number, z: number, notch = 0, hidden = false): number {
  return 1 - smoothstep(MIST_FULL, MIST_CLEAR + PLANNING_MIST_SOFT, value - planningMistReach(x, z, hidden) - NOTCH_REACH * notch);
}

/** How plain the planning view's ground is at a ground point, for a frontier value (fields.ts frontierValue): as PLANNING_FIELDS draws it. */
export function planningPlainCover(frontier: number, x: number, z: number, notch = 0, hidden = false): number {
  return Math.max(plainCover(frontier), 1 - smoothstep(PLAIN_FULL, PLAIN_CLEAR, frontier - planningMistReach(x, z, hidden) - NOTCH_REACH * notch));
}

const glslReach = (): string =>
  `// The hex a ground point lies in (odd rows half a hex east), and its middle.
ivec2 hexOf(vec2 p) {
  float rf = p.y / ${(1.5 * HEX_RADIUS).toFixed(6)};
  float qf = p.x - rf * 0.5;
  float sf = -qf - rf;
  float q = floor(qf + 0.5);
  float r = floor(rf + 0.5);
  float s = floor(sf + 0.5);
  float dq = abs(q - qf);
  float dr = abs(r - rf);
  float ds = abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  int ri = int(r);
  return ivec2(int(q) + (ri - (ri & 1)) / 2, ri);
}
vec2 middleOf(ivec2 h) {
  return vec2(float(h.x) + 0.5 * float(h.y & 1), float(h.y) * ${(1.5 * HEX_RADIUS).toFixed(6)});
}
float planningMistReach(vec2 p) {
  float r = ${PLANNING_MIST_LIFT.toFixed(4)};
${PLANNING_MIST_BEND.map((w) => `  r += ${w.height.toFixed(4)} * sin(${((2 * Math.PI) / w.length).toFixed(5)} * dot(p, vec2(${Math.cos(w.angle).toFixed(5)}, ${Math.sin(w.angle).toFixed(5)})) + ${w.phase.toFixed(4)});`).join('\n')}
  ivec2 h = hexOf(p);
  // Only a told hex's middle is kept clear (off the map, the nearest of the map's hexes decides).
  ivec2 k = clamp(h, ivec2(0), ivec2(uMapSize) - 1);
  float hid = step(0.5, mix(texelFetch(uHiddenA, k, 0).r, texelFetch(uHiddenB, k, 0).r, uFieldMix));
  return max(0.0, r) * max(hid, smoothstep(${PLANNING_MIDDLE_CLEAR[0].toFixed(4)}, ${PLANNING_MIDDLE_CLEAR[1].toFixed(4)}, length(p - middleOf(h))));
}`;

const glslWander = (side: 0 | 1 | 2 | 3, t: string): string =>
  RIM_WANDER.map((v, i) => `${v.height.toFixed(4)} * (1.0 + sin(${((2 * Math.PI) / v.length).toFixed(5)} * ${t} + ${(RIM_PHASES[side][i] as number).toFixed(4)}))`).join(' + ');

const glslRim = (): string => `// The world's rim (rimMistAt): a line just outside the outermost hexes' corners, wandering outward; the mist rises from it.
float rimMist(vec2 p) {
  float m = ${RIM.margin.toFixed(4)};
  float dx = max(uMapBox.x - m - (${glslWander(0, 'p.y')}) - p.x, p.x - uMapBox.z - m - (${glslWander(1, 'p.y')}));
  float dz = max(uMapBox.y - m - (${glslWander(2, 'p.x')}) - p.y, p.y - uMapBox.w - m - (${glslWander(3, 'p.x')}));
  float d = length(max(vec2(dx, dz), 0.0)) + min(max(dx, dz), 0.0);
  return smoothstep(0.0, ${RIM.full.toFixed(4)}, d);
}
float segmentDistance(vec2 p, vec2 a, vec2 b) {
  vec2 e = b - a;
  float t = clamp(dot(p - a, e) / dot(e, e), 0.0, 1.0);
  return length(p - a - e * t);
}
float hexDistance(vec2 p, vec2 c) {
  vec2 q = abs(p - c);
  if (q.x <= 0.5 && q.x * 0.5 + q.y * 0.8660254 <= 0.5) return 0.0;
  vec2 k = vec2(0.5, ${(HEX_RADIUS / 2).toFixed(6)});
  return min(segmentDistance(q, vec2(0.5, 0.0), k), segmentDistance(q, k, vec2(0.0, ${HEX_RADIUS.toFixed(6)})));
}
// The notch's mist (planningNotch): off the map's hexes, beside a hidden hex of the map.
float planningNotch(vec2 p) {
  ivec2 h = hexOf(p);
  ivec2 size = ivec2(uMapSize);
  if (h.x >= 0 && h.y >= 0 && h.x < size.x && h.y < size.y) return 0.0;
  ivec2 k = clamp(h, ivec2(0), size - 1);
  float near = 0.0;
  float off = 1e3;
  for (int dr = -1; dr <= 1; dr++) {
    for (int dc = -2; dc <= 2; dc++) {
      ivec2 n = k + ivec2(dc, dr);
      if (n.x < 0 || n.y < 0 || n.x >= size.x || n.y >= size.y) continue;
      float d = hexDistance(p, middleOf(n));
      off = min(off, d);
      float hid = step(0.5, mix(texelFetch(uHiddenA, n, 0).r, texelFetch(uHiddenB, n, 0).r, uFieldMix));
      near = max(near, hid * (1.0 - smoothstep(${NOTCH_NEAR[0].toFixed(4)}, ${NOTCH_NEAR[1].toFixed(4)}, d)));
    }
  }
  return off > 1e2 ? 0.0 : near * smoothstep(0.0, ${NOTCH_RISE.toFixed(4)}, off);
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
${glslRim()}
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
  // The mist and the region washes, as on the land, the mist's edge bent further onto shown land,
  // and over the notches beside hidden hexes.
  c = planningFields(p, c, tex.a, planningMistReach(p) + ${NOTCH_REACH.toFixed(4)} * planningNotch(p));
  // From the world's rim on, the land goes into the mist's tone.
  c = mix(c, uMist, rimMist(p));
  gl_FragColor = vec4(c, uAlpha);
  #include <colorspace_fragment>
}`;

const COLOURS = sceneColours();

/**
 * How long one step of the planning picture's painting may take (milliseconds): well within the
 * paint queue's slice (render/index.ts, 10 ms), on a slow phone too, since a strip's height follows
 * what the last strips took (PaintCost).
 */
export const PLANNING_STEP_MS = 4;
/** The side of the tiles the picture is painted again by, map pixels (Planning.repaintPixels). */
export const PLANNING_TILE = 64;
/** The pixels of a first strip, before anything is measured. */
export const PLANNING_FIRST_PIXELS = 1500;

/** What painting the planning picture has cost so far, per pixel (milliseconds), shared by its jobs. */
export interface PaintCost {
  msPerPixel: number;
}

/** How many rows of `width` pixels one step paints, at a measured cost, to take about `ms`. */
export function stripRows(cost: PaintCost, width: number, ms: number = PLANNING_STEP_MS): number {
  const w = Math.max(1, width);
  if (!(cost.msPerPixel > 0)) return Math.max(1, Math.floor(PLANNING_FIRST_PIXELS / w));
  return Math.max(1, Math.floor(ms / (cost.msPerPixel * w)));
}

/** Takes a strip's measured cost into the shared one: a slower strip at once, a quicker one by half. */
export function measureStrip(cost: PaintCost, ms: number, pixels: number): void {
  const now = ms / Math.max(1, pixels);
  cost.msPerPixel = !(cost.msPerPixel > 0) || now > cost.msPerPixel ? now : (cost.msPerPixel + now) / 2;
}

/**
 * A job that paints `rect` (map pixels) into `target` at (dx, dy) in strips whose height follows the
 * measured cost (stripRows), so that one step stays within PLANNING_STEP_MS; before its first strip it
 * works the marks out, slice by slice (`ready`, `prepare`). `base` is read at every strip, so a strip
 * paints what may be told then.
 */
export function costStripJob(
  painter: Painter,
  base: () => Omit<PaintRequest, 'x' | 'y' | 'width' | 'height'>,
  rect: { x: number; y: number; width: number; height: number },
  target: { clearRect(x: number, y: number, w: number, h: number): void; drawImage(image: never, x: number, y: number): void },
  dx: number,
  dy: number,
  opts: { priority: () => number; done: () => void; cost: PaintCost; ready: () => boolean; prepare: () => void; strip: (w: number, h: number) => { canvas: unknown; ctx: CanvasRenderingContext2D }; now?: () => number },
): PaintJob & { readonly rows: number } {
  const now = opts.now ?? ((): number => performance.now());
  let y = 0;
  return {
    priority: opts.priority,
    /** The rows of `rect` painted so far. */
    get rows(): number {
      return y;
    },
    step() {
      if (y >= rect.height) return true;
      if (!opts.ready()) {
        opts.prepare();
        return false;
      }
      const h = Math.min(stripRows(opts.cost, rect.width), rect.height - y);
      const strip = opts.strip(rect.width, h);
      const t0 = now();
      painter(strip.ctx, { ...base(), x: rect.x, y: rect.y + y, width: rect.width, height: h });
      // Replaced, not laid over: the planning picture keeps the river's mark in its alpha (art/ground.ts planningColourOf).
      target.clearRect(dx, dy + y, rect.width, h);
      target.drawImage(strip.canvas as never, dx, dy + y);
      measureStrip(opts.cost, now() - t0, rect.width * h);
      y += h;
      if (y >= rect.height) {
        opts.done();
        return true;
      }
      return false;
    },
  };
}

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
    const was = this.shown;
    this.shown = shown;
    // Before the first whole picture is done, only its rows already painted keep what was told when
    // they were painted (every strip reads what may be told as it is painted): there the changed
    // hexes, and the marks that differ, are painted again once it is done. At the first mount the
    // view comes before any strip, and nothing is painted twice.
    const rows = this.first?.rows ?? 0;
    if (!this.painted && rows > 0 && was !== shown) {
      this.early.push({ hexes: [...changed], reach: PLANNING_MASS_REACH, rows });
      this.earlyMarks.push({ was, rows });
    }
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
    if (!this.painted && rows > 0 && moved.length > 0) this.early.push({ hexes: moved, reach: PIECE_PAST_HEX, rows });
    this.repaint(moved, PIECE_PAST_HEX);
  }

  /**
   * What changed while the first whole picture was being painted, with the rows of it painted by then
   * (only those are painted again): hexes, and what was told before (for the marks).
   */
  private readonly early: { hexes: readonly number[]; reach: number; rows: number }[] = [];
  private readonly earlyMarks: { was: (index: number) => boolean; rows: number }[] = [];
  /** The first whole picture's job while it is painted. */
  private first: (PaintJob & { readonly rows: number }) | null = null;

  /** What painting the picture has cost per pixel, measured (costStripJob). */
  readonly cost: PaintCost = { msPerPixel: 0 };

  /** A job that paints a rectangle of the picture (map pixels), the marks worked out first. */
  private job(rect: { x: number; y: number; width: number; height: number }, priority: () => number, done: () => void): PaintJob & { readonly rows: number } {
    return costStripJob(PAINTERS.planning, () => this.base(), rect, this.ctx, rect.x - this.px.x, rect.y - this.px.y, {
      priority,
      done,
      cost: this.cost,
      ready: () => planningMarksReady(this.map, this.shown),
      prepare: () => void stepPlanningMarks(this.map, this.shown, PLANNING_STEP_MS),
      strip: (w, h) => this.strip(w, h),
    });
  }

  private stripCanvas: HTMLCanvasElement | null = null;
  private stripCtx: CanvasRenderingContext2D | null = null;
  private strip(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
    if (!this.stripCanvas || !this.stripCtx || this.stripCanvas.width !== w || this.stripCanvas.height !== h) {
      this.stripCanvas = makeCanvas(w, h);
      this.stripCtx = context2d(this.stripCanvas);
    }
    return { canvas: this.stripCanvas, ctx: this.stripCtx };
  }

  /** What may be told as the marks were last painted (the whole picture, or markChanges). */
  private markedWith: ((index: number) => boolean) | null = null;

  /** Whether markChanges is queued. */
  private marksDue = false;

  /** Paints again where a mark came, went or changed since the marks were last painted; a step at a time while the new marks are worked out. */
  private markChanges(): boolean {
    const shown = this.shown;
    if (!planningMarksReady(this.map, shown)) {
      stepPlanningMarks(this.map, shown, PLANNING_STEP_MS);
      return false;
    }
    this.marksDue = false;
    const was = this.markedWith;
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
    const job = this.job(this.px, () => priority, () => {
      this.painted = true;
      // Its last strip was painted with what may be told now, its marks with it.
      this.markedWith = this.shown;
      this.texture.needsUpdate = true;
      this.pending = this.pending.filter((j) => j !== job);
      this.first = null;
      this.afterFirst();
      this.changedInView();
    });
    this.first = job;
    this.pending.push(job);
    this.queue.add(job, 'planning');
  }

  /** Once the first whole picture is done: what changed in its rows painted before is painted again. */
  private afterFirst(): void {
    for (const e of this.early) this.repaint(e.hexes, e.reach, e.rows);
    // The marks painted with what was told before: where one differs from now, in those rows. Both
    // sets are known (a strip waits for its marks).
    for (const e of this.earlyMarks) {
      const before = planningMarks(this.map, e.was);
      const now = new Map(planningMarks(this.map, this.shown).map((m) => [m.id, m]));
      const old = new Map(before.map((m) => [m.id, m]));
      for (const m of [...before, ...now.values()]) if (old.get(m.id) !== now.get(m.id)) this.repaintAround(m.x, m.y, m.reach, e.rows);
    }
    this.early.length = 0;
    this.earlyMarks.length = 0;
  }

  /** Asks for a frame where the picture is in view; out of view it is drawn with the next frame that shows it. */
  private changedInView(): void {
    if (this.mesh.visible) this.changed();
  }

  /** Finishes painting at once (when the planning view is about to show). */
  ensure(): void {
    if (this.painted) return;
    for (const job of this.pending) while (!job.step());
  }

  setFields(looks: ReadonlyMap<number, FieldLook>, changed: readonly number[]): void {
    this.looks = new Map(looks);
    const rows = this.first?.rows ?? 0;
    if (!this.painted && rows > 0 && changed.length > 0) this.early.push({ hexes: [...changed], reach: PLANNING_MASS_REACH, rows });
    this.repaint(changed);
  }

  /** Paints again the square of `reach` round a ground point (within the picture's first `rows` rows). */
  private repaintAround(x: number, z: number, reach: number, rows = Infinity): void {
    const a = worldToPixel(x - reach, z - reach, this.scale);
    const b = worldToPixel(x + reach, z + reach, this.scale);
    this.repaintPixels(Math.floor(a.x) - 2, Math.floor(a.y) - 2, Math.ceil(b.x) + 2, Math.min(Math.ceil(b.y) + 2, this.px.y + rows));
  }

  /** The tiles of the picture to be painted again (PLANNING_TILE pixels square, by index: row by row). */
  private readonly dirty = new Set<number>();
  /** Whether the job that paints the dirty tiles is queued. */
  private dirtyDue = false;

  /**
   * Marks a rectangle of map pixels to be painted again (clipped to the picture), by the tiles it
   * touches: rectangles that overlap (the hexes of one reveal, each with the reach of its masses) are
   * painted once.
   */
  private repaintPixels(x0: number, y0: number, x1: number, y1: number): void {
    x0 = Math.max(x0, this.px.x);
    y0 = Math.max(y0, this.px.y);
    x1 = Math.min(x1, this.px.x + this.px.width);
    y1 = Math.min(y1, this.px.y + this.px.height);
    if (x1 <= x0 || y1 <= y0) return;
    const cols = Math.ceil(this.px.width / PLANNING_TILE);
    for (let j = Math.floor((y0 - this.px.y) / PLANNING_TILE); j <= Math.floor((y1 - 1 - this.px.y) / PLANNING_TILE); j++) {
      for (let i = Math.floor((x0 - this.px.x) / PLANNING_TILE); i <= Math.floor((x1 - 1 - this.px.x) / PLANNING_TILE); i++) this.dirty.add(j * cols + i);
    }
    if (this.dirtyDue) return;
    this.dirtyDue = true;
    this.queue.add(this.dirtyJob(), 'planning');
  }

  /** Paints the dirty tiles, a run of neighbours in a row at a time, each in strips that keep PLANNING_STEP_MS. */
  private dirtyJob(): PaintJob {
    const cols = Math.ceil(this.px.width / PLANNING_TILE);
    let run: PaintJob | null = null;
    return {
      priority: () => 1,
      step: () => {
        if (!run) {
          if (this.dirty.size === 0) {
            this.dirtyDue = false;
            this.changedInView();
            return true;
          }
          const first = Math.min(...this.dirty);
          let last = first;
          while ((last + 1) % cols !== 0 && this.dirty.has(last + 1)) last++;
          for (let t = first; t <= last; t++) this.dirty.delete(t);
          const j = Math.floor(first / cols);
          const x0 = this.px.x + (first % cols) * PLANNING_TILE;
          const y0 = this.px.y + j * PLANNING_TILE;
          const x1 = Math.min(this.px.x + this.px.width, this.px.x + ((last % cols) + 1) * PLANNING_TILE);
          const y1 = Math.min(this.px.y + this.px.height, y0 + PLANNING_TILE);
          run = this.job({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, () => 1, () => {
            this.texture.needsUpdate = true;
          });
        }
        if (run.step()) run = null;
        return false;
      },
    };
  }

  private repaint(changed: readonly number[], reach = PLANNING_MASS_REACH, rows = Infinity): void {
    if (!this.painted && rows === Infinity) return;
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
      this.repaintPixels(x0, y0, x1, Math.min(y1, this.px.y + rows));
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
