/**
 * Pictures for looking at the art enlarged (`npm run art:sheet`). Text is not allowed on a canvas in
 * this project, so there are no captions; each picture is its own canvas with a name:
 *
 * Of the real map (getMap(), the PlayerView of the `midgame` fixture that the tool passes in, fields shown in all four states):
 *   ground-*      the unlit ground colour
 *   height-*      the height field as grey (black low, white high)
 *   rough-*       the roughness map (black shiny, white matt)
 *   planning-*    the flat planning view
 *   trees-*       the ground colour with every tree (dark green dot, sized by crown) and stump (brown
 *                 dot) of each stand at its current timber level, and the dwellings' footprints
 *   with -home (round home, close scale) and -whole (the whole map at the far view's texture size).
 *
 * The sheet:
 *   fields     one field hex at 176 px in each crop state, bare, sown, growing, ripe, left to right
 *   overlays   row 1 fog, row 2 threatened, row 3 unsafe, over the ground colour round home
 *   planning   the planning view at 24, 44 and 88 px per hex, round home
 *   marks      log piles of 1 to 6 logs, tar heaps (0.3, 0.6, 1), the yield icons timber, tar and
 *              food at 12, 16, 20, 24, 32 and 48 px
 */

import { getMap } from '../sim/index.ts';
import type { GameMap, MapHex, PlayerView, RegionId, RegionStatus, TerrainId } from '../sim/index.ts';
import { FIELD_LOOKS } from './ground.ts';
import type { FieldLook } from './ground.ts';
import { hexPixelCentre, worldToPixel } from './hex.ts';
import { paintLogPile, paintTarHeap, paintYieldIcon, YIELD_KINDS } from './marks.ts';
import { paintFog, paintThreatened, paintUnsafe } from './overlays.ts';
import { paintGroundColour, paintHeight, paintPlanning, paintRoughness, terrainSize } from './painter.ts';
import type { PaintRequest } from './painter.ts';
import { cssColour, PALETTE } from './palette.ts';
import type { Ctx } from './pen.ts';
import { homeLayout, settlementLayout, siteLayout, standAt, timberLevel } from './placement.ts';

