/**
 * The map shows nothing of land still hidden (docs/tier1-rules.md on exploring; CONTRIBUTING section 4:
 * the living map "shows nothing hidden"), step 26i: everything the map draws from the map's data, on
 * told land, is the same whatever the hidden hexes hold. For the start, midgame and late fixtures,
 * every hidden hex's terrain is changed in each of the ways step 26h's review used, and on told land
 * the test compares:
 *   - the fields' texture (all four channels) and the mist's cover sampled from it (render/fields.ts);
 *   - the 3D ground's painting, colour and roughness (art/painter.ts), at the painting's scale 24, and
 *     the pictures of which photo detail lies where (render/terrain.ts groundWeightsAt);
 *   - the terrain mesh's heights and normals at told vertices (render/heights.ts, as revealed);
 *   - the list and places of everything placed on told hexes: trees and stumps, plants and stones,
 *     scattered rocks, shrubs and lone trees, a field's bank, a ford's stones, a settlement's parts, its people and herds,
 *     the home's yard, the family's figures, and the worn paths' lines;
 *   - the water mesh's vertices over told land (render/water.ts).
 * Zero differences is the rule. Where a difference lies under the mist at full cover at every phase of
 * its drift, it can never be seen; `UNDER_MIST` says so per kind with its measured size (none today).
 * The masses of hills and woods are left as they were, for the lead to decide: `MASSES_LEFT`.
 */

import { describe, expect, it } from 'vitest';
import { coverAt, fieldEdgeLayout, fordStonesAt, homeLayout, scatterAt, settlementLayout, standAt, timberLevel } from '../../../src/art/placement.ts';
import { groundModel, newSample } from '../../../src/art/ground.ts';
import { features } from '../../../src/art/features.ts';
import { familyLayout } from '../../../src/art/family.ts';
import { herdAt } from '../../../src/art/herds.ts';
import { cattleAt } from '../../../src/art/cattle.ts';
import { villageLayout } from '../../../src/art/people.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { hexAtPoint, mapRect } from '../../../src/render/coords.ts';
import { fieldsFor, shownAtFor, shownHex } from '../../../src/render/explored.ts';
import { FIELD_RES, MIST_DRIFT, mistCover, mistValue, plainOf } from '../../../src/render/fields.ts';
import type { GroundFields } from '../../../src/render/fields.ts';
import { clampedHex, HeightGrid } from '../../../src/render/heights.ts';
import { riverGeometry } from '../../../src/render/water.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap, MapHex, PlayerView, TerrainId } from '../../../src/sim/index.ts';

const map = getMap();
const FIXTURES = ['start', 'midgame', 'late'] as const;
type Fixture = (typeof FIXTURES)[number];

/** The ways the review of step 26h changed hidden land. */
const VARIANTS = ['water to plain', 'plain to water', 'woods and hills swapped', 'woods and hills flattened', 'plain to tar', 'settlements and fields removed', 'settlements and fields added'] as const;
type Variant = (typeof VARIANTS)[number];

/** The same map with the hidden hexes changed one way; the lists of the map follow the terrain. */
function changed(told: (h: number) => boolean, variant: Variant): GameMap {
  const turn = (h: MapHex): TerrainId => {
    if (told(h.index)) return h.terrain;
    const t = h.terrain;
    switch (variant) {
      case 'water to plain':
        return t === 'water' || t === 'ford' ? 'plain' : t;
      case 'plain to water':
        return t === 'plain' ? 'water' : t;
      case 'woods and hills swapped':
        return t === 'forest' ? 'hill' : t === 'hill' ? 'forest' : t;
      case 'woods and hills flattened':
        return t === 'forest' || t === 'hill' ? 'plain' : t;
      case 'plain to tar':
        return t === 'plain' ? 'tarpit' : t;
      case 'settlements and fields removed':
        return t === 'settlement' || t === 'field' ? 'plain' : t;
      case 'settlements and fields added':
        // Every third hidden plain hex a field, every seventh a settlement (by its index): spread over the hidden land.
        return t === 'plain' ? (h.index % 7 === 3 ? 'settlement' : h.index % 3 === 1 ? 'field' : t) : t;
    }
  };
  const hexes = map.hexes.map((h) => {
    const t = turn(h);
    return t === h.terrain ? h : { ...h, terrain: t, fertility: t === 'field' ? 1 : 0, fullTimber: t === 'forest' ? (h.fullTimber || 30) : 0 };
  });
  const of = (t: TerrainId): number[] => hexes.filter((h) => h.terrain === t).map((h) => h.index);
  const keep = (list: readonly number[], t: TerrainId): number[] => list.filter((i) => hexes[i]?.terrain === t);
  const added = (t: TerrainId, list: readonly number[]): number[] => [...keep(list, t), ...of(t).filter((i) => !list.includes(i) && !told(i))];
  return {
    ...map,
    hexes,
    fields: of('field'),
    householdFields: keep(map.householdFields, 'field'),
    settlementFields: added('field', map.settlementFields),
    forests: of('forest'),
    tarpits: of('tarpit'),
    settlements: of('settlement'),
    smiths: keep(map.smiths, 'settlement'),
    tents: keep(map.tents, 'settlement'),
  };
}

