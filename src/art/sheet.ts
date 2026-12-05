/**
 * The art sheet: every painter of src/art, laid out for looking at enlarged (`npm run art:sheet`).
 * Text is not allowed on a canvas in this project, so there are no captions; each section is its
 * own canvas with a name, and its layout is fixed:
 *
 * - `terrain-24`, `terrain-44`, `terrain-88`, `terrain-176`: hex width 24, 44, 88, 176 px. One row
 *   per terrain id in the simulation's order (plain, field, forest, hill, water, ford, tarpit,
 *   settlement, home, ark); three columns: planning, normal, close. Each cell is a small map of
 *   3 × 2 hexes of that terrain, so that one can see it flow across borders (water and ford: a river
 *   running west to east through plain, the ford in its middle). Forest at full timber, field ripe.
 * - `states`: normal detail; row 1 forest at timber levels 4 (full) to 0 (cleared) at 44 px, then at
 *   88 px; row 2 field bare, sown, growing, ripe at 44 px, then at 88 px; row 3 the same field
 *   states at close detail, 88 px.
 * - `overlays-44`, `overlays-88`: rows fog, threatened, unsafe; columns the ten terrains, one hex each.
 * - `marks`: row 1 log piles of 1 to 6 logs on plain at 88 px, then at 44 px; row 2 heaps of raw
 *   tar (0.3, 0.6, 1) at 88 px and 44 px; rows 3 to 5 the yield icons timber, tar and food at 12,
 *   16, 20, 24, 32 and 48 px.
 *
 * `composeMap` puts the base terrain and the layers together the way the renderer is meant to; the
 * map sample and the chunk-seam check use it.
 */

import { fixtureState, getMap, seasonOf, TERRAINS } from '../sim/index.ts';
import type { GameMap, GameState, MapHex, RegionId, RegionStatus, TerrainId } from '../sim/index.ts';
import { HEX_RADIUS, hexPixelCentre, mapPixelSize, TILT } from './hex.ts';
import { FIELD_LOOKS, hazeOver, hexLayerBox, paintCrop, paintStand, TIMBER_LEVELS, timberLevel } from './layers.ts';
import type { FieldLook } from './layers.ts';
import { paintLogPile, paintTarHeap, paintYieldIcon, YIELD_KINDS } from './marks.ts';
import { paintFog, paintThreatened, paintUnsafe } from './overlays.ts';
import { hazeAt, paintTerrain } from './painter.ts';
import { cssColour, PALETTE } from './palette.ts';
import { DETAILS } from './pen.ts';
import type { Ctx, Detail } from './pen.ts';

export interface SheetSection {
  readonly name: string;
  readonly canvas: OffscreenCanvas;
}

const GAP = 16;

function canvas(width: number, height: number): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } {
  const c = new OffscreenCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('art sheet: no 2d context');
  ctx.fillStyle = cssColour(PALETTE.parchment.base);
  ctx.fillRect(0, 0, c.width, c.height);
  return { canvas: c, ctx };
}

// ----- Small maps for the sheet -----

/** A small map of `cols` × `rows` hexes; `terrainOf` chooses each hex's terrain. */
export function miniMap(cols: number, rows: number, terrainOf: (col: number, row: number) => TerrainId): GameMap {
  const hexes: MapHex[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const terrain = terrainOf(col, row);
      hexes.push({
        index: row * cols + col,
        col,
        row,
        q: col - (row - (row & 1)) / 2,
        r: row,
        terrain,
        region: 'home_valley' as RegionId,
        fertility: terrain === 'field' ? 1 : 0,
        fullTimber: terrain === 'forest' ? 60 : 0,
      });
    }
  }
  const of = (t: TerrainId): number[] => hexes.filter((h) => h.terrain === t).map((h) => h.index);
  return { cols, rows, hexes, home: of('home')[0] ?? 0, ark: of('ark')[0] ?? 0, fields: of('field'), forests: of('forest'), tarpits: of('tarpit'), settlements: of('settlement'), regionNeighbours: {} as GameMap['regionNeighbours'] };
}