export interface Picture {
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

/** A rectangle of map pixels covering columns c0..c1 and rows r0..r1 at a scale. */
export function rectAround(scale: number, cols: readonly [number, number], rows: readonly [number, number]): { x: number; y: number; width: number; height: number } {
  const a = hexPixelCentre(cols[0], rows[0], scale);
  const b = hexPixelCentre(cols[1], rows[1], scale);
  const x = Math.max(0, Math.floor(a.x - scale * 0.5));
  const y = Math.max(0, Math.floor(a.y - scale * 0.6));
  return { x, y, width: Math.ceil(b.x + scale - x), height: Math.ceil(b.y + scale * 0.6 - y) };
}

/** Paints `paint` over a rectangle in chunks of `chunk` pixels and returns one canvas. */
export function paintRect(paint: (ctx: Ctx, req: PaintRequest) => void, base: Omit<PaintRequest, 'x' | 'y' | 'width' | 'height'>, rect: { x: number; y: number; width: number; height: number }, chunk = 2048): OffscreenCanvas {
  const { canvas: out, ctx } = canvas(rect.width, rect.height);
  for (let y = 0; y < rect.height; y += chunk) {
    for (let x = 0; x < rect.width; x += chunk) {
      const width = Math.min(chunk, rect.width - x);
      const height = Math.min(chunk, rect.height - y);
      const piece = new OffscreenCanvas(width, height);
      const pctx = piece.getContext('2d');
      if (!pctx) continue;
      paint(pctx, { ...base, x: rect.x + x, y: rect.y + y, width, height });
      ctx.drawImage(piece, x, y);
    }
  }
  return out;
}

/** How a field is shown in a season: the renderer's choice, used here. */
export function fieldLookOf(view: PlayerView, hex: number): FieldLook {
  const f = view.fields.find((x) => x.hex === hex);
  if (!f || f.sown <= 0) return 'bare';
  const season = view.season;
  return season === 'sowing' ? 'sown' : season === 'growing' ? 'growing' : season === 'harvest' ? 'ripe' : 'bare';
}

/** For the pictures: the fields cycle through the four states, so all show at once. */
function demoFields(map: GameMap): (index: number) => FieldLook {
  return (index) => FIELD_LOOKS[map.fields.indexOf(index) % FIELD_LOOKS.length] ?? 'bare';
}

/** Trees and stumps as dots and the dwellings' footprints, over a picture of the rectangle. */
function drawPlaces(ctx: Ctx, map: GameMap, view: PlayerView, scale: number, rect: { x: number; y: number }): void {
  const logs = new Map(view.timber.map((t) => [t.hex, t.logs]));
  const dot = (x: number, y: number, r: number, colour: number): void => {
    const p = worldToPixel(x, y, scale);
    ctx.beginPath();
    ctx.arc(p.x - rect.x, p.y - rect.y, Math.max(1.5, r * scale), 0, Math.PI * 2);
    ctx.fillStyle = cssColour(colour);
    ctx.fill();
  };
  for (const hex of map.hexes) {
    if (hex.terrain !== 'forest') continue;
    const level = timberLevel((logs.get(hex.index) ?? 0) / (hex.fullTimber || 1));
    const stand = standAt(map, hex.index, level);
    for (const s of stand.stumps) dot(s.x, s.y, s.radius, PALETTE.bark.light);
    for (const t of stand.trees) dot(t.x, t.y, t.crown * 0.5, t.habit === 'pine' ? PALETTE.needle.deep : PALETTE.needle.light);
  }
  const box = (b: { x: number; y: number; width: number; depth: number; rotation: number }, colour: number): void => {
    const c = worldToPixel(b.x, b.y, scale);
    ctx.save();
    ctx.translate(c.x - rect.x, c.y - rect.y);
    ctx.rotate(b.rotation);
    ctx.fillStyle = cssColour(colour);
    ctx.fillRect((-b.width / 2) * scale, (-b.depth / 2) * scale, b.width * scale, b.depth * scale);
    ctx.restore();
  };
  const home = homeLayout(map);
  for (const b of home.buildings) box(b, b.role === 'store' ? PALETTE.store.shade : PALETTE.household.base);
  for (const s of map.settlements) for (const b of settlementLayout(map, s).buildings) box(b, PALETTE.roof.shade);
  const site = siteLayout(map);
  for (const t of site.trestles) dot(t.x, t.y, 0.01, PALETTE.bark.deep);
}

/** All pictures of the real map, with the trees of `view` (the tool passes the `midgame` fixture's PlayerView). */
export function mapPictures(view: PlayerView): Picture[] {
  const map = getMap();
  const fields = demoFields(map);
  const out: Picture[] = [];
  const views = [
    { tag: 'home', scale: 88, rect: rectAround(88, [5, 14], [5, 11]) },
    { tag: 'whole', scale: 2048 / (map.cols + 0.5), rect: { x: 0, y: 0, ...terrainSize(map, 2048 / (map.cols + 0.5)) } },
  ];
  for (const v of views) {
    const base = { map, scale: v.scale, fields };
    out.push({ name: `ground-${v.tag}`, canvas: paintRect(paintGroundColour, base, v.rect) });
    out.push({ name: `ground-grid-${v.tag}`, canvas: paintRect(paintGroundColour, { ...base, grid: true }, v.rect) });
    out.push({ name: `height-${v.tag}`, canvas: paintRect(paintHeight, base, v.rect) });
    out.push({ name: `rough-${v.tag}`, canvas: paintRect(paintRoughness, base, v.rect) });
    out.push({ name: `planning-${v.tag}`, canvas: paintRect(paintPlanning, base, v.rect) });
    const trees = paintRect(paintGroundColour, base, v.rect);
    const tctx = trees.getContext('2d');
    if (tctx) drawPlaces(tctx, map, view, v.scale, v.rect);
    out.push({ name: `trees-${v.tag}`, canvas: trees });
  }
  // The closest view: home and the building ground.
  const close = { map, scale: 256, fields };
  const closeRect = rectAround(256, [9, 10], [7, 9]);
  out.push({ name: 'ground-close-home', canvas: paintRect(paintGroundColour, close, closeRect) });
  out.push({ name: 'height-close-home', canvas: paintRect(paintHeight, close, closeRect) });
  return out;
}

/** The sheet's pictures. */
export function sheetPictures(): Picture[] {
  const map = getMap();
  return [
    { name: 'sheet-fields', canvas: fieldsSection() },
    { name: 'sheet-overlays', canvas: overlaySection(map) },
    { name: 'sheet-planning', canvas: planningSection(map) },
    { name: 'sheet-marks', canvas: marksSection() },
  ];
}

/** A one-hex map of a field (or any terrain) for the sheet. */
function oneHex(terrain: TerrainId): GameMap {
  const hexes: MapHex[] = [{ index: 0, col: 0, row: 0, q: 0, r: 0, terrain, region: 'home_valley' as RegionId, fertility: 1, fullTimber: 0 }];
  const fields = terrain === 'field' ? [0] : [];
  return { cols: 1, rows: 1, hexes, home: 0, ark: 0, fields, householdFields: fields, settlementFields: [], forests: [], tarpits: [], settlements: [], smiths: [], tents: [], arkFootprint: [], arkRow: [], protectedRegions: [], regionNeighbours: {} as GameMap['regionNeighbours'] };
}

function fieldsSection(): OffscreenCanvas {
  const map = oneHex('field');
  const scale = 176;
  const size = terrainSize(map, scale);
  const pics = FIELD_LOOKS.map((look) => paintRect(paintGroundColour, { map, scale, fields: () => look }, { x: 0, y: 0, ...size }));
  return row(pics);
}

function overlaySection(map: GameMap): OffscreenCanvas {
  const scale = 88;
  const rect = rectAround(scale, [7, 12], [6, 9]);
  const rows: OffscreenCanvas[] = [];
  for (const kind of ['fog', 'threatened', 'unsafe'] as const) {
    const pic = paintRect(paintGroundColour, { map, scale, grid: true }, rect);
    const ctx = pic.getContext('2d');
    if (!ctx) continue;
    const statusOf = (i: number): RegionStatus | 'fog' => (map.hexes[i]?.col ?? 0) >= 10 ? kind : 'safe';
    for (const hex of map.hexes) {
      if (statusOf(hex.index) === 'safe') continue;
      const c = hexPixelCentre(hex.col, hex.row, scale);
      const x = c.x - rect.x;
      const y = c.y - rect.y;
      if (kind === 'fog') paintFog(ctx, x, y, scale, hex.col, hex.row, 'normal');
      else {
        const edges = [0, 1, 2, 3, 4, 5].map((d) => {
          const nb = neighbourIndex(map, hex.index, d);
          return nb < 0 || statusOf(nb) !== kind;
        });
        if (kind === 'threatened') paintThreatened(ctx, x, y, scale, edges);
        else paintUnsafe(ctx, x, y, scale, edges);
      }
    }
    rows.push(pic);
  }
  return column(rows);
}

function neighbourIndex(map: GameMap, index: number, d: number): number {
  const hex = map.hexes[index];
  const AXIAL = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ] as const;
  const step = AXIAL[d];
  if (!hex || !step) return -1;
  const r = hex.r + step[1];
  const col = hex.q + step[0] + (r - (r & 1)) / 2;
  return r < 0 || r >= map.rows || col < 0 || col >= map.cols ? -1 : r * map.cols + col;
}

