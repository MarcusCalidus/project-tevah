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
 *     nowhere further than 0.3 (a little over half of half a hex).
 *   - The two washes differ in lightness by a margin on every ground tone, and in pattern: the
 *     threatened wash varies across its land (coefficient of variation at least 0.25), the unsafe one
 *     does not (at most 0.02).
 *   - No hard edge: across a wash's edge no step of 0.02 changes it by more than 0.1, so it rises over
 *     0.3 of a hex or more (smoothstep's steepest slope is 1.5 over its width); the threatened
 *     patches, the mist and the plain by no more than 0.15 (0.2 of a hex or more). A line would jump at once.
 */
import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial, ShaderLib } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';
import { HEX_RADIUS, hexAtWorld, worldCentre } from '../../../src/art/hex.ts';
import { hexSteps } from '../../../src/art/people.ts';
import { PALETTE } from '../../../src/art/palette.ts';
import type { Rgb } from '../../../src/art/palette.ts';
import { THREAT_STRENGTH, THREAT_WASH, UNSAFE_GREY, UNSAFE_STRENGTH, UNSAFE_WASH } from '../../../src/art/washes.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { riverCourse } from '../../../src/art/placement.ts';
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
  mistCover,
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
  THREAT_PATCH,
  threatPatch,
} from '../../../src/render/fields.ts';
import type { FieldInput, GroundFields } from '../../../src/render/fields.ts';
import { HeightGrid, MIST_LEVEL } from '../../../src/render/heights.ts';
import { riverLevels } from '../../../src/render/water.ts';
import { FIELD_EASE, fieldEase, Overlay } from '../../../src/render/overlay.ts';
import { patchGround, patchWater, PLANNING_FIELDS, shared } from '../../../src/render/shaders.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap } from '../../../src/sim/index.ts';

const map = getMap();
const rect = mapRect(map);