function terrainMiniMap(terrain: TerrainId): GameMap {
  if (terrain === 'water' || terrain === 'ford') {
    return miniMap(3, 3, (col, row) => (row === 1 ? (terrain === 'ford' && col === 1 ? 'ford' : 'water') : 'plain'));
  }
  return miniMap(3, 2, () => terrain);
}

// ----- Putting a map together -----

export interface MapLooks {
  /** Timber level per hex index (forest only). */
  readonly timber?: (index: number) => number;
  readonly field?: (index: number) => FieldLook;
  readonly piles?: readonly { hex: number; logs: number; rawTar: number }[];
  readonly fog?: (index: number) => boolean;
  readonly region?: (index: number) => RegionStatus;
  /** Size of the chunks the base terrain is painted in (to show that they join without a seam). */
  readonly chunk?: number;
  /** Room above the map, in pixels, for trees of the top row. */
  readonly top?: number;
}

/** Paints a layer for one hex into its own canvas and draws it onto `ctx` at the hex's place, with haze. */
function drawLayer(ctx: Ctx, scale: number, centre: { x: number; y: number }, mapHeight: number, paint: (lctx: OffscreenCanvasRenderingContext2D, cx: number, cy: number) => void): void {
  const box = hexLayerBox(scale);
  const layer = new OffscreenCanvas(box.width, box.height);
  const lctx = layer.getContext('2d');
  if (!lctx) return;
  paint(lctx, box.cx, box.cy);
  hazeOver(lctx, box, hazeAt(centre.y, mapHeight));
  ctx.drawImage(layer, Math.round(centre.x - box.cx), Math.round(centre.y - box.cy));
}

/** Base terrain in chunks, then layers row by row, then piles, then overlays. Returns a canvas of the whole map. */
export function composeMap(map: GameMap, scale: number, detail: Detail, looks: MapLooks = {}): OffscreenCanvas {
  const size = mapPixelSize(map.cols, map.rows, scale);
  const top = looks.top ?? 0;
  const { canvas: out, ctx } = canvas(size.width, size.height + top);
  ctx.translate(0, top);
  const chunk = looks.chunk ?? 2048;
  for (let y = 0; y < size.height; y += chunk) {
    for (let x = 0; x < size.width; x += chunk) {
      const width = Math.min(chunk, size.width - x);
      const height = Math.min(chunk, size.height - y);
      const piece = new OffscreenCanvas(width, height);
      const pctx = piece.getContext('2d');
      if (!pctx) continue;
      paintTerrain(pctx, { map, scale, detail, x, y, width, height });
      ctx.drawImage(piece, x, y);
    }
  }
  for (const hex of map.hexes) {
    const c = hexPixelCentre(hex.col, hex.row, scale);
    if (hex.terrain === 'forest') {
      const level = looks.timber?.(hex.index) ?? TIMBER_LEVELS - 1;
      drawLayer(ctx, scale, c, size.height, (l, cx, cy) => paintStand(l, cx, cy, scale, detail, hex.col, hex.row, level));
    } else if (hex.terrain === 'field') {
      const look = looks.field?.(hex.index) ?? 'ripe';
      drawLayer(ctx, scale, c, size.height, (l, cx, cy) => paintCrop(l, cx, cy, scale, detail, hex.col, hex.row, look));
    }
  }
  for (const pile of looks.piles ?? []) {
    const hex = map.hexes[pile.hex];
    if (!hex) continue;
    const c = hexPixelCentre(hex.col, hex.row, scale);
    if (pile.logs > 0) paintLogPile(ctx, c.x + scale * 0.16, c.y + scale * 0.3, scale * 0.34, Math.min(1, pile.logs / 30), pile.hex, detail);
    if (pile.rawTar > 0) paintTarHeap(ctx, c.x - scale * 0.27, c.y + scale * 0.1, scale * 0.34, Math.min(1, pile.rawTar / 30), pile.hex, detail);
  }
  for (const hex of map.hexes) {
    const c = hexPixelCentre(hex.col, hex.row, scale);
    if (looks.fog?.(hex.index)) {
      paintFog(ctx, c.x, c.y, scale, hex.col, hex.row, detail);
      continue;
    }
    const status = looks.region?.(hex.index) ?? 'safe';
    if (status === 'safe') continue;
    const edges = regionEdges(map, hex.index, looks.region ?? (() => 'safe'));
    if (status === 'threatened') paintThreatened(ctx, c.x, c.y, scale, edges);
    else paintUnsafe(ctx, c.x, c.y, scale, edges);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}

/** For each of the six directions: true where the neighbour has another status or lies off the map. */
function regionEdges(map: GameMap, index: number, statusOf: (index: number) => RegionStatus): boolean[] {
  const hex = map.hexes[index];
  const out = [true, true, true, true, true, true];
  if (!hex) return out;
  const AXIAL = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ] as const;
  AXIAL.forEach(([dq, dr], d) => {
    const r = hex.r + dr;
    const col = hex.q + dq + (r - (r & 1)) / 2;
    if (r < 0 || r >= map.rows || col < 0 || col >= map.cols) return;
    if (statusOf(r * map.cols + col) === statusOf(index)) out[d] = false;
  });
  return out;
}