const KINDS = ['fields texture', 'mist cover', 'ground colour', 'ground roughness', 'photo detail', 'heights', 'normals', 'placed', 'paths', 'water mesh'] as const;
type Kind = (typeof KINDS)[number];

/** What one map shows of told land, kind by kind, for the comparison. */
interface Shown {
  readonly fields: GroundFields;
  readonly fieldBytes: { k: number; told: boolean }[];
  readonly cover: Float32Array;
  /** The painting's width in pixels, and its colour and roughness. */
  readonly pw: number;
  readonly colour: Uint8ClampedArray;
  readonly rough: Uint8ClampedArray;
  /** The photo detail at points of the painting's grid on told land, by point. */
  readonly detail: Map<string, string>;
  readonly heights: HeightGrid;
  readonly placed: Map<string, string>;
  readonly paths: string[];
  readonly water: string[];
}

const painterPath = '../../../src/art/painter.ts';
type Req = { map: GameMap; scale: number; x: number; y: number; width: number; height: number; shown: (i: number) => boolean };
type Paint = (ctx: unknown, req: Req) => void;
interface Painter {
  paintGroundColour: Paint;
  paintRoughness: Paint;
  terrainSize: (m: GameMap, s: number) => { width: number; height: number };
  /** render/terrain.ts, loaded the same way (it speaks of canvases). */
  groundWeightsAt: (model: unknown, x: number, z: number, s: unknown, out: number[]) => void;
}

/** A canvas context that keeps the pixels put. */
function pixels(paint: Paint, req: Req): Uint8ClampedArray {
  let out: Uint8ClampedArray = new Uint8ClampedArray(0);
  const ctx = {
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img: { data: Uint8ClampedArray }) => {
      out = img.data;
    },
  };
  paint(ctx, req);
  return out;
}

const SCALE = 24;
const STEP = 0.05;
const COVER_STEP = 0.02;
const r4 = (v: number): string => v.toFixed(4);

/** The world point of pixel (i, j) of the painting (art/hex.ts: pixel 0 is the left edge of column 0 and the top corner of row 0). */
function pixelWorld(i: number, j: number): { x: number; z: number } {
  return { x: (i + 0.5) / SCALE - 0.5, z: (j + 0.5) / SCALE - Math.sqrt(3) / 3 };
}

