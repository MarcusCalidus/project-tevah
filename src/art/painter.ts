/**
 * The painters of the map's flat pictures. Each paints any rectangle of the map into a Canvas 2D
 * context:
 *
 *   paintGroundColour(ctx, req)  the ground's unlit surface colour, for the 3D terrain's texture
 *   paintRoughness(ctx, req)     roughness for the 3D material, as grey (black shiny, white matt)
 *   paintHeight(ctx, req)        the height field as grey, for looking at it (not needed by the scene)
 *   paintPlanning(ctx, req)      the flat planning view, with simple marks (no hex lines: decision 156)
 *
 * req = { map, scale, x, y, width, height, fields?, grid? }
 *   map     the simulation's map (getMap())
 *   scale   pixels per hex width of the picture
 *   x, y, width, height
 *           the rectangle in map pixels (hex.ts: pixel 0 is the left edge of column 0 and the top
 *           corner of row 0; one scale on both axes, seen straight from above). It is painted at
 *           (0, 0) of `ctx`, so the canvas needs to be `width` × `height`. Use integers.
 *   fields  the crop state of each field hex (default bare); repaint a field's rectangle
 *           (`hexPixelRect`) when its state changes
 *   grid    draw the quiet hex grid into the picture (default off; no picture the game shows has
 *           it since decision 156: only the art sheet's own grid pictures ask for it); it is left out
 *           over the river bed and paths
 *
 * Guarantees, for every painter:
 *   - Same input, same pixels: no Math.random, no clock; every variation comes from hashes of world
 *     coordinates and hex positions.
 *   - Adjacent chunks join without a seam: every pixel is computed from its world position alone,
 *     and the few shapes (planning marks) are drawn from every hex that reaches into the rectangle.
 *   - Safe for any rectangle, also one that reaches past the map: land beyond the rim continues the
 *     nearest hex.
 *   - No light is baked into the ground colour or the roughness: no shading, shadows or haze.
 */

import type { GameMap } from '../sim/index.ts';
import { neighbourList } from './features.ts';
import { colourOf, heightOf, MAT, newSample, planningColourOf, planningHillHeight, roughnessOf, sampleGround, samplePlanning, shownRiver, toldGround } from './ground.ts';
import type { FieldLook, GroundModel, Sample } from './ground.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { HEX_RADIUS, hexAtWorld, hexPixelCentre, mapPixelSize, pixelToWorld, worldCentre, worldToPixel } from './hex.ts';
import { LIGHT_ON_MAP } from './light.ts';
import { PALETTE } from './palette.ts';
import { blob, Pen } from './pen.ts';
import { homeLayout, settlementLayout } from './placement.ts';
import { pieceVersion } from './plots.ts';
import type { Ctx } from './pen.ts';

export interface PaintRequest {
  readonly map: GameMap;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fields?: (index: number) => FieldLook;
  readonly grid?: boolean;
  /**
   * Which hexes may be told (explored, or home and the building ground). A hex it leaves out is
   * painted in one plain meadow tone, with no mark: nothing of it is read from the map. Without it,
   * every hex is painted.
   */
  readonly shown?: (index: number) => boolean;
}

/** Whether the pixel at (wx, wy) lies on a hex of the map that may not be told. */
function hidden(req: PaintRequest, wx: number, wy: number): boolean {
  if (!req.shown) return false;
  // Beyond the rim the ground continues its rim hex: it is hidden with it.
  const h = hexAtWorld(wx, wy);
  const col = Math.min(req.map.cols - 1, Math.max(0, h.col));
  const row = Math.min(req.map.rows - 1, Math.max(0, h.row));
  return !req.shown(row * req.map.cols + col);
}

// Hidden land is one plain meadow tone: it says nothing, and where the mist's edge thins it reads as
// grass (a pale tone there, lit and grained by the ground's shader, would read as frost).
export const HIDDEN_GROUND = PALETTE.meadow.base;
const MIST_RGB = [(HIDDEN_GROUND >> 16) & 255, (HIDDEN_GROUND >> 8) & 255, HIDDEN_GROUND & 255] as const;

function mistPixel(data: Uint8ClampedArray, o: number): void {
  data[o] = MIST_RGB[0];
  data[o + 1] = MIST_RGB[1];
  data[o + 2] = MIST_RGB[2];
  data[o + 3] = 255;
}

/** Largest canvas side the renderer should ask for (the painters themselves take any size). */
export const MAX_CHUNK = 2048;
/** Hex grid: line width as a share of the scale, its least width and soft edge (pixels), its strength. */
const GRID_SHARE = 0.016;
const GRID_MIN_PX = 1.3;
const GRID_SOFT = 0.65;
const GRID_ALPHA = 0.34;
/** Height picture: the heights that map to black and to white (world units). */
const HEIGHT_RANGE = [-0.12, 0.45] as const;

const bare = (): FieldLook => 'bare';

/** Map pixel size of the whole map at a scale. */
export function terrainSize(map: GameMap, scale: number): { readonly width: number; readonly height: number } {
  return mapPixelSize(map.cols, map.rows, scale);
}

