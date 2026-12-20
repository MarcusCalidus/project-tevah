/**
 * The fields that lie over the ground instead of hexes (render/fields.ts, decision 156): the mist
 * over unexplored land, the plain under its edge, and the region washes.
 *
 * What is measured, and why the thresholds:
 *   - Invariant: the plain is full on every hidden point (nothing of hidden land is drawn: it is
 *     painted plain, laid level and has no water), and the mist covers fully, at every phase of its
 *     drift, every hidden point MIST_DEEP or more from shown land.
 *   - Not following hexes: along the line where the mist covers by half (and where a wash is at half
 *     strength) the longest run that lies on a hex's border and runs along it (within 0.06 of it, at
 *     most 10° off). A hex's side is 0.577 long; the hex outline itself scores a whole side or more
 *     (checked below, so the measure can see a hex), and a run shorter than half a side (0.289)
 *     cannot show one. Measured with these fields: mist at most 0.27, washes at most 0.18.
 *   - Findable: the wash's half line lies on average within 0.12 of the region's outline, and
 *     nowhere further than 0.3 (a little over half of half a hex). Its edge is found: from where it
 *     starts (a twentieth of its strength) it reaches 0.85 of it within WASH_RISE (0.14, a seventh of
 *     a hex), measured up its slope on the field as the graphics chip reads it.
 *   - The two washes differ in lightness by a margin on every ground tone, and in pattern: the
 *     threatened wash varies across its land (coefficient of variation at least 0.1), the unsafe one
 *     does not (at most 0.02). Threatened land is paler than safe land of the same kind (by 5 L* or
 *     more; ripe grain, the lightest ground, by 1), unsafe land darker (by 8 L* or more), and the
 *     threatened wash's patches never fall below its look's floor (THREAT_LOOKS), well above half.
 *   - No hard edge: across a wash's edge no step of 0.02 changes it by more than 0.25, so it cannot
 *     rise over less than 0.08 of a hex (about 18 CSS pixels at the middle zoom, 70 close up; the
 *     code's smoothstep spans 2 × WASH_FULL, 0.11, and the bend's stretch is put back), the threatened
 *     one with its patches the same; the mist and the plain by no more than 0.15 (0.2 of a hex or more).
 *     A line would jump at once. (Until the cure round of step 24 a wash's edge was held to 0.1 a step
 *     and the threatened one to 0.15, a rise over 0.3 of a hex: so soft that the edge could not be found.)
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MeshStandardMaterial, ShaderLib } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';
import { HEX_RADIUS, hexAtWorld } from '../../../src/art/hex.ts';
import { hexSteps } from '../../../src/art/people.ts';
import { PALETTE } from '../../../src/art/palette.ts';
import type { Rgb } from '../../../src/art/palette.ts';
import { PLANNING_WASH_BOOST, THREAT_LOOKS, UNSAFE_GREY, UNSAFE_STRENGTH, UNSAFE_WASH } from '../../../src/art/washes.ts';
import type { ThreatLook } from '../../../src/art/washes.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { measure } from './outline-measure.ts';
import { fordStonesAt, riverCourse } from '../../../src/art/placement.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import {
  blurredBorder,
  FIELD_RES,
  groundFields,
  MIST_BIAS,
  MIST_CLEAR,
  MIST_DEEP,
  MIST_DRIFT,
  MIST_FULL,
  MIST_SIGMA,
  MIST_EDGE_SPREAD,
  MIST_EDGE_TONGUE,
  mistCover,
  mistCoverOf,
  mistEdgeExponent,
  mistValue,
  frontierValue,
  waterGone,
  riverCrossings,
  clearOfMist,
  CHANNEL_RAMP,
  PLAIN_FULL,
  plainCover,
  plainOf,
  sampleField,
  signedBorderDistance,
  threatInner,
  threatPatch,
  WASH_REACH,
  WASH_INNER,
  WASH_RISE,
  WASH_RIM,
} from '../../../src/render/fields.ts';
import type { FieldInput, GroundFields } from '../../../src/render/fields.ts';
import { HeightGrid, MIST_LEVEL } from '../../../src/render/heights.ts';
import { riverLevels, WATER_GLINT } from '../../../src/render/water.ts';
import { FIELD_EASE, fieldEase, Overlay } from '../../../src/render/overlay.ts';
import { fieldChunk, MIST_DRIFT_GLSL, patchGround, patchWater, PLANNING_FIELDS, shared, threatMix } from '../../../src/render/shaders.ts';
import { setThreatStyle, threatLook, threatStyle } from '../../../src/render/washstyle.ts';
import { FIXTURES, getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();
const rect = mapRect(map);
/** The shapes of the mist's edge the tests run at: the exponent's two ends (1 / MIST_EDGE_SPREAD, MIST_EDGE_SPREAD) and 1. */
const EDGE_SHAPES = [0, 0.5, 1] as const;

/** The rim hex nearest a point off the map (its land goes with it). */
function side(x: number, z: number): number {
  const { col, row } = hexAtWorld(x, z);
  return Math.min(map.rows - 1, Math.max(0, row)) * map.cols + Math.min(map.cols - 1, Math.max(0, col));
}

/**
 * The threatened wash's patches as the graphics chip reads them with its byte: the patch at the
 * field's grid points, read between them as sampleField reads the byte. Dividing the byte by this
 * takes the patches out of it; dividing by the patch at the point itself (as before decision 208)
 * left an error that grew with finer, clearer patches.
 */