function shownOf(painter: Painter, m: GameMap, view: PlayerView, told: (h: number) => boolean): Shown {
  showPlots(m, told);
  const fields = fieldsFor(m, view);
  const fieldBytes: { k: number; told: boolean }[] = [];
  for (let j = 0; j < fields.nz; j++) {
    for (let i = 0; i < fields.nx; i++) {
      const x = fields.rect.x0 + (i + 0.5) / FIELD_RES;
      const z = fields.rect.z0 + (j + 0.5) / FIELD_RES;
      const hex = hexAtPoint(m, x, z);
      fieldBytes.push({ k: j * fields.nx + i, told: hex >= 0 && told(hex) });
    }
  }
  const r = mapRect(m);
  const nx = Math.floor((r.x1 - r.x0) / COVER_STEP);
  const nz = Math.floor((r.z1 - r.z0) / COVER_STEP);
  const cover = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) cover[j * nx + i] = mistCover(mistValue(fields, r.x0 + i * COVER_STEP, r.z0 + j * COVER_STEP));
  const size = painter.terrainSize(m, SCALE);
  const req = { map: m, scale: SCALE, x: 0, y: 0, width: size.width, height: size.height, shown: told };
  const colour = pixels(painter.paintGroundColour, req);
  const rough = pixels(painter.paintRoughness, req);
  const detail = new Map<string, string>();
  const model = groundModel(m);
  const sample = newSample();
  const w = [0, 0, 0, 0, 0];
  for (let z = r.z0; z <= r.z1; z += 1 / 16) {
    for (let x = r.x0; x <= r.x1; x += 1 / 16) {
      const hex = hexAtPoint(m, x, z);
      if (hex < 0 || !told(hex)) continue;
      painter.groundWeightsAt(model, x, z, sample, w);
      detail.set(`${r4(x)},${r4(z)}`, w.join(','));
    }
  }
  const heights = HeightGrid.forMap(m, r, STEP);
  heights.reveal(m, told, plainOf(fields));
  // Everything placed on told hexes, by hex, as the map's object layer asks for it (render/objects.ts).
  const placed = new Map<string, string>();
  const timber = new Map(view.timber.map((t) => [t.hex, t.logs]));
  const known = (h: number): boolean => told(h);
  const stand = shownAtFor(m, view);
  // Only what stands clear of the mist is drawn (render/objects.ts): a thing without a place of its own is kept.
  const at = (p: object): boolean => !('x' in p && 'y' in p) || stand(p.x as number, p.y as number);
  const list = (things: readonly object[]): string =>
    things
      .filter(at)
      .map((t) => JSON.stringify(t, (_k, v: unknown) => (typeof v === 'number' ? r4(v) : v)))
      .sort()
      .join('|');
  for (const h of m.hexes) {
    if (!told(h.index)) continue;
    const parts: string[] = [];
    parts.push(list(scatterAt(m, h.index)), list(coverAt(m, h.index, known)));
    if (h.terrain === 'forest') {
      const level = timberLevel((timber.get(h.index) ?? h.fullTimber) / (h.fullTimber || 1));
      const s = standAt(m, h.index, level, known);
      parts.push(list(s.trees), list(s.stumps));
    }
    if (h.terrain === 'field') parts.push(list(fieldEdgeLayout(m, h.index)));
    if (h.terrain === 'ford') parts.push(list(fordStonesAt(m, h.index)));
    if (h.terrain === 'settlement') {
      const s = settlementLayout(m, h.index);
      parts.push(JSON.stringify(s, (_k, v: unknown) => (typeof v === 'number' ? r4(v) : v)), list(villageLayout(m, h.index)), list(herdAt(m, h.index)), list(cattleAt(m, h.index)));
    }
    placed.set(`hex ${h.index}`, parts.join(' / '));
  }
  placed.set('home', JSON.stringify(homeLayout(m), (_k, v: unknown) => (typeof v === 'number' ? r4(v) : v)));
  placed.set('family', list(familyLayout(m, view, 'auto', null, { shown: stand })));
  // The worn paths' lines where they lie on told land.
  const paths: string[] = [];
  for (const c of features(m).paths) {
    for (let i = 0; i < c.xs.length; i++) {
      const x = c.xs[i] as number;
      const y = c.ys[i] as number;
      const hex = hexAtPoint(m, x, y);
      if (hex >= 0 && told(hex)) paths.push(`${r4(x)},${r4(y)}`);
    }
  }
  paths.sort();
  // The water mesh's vertices over told land (its colour carries the depth: the land under it).
  const geo = riverGeometry(m, heights);
  const pos = geo.getAttribute('position');
  const col = geo.getAttribute('color');
  const water: string[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const hex = hexAtPoint(m, x, z);
    if (hex < 0 || !told(hex)) continue;
    water.push(`${r4(x)},${r4(pos.getY(i))},${r4(z)},${r4(col.getW(i))}`);
  }
  water.sort();
  return { fields, fieldBytes, cover, pw: size.width, colour, rough, detail, heights, placed, paths, water };
}

/** Differences on told land of one kind: how many, and how many of them where the mist does not cover fully at every phase (can be seen). */
interface Diff {
  n: number;
  seen: number;
}