/** The rectangle of map pixels that hex (col, row) covers at a scale (to repaint one field). */
export function hexPixelRect(col: number, row: number, scale: number): { x: number; y: number; width: number; height: number } {
  const c = hexPixelCentre(col, row, scale);
  const x = Math.floor(c.x - scale / 2) - 1;
  const y = Math.floor(c.y - HEX_RADIUS * scale) - 1;
  return { x, y, width: Math.ceil(scale) + 2, height: Math.ceil(2 * HEX_RADIUS * scale) + 2 };
}

const GRID_RGB = [(PALETTE.border.base >> 16) & 255, (PALETTE.border.base >> 8) & 255, PALETTE.border.base & 255] as const;
const EDGE_NORMALS = [
  [1, 0],
  [0.5, 0.8660254],
  [-0.5, 0.8660254],
] as const;

/** How much of a pixel the hex grid covers (0 to 1), worked out from its world position. Three lines meet at each corner. */
function gridCover(map: GameMap, wx: number, wy: number, scale: number, widthPx: number): number {
  const { col, row } = hexAtWorld(wx, wy);
  if (col < 0 || row < 0 || col >= map.cols || row >= map.rows) return 0;
  const c = worldCentre(col, row);
  let best = Infinity;
  for (const [nx, ny] of EDGE_NORMALS) best = Math.min(best, (0.5 - Math.abs(nx * (wx - c.x) + ny * (wy - c.y))) * scale);
  // A soft edge over a little more than a pixel, so a thin slanted line stays whole and never breaks into dots.
  const t = Math.min(1, Math.max(0, (best - (widthPx / 2 - GRID_SOFT)) / (2 * GRID_SOFT)));
  return 1 - t * t * (3 - 2 * t);
}

function blendGrid(data: Uint8ClampedArray, o: number, line: number): void {
  if (line <= 0) return;
  data[o] = (data[o] as number) + (GRID_RGB[0] - (data[o] as number)) * line;
  data[o + 1] = (data[o + 1] as number) + (GRID_RGB[1] - (data[o + 1] as number)) * line;
  data[o + 2] = (data[o + 2] as number) + (GRID_RGB[2] - (data[o + 2] as number)) * line;
}