function gridPatch(f: GroundFields, x: number, z: number): number {
  const fx = Math.min(f.nx - 1, Math.max(0, (x - f.rect.x0) * FIELD_RES - 0.5));
  const fz = Math.min(f.nz - 1, Math.max(0, (z - f.rect.z0) * FIELD_RES - 0.5));
  const i = Math.min(f.nx - 2, Math.floor(fx));
  const j = Math.min(f.nz - 2, Math.floor(fz));
  const tx = fx - i;
  const tz = fz - j;
  const at = (ii: number, jj: number): number => threatPatch(f.rect.x0 + (ii + 0.5) / FIELD_RES, f.rect.z0 + (jj + 0.5) / FIELD_RES);
  const a = at(i, j);
  const b = at(i + 1, j);
  const c = at(i, j + 1);
  const e = at(i + 1, j + 1);
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + e) * tx * tz;
}

/** Points over the map and a margin round it, `step` apart. */
function* points(step: number, pad = 0.6): Generator<[number, number]> {
  for (let z = rect.z0 - pad; z <= rect.z1 + pad; z += step) for (let x = rect.x0 - pad; x <= rect.x1 + pad; x += step) yield [x, z];
}

/** A seeded pattern of shown land: a few blobs of hexes. */
function pattern(seed: number): (hex: number) => boolean {
  let s = seed;
  const rnd = (): number => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const set = new Set<number>();
  for (let b = 0; b < 4; b++) {
    let h = Math.floor(rnd() * map.hexes.length);
    for (let k = 0; k < 30; k++) {
      set.add(h);
      const { col, row } = map.hexes[h] as { col: number; row: number };
      const c = Math.min(map.cols - 1, Math.max(0, col + Math.floor(rnd() * 3) - 1));
      const r = Math.min(map.rows - 1, Math.max(0, row + Math.floor(rnd() * 3) - 1));
      h = r * map.cols + c;
    }
  }
  return (hex) => set.has(hex);
}

const views = FIXTURES.map((f) => ({ name: f, view: playerView(fixtureState(f)) }));
const cases: { name: string; shown: (hex: number) => boolean }[] = [
  ...views.map(({ name, view }) => ({ name, shown: (h: number) => shownHex(map, view, h) })),
  // A lone hidden hex among shown land (the blur's worst case), in the middle, at a corner and at the rim.
  ...[8 * 24 + 12, 0, 23, 15 * 24, 7 * 24].map((lone) => ({ name: `lone ${lone}`, shown: (h: number) => h !== lone })),
  // A lone shown hex, and random blobs.
  { name: 'only home', shown: (h: number) => h === map.home },
  ...[1, 2, 3, 4, 5].map((seed) => ({ name: `blobs ${seed}`, shown: pattern(seed) })),
];
const rivers = riverCourse(map).rivers;
const fieldsOf = (shown: (hex: number) => boolean): GroundFields => groundFields(map, { shown, state: () => 'safe', rivers });

describe('the mist’s drift in the shader', () => {
  it('is bounded by MIST_DRIFT itself: the shader clamps the noise to −1..1 and scales it by that one constant, and nothing else', () => {
    const body = /float mistDrift\(vec2 p\) \{([\s\S]*?)\n\}/.exec(fieldChunk())?.[1] ?? '';
    const returns = body.match(/return /g) ?? [];
    expect(returns.length).toBe(1);
    expect(body).toMatch(/return clamp\([^;]+, -1\.0, 1\.0\) \* ([0-9.]+);\s*$/);
    const k = /\* ([0-9.]+);\s*$/.exec(body)?.[1];
    expect(k).toBe(MIST_DRIFT_GLSL);
    expect(Number(k)).toBeCloseTo(MIST_DRIFT, 9);
  });
});