// ----- The sheet -----

const WIDTHS = [24, 44, 88, 176] as const;

/** Every section of the sheet. */
export function buildSheet(): SheetSection[] {
  const sections: SheetSection[] = [];
  for (const w of WIDTHS) sections.push({ name: `terrain-${w}`, canvas: terrainSection(w) });
  sections.push({ name: 'states', canvas: statesSection() });
  for (const w of [44, 88]) sections.push({ name: `overlays-${w}`, canvas: overlaySection(w) });
  sections.push({ name: 'marks', canvas: marksSection() });
  return sections;
}

function terrainSection(w: number): OffscreenCanvas {
  const cells = TERRAINS.map((t) => DETAILS.map((d) => composeMap(terrainMiniMap(t), w, d, { top: w * 0.4 })));
  const cellW = Math.max(...cells.flat().map((c) => c.width));
  const rowH = cells.map((row) => Math.max(...row.map((c) => c.height)));
  const { canvas: out, ctx } = canvas(GAP + (cellW + GAP) * 3, GAP + rowH.reduce((a, b) => a + b + GAP, 0));
  let y = GAP;
  cells.forEach((row, ri) => {
    row.forEach((c, di) => ctx.drawImage(c, GAP + di * (cellW + GAP), y));
    y += (rowH[ri] as number) + GAP;
  });
  return out;
}

function statesSection(): OffscreenCanvas {
  const rows: OffscreenCanvas[][] = [];
  const one = (t: TerrainId) => miniMap(1, 1, () => t);
  rows.push([44, 88].flatMap((w) => Array.from({ length: TIMBER_LEVELS }, (_, i) => composeMap(one('forest'), w, 'normal', { timber: () => TIMBER_LEVELS - 1 - i, top: w * 0.4 }))));
  rows.push([44, 88].flatMap((w) => FIELD_LOOKS.map((f) => composeMap(one('field'), w, 'normal', { field: () => f }))));
  rows.push(FIELD_LOOKS.map((f) => composeMap(one('field'), 88, 'close', { field: () => f })));
  return grid(rows);
}

function overlaySection(w: number): OffscreenCanvas {
  const one = (t: TerrainId) => miniMap(1, 1, () => t);
  const rows: OffscreenCanvas[][] = [
    TERRAINS.map((t) => composeMap(one(t), w, 'normal', { fog: () => true, top: w * 0.4 })),
    TERRAINS.map((t) => composeMap(one(t), w, 'normal', { region: () => 'threatened', top: w * 0.4 })),
    TERRAINS.map((t) => composeMap(one(t), w, 'normal', { region: () => 'unsafe', top: w * 0.4 })),
  ];
  return grid(rows);
}