/** Runs `pixel` for every pixel of the rectangle, with its world position, and puts the result into `ctx`. */
function perPixel(ctx: Ctx, req: PaintRequest, pixel: (wx: number, wy: number, data: Uint8ClampedArray, o: number) => void): void {
  const image = ctx.createImageData(req.width, req.height);
  const data = image.data;
  for (let j = 0; j < req.height; j++) {
    for (let i = 0; i < req.width; i++) {
      const w = pixelToWorld(req.x + i + 0.5, req.y + j + 0.5, req.scale);
      pixel(w.x, w.y, data, (j * req.width + i) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
}

/**
 * The ground of a request: the land as far as `shown` says it may be told (art/features.ts: the river,
 * the masses and the worn paths of told hexes only), every hex without it.
 */
function requestGround(req: PaintRequest): GroundModel {
  return toldGround(req.map, toldBits(req.map, req.shown));
}

/** The ground's unlit surface colour. */
export function paintGroundColour(ctx: Ctx, req: PaintRequest): void {
  const model = requestGround(req);
  const s = newSample();
  const fields = req.fields ?? bare;
  const gridWidth = Math.max(GRID_MIN_PX, req.scale * GRID_SHARE);
  perPixel(ctx, req, (wx, wy, data, o) => {
    if (hidden(req, wx, wy)) return mistPixel(data, o);
    sampleGround(model, wx, wy, req.scale, s);
    colourOf(s, wx, wy, req.scale, fields, data, o);
    if (req.grid && s.mat !== MAT.bed && s.wear < 0.5) blendGrid(data, o, gridCover(req.map, wx, wy, req.scale, gridWidth) * GRID_ALPHA);
  });
}

/** Roughness as grey: black is shiny (water bed, tar), white is matt. */
export function paintRoughness(ctx: Ctx, req: PaintRequest): void {
  const model = requestGround(req);
  const s = newSample();
  perPixel(ctx, req, (wx, wy, data, o) => {
    const g = hidden(req, wx, wy) ? 255 : Math.round((sampleGround(model, wx, wy, req.scale, s), roughnessOf(s, wx, wy)) * 255);
    data[o] = g;
    data[o + 1] = g;
    data[o + 2] = g;
    data[o + 3] = 255;
  });
}

/** The height field as grey, from HEIGHT_RANGE (black) to white, for looking at it. */
export function paintHeight(ctx: Ctx, req: PaintRequest): void {
  const model = requestGround(req);
  perPixel(ctx, req, (wx, wy, data, o) => {
    const t = (heightOf(model, wx, wy) - HEIGHT_RANGE[0]) / (HEIGHT_RANGE[1] - HEIGHT_RANGE[0]);
    const g = Math.round(Math.min(1, Math.max(0, t)) * 255);
    data[o] = g;
    data[o + 1] = g;
    data[o + 2] = g;
    data[o + 3] = 255;
  });
}

/**
 * The flat planning view: flat fills, the river as a band, the marks of the woods, the hills and the
 * tar pits scattered over their masses (planningMarks), and the dwellings where they stand; the hex
 * grid only if asked for.
 */
export function paintPlanning(ctx: Ctx, req: PaintRequest): void {
  const model = requestGround(req);
  const s = newSample();
  const fields = req.fields ?? bare;
  const gridWidth = Math.max(GRID_MIN_PX, req.scale * GRID_SHARE);
  const told = toldBits(req.map, req.shown);
  perPixel(ctx, req, (wx, wy, data, o) => {
    if (hidden(req, wx, wy)) return mistPixel(data, o);
    samplePlanning(model, wx, wy, s, told);
    planningColourOf(s, fields, data, o);
    if (req.grid === true && s.mat !== MAT.bed) blendGrid(data, o, gridCover(req.map, wx, wy, req.scale, gridWidth) * GRID_ALPHA);
  });
  const x1 = req.x + req.width;
  const y1 = req.y + req.height;
  const draw = (m: { x: number; y: number; reach: number; shapes: readonly MarkShape[] }): void => {
    const c = worldToPixel(m.x, m.y, req.scale);
    const r = m.reach * req.scale + 2;
    if (c.x + r < req.x || c.x - r > x1 || c.y + r < req.y || c.y - r > y1) return;
    const pen = new Pen(ctx, c.x - req.x, c.y - req.y, req.scale);
    for (const shape of m.shapes) pen.fill(shape.points, shape.colour);
  };
  for (const m of planningMarks(req.map, req.shown)) draw(m);
  for (const d of planningDwellings(req.map)) if (!req.shown || req.shown(d.hex)) draw(d);
}

const toldOf = new WeakMap<object, (index: number) => boolean>();
/** What may be told, as a quick look-up made once per `shown` (the masses ask it for every bump at every pixel). */
function toldBits(map: GameMap, shown: ((index: number) => boolean) | undefined): ((index: number) => boolean) | undefined {
  if (!shown) return undefined;
  let fast = toldOf.get(shown);
  if (!fast) {
    const bits = new Uint8Array(map.hexes.length);
    for (let i = 0; i < bits.length; i++) bits[i] = shown(i) ? 1 : 0;
    fast = (index: number): boolean => bits[index] === 1;
    toldOf.set(shown, fast);
  }
  return fast;
}

// ----- The planning view's marks -----

/** What a planning mark stands for. */
export type PlanningMarkKind = 'wood' | 'hill' | 'tar';
/** One filled shape of a mark: its points (world units round the mark's middle, x east, y south) and its colour. */
export interface MarkShape {
  readonly points: readonly number[];
  readonly colour: number;
}
/**
 * A mark of the planning view: its kind, its middle (world units), how far its shapes reach from it,
 * its candidate's number (stable for a map) and its rank among close candidates.
 */
export interface PlanningMark {
  readonly id: number;
  readonly kind: PlanningMarkKind;
  readonly x: number;
  readonly y: number;
  readonly reach: number;
  readonly rank: number;
  readonly shapes: readonly MarkShape[];
}

/**
 * The scatter's candidates: one in each cell of a square grid MARK_CELL wide, turned MARK_TURN off
 * the map's axes (so no row of cells runs along a row of hexes), each anywhere in its cell by the
 * cell's hash. A mark is taken from them where its whole shape lies on its own mass as painted.
 */
export const MARK_CELL = 0.17;
export const MARK_TURN = 0.41;
/**
 * The least distance between two marks' middles (world units): half the sum of their kinds' spacing.
 * A wood's crown is about 0.34 across, a hill's stroke about 0.4 long, a tar pool about 0.17.
 */
export const MARK_SPACING: Readonly<Record<PlanningMarkKind, number>> = { wood: 0.5, hill: 0.56, tar: 0.36 };
/** How round a wood's crown is (its half width, world units) and how far it varies. */
export const CROWN_RADIUS = [0.15, 0.19] as const;
/** A hill's mark: a short stroke along the slope's own level line, this long and this wide at its middle (world units). */
export const CONTOUR_LENGTH = [0.34, 0.44] as const;
export const CONTOUR_WIDTH = 0.08;
/** The least slope of the hills' masses (height per world unit) where a stroke may follow its level line, and how much it may turn along its length at most (radians). */
const CONTOUR_SLOPE = 0.12;
const CONTOUR_TURN = 0.75;
/** A tar pool's half length and half width (world units). */
export const POOL_SIZE = [0.085, 0.058] as const;
/** Three marks count as a row when the middle one lies within this angle of the line through the other two, the line within it of one of the hexes' three directions, and its two gaps within this ratio. */
export const ROW_ANGLE = (9 * Math.PI) / 180;
export const ROW_GAPS = 1.4;
/** Four marks count as two by two when two of their sides meet within this angle of square and the four sides' lengths are within this ratio. */
export const SQUARE_ANGLE = (18 * Math.PI) / 180;
export const SQUARE_SIDES = 1.35;

interface Candidate {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly hex: number;
  readonly rank: number;
  readonly seed: number;
}

interface ScatterCache {
  readonly candidates: readonly Candidate[];
  /** The hexes within three steps of each hex, whose being told can change what lies at a point of it. */
  readonly around: readonly (readonly number[])[];
  /** Each candidate's mark (or null) as last worked out, with the key of the land round it it was worked out for. */
  readonly made: Map<number, { key: string; mark: PlanningMark | null }>;
  readonly byShown: WeakMap<object, readonly PlanningMark[]>;
}

const scatterOf = new WeakMap<GameMap, ScatterCache>();
const ALL_SHOWN = (): boolean => true;

/** The scatter's candidates and the hexes round each hex, worked out once per map, in steps (a `yield` every row of cells and every few dozen hexes), for the painter's slices. */
function* scatterCacheSteps(map: GameMap): Generator<void, ScatterCache> {
  let cache = scatterOf.get(map);
  if (cache) return cache;
  const candidates: Candidate[] = [];
  const size = mapPixelSize(map.cols, map.rows, 1);
  const x0 = -0.5;
  const y0 = -HEX_RADIUS;
  const x1 = x0 + size.width;
  const y1 = y0 + size.height;
  const cos = Math.cos(MARK_TURN);
  const sin = Math.sin(MARK_TURN);
  // The grid's cells in its own turned frame, enough of them to cover the map's rectangle.
  const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [(x as number) * cos + (y as number) * sin, -(x as number) * sin + (y as number) * cos] as const);
  const u0 = Math.floor(Math.min(...corners.map((c) => c[0])) / MARK_CELL);
  const u1 = Math.ceil(Math.max(...corners.map((c) => c[0])) / MARK_CELL);
  const v0 = Math.floor(Math.min(...corners.map((c) => c[1])) / MARK_CELL);
  const v1 = Math.ceil(Math.max(...corners.map((c) => c[1])) / MARK_CELL);
  for (let j = v0; j <= v1; j++) {
    yield;
    for (let i = u0; i <= u1; i++) {
      const seed = hashInts(i, j, SALT.markPlace);
      const v = new Variation(seed);
      const u = (i + v.next()) * MARK_CELL;
      const w = (j + v.next()) * MARK_CELL;
      const x = u * cos - w * sin;
      const y = u * sin + w * cos;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const { col, row } = hexAtWorld(x, y);
      if (col < 0 || row < 0 || col >= map.cols || row >= map.rows) continue;
      // Every cell's, whatever the land there: which of them can hold a mark is asked with what may be told (planningMarks).
      candidates.push({ id: candidates.length, x, y, hex: row * map.cols + col, rank: v.next(), seed: v.int(0, 0x7fffffff) });
    }
  }
  const around: number[][] = [];
  for (const h of map.hexes) {
    if (h.index % 32 === 0) yield;
    const seen = new Set([h.index]);
    let ring = [h.index];
    for (let step = 0; step < 3; step++) {
      const next: number[] = [];
      for (const k of ring) {
        for (const n of neighbourList(map, k)) {
          if (seen.has(n)) continue;
          seen.add(n);
          next.push(n);
        }
      }
      ring = next;
    }
    around.push([...seen].sort((a, b) => a - b));
  }
  // Another job may have finished it meanwhile.
  cache = scatterOf.get(map) ?? { candidates, around, made: new Map(), byShown: new WeakMap() };
  scatterOf.set(map, cache);
  return cache;
}

/**
 * The marks of the planning view for what may be told (`shown`; without it, everything), in a
 * stable order. Each is a candidate of the scatter (MARK_CELL, MARK_TURN) whose whole shape lies on
 * its own mass as the planning picture paints it, on hexes that may be told; of candidates closer
 * than MARK_SPACING, the one of the highest rank is taken, in a few rounds that each fill the room
 * the last one left, so the marks lie as a blue noise. Then of any three that stand in a row along
 * one of the hexes' three directions (ROW_ANGLE, ROW_GAPS), and of any four set two by two
 * (SQUARE_ANGLE, SQUARE_SIDES), the one of the lowest rank is left out. Their number follows each
 * mass's area, never its hexes. A candidate's mark is worked out again only when the land within
 * three hexes of it changes what may be told, or a field's piece there changes (art/plots.ts
 * pieceVersion): everything it reads (the masses of told hexes, the fields' pieces) lies within that.
 */
export function planningMarks(map: GameMap, shown?: (index: number) => boolean): readonly PlanningMark[] {
  const job = marksJob(map, shown);
  while (!job.step(Infinity));
  return job.marks as readonly PlanningMark[];
}

/**
 * Works the planning marks out for `shown` for about `ms` milliseconds at most (a slice of the
 * painter's time), going on where the last slice stopped; true once they are known (planningMarks
 * then returns them at once). The marks are the same however the work was sliced.
 */
export function stepPlanningMarks(map: GameMap, shown: ((index: number) => boolean) | undefined, ms: number): boolean {
  return marksJob(map, shown).step(performance.now() + ms);
}

/** Whether the planning marks for `shown` are known (planningMarks returns them without work). */
export function planningMarksReady(map: GameMap, shown?: (index: number) => boolean): boolean {
  return scatterOf.get(map)?.byShown.has(shown ?? ALL_SHOWN) === true;
}

interface MarksJob {
  /** Works on until `until` (performance.now()); true when done. */
  step(until: number): boolean;
  marks: readonly PlanningMark[] | null;
}

const jobsOf = new WeakMap<GameMap, WeakMap<object, MarksJob>>();

/** How many candidates are looked at between two looks at the clock. */
const MARKS_CHUNK = 16;

function marksJob(map: GameMap, shown: ((index: number) => boolean) | undefined): MarksJob {
  const key = shown ?? ALL_SHOWN;
  const hit = scatterOf.get(map)?.byShown.get(key);
  if (hit) return { step: () => true, marks: hit };
  const jobs = jobsOf.get(map) ?? new WeakMap<object, MarksJob>();
  jobsOf.set(map, jobs);
  const running = jobs.get(key);
  if (running) return running;
  const gen = marksSteps(map, shown);
  const job: MarksJob = {
    marks: null,
    step(until: number): boolean {
      if (job.marks) return true;
      for (;;) {
        const r = gen.next();
        if (r.done) {
          job.marks = r.value;
          jobs.delete(key);
          return true;
        }
        if (performance.now() >= until) return false;
      }
    },
  };
  jobs.set(key, job);
  return job;
}

/** The marks for `shown`, worked out in steps (a `yield` every few candidates or marks); they are kept per `shown` at the end. */
function* marksSteps(map: GameMap, shown: ((index: number) => boolean) | undefined): Generator<void, readonly PlanningMark[]> {
  const cache = yield* scatterCacheSteps(map);
  const key = shown ?? ALL_SHOWN;
  const told = toldBits(map, shown) ?? ALL_SHOWN;
  // The river as it may be told (ground.ts shownRiver), here so that no strip of the picture pays for it.
  if (shown) {
    yield;
    shownRiver(map, told);
    yield;
  }
  const model = toldGround(map, shown ? told : undefined);
  const sample = newSample();
  const hexKey = new Map<number, string>();
  const keyOf = (hex: number): string => {
    let k = hexKey.get(hex);
    if (k === undefined) {
      // What may be told round it, and the version of every field's piece there (art/plots.ts: a piece follows what the plots were last shown).
      k = (cache.around[hex] ?? []).map((h) => (told(h) ? '1' : '0') + (map.hexes[h]?.terrain === 'field' ? `${pieceVersion(map, h)}.` : '')).join('');
      hexKey.set(hex, k);
    }
    return k;
  };
  // Whether a mass can reach a hex: its own or a told neighbour's (a mass reaches only into its neighbours).
  const massNear = new Map<number, boolean>();
  const canHold = (hex: number): boolean => {
    let ok = massNear.get(hex);
    if (ok === undefined) {
      ok = told(hex) && [hex, ...neighbourList(map, hex)].some((k) => {
        const t = map.hexes[k]?.terrain;
        return told(k) && (t === 'forest' || t === 'hill' || t === 'tarpit');
      });
      massNear.set(hex, ok);
    }
    return ok;
  };
  const valid: PlanningMark[] = [];
  let n = 0;
  for (const cand of cache.candidates) {
    if (++n % MARKS_CHUNK === 0) yield;
    if (!canHold(cand.hex)) continue;
    const k = keyOf(cand.hex);
    let made = cache.made.get(cand.id);
    if (!made || made.key !== k) {
      made = { key: k, mark: markAt(model, cand, told, sample) };
      cache.made.set(cand.id, made);
      // Working a mark out (a hill's level line most) takes the most time: a look at the clock after each.
      if (made.mark) valid.push(made.mark);
      yield;
      continue;
    }
    if (made.mark) valid.push(made.mark);
  }
  const spaced = yield* blueNoise(valid);
  const out = yield* thinRowsAndSquares(spaced);
  cache.byShown.set(key, out);
  return out;
}

/** What the planning picture paints at a point, for a mark: its kind's fill, or null (also on a hex that may not be told). */
function fillAt(model: GroundModel, x: number, y: number, told: (index: number) => boolean, s: Sample): PlanningMarkKind | null {
  const { col, row } = hexAtWorld(x, y);
  const map = model.map;
  if (col < 0 || row < 0 || col >= map.cols || row >= map.rows || !told(row * map.cols + col)) return null;
  samplePlanning(model, x, y, s, told);
  return s.mat === MAT.forest ? 'wood' : s.mat === MAT.hill ? 'hill' : s.mat === MAT.stain ? 'tar' : null;
}

/** The mark a candidate makes, if all of it lies on its own mass as painted; else null. */
function markAt(model: GroundModel, cand: Candidate, told: (index: number) => boolean, s: Sample): PlanningMark | null {
  const kind = fillAt(model, cand.x, cand.y, told, s);
  if (!kind) return null;
  const v = new Variation(cand.seed);
  // Every point of the shape and a margin round it on the same fill.
  const on = (points: readonly number[], margin: number): boolean => {
    for (let i = 0; i < points.length; i += 2) {
      const px = points[i] as number;
      const py = points[i + 1] as number;
      const d = Math.hypot(px, py) || 1;
      if (fillAt(model, cand.x + px + (px / d) * margin, cand.y + py + (py / d) * margin, told, s) !== kind) return false;
    }
    return true;
  };
  const base = { id: cand.id, kind, x: cand.x, y: cand.y, rank: cand.rank };
  if (kind === 'wood') {
    const r = v.range(CROWN_RADIUS[0], CROWN_RADIUS[1]);
    // A crown seen from above: one irregular round of boughs, no stem, with its lit side towards the
    // sun (light.ts), as the world turns with the camera; it has no up.
    const crown = blob(0, 0, r, r * v.range(0.88, 1), v, 11, 0.2);
    const lit = blob(LIGHT_ON_MAP.x * r * 0.32, LIGHT_ON_MAP.y * r * 0.32, r * 0.5, r * 0.44, v, 9, 0.24);
    if (!on(crown, 0.03)) return null;
    return { ...base, reach: r * 1.25, shapes: [{ points: crown, colour: PALETTE.needle.shade }, { points: lit, colour: PALETTE.needle.base }] };
  }
  if (kind === 'tar') {
    // A pool of tar: lopsided, a lobe to one side, turned its own way; never round.
    const turn = v.range(0, Math.PI * 2);
    const main = blob(0, 0, POOL_SIZE[0], POOL_SIZE[1], v, 10, 0.16, turn);
    const lobe = blob(Math.cos(turn) * POOL_SIZE[0] * 0.75, Math.sin(turn) * POOL_SIZE[0] * 0.75, POOL_SIZE[0] * 0.55, POOL_SIZE[1] * 0.7, v, 8, 0.18, turn + 0.4);
    if (!on(main, 0.035) || !on(lobe, 0.035)) return null;
    return { ...base, reach: POOL_SIZE[0] * 1.6, shapes: [{ points: main, colour: PALETTE.tar.base }, { points: lobe, colour: PALETTE.tar.base }] };
  }
  const line = contourLine(model, cand.x, cand.y, v.range(CONTOUR_LENGTH[0], CONTOUR_LENGTH[1]), told);
  if (!line) return null;
  const stroke = taperedStroke(line, CONTOUR_WIDTH);
  if (!on(stroke, 0.03)) return null;
  return { ...base, reach: Math.max(...line.map((p, i) => (i % 2 === 0 ? Math.hypot(p, line[i + 1] as number) : 0))) + CONTOUR_WIDTH, shapes: [{ points: stroke, colour: PALETTE.hill.light }] };
}

/**
 * A short stretch of the hills' level line through (x, y), `length` long, as points round (x, y):
 * walked both ways along the level and pulled back onto it at every step, so it follows the slope's
 * own line, whatever the camera's direction. Null where the land is too flat for a level line to tell
 * (a summit) or where the line bends too sharply.
 */
function contourLine(model: GroundModel, x: number, y: number, length: number, told: (index: number) => boolean): number[] | null {
  const e = 0.01;
  const height = (px: number, py: number): number => planningHillHeight(model, px, py, told);
  const grad = (px: number, py: number): [number, number] => [(height(px + e, py) - height(px - e, py)) / (2 * e), (height(px, py + e) - height(px, py - e)) / (2 * e)];
  const level = height(x, y);
  const g0 = grad(x, y);
  if (Math.hypot(g0[0], g0[1]) < CONTOUR_SLOPE) return null;
  const steps = 6;
  const step = length / 2 / steps;
  const half = (sign: number): [number, number][] => {
    const out: [number, number][] = [];
    let px = x;
    let py = y;
    let [gx, gy] = g0;
    for (let k = 0; k < steps; k++) {
      const gl = Math.hypot(gx, gy);
      px += (-gy / gl) * step * sign;
      py += (gx / gl) * step * sign;
      // Back onto the level, along the slope.
      for (let n = 0; n < 2; n++) {
        [gx, gy] = grad(px, py);
        const g2 = gx * gx + gy * gy;
        if (g2 < CONTOUR_SLOPE * CONTOUR_SLOPE) return [];
        const dh = height(px, py) - level;
        px -= (dh * gx) / g2;
        py -= (dh * gy) / g2;
      }
      out.push([px, py]);
    }
    return out;
  };
  const a = half(-1);
  const b = half(1);
  if (a.length < steps || b.length < steps) return null;
  const pts = [...a.reverse(), [x, y] as [number, number], ...b];
  // It may curve round its hill, but not curl.
  let turn = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const p = pts[i - 1] as [number, number];
    const q = pts[i] as [number, number];
    const r = pts[i + 1] as [number, number];
    const a1 = Math.atan2(q[1] - p[1], q[0] - p[0]);
    const a2 = Math.atan2(r[1] - q[1], r[0] - q[0]);
    turn += Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
  }
  if (turn > CONTOUR_TURN) return null;
  return pts.flatMap(([px, py]) => [px - x, py - y]);
}

/** A band along a line of points (flat x, y pairs), `width` wide at its middle and tapering to a point at both ends: one filled shape. */
function taperedStroke(line: readonly number[], width: number): number[] {
  const n = line.length / 2;
  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const dx = (line[2 * b] as number) - (line[2 * a] as number);
    const dy = (line[2 * b + 1] as number) - (line[2 * a + 1] as number);
    const d = Math.hypot(dx, dy) || 1;
    const w = (width / 2) * Math.sqrt(Math.sin((Math.PI * i) / (n - 1)));
    const x = line[2 * i] as number;
    const y = line[2 * i + 1] as number;
    left.push(x - (dy / d) * w, y + (dx / d) * w);
    right.unshift(x + (dy / d) * w, y - (dx / d) * w);
  }
  return [...left, ...right];
}