function planningSection(map: GameMap): OffscreenCanvas {
  const fields = demoFields(map);
  return row([24, 44, 88].map((scale) => paintRect(paintPlanning, { map, scale, fields }, rectAround(scale, [5, 14], [4, 12]))));
}

function marksSection(): OffscreenCanvas {
  const rows: OffscreenCanvas[] = [];
  const pile = (paint: (ctx: OffscreenCanvasRenderingContext2D) => void, w: number, h: number): OffscreenCanvas => {
    const { canvas: c, ctx } = canvas(w, h);
    paint(ctx);
    return c;
  };
  rows.push(row([1, 2, 3, 4, 5, 6].map((n) => pile((ctx) => paintLogPile(ctx, 50, 80, 60, n / 6, n), 100, 100))));
  rows.push(row([0.3, 0.6, 1].map((a, i) => pile((ctx) => paintTarHeap(ctx, 50, 80, 60, a, i), 100, 100))));
  for (const kind of YIELD_KINDS) {
    rows.push(row([12, 16, 20, 24, 32, 48].map((s) => pile((ctx) => paintYieldIcon(ctx, kind, (s + 8) / 2, (s + 8) / 2, s), s + 8, s + 8))));
  }
  return column(rows);
}

function row(pics: readonly OffscreenCanvas[]): OffscreenCanvas {
  const { canvas: out, ctx } = canvas(pics.reduce((a, p) => a + p.width + GAP, GAP), Math.max(...pics.map((p) => p.height)) + 2 * GAP);
  let x = GAP;
  for (const p of pics) {
    ctx.drawImage(p, x, GAP);
    x += p.width + GAP;
  }
  return out;
}

function column(pics: readonly OffscreenCanvas[]): OffscreenCanvas {
  const { canvas: out, ctx } = canvas(Math.max(...pics.map((p) => p.width)) + 2 * GAP, pics.reduce((a, p) => a + p.height + GAP, GAP));
  let y = GAP;
  for (const p of pics) {
    ctx.drawImage(p, GAP, y);
    y += p.height + GAP;
  }
  return out;
}