/** The rim hex nearest a point off the map (its land goes with it). */
function side(x: number, z: number): number {
  const { col, row } = hexAtWorld(x, z);
  return Math.min(map.rows - 1, Math.max(0, row)) * map.cols + Math.min(map.cols - 1, Math.max(0, col));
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
  const crossingViews = views.filter(({ view }) => riverCrossings(map, (h) => shownHex(map, view, h), rivers).length > 0);

  /** Points on the river's water, across it from bank to bank, with the river's direction there. */
  const waterPoints = (): { x: number; z: number }[] => {
    const out: { x: number; z: number }[] = [];
    for (const river of rivers) {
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
      for (const { x, z } of waterPoints()) {
        expect(waterGone(f, x, z)).toBe(shown(side(x, z)) ? 0 : 1);
        if (Math.abs(signedBorderDistance(map, shown, x, z)) >= 0.06) continue;
        checked++;
        expect(mistCover(mistValue(f, x, z) + MIST_DRIFT), `${name} at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeGreaterThanOrEqual(0.98);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('keeps the river’s channel from the plain on shown land, eased up to the level of hidden land at the border', () => {
    for (const { view } of crossingViews) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      const plain = plainOf(f);
      for (const { x, z } of waterPoints()) {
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
      const heights = HeightGrid.forMap(map, rect, 0.04);
      heights.reveal(map, shown, plainOf(f));
      for (const river of rivers) {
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
            expect(mistCover(mistValue(f, x, z) + MIST_DRIFT), `${name} at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeGreaterThanOrEqual(0.98);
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
    const fords = riverCourse(map).fords;
    for (const { name, view } of crossingViews) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      const crossings = riverCrossings(map, shown, rivers);
      for (const ford of fords) {
        if (!shown(side(ford.x, ford.y))) continue;
        const near = Math.min(...crossings.map((c) => Math.hypot(c.x - ford.x, c.z - ford.y)));
        expect(near, name).toBeGreaterThanOrEqual(0.5);
        // The ford's stones lie across the river at its point nearest the ford's place, in three lanes
        // a little apart along it (render/objects.ts fordStones); a member crosses there.
        let best = { x: 0, y: 0, width: 0 };
        let dir = { x: 1, z: 0 };
        for (const river of riverCourse(map).rivers) {
          river.forEach((p, i) => {
            if (Math.hypot(p.x - ford.x, p.y - ford.y) >= Math.hypot(best.x - ford.x, best.y - ford.y)) return;
            best = p;
            const a = river[Math.max(0, i - 2)] as { x: number; y: number };
            const b = river[Math.min(river.length - 1, i + 2)] as { x: number; y: number };
            const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            dir = { x: (b.x - a.x) / len, z: (b.y - a.y) / len };
          });
        }
        const half = best.width * 0.62 + 0.02;
        for (const along of [-0.065, 0, 0.065]) {
          for (const across of [-half, 0, half]) {
            const x = best.x + dir.x * along - dir.z * across;
            const z = best.y + dir.z * along + dir.x * across;
            expect(clearOfMist(f, x, z), `${name} ford at ${ford.x}, ${ford.y}: ${along}, ${across.toFixed(2)}`).toBe(true);
          }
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
    const m = measure((x, z) => signedBorderDistance(map, shown, x, z), 0, (x, z) => signedBorderDistance(map, shown, x, z));
    expect(m.longestRun).toBeGreaterThan(HEX_RADIUS * 0.9);
  });

  it('the mist’s edge follows no hex: no run along a border of half a side, and it stays near the outline', () => {
    for (const { name, view } of views) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const f = fieldsFor(map, view);
      const half = (MIST_FULL + MIST_CLEAR) / 2;
      const m = measure((x, z) => mistValue(f, x, z), half, (x, z) => signedBorderDistance(map, shown, x, z));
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
        const strength = channel === 2 ? (x: number, z: number) => sampleField(f, 2, x, z) / 255 : (x: number, z: number) => sampleField(f, 1, x, z) / 255 / threatPatch(x, z);
        // Only where the mist does not cover it fully.
        const seen = (x: number, z: number): boolean => mistCover(mistValue(f, x, z) + MIST_DRIFT) < 1;
        const m = measure(strength, 0.5, (x, z) => signedBorderDistance(map, inState, x, z), seen);
        expect(m.longestRun, `${name} ${state}`).toBeLessThan(HEX_RADIUS / 2);
        expect(m.meanDistance, `${name} ${state}`).toBeLessThan(0.12);
        expect(m.maxDistance, `${name} ${state}`).toBeLessThan(0.3);
        measured++;
      }
    }
    expect(measured).toBeGreaterThanOrEqual(3);
  });

  it('has no hard edge: a wash’s edge rises over 0.3 of a hex or more, the patches, the mist and the plain over 0.2', () => {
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
          worst.mist = Math.max(worst.mist, step((a, b) => mistCover(mistValue(f, a, b))));
          // The plain where it can be seen: inside a tongue it closes up under full mist.
          if (mistCover(mistValue(f, x, z) + MIST_DRIFT) < 0.98) worst.plain = Math.max(worst.plain, step((a, b) => plainCover(frontierValue(f, a, b))));
        }
      }
    }
    expect(worst.unsafe).toBeLessThanOrEqual(0.1);
    expect(worst.patches).toBeLessThanOrEqual(0.15);
    expect(worst.mist).toBeLessThanOrEqual(0.15);
    expect(worst.plain).toBeLessThanOrEqual(0.15);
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

  it('threatened lies in soft patches, unsafe evenly', () => {
    const cv = (vals: number[]): number => {
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      return Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length) / mean;
    };
    const t = inner(regions[0]).map(([x, z]) => sampleField(f, 1, x, z));
    const u = inner(regions[1]).map(([x, z]) => sampleField(f, 2, x, z));
    expect(t.length).toBeGreaterThan(100);
    expect(u.length).toBeGreaterThan(100);
    expect(cv(t)).toBeGreaterThanOrEqual(0.25);
    expect(cv(u)).toBeLessThanOrEqual(0.02);
    // The patches never fade out: threatened land is washed everywhere.
    expect(Math.min(...t) / 255).toBeGreaterThanOrEqual(THREAT_PATCH.low - 0.02);
  });

  it('threatened is lighter than unsafe on every ground tone, also between its patches', () => {
    const lin = (c: Rgb): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((v) => (v / 255) ** 2.2) as [number, number, number];
    const luma = (c: readonly number[]): number => 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);
    const mix = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((v, i) => v + ((b[i] as number) - v) * t);
    for (const tone of [PALETTE.meadow, PALETTE.forestFloor, PALETTE.soil, PALETTE.hill, PALETTE.earth, PALETTE.grain, PALETTE.crop] as const) {
      for (const shade of ['base', 'shade', 'light'] as const) {
        const g = lin(tone[shade] as Rgb);
        const threat = mix(g, lin(THREAT_WASH), THREAT_STRENGTH * THREAT_PATCH.low);
        const grey = mix(g, [luma(g), luma(g), luma(g)], UNSAFE_GREY);
        const unsafe = mix(grey, lin(UNSAFE_WASH), UNSAFE_STRENGTH);
        // Linear light: unsafe at most two thirds as light as threatened between its patches.
        expect(luma(unsafe) / luma(threat)).toBeLessThan(0.67);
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
  patchWater(m);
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

/**
 * Where `fn` crosses `level` (marching squares, 1/40 apart): the longest run along a hex border,
 * and how far the line lies from an outline (`dist`, a signed distance), where `seen`.
 */
function measure(fn: (x: number, z: number) => number, level: number, dist: (x: number, z: number) => number, seen: (x: number, z: number) => boolean = () => true): { longestRun: number; meanDistance: number; maxDistance: number } {
  const step = 1 / 40;
  const x0 = rect.x0 - 0.5;
  const z0 = rect.z0 - 0.5;
  const nx = Math.ceil((rect.x1 - rect.x0 + 1) / step) + 1;
  const nz = Math.ceil((rect.z1 - rect.z0 + 1) / step) + 1;
  const v = new Float64Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = fn(x0 + i * step, z0 + j * step) - level;
  const segs: [number, number, number, number][] = [];
  const at = (a: number, b: number): number => a / (a - b);
  for (let j = 0; j + 1 < nz; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = v[j * nx + i] as number;
      const b = v[j * nx + i + 1] as number;
      const c = v[(j + 1) * nx + i + 1] as number;
      const d = v[(j + 1) * nx + i] as number;
      const X = x0 + i * step;
      const Z = z0 + j * step;
      const p: [number, number][] = [];
      if (a > 0 !== b > 0) p.push([X + at(a, b) * step, Z]);
      if (b > 0 !== c > 0) p.push([X + step, Z + at(b, c) * step]);
      if (c > 0 !== d > 0) p.push([X + (1 - at(c, d)) * step, Z + step]);
      if (d > 0 !== a > 0) p.push([X, Z + (1 - at(d, a)) * step]);
      for (let k = 0; k + 1 < p.length; k += 2) {
        const [ax, az] = p[k] as [number, number];
        const [bx, bz] = p[k + 1] as [number, number];
        if (Math.hypot(bx - ax, bz - az) > 1e-9) segs.push([ax, az, bx, bz]);
      }
    }
  }
  // Chain the pieces into lines, in order.
  const key = (x: number, z: number): string => `${Math.round(x * 1e5)},${Math.round(z * 1e5)}`;
  const ends = new Map<string, number[]>();
  segs.forEach((s, i) => {
    for (const k of [key(s[0], s[1]), key(s[2], s[3])]) ends.set(k, [...(ends.get(k) ?? []), i]);
  });
  const used = new Uint8Array(segs.length);
  const normals = [[1, 0], [0.5, Math.sqrt(3) / 2], [-0.5, Math.sqrt(3) / 2]] as const;
  let longestRun = 0;
  let sum = 0;
  let n = 0;
  let maxDistance = 0;
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    const first = segs[s0] as [number, number, number, number];
    const line: [number, number][] = [[first[0], first[1]], [first[2], first[3]]];
    for (const dir of [1, -1]) {
      for (;;) {
        const end = (dir === 1 ? line[line.length - 1] : line[0]) as [number, number];
        const next = (ends.get(key(end[0], end[1])) ?? []).find((k) => !used[k]);
        if (next === undefined) break;
        used[next] = 1;
        const t = segs[next] as [number, number, number, number];
        const q: [number, number] = key(t[0], t[1]) === key(end[0], end[1]) ? [t[2], t[3]] : [t[0], t[1]];
        if (dir === 1) line.push(q);
        else line.unshift(q);
      }
    }
    let run = 0;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i] as [number, number];
      const [bx, bz] = line[i + 1] as [number, number];
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      if (!seen(mx, mz) || mx < rect.x0 || mx > rect.x1 || mz < rect.z0 || mz > rect.z1) {
        run = 0;
        continue;
      }
      const len = Math.hypot(bx - ax, bz - az);
      // The nearest border of the hex the point is in, and whether the line runs along it.
      const { col, row } = hexAtWorld(mx, mz);
      const c = worldCentre(col, row);
      let near = Infinity;
      let along = 1;
      for (const [nx2, nz2] of normals) {
        const d = 0.5 - Math.abs((mx - c.x) * nx2 + (mz - c.y) * nz2);
        if (d < near) {
          near = d;
          along = Math.abs(((bx - ax) * nx2 + (bz - az) * nz2) / len);
        }
      }
      run = near < 0.06 && along < Math.sin((10 * Math.PI) / 180) ? run + len : 0;
      longestRun = Math.max(longestRun, run);
      const d = Math.abs(dist(mx, mz));
      sum += d;
      n++;
      maxDistance = Math.max(maxDistance, d);
    }
  }
  return { longestRun, meanDistance: n > 0 ? sum / n : 0, maxDistance };
}