/** The least distance of two marks' middles. */
export function markSpacing(a: PlanningMarkKind, b: PlanningMarkKind): number {
  return (MARK_SPACING[a] + MARK_SPACING[b]) / 2;
}

/** A grid of marks by cell, for finding those close to a point. */
function nearIndex(marks: readonly PlanningMark[], cell: number): (x: number, y: number, r: number) => PlanningMark[] {
  const cells = new Map<string, PlanningMark[]>();
  for (const m of marks) {
    const k = `${Math.floor(m.x / cell)},${Math.floor(m.y / cell)}`;
    const list = cells.get(k);
    if (list) list.push(m);
    else cells.set(k, [m]);
  }
  return (x, y, r) => {
    const out: PlanningMark[] = [];
    const n = Math.ceil(r / cell);
    const i0 = Math.floor(x / cell);
    const j0 = Math.floor(y / cell);
    for (let j = j0 - n; j <= j0 + n; j++) for (let i = i0 - n; i <= i0 + n; i++) for (const m of cells.get(`${i},${j}`) ?? []) if (Math.hypot(m.x - x, m.y - y) <= r) out.push(m);
    return out;
  };
}

/**
 * Of candidates closer than their spacing, the highest rank is taken: in rounds, each taking every
 * candidate that outranks all others still open within its spacing, then closing those too close to
 * what was taken. Each round reads only candidates within a few spacings, so a change of what may be
 * told moves marks only near it.
 */