function compare(a: Shown, b: Shown, m: GameMap, told: (h: number) => boolean): Record<Kind, Diff> {
  const out = Object.fromEntries(KINDS.map((k) => [k, { n: 0, seen: 0 }])) as Record<Kind, Diff>;
  // Whether the mist covers a point fully at every phase of its drift (the base map's mist: what is shown).
  const covered = (x: number, z: number): boolean => mistCover(mistValue(a.fields, x, z) + MIST_DRIFT) >= 0.999;
  const count = (k: Kind, x: number, z: number): void => {
    out[k].n++;
    if (!covered(x, z)) out[k].seen++;
  };
  const f = a.fields;
  for (const { k, told: t } of a.fieldBytes) {
    if (!t) continue;
    for (let c = 0; c < 4; c++) {
      if (a.fields.data[k * 4 + c] === b.fields.data[k * 4 + c]) continue;
      count('fields texture', f.rect.x0 + ((k % f.nx) + 0.5) / FIELD_RES, f.rect.z0 + (Math.floor(k / f.nx) + 0.5) / FIELD_RES);
      break;
    }
  }
  const r = mapRect(m);
  const nx = Math.floor((r.x1 - r.x0) / COVER_STEP);
  for (let k = 0; k < a.cover.length; k++) {
    const x = r.x0 + (k % nx) * COVER_STEP;
    const z = r.z0 + Math.floor(k / nx) * COVER_STEP;
    const hex = hexAtPoint(m, x, z);
    if (hex < 0 || !told(hex)) continue;
    if (Math.abs((a.cover[k] as number) - (b.cover[k] as number)) > 1e-6) count('mist cover', x, z);
  }
  const pw = a.pw;
  for (const [kind, pa, pb] of [['ground colour', a.colour, b.colour], ['ground roughness', a.rough, b.rough]] as const) {
    for (let p = 0; p < pa.length / 4; p++) {
      const o = p * 4;
      if (pa[o] === pb[o] && pa[o + 1] === pb[o + 1] && pa[o + 2] === pb[o + 2]) continue;
      const w = pixelWorld(p % pw, Math.floor(p / pw));
      const hex = clampedHex(m, w.x, w.z);
      if (!told(hex)) continue;
      count(kind, w.x, w.z);
    }
  }
  for (const [key, v] of a.detail) {
    if (b.detail.get(key) === v) continue;
    const [x, z] = key.split(',').map(Number) as [number, number];
    count('photo detail', x, z);
  }
  const h = a.heights;
  for (let j = 1; j < h.nz - 1; j++) {
    for (let i = 1; i < h.nx - 1; i++) {
      const x = h.xAt(i);
      const z = h.zAt(j);
      if (!told(clampedHex(m, x, z))) continue;
      if (h.vertex(i, j) !== b.heights.vertex(i, j)) count('heights', x, z);
      const na = [h.vertex(i + 1, j) - h.vertex(i - 1, j), h.vertex(i, j + 1) - h.vertex(i, j - 1)];
      const nb = [b.heights.vertex(i + 1, j) - b.heights.vertex(i - 1, j), b.heights.vertex(i, j + 1) - b.heights.vertex(i, j - 1)];
      if (na[0] !== nb[0] || na[1] !== nb[1]) count('normals', x, z);
    }
  }
  const placedDiffers = (): void => {
    out.placed.n++;
    out.placed.seen++;
  };
  for (const [key, v] of a.placed) if (b.placed.get(key) !== v) placedDiffers();
  for (const [key, v] of b.placed) if (!a.placed.has(key) && v) placedDiffers();
  const symmetric = (x: readonly string[], y: readonly string[]): number => {
    const sx = new Set(x);
    const sy = new Set(y);
    return x.filter((s) => !sy.has(s)).length + y.filter((s) => !sx.has(s)).length;
  };
  const dp = symmetric(a.paths, b.paths);
  out.paths = { n: dp, seen: dp };
  const dw = symmetric(a.water, b.water);
  out['water mesh'] = { n: dw, seen: dw };
  return out;
}

/**
 * Differences that may stay because they lie under the mist at full cover at every phase and can never
 * be seen, per kind with their measured size (fixture, variant, kind: how many). None today.
 */
const UNDER_MIST: Readonly<Record<string, number>> = {};

/**
 * What the masses of hills and woods still show of hidden land (art/features.ts EVERY_MASS): they are
 * made from every hex, so a hidden hill or wood beside told land raises or lowers the told land within
 * about 0.4 of a hex of the border. Made from told hexes only, this table is empty and the test passes
 * with nothing left (step 26i measured it so); but then a mass's edge moves on land already seen when
 * its hex is told (point 3 of step 26i: up to 0.40 of a hex), which the lead decides on. Until then the
 * leak is held here at its measured size, kind by kind: any other difference, or one of these that
 * grows or shrinks, fails.
 */