function marksSection(): OffscreenCanvas {
  const one = (t: TerrainId) => miniMap(1, 1, () => t);
  const rows: OffscreenCanvas[][] = [];
  rows.push([88, 44].flatMap((w) => [1, 2, 3, 4, 5, 6].map((n) => composeMap(one('plain'), w, 'normal', { piles: [{ hex: 0, logs: n * 5, rawTar: 0 }] }))));
  rows.push([88, 44].flatMap((w) => [0.3, 0.6, 1].map((a) => composeMap(one('tarpit'), w, 'normal', { piles: [{ hex: 0, logs: 0, rawTar: a * 30 }] }))));
  for (const kind of YIELD_KINDS) {
    rows.push(
      [12, 16, 20, 24, 32, 48].map((s) => {
        const { canvas: c, ctx } = canvas(s + 8, s + 8);
        paintYieldIcon(ctx, kind, (s + 8) / 2, (s + 8) / 2, s);
        return c;
      }),
    );
  }
  return grid(rows);
}

/** Lays canvases out in rows, left to right, top to bottom. */
function grid(rows: readonly (readonly OffscreenCanvas[])[]): OffscreenCanvas {
  const widths = rows.map((r) => r.reduce((a, c) => a + c.width + GAP, GAP));
  const heights = rows.map((r) => Math.max(...r.map((c) => c.height)));
  const { canvas: out, ctx } = canvas(Math.max(...widths), heights.reduce((a, h) => a + h + GAP, GAP));
  let y = GAP;
  rows.forEach((r, ri) => {
    let x = GAP;
    for (const c of r) {
      ctx.drawImage(c, x, y);
      x += c.width + GAP;
    }
    y += (heights[ri] as number) + GAP;
  });
  return out;
}

// ----- The real map -----

/** How a field is drawn in a season: the renderer's choice, used here for the sample. */
export function fieldLookOf(state: GameState, hex: number): FieldLook {
  const f = state.fields.find((x) => x.hex === hex);
  if (!f || f.sown <= 0) return 'bare';
  const season = seasonOf(state.turn);
  return season === 'sowing' ? 'sown' : season === 'growing' ? 'growing' : season === 'harvest' ? 'ripe' : 'bare';
}

export interface MapSampleOptions {
  readonly width: number;
  readonly detail: Detail;
  /** First and last column and row of the part to show. */
  readonly cols: readonly [number, number];
  readonly rows: readonly [number, number];
  readonly fog: boolean;
  /** Region states to show instead of the state's own. */
  readonly regionStates?: Readonly<Record<string, RegionStatus>>;
  readonly chunk?: number;
}

/**
 * A part of the real map (getMap()) with the `midgame` fixture's state (thinned forests, piles,
 * explored hexes), put together as the renderer is meant to.
 */
export function mapSample(options: MapSampleOptions): OffscreenCanvas {
  const map = getMap();
  const state = fixtureState('midgame');
  const { width: scale, detail } = options;
  const statusOf = (index: number): RegionStatus => {
    const region = map.hexes[index]?.region ?? '';
    return options.regionStates?.[region] ?? state.regions.find((r) => r.id === region)?.status ?? 'safe';
  };
  const whole = composeMap(map, scale, detail, {
    timber: (i) => timberLevel((state.timber[i] ?? 0) / (map.hexes[i]?.fullTimber || 1)),
    field: (i) => fieldLookOf(state, i),
    piles: state.piles,
    fog: (i) => options.fog && !state.explored[i],
    region: statusOf,
    ...(options.chunk ? { chunk: options.chunk } : {}),
  });
  const [c0, c1] = options.cols;
  const [r0, r1] = options.rows;
  const a = hexPixelCentre(c0, r0, scale);
  const b = hexPixelCentre(c1, r1, scale);
  const x = Math.max(0, Math.floor(a.x - scale * 0.5));
  const y = Math.max(0, Math.floor(a.y - scale * (HEX_RADIUS * TILT + 0.5)));
  const w = Math.ceil(b.x + scale - x);
  const h = Math.ceil(b.y + scale * HEX_RADIUS * TILT - y);
  const { canvas: out, ctx } = canvas(w, h);
  ctx.drawImage(whole, -x, -y);
  return out;
}