function* blueNoise(valid: readonly PlanningMark[]): Generator<void, PlanningMark[]> {
  const far = Math.max(...Object.values(MARK_SPACING));
  const near = nearIndex(valid, far);
  const state = new Map<number, 'open' | 'taken' | 'closed'>(valid.map((m) => [m.id, 'open']));
  let n = 0;
  for (let round = 0; round < 6; round++) {
    const taken: PlanningMark[] = [];
    for (const m of valid) {
      if (++n % 64 === 0) yield;
      if (state.get(m.id) !== 'open') continue;
      const rivals = near(m.x, m.y, far).filter((q) => q !== m && state.get(q.id) === 'open' && Math.hypot(q.x - m.x, q.y - m.y) < markSpacing(m.kind, q.kind));
      if (rivals.every((q) => q.rank < m.rank || (q.rank === m.rank && q.id > m.id))) taken.push(m);
    }
    if (taken.length === 0) break;
    for (const m of taken) state.set(m.id, 'taken');
    for (const m of taken) for (const q of near(m.x, m.y, far)) if (state.get(q.id) === 'open' && Math.hypot(q.x - m.x, q.y - m.y) < markSpacing(m.kind, q.kind)) state.set(q.id, 'closed');
  }
  return valid.filter((m) => state.get(m.id) === 'taken');
}