const MASSES_LEFT: Readonly<Record<string, string>> = {
  "late / woods and hills flattened / ground colour": "1502 (1502 not under full mist)",
  "late / woods and hills flattened / heights": "1150 (1150 not under full mist)",
  "late / woods and hills flattened / normals": "1581 (1581 not under full mist)",
  "late / woods and hills flattened / photo detail": "400 (400 not under full mist)",
  "late / woods and hills flattened / placed": "8 (8 not under full mist)",
  "late / woods and hills swapped / ground colour": "1933 (1933 not under full mist)",
  "late / woods and hills swapped / heights": "1654 (1654 not under full mist)",
  "late / woods and hills swapped / normals": "2358 (2358 not under full mist)",
  "late / woods and hills swapped / photo detail": "496 (496 not under full mist)",
  "late / woods and hills swapped / placed": "10 (10 not under full mist)",
  "midgame / woods and hills flattened / ground colour": "1622 (1607 not under full mist)",
  "midgame / woods and hills flattened / ground roughness": "1 (0 not under full mist)",
  "midgame / woods and hills flattened / heights": "1256 (1256 not under full mist)",
  "midgame / woods and hills flattened / normals": "1771 (1771 not under full mist)",
  "midgame / woods and hills flattened / photo detail": "444 (438 not under full mist)",
  "midgame / woods and hills flattened / placed": "9 (9 not under full mist)",
  "midgame / woods and hills swapped / ground colour": "2238 (2223 not under full mist)",
  "midgame / woods and hills swapped / ground roughness": "1 (0 not under full mist)",
  "midgame / woods and hills swapped / heights": "2109 (2101 not under full mist)",
  "midgame / woods and hills swapped / normals": "3022 (3006 not under full mist)",
  "midgame / woods and hills swapped / photo detail": "564 (558 not under full mist)",
  "midgame / woods and hills swapped / placed": "12 (12 not under full mist)",
  "midgame / woods and hills swapped / water mesh": "144 (144 not under full mist)",
  "start / woods and hills flattened / ground colour": "388 (388 not under full mist)",
  "start / woods and hills flattened / heights": "188 (188 not under full mist)",
  "start / woods and hills flattened / normals": "343 (343 not under full mist)",
  "start / woods and hills flattened / photo detail": "116 (116 not under full mist)",
  "start / woods and hills swapped / ground colour": "896 (896 not under full mist)",
  "start / woods and hills swapped / heights": "458 (458 not under full mist)",
  "start / woods and hills swapped / normals": "807 (807 not under full mist)",
  "start / woods and hills swapped / photo detail": "260 (260 not under full mist)",
  "start / woods and hills swapped / placed": "1 (1 not under full mist)",
};

describe('the map shows nothing of land still hidden (step 26i)', () => {
  it('draws the same told land whatever the hidden hexes hold, on the start, midgame and late fixtures', async () => {
    const terrainPath = '../../../src/render/terrain.ts';
    const painter = { ...((await import(/* @vite-ignore */ painterPath)) as object), ...((await import(/* @vite-ignore */ terrainPath)) as object) } as Painter;
    const found: Record<string, string> = {};
    const left = new Set<string>();
    for (const fixture of FIXTURES) {
      const view = playerView(fixtureState(fixture as Fixture));
      const told = (h: number): boolean => shownHex(map, view, h);
      const base = shownOf(painter, map, view, told);
      for (const variant of VARIANTS) {
        const other = changed(told, variant);
        const diff = compare(base, shownOf(painter, other, view, told), map, told);
        for (const kind of KINDS) {
          const d = diff[kind];
          if (d.n === 0) continue;
          const key = `${fixture} / ${variant} / ${kind}`;
          if (d.seen === 0 && UNDER_MIST[key] === d.n) continue;
          const size = `${d.n} (${d.seen} not under full mist)`;
          if (MASSES_LEFT[key] === size) {
            left.add(key);
            continue;
          }
          found[key] = size;
        }
        // Restore what the plots were shown for the base map (each map keeps its own).
        showPlots(map, told);
      }
    }
    expect(found).toEqual({});
    // Every leak held as left is still there at its size: none may vanish unnoticed either.
    expect([...left].sort()).toEqual(Object.keys(MASSES_LEFT).sort());
    for (const key of left) expect(key).toMatch(/ \/ woods and hills (swapped|flattened) \/ /);
  });
});