describe('the mist and the plain: nothing of hidden land is shown', () => {
  it('the blur leaves no hidden point above MIST_BIAS, so the plain is full there', () => {
    for (const c of cases.slice(0, 13)) {
      const v = blurredBorder(map, c.shown, MIST_SIGMA);
      const f = fieldsOf(c.shown);
      // Before the wobble, at the grid points of hidden land.
      v.forEach((value, i) => {
        const x = f.rect.x0 + ((i % f.nx) + 0.5) / FIELD_RES;
        const z = f.rect.z0 + (Math.floor(i / f.nx) + 0.5) / FIELD_RES;
        if (!c.shown(side(x, z))) expect(value, c.name).toBeLessThanOrEqual(MIST_BIAS);
      });
      let worst = -Infinity;
      for (const [x, z] of points(0.023)) {
        if (c.shown(side(x, z))) continue;
        worst = Math.max(worst, frontierValue(f, x, z));
      }
      // With the wobble and the byte's rounding, below PLAIN_FULL: the plain is 1 on every hidden point.
      expect(worst, c.name).toBeLessThan(PLAIN_FULL);
    }
    expect(MIST_BIAS).toBeLessThan(PLAIN_FULL);
  });

  it('every hidden point is plain, and from MIST_DEEP on under full mist at every phase of the drift', () => {
    for (const c of cases) {
      const f = fieldsOf(c.shown);
      for (const [x, z] of points(0.041)) {
        if (c.shown(side(x, z))) continue;
        const v = mistValue(f, x, z);
        const plain = plainCover(frontierValue(f, x, z));
        if (plain !== 1) expect(plain, `${c.name} at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(1);
        // Where the drift may lift the edge enough to leave it less than fully covered, it is near shown land.
        if (mistCover(v + MIST_DRIFT) < 1) expect(signedBorderDistance(map, c.shown, x, z), `${c.name} at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeGreaterThan(-MIST_DEEP);
      }
    }
  });

  it('lays hidden land level and tells nothing of it, also where the plain flattens the land toward it', () => {
    const view = views[0]?.view ?? null;
    const shown = (h: number): boolean => shownHex(map, view, h);
    const near = map.hexes.filter((h) => shown(h.index)).map((h) => h.index);
    // Every plain hidden hex three steps or more from shown land turned to a hill (as unexplored.test.ts:
    // nearer, the land's masses reach over the border): the hidden land differs.
    const set = new Set(map.hexes.filter((h) => !shown(h.index) && h.terrain === 'plain' && near.every((s) => hexSteps(map, s, h.index) >= 3)).map((h) => h.index));
    expect(set.size).toBeGreaterThan(10);
    const other: GameMap = { ...map, hexes: map.hexes.map((h) => (set.has(h.index) ? { ...h, terrain: 'hill' as const } : h)) };
    const a = HeightGrid.forMap(map, rect, 0.1);
    const b = HeightGrid.forMap(other, rect, 0.1);
    expect(Array.from(a.data)).not.toEqual(Array.from(b.data));
    const plain = plainOf(fieldsFor(map, view));
    a.reveal(map, shown, plain);
    b.reveal(other, shown, plain);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    for (const [x, z] of points(0.09, 0)) if (!shown(side(x, z))) expect(a.at(x, z)).toBeCloseTo(MIST_LEVEL, 6);
  });

  it('draws the drift no further than MIST_DRIFT, and the mist and the plain as fields.ts says', () => {
    const fragment = groundFragment();
    expect(fragment).toContain(`* ${MIST_DRIFT.toFixed(4)}`);
    expect(fragment).toContain(`smoothstep(${MIST_FULL.toFixed(4)}, ${MIST_CLEAR.toFixed(4)}`);
    expect(fragment).toContain(`smoothstep(${PLAIN_FULL.toFixed(4)}`);
    // The drift's two noises are weighted to sum to one: (n * 2 - 1) stays within ±1.
    expect(fragment).toMatch(/\* 0\.65 \+ vnoise\([^;]*\* 0\.35;/);
    expect(PLANNING_FIELDS).toContain('plainAt(f)');
  });
});

describe('the river runs into a tongue of mist where it crosses the border', () => {
  const crossingViews = views.filter(({ view }) => riverCrossings(map, (h) => shownHex(map, view, h), riverCourse(map, (h) => shownHex(map, view, h)).rivers).length > 0);

  /**
   * Points on the river's water as a view tells it, across it from bank to bank: the water is laid along
   * the river as told (art/features.ts, step 26i: from told water and fords only, running on into hidden
   * land as its last told stretch heads), not along the map's whole river.
   */
  const waterPoints = (shown: (hex: number) => boolean): { x: number; z: number }[] => {
    const out: { x: number; z: number }[] = [];
    for (const river of riverCourse(map, shown).rivers) {
      river.forEach((p, i) => {
        const a = river[Math.max(0, i - 1)] as { x: number; y: number };
        const b = river[Math.min(river.length - 1, i + 1)] as { x: number; y: number };
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        for (let t = -0.95; t <= 0.951; t += 0.19) out.push({ x: p.x - ((b.y - a.y) / len) * t * (p.width / 2), z: p.y + ((b.x - a.x) / len) * t * (p.width / 2) });
      });
    }
    return out;
  };

  it('ends the water at the border, under full mist even where its drift lifts it most; no water on hidden land', () => {
    expect(crossingViews.length).toBeGreaterThan(0);
    let checked = 0;
    for (const { name, view } of crossingViews) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      for (const { x, z } of waterPoints(shown)) {
        expect(waterGone(f, x, z)).toBe(shown(side(x, z)) ? 0 : 1);
        if (Math.abs(signedBorderDistance(map, shown, x, z)) >= 0.06) continue;
        checked++;
        // At every shape of the mist's edge (fields.ts mistEdgeExponent: both ends and the plain one).
        for (const shape of EDGE_SHAPES) expect(mistCoverOf(f, x, z, MIST_DRIFT, shape), `${name} at ${x.toFixed(2)}, ${z.toFixed(2)}, shape ${shape}`).toBeGreaterThanOrEqual(0.98);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('keeps the river’s channel from the plain on shown land, eased up to the level of hidden land at the border', () => {
    for (const { view } of crossingViews) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      const plain = plainOf(f);
      for (const { x, z } of waterPoints(shown)) {
        if (!shown(side(x, z))) expect(plain(x, z)).toBe(1);
        // Within CHANNEL_RAMP of the border the channel rises to hidden land's level, and the water with
        // it (tested below).
        else if (signedBorderDistance(map, shown, x, z) >= CHANNEL_RAMP) expect(plain(x, z)).toBe(0);
      }
      for (const [x, z] of points(0.09, 0)) if (!shown(side(x, z))) expect(plain(x, z)).toBe(1);
    }
  });

  it('the land laid level never rises through the water where it can be seen (the heights as revealed, the water as built)', () => {
    let checked = 0;
    for (const { name, view } of crossingViews.slice(0, 2)) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      showPlots(map, shown);
      const heights = HeightGrid.forMap(map, rect, 0.04);
      heights.reveal(map, shown, plainOf(f));
      for (const river of riverCourse(map, shown).rivers) {
        const levels = riverLevels(river, heights);
        river.forEach((p, i) => {
          const a = river[Math.max(0, i - 1)] as { x: number; y: number };
          const b = river[Math.min(river.length - 1, i + 1)] as { x: number; y: number };
          const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          for (const t of [-0.45, 0, 0.45]) {
            const x = p.x - ((b.y - a.y) / len) * t * (p.width / 2);
            const z = p.y + ((b.x - a.x) / len) * t * (p.width / 2);
            if (!shown(side(x, z)) || heights.at(x, z) < (levels[i] as number) - 0.004) continue;
            checked++;
            for (const shape of EDGE_SHAPES) expect(mistCoverOf(f, x, z, MIST_DRIFT, shape), `${name} at ${x.toFixed(2)}, ${z.toFixed(2)}, shape ${shape}`).toBeGreaterThanOrEqual(0.98);
          }
        });
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('the shaders cut the water and keep the river from the plain in the planning view by the hex’s own flag', () => {
    expect(waterFragment()).toContain('max(hiddenAt(vWorld.xz), mistCoverAt(vWorld.xz, wf, 0.0))');
    expect(PLANNING_FIELDS).toContain('(1.0 - hiddenAt(p))');
  });

  it('leaves every ford clear: its place stands clear of the mist, and the nearest crossing is at least half a hex from it', () => {
    const fords = map.hexes.filter((h) => h.terrain === 'ford').map((h) => ({ x: h.col + (h.row & 1 ? 0.5 : 0), y: h.row * 1.5 * HEX_RADIUS }));
    for (const { name, view } of crossingViews) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      showPlots(map, shown);
      const crossings = riverCrossings(map, shown, riverCourse(map, shown).rivers);
      const hexIndexAt = (x: number, z: number): number => side(x, z);
      for (const ford of fords) {
        if (!shown(side(ford.x, ford.y))) continue;
        const near = Math.min(...crossings.map((c) => Math.hypot(c.x - ford.x, c.z - ford.y)));
        expect(near, name).toBeGreaterThanOrEqual(0.5);
        // The ford's stones as the map lays them (art/placement.ts fordStonesAt: across the river as told,
        // at its point nearest the ford's place, in three lanes a little apart along it); a member crosses
        // there. Each stone stands clear over its whole extent and 0.02 past it, as before step 26i: its
        // middle and eight points round it at its own radius plus 0.02.
        const stones = fordStonesAt(map, hexIndexAt(ford.x, ford.y));
        expect(stones.length, name).toBeGreaterThan(10);
        for (const st of stones) {
          const reach = st.r + 0.02;
          const points = [{ x: st.x, y: st.y }, ...Array.from({ length: 8 }, (_, k) => ({ x: st.x + Math.cos((k * Math.PI) / 4) * reach, y: st.y + Math.sin((k * Math.PI) / 4) * reach }))];
          for (const pt of points) expect(clearOfMist(f, pt.x, pt.y), `${name} ford at ${ford.x}, ${ford.y}: ${pt.x.toFixed(2)}, ${pt.y.toFixed(2)}`).toBe(true);
        }
      }
    }
  });

  it('draws no tongue where the river does not cross the border', () => {
    const f = fieldsFor(map, views[0]?.view ?? null);
    expect(riverCrossings(map, (h) => shownHex(map, views[0]?.view ?? null, h), rivers)).toEqual([]);
    for (let i = 3; i < f.data.length; i += 4) expect(f.data[i]).toBe(0);
  });
});

describe('no hex shows on the ground', () => {
  it('has no grid line in the ground or the planning view', () => {
    expect(groundFragment()).not.toMatch(/grid/i);
    expect(PLANNING_FIELDS).not.toMatch(/grid/i);
    expect(Object.keys(shared).filter((k) => /grid|hex/i.test(k))).toEqual([]);
  });

  it('the measure sees a hex: the hex outline itself runs along a border for a whole side', () => {
    const shown = (h: number): boolean => shownHex(map, views[2]?.view ?? null, h);
    const m = measure(rect, (x, z) => signedBorderDistance(map, shown, x, z), 0, (x, z) => signedBorderDistance(map, shown, x, z));
    expect(m.longestRun).toBeGreaterThan(HEX_RADIUS * 0.9);
  });

  it('the mist’s edge follows no hex: no run along a border of half a side, and it stays near the outline', () => {
    for (const { name, view } of views) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      const half = (MIST_FULL + MIST_CLEAR) / 2;
      const m = measure(rect, (x, z) => mistValue(f, x, z), half, (x, z) => signedBorderDistance(map, shown, x, z));
      expect(m.longestRun, name).toBeLessThan(HEX_RADIUS / 2);
      expect(m.maxDistance, name).toBeLessThan(MIST_DEEP);
    }
  });

  it('a wash’s edge follows no hex either, and lies near its region’s outline, where it can be found', () => {
    let measured = 0;
    for (const { name, view } of views) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      const status = new Map(view.regions.map((r) => [r.id, r.status]));
      for (const [channel, state] of [[1, 'threatened'], [2, 'unsafe']] as const) {
        const inState = (h: number): boolean => {
          const region = map.hexes[h]?.region;
          return shown(h) && region !== undefined && status.get(region) === state;
        };
        if (!map.hexes.some((h) => inState(h.index))) continue;
        const strength = channel === 2 ? (x: number, z: number) => sampleField(f, 2, x, z) / 255 : (x: number, z: number) => sampleField(f, 1, x, z) / 255 / gridPatch(f, x, z);
        // Only where the mist does not cover it fully.
        const seen = (x: number, z: number): boolean => mistCover(mistValue(f, x, z) + MIST_DRIFT) < 1;
        const m = measure(rect, strength, 0.5, (x, z) => signedBorderDistance(map, inState, x, z), seen);
        expect(m.longestRun, `${name} ${state}`).toBeLessThan(HEX_RADIUS / 2);
        // Bent (WASH_BEND, up to 0.175 either way) and, towards hidden land, moved out under the mist by
        // as much, it lies further from the outline than the unbent edge did (0.12 and 0.3 before the
        // third round of step 24), and still within the bend's reach of it.
        expect(m.meanDistance, `${name} ${state}`).toBeLessThan(0.16);
        expect(m.maxDistance, `${name} ${state}`).toBeLessThan(0.42);
        measured++;
      }
    }
    expect(measured).toBeGreaterThanOrEqual(3);
  });

  it('has no hard edge: a wash’s edge rises over no less than 0.08 of a hex, the mist and the plain over 0.2', () => {
    // The threatened wash's edge is made as the unsafe one's (washEdge), then patterned: the unsafe
    // wash measures the edge, the threatened one the edge and its patches together.
    const worst = { unsafe: 0, patches: 0, mist: 0, plain: 0 };
    for (const { view } of views.filter((v) => ['start', 'midgame', 'late'].includes(v.name))) {
      const f = fieldsFor(map, view);
      for (const [x, z] of points(0.043, 0)) {
        for (const [dx, dz] of [[0.02, 0], [0, 0.02], [0.0141, 0.0141]] as const) {
          const step = (g: (x: number, z: number) => number): number => Math.abs(g(x + dx, z + dz) - g(x, z));
          worst.unsafe = Math.max(worst.unsafe, step((a, b) => sampleField(f, 2, a, b) / 255));
          worst.patches = Math.max(worst.patches, step((a, b) => sampleField(f, 1, a, b) / 255));
          // The mist at every shape of its edge: both ends of the exponent and the plain cover.
          for (const shape of EDGE_SHAPES) worst.mist = Math.max(worst.mist, step((a, b) => mistCoverOf(f, a, b, 0, shape)));
          // The plain where it can be seen: inside a tongue it closes up under full mist.
          if (mistCover(mistValue(f, x, z) + MIST_DRIFT) < 0.98) worst.plain = Math.max(worst.plain, step((a, b) => plainCover(frontierValue(f, a, b))));
        }
      }
    }
    expect(worst.unsafe).toBeLessThanOrEqual(0.25);
    expect(worst.patches).toBeLessThanOrEqual(0.25);
    expect(worst.mist).toBeLessThanOrEqual(0.15);
    expect(worst.plain).toBeLessThanOrEqual(0.15);
  });

  it('draws the mist’s edge as the shader does, from one source, and its shape never moves the mist onto what stands clear of it', () => {
    // The shader's exponent is written from the same constants as fields.ts mistEdgeExponent.
    const chunk = fieldChunk();
    expect(chunk).toContain(Math.log2(MIST_EDGE_SPREAD).toFixed(6));
    expect(chunk).toContain(`smoothstep(0.0, ${MIST_EDGE_TONGUE.toFixed(6)}, tongue)`);
    expect(chunk).toContain('pow(c, mistExponent(mistEdge(p), f.a))');
    expect(mistEdgeExponent(0, 0)).toBeCloseTo(1 / MIST_EDGE_SPREAD, 9);
    expect(mistEdgeExponent(0.5, 0)).toBe(1);
    expect(mistEdgeExponent(1, 0)).toBeCloseTo(MIST_EDGE_SPREAD, 9);
    // Under a tongue the edge keeps its plain shape.
    expect(mistEdgeExponent(0, MIST_EDGE_TONGUE)).toBe(1);
    expect(mistEdgeExponent(1, 1)).toBe(1);
    // A point that stands clear of the mist at every phase (clearOfMist, which explored.ts shownAt asks)
    // has none at every shape, and a fully covered one is full at every shape.
    let clear = 0;
    for (const { view } of views) {
      const f = fieldsFor(map, view);
      for (const [x, z] of points(0.11, 0)) {
        if (clearOfMist(f, x, z)) {
          clear++;
          for (const shape of EDGE_SHAPES) expect(mistCoverOf(f, x, z, MIST_DRIFT, shape)).toBe(0);
        }
        if (mistCoverOf(f, x, z, MIST_DRIFT) === 1) for (const shape of EDGE_SHAPES) expect(mistCoverOf(f, x, z, MIST_DRIFT, shape)).toBe(1);
      }
    }
    expect(clear).toBeGreaterThan(100);
  });
});

describe('the two region states differ in pattern and lightness (colour-blind players)', () => {
  /** Two regions of the map, all land shown, one threatened and one unsafe. */
  const regions = [...new Set(map.hexes.map((h) => h.region))];
  const input: FieldInput = { shown: () => true, state: (h) => (map.hexes[h]?.region === regions[0] ? 'threatened' : map.hexes[h]?.region === regions[1] ? 'unsafe' : 'safe') };
  const f = groundFields(map, input);
  const inner = (region: string | undefined): [number, number][] =>
    [...points(0.07, 0)].filter(([x, z]) => {
      const h = side(x, z);
      return map.hexes[h]?.region === region && signedBorderDistance(map, (k) => map.hexes[k]?.region === region, x, z) > 0.35;
    });

  const lin = (c: Rgb): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((v) => (v / 255) ** 2.2) as [number, number, number];
  const luma = (c: readonly number[]): number => 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);
  // CIE lightness, 0 to 100: how light a grey copy of the picture is.
  const L = (c: readonly number[]): number => 116 * Math.cbrt(luma(c)) - 16;
  const mixc = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((v, i) => v + ((b[i] as number) - v) * t);
  // The longest a bent edge may keep within STRAIGHT_TOL (a hundredth of a hex) of a straight line:
  // about half a hex (the unbent edge ran straight for several hexes along a row of them).
  const STRAIGHT_MOST = 0.62;
  const tones = [PALETTE.meadow, PALETTE.forestFloor, PALETTE.soil, PALETTE.hill, PALETTE.earth, PALETTE.crop, PALETTE.grain] as const;
  const styles = ['t1', 't2', 't3'] as const;
  afterEach(() => setThreatStyle('t2'));

  for (const style of styles) {
    it(`threatened lies in soft patches, never below its floor; unsafe evenly (${style})`, () => {
      setThreatStyle(style);
      const look = THREAT_LOOKS[style];
      const g = groundFields(map, input);
      const cv = (vals: number[]): number => {
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        return Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length) / mean;
      };
      // Inside, clear of the rims.
      const deep = (region: string | undefined): [number, number][] => inner(region).filter(([x, z]) => signedBorderDistance(map, (k) => map.hexes[k]?.region === region, x, z) > WASH_REACH + 0.25);
      const t = deep(regions[0]).map(([x, z]) => sampleField(g, 1, x, z));
      const u = deep(regions[1]).map(([x, z]) => sampleField(g, 2, x, z));
      expect(t.length).toBeGreaterThan(50);
      expect(u.length).toBeGreaterThan(50);
      expect(cv(t)).toBeGreaterThanOrEqual(0.08);
      expect(cv(u)).toBeLessThanOrEqual(0.02);
      // The patches never fade out: threatened land is washed everywhere, between its patches at well
      // over half its strength (no green holes).
      expect(look.patch.low).toBeGreaterThanOrEqual(0.65);
      expect(Math.min(...t) / 255).toBeGreaterThanOrEqual(look.patch.low * (1 - look.rim) - 0.01);
    });

    it(`threatened land is paler than safe land of the same kind and unsafe land darker, on every ground tone, in grey (${style})`, () => {
      const look = THREAT_LOOKS[style];
      for (const tone of tones) {
        for (const shade of ['shade', 'base', 'light'] as const) {
          const g = lin(tone[shade] as Rgb);
          // Between its patches, at its floor.
          const threat = mixc(g, lin(look.colour), look.strength * look.patch.low);
          const unsafe = mixc(mixc(g, [luma(g), luma(g), luma(g)], UNSAFE_GREY), lin(UNSAFE_WASH), UNSAFE_STRENGTH);
          // Ripe grain, the lightest ground there is, is paler still, by less.
          expect(L(threat) - L(g), `threatened on ${tone.base.toString(16)} ${shade}`).toBeGreaterThanOrEqual(tone === PALETTE.grain ? 1 : 5);
          expect(L(unsafe) - L(g), `unsafe on ${tone.base.toString(16)} ${shade}`).toBeLessThanOrEqual(-8);
          // Linear light: unsafe at most two thirds as light as threatened between its patches.
          expect(luma(unsafe) / luma(threat)).toBeLessThan(0.67);
        }
      }
      // The shaders read the strengths within a region: the bytes are the look's inside there (its rim above it).
      setThreatStyle(style);
      expect(groundFragment()).toContain(threatMix('diffuseColor.rgb', 'fld.g', 1));
      expect(groundFragment()).toContain(`fld.b * ${(UNSAFE_STRENGTH / WASH_INNER).toFixed(4)}`);
      expect(threatMix('c', 'f.g', PLANNING_WASH_BOOST)).toContain(`f.g * ${((look.strength * PLANNING_WASH_BOOST) / (1 - look.rim)).toFixed(4)}`);
      // The planning view reads the washes at its bent point (`w`, shaders.ts planningWashPoint: step 26h).
      expect(PLANNING_FIELDS).toContain(`w.b * ${((UNSAFE_STRENGTH * PLANNING_WASH_BOOST) / WASH_INNER).toFixed(4)}`);
    });
  }

  it('each of the three looks is what the maintainer asked (decision 208): paler than the land round it and clearly amber, mottled in grey too, no drawn edge; they differ in amber, mottling and feather; T2 is drawn by default', () => {
    // Hue (degrees) and saturation of a linear colour, as a picture shows it.
    const hsv = (c: readonly number[]): [number, number] => {
      const [r, g, b] = c.map((v) => v ** (1 / 2.2)) as [number, number, number];
      const mx = Math.max(r, g, b);
      const d = mx - Math.min(r, g, b);
      const h = d === 0 ? 0 : mx === r ? (((g - b) / d) % 6) * 60 : mx === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
      return [(h + 360) % 360, mx > 0 ? d / mx : 0];
    };
    const meadow = lin(PALETTE.meadow.base);
    const out: string[] = [];
    for (const style of styles) {
      const look = THREAT_LOOKS[style];
      const floor = mixc(meadow, lin(look.colour), look.strength * look.patch.low);
      const peak = mixc(meadow, lin(look.colour), look.strength);
      const [hue, sat] = hsv(floor);
      out.push(`${style}: L ${L(meadow).toFixed(1)} -> ${L(floor).toFixed(1)}..${L(peak).toFixed(1)}, hue ${hue.toFixed(0)}, saturation ${sat.toFixed(2)}`);
      // Paler than the meadow round it by a clear margin, between its patches too.
      expect(L(floor) - L(meadow), out.join('; ')).toBeGreaterThanOrEqual(12);
      // Clearly amber over green grass, between its patches too: orange-yellow (amber itself is 45
      // degrees), not straw (the cured look's was 49).
      expect(hue, out.join('; ')).toBeLessThanOrEqual(46.5);
      expect(sat, out.join('; ')).toBeGreaterThanOrEqual(0.5);
      // Mottled, so the pattern shows in a grey copy.
      expect(L(peak) - L(floor), out.join('; ')).toBeGreaterThanOrEqual(3);
      // No drawn edge: its lift just inside its edge (as the unsafe wash's, WASH_RIM) is slight.
      expect(look.rim).toBeLessThanOrEqual(WASH_RIM + 1e-9);
      const rim = mixc(meadow, lin(look.colour), Math.min(1, look.strength / (1 - look.rim)));
      expect(L(rim) - L(peak), out.join('; ')).toBeLessThanOrEqual(3);
    }
    const [t1, t2, t3] = styles.map((st) => THREAT_LOOKS[st]) as [ThreatLook, ThreatLook, ThreatLook];
    // The amber grows from T1 to T3 (saturation of the colour laid on), the mottling coarsens, the feather widens.
    const sat = (lk: ThreatLook): number => hsv(lin(lk.colour))[1] * lk.strength;
    expect(sat(t1)).toBeLessThan(sat(t2));
    expect(sat(t2)).toBeLessThan(sat(t3));
    expect(t1.patch.cells).toBeGreaterThan(t2.patch.cells);
    expect(t2.patch.cells).toBeGreaterThan(t3.patch.cells);
    expect(t1.feather * t1.featherFade).toBeLessThan(t2.feather * t2.featherFade);
    expect(t2.feather * t2.featherFade).toBeLessThan(t3.feather * t3.featherFade);
    expect(threatStyle()).toBe('t2');
  });

  it('the edge is found: from where a wash starts (a twentieth of its strength) it reaches 0.85 of it within WASH_RISE, a seventh of a hex', () => {
    expect(WASH_RISE).toBeLessThanOrEqual(1 / 7 + 1e-9);
    // Its strength as a share of the strength within (its rim may be a little more), the patches taken out.
    const strength = (channel: 1 | 2) => (x: number, z: number): number => sampleField(f, channel, x, z) / 255 / (channel === 1 ? threatInner() * gridPatch(f, x, z) : WASH_INNER);
    let starts = 0;
    for (const channel of [1, 2] as const) {
      const s = strength(channel);
      for (const [x0, z0] of points(0.031, 0)) {
        const v = s(x0, z0);
        if (v < 0.05 || v > 0.07) continue;
        // Up the wash's slope, in small steps, at most WASH_RISE: it reaches 0.85 on the way.
        let x = x0;
        let z = z0;
        let reached = false;
        for (let walked = 0; walked <= WASH_RISE + 1e-9; walked += 0.004) {
          if (s(x, z) >= 0.85) {
            reached = true;
            break;
          }
          const e = 0.004;
          const gx = s(x + e, z) - s(x - e, z);
          const gz = s(x, z + e) - s(x, z - e);
          const g = Math.hypot(gx, gz) || 1;
          x += (gx / g) * 0.004;
          z += (gz / g) * 0.004;
        }
        starts++;
        expect(reached, `${channel === 1 ? 'threatened' : 'unsafe'} from ${x0.toFixed(3)},${z0.toFixed(3)}`).toBe(true);
      }
    }
    expect(starts).toBeGreaterThan(50);
    // And it is a little stronger just inside its edge than within, never more than WASH_RIM.
    let rim = 0;
    for (const [x, z] of points(0.023, 0)) rim = Math.max(rim, strength(2)(x, z));
    expect(rim).toBeGreaterThan(1.03);
    expect(rim).toBeLessThanOrEqual(1 / WASH_INNER + 0.01);
  });

  it('holds its rule: from WASH_REACH inside its region a wash is never below its floor, and from WASH_REACH outside there is none of it, also where the two states meet', () => {
    const isT = (k: number): boolean => map.hexes[k]?.region === regions[0];
    const isU = (k: number): boolean => map.hexes[k]?.region === regions[1];
    let inside = 0;
    let outside = 0;
    let seam = 0;
    for (const [x, z] of points(0.029, 0)) {
      const dT = signedBorderDistance(map, isT, x, z);
      const dU = signedBorderDistance(map, isU, x, z);
      const t = sampleField(f, 1, x, z) / 255;
      const u = sampleField(f, 2, x, z) / 255;
      if (dT >= WASH_REACH) {
        inside++;
        expect(t, `threatened at ${x.toFixed(2)},${z.toFixed(2)}`).toBeGreaterThanOrEqual(threatLook().patch.low * threatInner() - 0.01);
      }
      if (dU >= WASH_REACH) {
        inside++;
        expect(u, `unsafe at ${x.toFixed(2)},${z.toFixed(2)}`).toBeGreaterThanOrEqual(WASH_INNER - 0.01);
      }
      // Towards safe land, none: at most what the byte's last step leaves between grid points, which
      // shows as nothing. Where the two states meet, the threatened wash gives way to the unsafe one, share
      // for share: within the unsafe land it is a tenth at most, under the unsafe wash.
      const dW = signedBorderDistance(map, (k) => isT(k) || isU(k), x, z);
      if (dT <= -WASH_REACH) {
        outside++;
        expect(t, `threatened outside at ${x.toFixed(2)},${z.toFixed(2)}`).toBeLessThan(dU > 0 ? 0.1 : 1 / 255);
      }
      if (dU <= -WASH_REACH) expect(u, `unsafe outside at ${x.toFixed(2)},${z.toFixed(2)}`).toBeLessThan(1 / 255);
      // No gap where they meet: well inside the land of either, the two shares make one full wash
      // (within what the bytes' rounding leaves, and the threatened byte's patches read between its
      // grid points: they are measured off here at the point itself).
      if (dW >= WASH_REACH) {
        seam++;
        const both = t / threatInner() / gridPatch(f, x, z) + u / WASH_INNER;
        expect(both, `both at ${x.toFixed(2)},${z.toFixed(2)}`).toBeGreaterThanOrEqual(0.93);
      }
    }
    expect(seam).toBeGreaterThan(500);
    expect(inside).toBeGreaterThan(500);
    expect(outside).toBeGreaterThan(500);
    expect(WASH_REACH).toBeLessThanOrEqual(0.3);
  });

  it('bends its edges and the seam where the states meet: no run of them keeps within a hundredth of a hex of a straight line for more than about half a hex', () => {
    const rect = mapRect(map);
    const isT = (k: number): boolean => map.hexes[k]?.region === regions[0];
    const isU = (k: number): boolean => map.hexes[k]?.region === regions[1];
    const t = measure(rect, (x, z) => sampleField(f, 1, x, z) / 255 / threatInner() / gridPatch(f, x, z), 0.5, (x, z) => signedBorderDistance(map, isT, x, z));
    const u = measure(rect, (x, z) => sampleField(f, 2, x, z) / 255 / WASH_INNER, 0.5, (x, z) => signedBorderDistance(map, isU, x, z));
    expect(t.longestStraight, `threatened at ${t.straightAt.map((v) => v.toFixed(2)).join(',')}`).toBeLessThan(STRAIGHT_MOST);
    expect(u.longestStraight, `unsafe at ${u.straightAt.map((v) => v.toFixed(2)).join(',')}`).toBeLessThan(STRAIGHT_MOST);
    // And on every fixture's view, where no mist lies on it (where a wash meets the mist, the edge seen
    // is the mist's own).
    for (const { name, view } of views) {
      const fv = fieldsFor(map, view);
      const seen = (x: number, z: number): boolean => mistCover(mistValue(fv, x, z) + MIST_DRIFT) < 0.05;
      for (const channel of [1, 2] as const) {
        const m = measure(rect, (x, z) => sampleField(fv, channel, x, z) / 255 / (channel === 1 ? threatInner() * gridPatch(fv, x, z) : WASH_INNER), 0.5, () => 0, seen);
        expect(m.longestStraight, `${name} ${channel} at ${m.straightAt.map((v) => v.toFixed(2)).join(',')}`).toBeLessThan(STRAIGHT_MOST);
      }
    }
  });
});

describe('a change of the fields eases in', () => {
  it('over at least four tenths of a second, and at once for reduced motion', () => {
    expect(FIELD_EASE).toBeGreaterThanOrEqual(0.4);
    expect(fieldEase(0)).toBe(0);
    expect(fieldEase(0.39)).toBeLessThan(1);
    expect(fieldEase(FIELD_EASE)).toBe(1);
    let calls = 0;
    const o = new Overlay(map, () => calls++);
    const a = fieldsOf((h) => h === map.home);
    const b = fieldsOf((h) => h === map.home || h === map.home + 1);
    o.set(a, true);
    expect(shared.uFieldMix.value).toBe(1);
    expect(o.set(b, false)).toBe(true);
    expect(shared.uFieldMix.value).toBe(0);
    let t = 0;
    while (o.step(1 / 60, false)) t += 1 / 60;
    expect(t + 1 / 60).toBeGreaterThanOrEqual(0.4);
    expect(shared.uFieldMix.value).toBe(1);
    // Reduced motion: the next change is there at the next frame.
    o.set(a, false);
    expect(o.step(1 / 60, true)).toBe(false);
    expect(shared.uFieldMix.value).toBe(1);
    // And at once when asked (a still picture, the first view).
    o.set(b, true);
    expect(shared.uFieldMix.value).toBe(1);
    expect(calls).toBeGreaterThanOrEqual(4);
    o.dispose();
  });
});

/** The ground's fragment shader as the map compiles it. */
function waterFragment(): string {
  const m = new MeshStandardMaterial();
  patchWater(m, WATER_GLINT);
  const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {}, defines: {} } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, undefined as never);
  return shader.fragmentShader;
}

function groundFragment(): string {
  const m = new MeshStandardMaterial();
  patchGround(m);
  const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {}, defines: {} } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, undefined as never);
  return shader.fragmentShader;
}