/** The hexes' three directions of rows (radians): along a row, and 60 degrees either way. */
const LATTICE = [0, Math.PI / 3, (2 * Math.PI) / 3] as const;

/** How far an angle (radians) lies from the nearest of the hexes' three row directions. */
export function offLattice(angle: number): number {
  let best = Math.PI;
  for (const l of LATTICE) {
    const d = Math.abs(Math.atan2(Math.sin(2 * (angle - l)), Math.cos(2 * (angle - l)))) / 2;
    best = Math.min(best, d);
  }
  return best;
}

/** Whether three points stand in a row along one of the hexes' directions, the middle one between the others at gaps within ROW_GAPS. */
export function inLatticeRow(a: { x: number; y: number }, m: { x: number; y: number }, b: { x: number; y: number }): boolean {
  const ga = Math.hypot(a.x - m.x, a.y - m.y);
  const gb = Math.hypot(b.x - m.x, b.y - m.y);
  if (ga < 1e-9 || gb < 1e-9 || Math.max(ga, gb) / Math.min(ga, gb) > ROW_GAPS) return false;
  // The middle one lies on the line from a to b, within ROW_ANGLE as seen from either end, and between them.
  const ab = Math.atan2(b.y - a.y, b.x - a.x);
  const am = Math.atan2(m.y - a.y, m.x - a.x);
  const bm = Math.atan2(m.y - b.y, m.x - b.x);
  const off1 = Math.abs(Math.atan2(Math.sin(am - ab), Math.cos(am - ab)));
  const off2 = Math.abs(Math.atan2(Math.sin(bm - ab - Math.PI), Math.cos(bm - ab - Math.PI)));
  return off1 < ROW_ANGLE && off2 < ROW_ANGLE && offLattice(ab) < ROW_ANGLE;
}

/** Whether four points (in order round) stand two by two: a parallelogram near square, its sides near equal. */
export function twoByTwo(p: readonly { x: number; y: number }[]): boolean {
  const side = (i: number): [number, number] => {
    const a = p[i] as { x: number; y: number };
    const b = p[(i + 1) % 4] as { x: number; y: number };
    return [b.x - a.x, b.y - a.y];
  };
  const sides = [0, 1, 2, 3].map(side);
  const lens = sides.map(([x, y]) => Math.hypot(x, y));
  if (Math.min(...lens) < 1e-9 || Math.max(...lens) / Math.min(...lens) > SQUARE_SIDES) return false;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = sides[i] as [number, number];
    const [bx, by] = sides[(i + 1) % 4] as [number, number];
    const cos = (ax * bx + ay * by) / ((lens[i] as number) * (lens[(i + 1) % 4] as number));
    if (Math.abs(cos) > Math.sin(SQUARE_ANGLE)) return false;
  }
  return true;
}

/** How far apart (world units) marks are looked at as a row or as two by two: further apart, a gap between them is wide and reads as no line. */
export const MARK_GROUP_REACH = 1.1;

/** Leaves out, of every three marks in a lattice row and every four set two by two, the one of the lowest rank (once over the marks taken, so it stays local). */
function* thinRowsAndSquares(marks: readonly PlanningMark[]): Generator<void, PlanningMark[]> {
  const near = nearIndex(marks, MARK_GROUP_REACH);
  const out = new Set<PlanningMark>();
  const lowest = (group: readonly PlanningMark[]): PlanningMark => group.reduce((a, b) => (b.rank < a.rank || (b.rank === a.rank && b.id > a.id) ? b : a));
  let n = 0;
  for (const m of marks) {
    if (++n % 4 === 0) yield;
    const close = near(m.x, m.y, MARK_GROUP_REACH).filter((q) => q !== m);
    // The fourth corner of a square lies across its diagonal.
    const across = near(m.x, m.y, MARK_GROUP_REACH * Math.SQRT2 * SQUARE_SIDES).filter((q) => q !== m);
    for (let i = 0; i < close.length; i++) {
      for (let j = i + 1; j < close.length; j++) {
        const a = close[i] as PlanningMark;
        const b = close[j] as PlanningMark;
        if (inLatticeRow(a, m, b)) out.add(lowest([a, m, b]));
        // m, a, d, b round: d the fourth corner opposite m.
        for (const d of across) {
          if (d === a || d === b) continue;
          if (twoByTwo([m, a, d, b])) out.add(lowest([m, a, d, b]));
        }
      }
    }
  }
  return marks.filter((m) => !out.has(m));
}

/**
 * The dwellings of the planning view: home's dwelling and store, and each settlement's houses, each
 * one plain block where the land's model stands (placement.ts), turned as it stands: no door, no
 * lines.
 */
export function planningDwellings(map: GameMap): readonly { hex: number; x: number; y: number; reach: number; shapes: readonly MarkShape[] }[] {
  let out = dwellingsOf.get(map);
  if (out) return out;
  const list: { hex: number; x: number; y: number; reach: number; shapes: MarkShape[] }[] = [];
  const block = (hex: number, x: number, y: number, w: number, d: number, rotation: number, colour: number): void => {
    const k = Math.min(w, d) * 0.16;
    const pts = [-w / 2 + k, -d / 2, w / 2 - k, -d / 2, w / 2, -d / 2 + k, w / 2, d / 2 - k, w / 2 - k, d / 2, -w / 2 + k, d / 2, -w / 2, d / 2 - k, -w / 2, -d / 2 + k];
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    const turned: number[] = [];
    for (let i = 0; i < pts.length; i += 2) turned.push((pts[i] as number) * c - (pts[i + 1] as number) * s, (pts[i] as number) * s + (pts[i + 1] as number) * c);
    list.push({ hex, x, y, reach: Math.hypot(w, d) / 2, shapes: [{ points: turned, colour }] });
  };
  for (const b of homeLayout(map).buildings) block(map.home, b.x, b.y, b.width * 1.15, b.depth * 1.15, b.rotation, b.role === 'dwelling' ? PALETTE.household.base : PALETTE.store.shade);
  for (const h of map.hexes) {
    if (h.terrain !== 'settlement') continue;
    const s = settlementLayout(map, h.index);
    // The houses standing roof to roof at the back of the yard, as one block; without the model set, its plain dwellings.
    if (s.clusters.length > 0) for (const t of s.clusters) block(h.index, t.x, t.y - 0.14 * t.scale, 0.42 * t.scale, 0.26 * t.scale, t.rotation, PALETTE.roof.shade);
    else for (const b of s.buildings) block(h.index, b.x, b.y, b.width, b.depth, b.rotation, PALETTE.roof.shade);
  }
  out = list;
  dwellingsOf.set(map, out);
  return out;
}
const dwellingsOf = new WeakMap<GameMap, readonly { hex: number; x: number; y: number; reach: number; shapes: readonly MarkShape[] }[]>();

/**
 * Paints the whole map with `paint` in chunks of at most `chunk` pixels a side, calling
 * `make(width, height)` for each canvas.
 */
export function paintMapChunks<C extends { getContext(id: '2d'): Ctx | null }>(
  paint: (ctx: Ctx, req: PaintRequest) => void,
  base: Omit<PaintRequest, 'x' | 'y' | 'width' | 'height'>,
  make: (width: number, height: number) => C,
  chunk = MAX_CHUNK,
): { x: number; y: number; canvas: C }[] {
  const size = terrainSize(base.map, base.scale);
  const out: { x: number; y: number; canvas: C }[] = [];
  for (let y = 0; y < size.height; y += chunk) {
    for (let x = 0; x < size.width; x += chunk) {
      const width = Math.min(chunk, size.width - x);
      const height = Math.min(chunk, size.height - y);
      const canvas = make(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      paint(ctx, { ...base, x, y, width, height });
      out.push({ x, y, canvas });
    }
  }
  return out;
}
