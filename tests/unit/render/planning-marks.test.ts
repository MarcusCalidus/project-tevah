import { describe, expect, it } from 'vitest';
import { neighbourList } from '../../../src/art/features.ts';
import { hexAtWorld, worldCentre } from '../../../src/art/hex.ts';
import { groundModel, MAT, newSample, planningHillHeight, samplePlanning } from '../../../src/art/ground.ts';
import { buildingGround } from '../../../src/art/site.ts';
import { CameraRig } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import { frontierValue, MIST_CLEAR, MIST_DRIFT, MIST_FULL, MIST_RANGE, mistCover, mistValue, plainCover, PLAIN_CLEAR, PLAIN_FULL, sampleField, TONGUE_SCALE } from '../../../src/render/fields.ts';
import { PLANNING_FIELDS, PLANNING_MIST_SOFT, PLANNING_RIVER_EASE, PLANNING_WASH_BEND, planningWashPoint } from '../../../src/render/shaders.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap } from '../../../src/sim/index.ts';
import { measure, STRAIGHT_TOL } from './outline-measure.ts';

/**
 * The planning view freed from the lattice of hexes (step 26h, decision 211): its marks for woods,
 * hills and tar pits are a scatter over each mass, never one per hex, never in rows or two by two,
 * with no up; its mist's edge runs in no straight line along the hexes' rows; its plane fills the
 * window at every yaw; and (from step 24) the building ground's ends are uneven.
 */

const map = getMap();

type Kind = 'wood' | 'hill' | 'tar';
interface Mark {
  readonly id: number;
  readonly kind: Kind;
  readonly x: number;
  readonly y: number;
  readonly reach: number;
  readonly rank: number;
  readonly shapes: readonly { readonly points: readonly number[]; readonly colour: number }[];
}
/** The painter and the planning view, loaded by a path the type check of the tests does not follow (they draw on a canvas, a DOM type: as nogrid.test.ts). */
interface Painter {
  readonly MARK_SPACING: Readonly<Record<Kind, number>>;
  readonly ROW_ANGLE: number;
  readonly MARK_GROUP_REACH: number;
  planningMarks(m: GameMap, shown?: (i: number) => boolean): readonly Mark[];
  markSpacing(a: Kind, b: Kind): number;
  inLatticeRow(a: { x: number; y: number }, m: { x: number; y: number }, b: { x: number; y: number }): boolean;
  twoByTwo(p: readonly { x: number; y: number }[]): boolean;
  offLattice(angle: number): number;
}
interface PlanningModule {
  readonly PLANNING_RIM: number;
  readonly PLANNING_PLANE_PAD: number;
  readonly PLANNING_FRAGMENT: string;
  readonly PLANNING_MIST_BEND: readonly { height: number; length: number; angle: number; phase: number }[];
  readonly PLANNING_MIST_LIFT: number;
  readonly PLANNING_MIDDLE_CLEAR: readonly [number, number];
  readonly RIM: { readonly margin: number; readonly full: number };
  readonly RIM_WANDER: readonly { height: number; length: number }[];
  readonly NOTCH_REACH: number;
  readonly NOTCH_RISE: number;
  readonly NOTCH_NEAR: readonly [number, number];
  planningMistReach(x: number, z: number, hidden?: boolean): number;
  planningMistCover(value: number, x: number, z: number, notch?: number, hidden?: boolean): number;
  planningPlainCover(frontier: number, x: number, z: number, notch?: number, hidden?: boolean): number;
  planningHiddenAt(map: { cols: number; rows: number }, hidden: (i: number) => boolean, x: number, z: number): boolean;
  planningNotch(map: { cols: number; rows: number }, hidden: (i: number) => boolean, x: number, z: number): number;
  rimMistAt(rect: { x0: number; z0: number; x1: number; z1: number }, x: number, z: number): number;
  rimWander(t: number, side: 0 | 1 | 2 | 3): number;
}
const painterPath = '../../../src/art/painter.ts';
const planningPath = '../../../src/render/planning.ts';
const painter = (await import(/* @vite-ignore */ painterPath)) as Painter;
const planning = (await import(/* @vite-ignore */ planningPath)) as PlanningModule;
const { planningMarks, markSpacing, inLatticeRow, twoByTwo, offLattice } = painter;

const views = FIXTURES.map((f) => ({ name: f, view: playerView(fixtureState(f)) }));
/**
 * One fixture of each set of fixtures whose fields and hidden hexes are the same (several fixtures tell
 * the same land): the cases that read nothing but those (the mist's and the plain's edge, the washes)
 * would measure the same picture twice.
 */
const distinctViews = (() => {
  const kept: { name: string; view: (typeof views)[number]['view']; f: ReturnType<typeof fieldsFor> }[] = [];
  const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
  for (const { name, view } of views) {
    const f = fieldsFor(map, view);
    if (!kept.some((k) => same(k.f.hidden, f.hidden) && same(k.f.data, f.data))) kept.push({ name, view, f });
  }
  return kept;
})();

/**
 * `fn` sampled once on the grid that outline-measure.ts's `measure` reads over `rect` (1/40 of a hex
 * apart, from half a hex outside it), so that several measures of one picture (other tolerances,
 * other parts of it) work it out once; elsewhere it is `fn` itself. The same values, so the same lines.
 */
function sampledOnce(rect: { x0: number; z0: number; x1: number; z1: number }, fn: (x: number, z: number) => number): (x: number, z: number) => number {
  const step = 1 / 40;
  const x0 = rect.x0 - 0.5;
  const z0 = rect.z0 - 0.5;
  const nx = Math.ceil((rect.x1 - rect.x0 + 1) / step) + 1;
  const nz = Math.ceil((rect.z1 - rect.z0 + 1) / step) + 1;
  const v = new Float64Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = fn(x0 + i * step, z0 + j * step);
  return (x, z) => {
    const i = Math.round((x - x0) / step);
    const j = Math.round((z - z0) / step);
    if (i >= 0 && j >= 0 && i < nx && j < nz && x0 + i * step === x && z0 + j * step === z) return v[j * nx + i] as number;
    return fn(x, z);
  };
}
const all = planningMarks(map);
const KINDS: readonly Kind[] = ['wood', 'hill', 'tar'];

/** The terrain each kind of mark stands for. */
const TERRAIN: Record<Kind, string> = { wood: 'forest', hill: 'hill', tar: 'tarpit' };
const MAT_OF: Record<Kind, number> = { wood: MAT.forest, hill: MAT.hill, tar: MAT.stain };

/** The joined groups of hexes of one terrain (by neighbours). */
function masses(terrain: string): number[][] {
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const h of map.hexes) {
    if (h.terrain !== terrain || seen.has(h.index)) continue;
    const group: number[] = [];
    const todo = [h.index];
    seen.add(h.index);
    while (todo.length > 0) {
      const k = todo.pop() as number;
      group.push(k);
      for (const n of neighbourList(map, k)) {
        if (seen.has(n) || map.hexes[n]?.terrain !== terrain) continue;
        seen.add(n);
        todo.push(n);
      }
    }
    out.push(group);
  }
  return out;
}

/** A shape's points turned by a yaw (as the planning picture turns with the camera), then its principal axis's angle on screen (0 to pi) and how long it is against how wide. */
function axisOf(points: readonly number[], yaw: number): { angle: number; aspect: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const pts: [number, number][] = [];
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i] as number;
    const y = points[i + 1] as number;
    pts.push([x * c + y * s, -x * s + y * c]);
  }
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of pts) {
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
    sxy += (x - mx) * (y - my);
  }
  const angle = (((0.5 * Math.atan2(2 * sxy, sxx - syy)) % Math.PI) + Math.PI) % Math.PI;
  const tr = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const l1 = tr / 2 + Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l2 = tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  return { angle, aspect: Math.sqrt(l1 / Math.max(1e-12, l2)) };
}

describe('the planning view’s marks: a scatter over each mass, not one per hex', () => {
  it('marks every kind, and none of the woods’ or hills’ masses with as many marks as it has hexes', () => {
    for (const kind of KINDS) expect(all.filter((m) => m.kind === kind).length, kind).toBeGreaterThan(kind === 'tar' ? 3 : 40);
    for (const kind of ['wood', 'hill'] as const) {
      const hexes = map.hexes.filter((h) => h.terrain === TERRAIN[kind]).length;
      expect(all.filter((m) => m.kind === kind).length, kind).not.toBe(hexes);
      // Each mass of three hexes or more: its marks' number is not its hexes', and on most of them it
      // is not one in each hex either.
      let sameCount = 0;
      let big = 0;
      let onePerHex = 0;
      let hexesInBig = 0;
      for (const group of masses(TERRAIN[kind])) {
        if (group.length < 3) continue;
        big++;
        const set = new Set(group);
        const inside = all.filter((m) => {
          const { col, row } = hexAtWorld(m.x, m.y);
          return m.kind === kind && set.has(row * map.cols + col);
        });
        if (inside.length === group.length) sameCount++;
        hexesInBig += group.length;
        for (const h of group) {
          const c = worldCentre((map.hexes[h] as { col: number }).col, (map.hexes[h] as { row: number }).row);
          if (inside.filter((m) => hexAtWorld(m.x, m.y).col === hexAtWorld(c.x, c.y).col && hexAtWorld(m.x, m.y).row === hexAtWorld(c.x, c.y).row).length === 1) onePerHex++;
        }
      }
      expect(big, kind).toBeGreaterThan(3);
      // Measured: none of 5 woods' masses and 1 of 7 hills'.
      expect(sameCount / big, `${kind}: masses marked once per hex in number`).toBeLessThan(kind === 'wood' ? 0.05 : 0.15);
      // One mark in a hex happens, but far from in every hex (measured: 30 of 58 woods' hexes, 16 of 37 hills').
      expect(onePerHex / hexesInBig, `${kind}: hexes holding exactly one mark`).toBeLessThan(kind === 'wood' ? 0.55 : 0.47);
    }
  });

  it('is the same for a map every time it is made, also from a copy of it', () => {
    const copy = JSON.parse(JSON.stringify(map)) as GameMap;
    const again = planningMarks(copy);
    expect(again.map((m) => [m.id, m.kind, m.x, m.y, m.shapes])).toEqual(all.map((m) => [m.id, m.kind, m.x, m.y, m.shapes]));
  });

  it('keeps every two marks at least their spacing apart', () => {
    for (const a of all) {
      for (const b of all) {
        if (a === b) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y), `marks ${a.id} and ${b.id}`).toBeGreaterThanOrEqual(markSpacing(a.kind, b.kind) - 1e-9);
      }
    }
    expect(Math.min(...Object.values(painter.MARK_SPACING))).toBeGreaterThanOrEqual(0.3);
  });

  it('never sets three marks in a row along one of the hexes’ three directions, nor four two by two', () => {
    for (const marks of [all, ...views.map(({ view }) => planningMarks(map, (h) => shownHex(map, view, h)))]) {
      const near = (m: Mark, r: number): Mark[] => marks.filter((q) => q !== m && Math.hypot(q.x - m.x, q.y - m.y) <= r);
      for (const m of marks) {
        const close = near(m, painter.MARK_GROUP_REACH);
        const across = near(m, painter.MARK_GROUP_REACH * 2);
        for (let i = 0; i < close.length; i++) {
          for (let j = i + 1; j < close.length; j++) {
            const a = close[i] as Mark;
            const b = close[j] as Mark;
            expect(inLatticeRow(a, m, b), `row ${a.id} ${m.id} ${b.id}`).toBe(false);
            for (const d of across) if (d !== a && d !== b) expect(twoByTwo([m, a, d, b]), `square ${m.id} ${a.id} ${d.id} ${b.id}`).toBe(false);
          }
        }
      }
    }
    // The measure finds what it should: the hex centres of a wood stand in rows and two by two.
    const c = [worldCentre(4, 4), worldCentre(5, 4), worldCentre(6, 4)];
    expect(inLatticeRow(c[0] as never, c[1] as never, c[2] as never)).toBe(true);
    expect(inLatticeRow(worldCentre(4, 4), worldCentre(4, 5), worldCentre(5, 6))).toBe(true);
    expect(twoByTwo([{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }, { x: 0, y: 0.5 }])).toBe(true);
    expect(offLattice(Math.PI / 3 + 0.01)).toBeLessThan(0.02);
  });

  it('lays no mark’s middle on a lattice: their offsets from their hexes’ middles spread over the whole hex', () => {
    // On a lattice (one per hex, or at a fixed offset) the offsets bunch; scattered they fill the hex.
    const offsets = all.map((m) => {
      const { col, row } = hexAtWorld(m.x, m.y);
      const c = worldCentre(col, row);
      return { dx: m.x - c.x, dy: m.y - c.y };
    });
    const bins = new Map<string, number>();
    for (const o of offsets) {
      const k = `${Math.floor((o.dx + 0.5) * 4)},${Math.floor((o.dy + 0.58) * 4)}`;
      bins.set(k, (bins.get(k) ?? 0) + 1);
    }
    // At least 14 of the 16 cells a quarter hex wide that lie mostly inside a hex hold a mark, and none holds more than a sixth of them.
    expect(bins.size).toBeGreaterThanOrEqual(14);
    expect(Math.max(...bins.values())).toBeLessThan(offsets.length / 6);
  });

  it('lays every mark all on its own mass as the picture paints it, on land that may be told', () => {
    const model = groundModel(map);
    const s = newSample();
    for (const { name, view } of [{ name: 'all', view: null }, ...views]) {
      const shown = view ? (h: number): boolean => shownHex(map, view, h) : undefined;
      const marks = planningMarks(map, shown);
      expect(marks.length, name).toBeGreaterThan(name === 'start' ? 0 : 5);
      for (const m of marks) {
        for (const shape of m.shapes) {
          for (let i = 0; i < shape.points.length; i += 2) {
            const x = m.x + (shape.points[i] as number);
            const y = m.y + (shape.points[i + 1] as number);
            const { col, row } = hexAtWorld(x, y);
            if (shown) expect(shown(row * map.cols + col), `${name}: mark ${m.id} on hidden land`).toBe(true);
            samplePlanning(model, x, y, s, shown);
            expect(s.mat, `${name}: mark ${m.id} (${m.kind}) off its mass`).toBe(MAT_OF[m.kind]);
          }
        }
      }
    }
  });
});

describe('the planning view’s marks have no up', () => {
  const YAWS = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => (d * Math.PI) / 180);

  it('draws a wood as a crown seen from above and a tar pit as a lopsided pool: no shape points a way', () => {
    for (const m of all) {
      if (m.kind === 'hill') continue;
      const main = m.shapes[0] as { points: readonly number[] };
      // Round enough to have no up (a triangle on a stick or a stack of them would be long and narrow, or pointed).
      expect(axisOf(main.points, 0).aspect, `${m.kind} ${m.id}`).toBeLessThan(m.kind === 'wood' ? 1.35 : 1.9);
      expect(main.points.length / 2).toBeGreaterThanOrEqual(8);
    }
  });

  it('draws a hill as a short stroke along the slope’s own level line', () => {
    const model = groundModel(map);
    const hills = all.filter((m) => m.kind === 'hill');
    for (const m of hills) {
      const e = 0.01;
      const gx = planningHillHeight(model, m.x + e, m.y) - planningHillHeight(model, m.x - e, m.y);
      const gy = planningHillHeight(model, m.x, m.y + e) - planningHillHeight(model, m.x, m.y - e);
      const { angle } = axisOf((m.shapes[0] as { points: readonly number[] }).points, 0);
      // Square to the slope, within 20 degrees.
      const along = Math.abs(Math.cos(angle) * gx + Math.sin(angle) * gy) / Math.hypot(gx, gy);
      expect(along, `hill ${m.id}`).toBeLessThan(Math.sin((20 * Math.PI) / 180));
    }
  });

  it('keeps its look at eight yaws: the same shapes, and on screen no way that the hills’ strokes all point', () => {
    const hills = all.filter((m) => m.kind === 'hill');
    for (const yaw of YAWS) {
      const bins = [0, 0, 0, 0];
      for (const m of hills) {
        const turned = axisOf((m.shapes[0] as { points: readonly number[] }).points, yaw);
        const still = axisOf((m.shapes[0] as { points: readonly number[] }).points, 0);
        expect(turned.aspect).toBeCloseTo(still.aspect, 6);
        const bin = Math.min(3, Math.floor(turned.angle / (Math.PI / 4)));
        bins[bin] = (bins[bin] ?? 0) + 1;
      }
      // No quarter of the directions on screen holds more than 45 per cent of the strokes, and each holds 10 per cent at least
      // (the hill marks before this step all lay along the screen's east-west at yaw 0, and on their side at yaw 90).
      for (const b of bins) {
        expect(b / hills.length, `yaw ${yaw.toFixed(2)}`).toBeLessThan(0.45);
        expect(b / hills.length, `yaw ${yaw.toFixed(2)}`).toBeGreaterThan(0.1);
      }
    }
  });
});

describe('the planning view’s mist edge', () => {
  it('covers at least what the land’s mist covers, at every phase of its drift, and lays the plain at least as far', () => {
    let more = 0;
    // Every point is checked; the first that fails is reported (an expect per point cost most of the time).
    const bad: string[] = [];
    for (const { name, f } of distinctViews) {
      const r = mapRect(map);
      for (let z = r.z0; z <= r.z1; z += 0.07) {
        for (let x = r.x0; x <= r.x1; x += 0.07) {
          const v = mistValue(f, x, z);
          for (const drift of [-MIST_DRIFT, 0, MIST_DRIFT]) {
            const plan = planning.planningMistCover(v + drift, x, z);
            const land = mistCover(v + drift);
            if (plan < land - 1e-12 && bad.length < 5) bad.push(`${name} mist ${x.toFixed(2)},${z.toFixed(2)}: ${plan} < ${land}`);
            if (plan > land + 0.05) more++;
          }
          const fr = frontierValue(f, x, z);
          const plain = planning.planningPlainCover(fr, x, z);
          if (plain < plainCover(fr) - 1e-12 && bad.length < 5) bad.push(`${name} plain ${x.toFixed(2)},${z.toFixed(2)}`);
        }
      }
    }
    expect(bad).toEqual([]);
    expect(more).toBeGreaterThan(100);
    // The lift keeps the reach above 0 wherever the picture reaches, away from the hexes' middles (so
    // it is never held at 0 where an edge lies, which would be the land's own again); it is 0 near a
    // hex's middle, and never more than the lift and the heights.
    const rect = mapRect(map);
    const pad = planning.PLANNING_RIM + 0.2;
    let lo = Infinity;
    let hi = -Infinity;
    for (let z = rect.z0 - pad; z < rect.z1 + pad; z += 0.023) {
      for (let x = rect.x0 - pad; x < rect.x1 + pad; x += 0.023) {
        const v = planning.planningMistReach(x, z);
        const h = hexAtWorld(x, z);
        const c = worldCentre(h.col, h.row);
        const fromMiddle = Math.hypot(x - c.x, z - c.y);
        if (fromMiddle >= planning.PLANNING_MIDDLE_CLEAR[1]) lo = Math.min(lo, v);
        if (fromMiddle <= planning.PLANNING_MIDDLE_CLEAR[0] && v !== 0) bad.push(`not 0 at a middle: ${x.toFixed(3)},${z.toFixed(3)}`);
        // A hidden hex's middle is not kept clear: its mist stays whole (no lighter ring round its middle).
        const whole = planning.planningMistReach(x, z, true);
        if (whole < v) bad.push(`hidden below told at ${x.toFixed(3)},${z.toFixed(3)}`);
        if (fromMiddle >= planning.PLANNING_MIDDLE_CLEAR[1] && whole !== v) bad.push(`hidden differs away from a middle at ${x.toFixed(3)},${z.toFixed(3)}`);
        if (v < 0) bad.push(`below 0 at ${x.toFixed(3)},${z.toFixed(3)}`);
        hi = Math.max(hi, v);
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
    expect(lo).toBeGreaterThan(0);
    expect(hi).toBeLessThanOrEqual(planning.PLANNING_MIST_LIFT + planning.PLANNING_MIST_BEND.reduce((a, w) => a + w.height, 0) + 1e-9);
    // No crest of the bend's waves lies along a row of hexes (each travels across one), and every row's direction has a wave that bends an edge along it.
    for (const w of planning.PLANNING_MIST_BEND) expect(offLattice(w.angle + Math.PI / 2), String(w.angle)).toBeGreaterThan((20 * Math.PI) / 180);
    for (const row of [0, Math.PI / 3, (2 * Math.PI) / 3]) expect(planning.PLANNING_MIST_BEND.some((w) => Math.abs(Math.cos(w.angle - row)) > 0.95)).toBe(true);
  });

  it('leaves every told hex’s middle as clear as the land’s own mist leaves it, and hides at most 0.3 of a hex more than the unbent edge', () => {
    for (const { name, view } of views) {
      const f = fieldsFor(map, view);
      for (const h of map.hexes) {
        if (f.hidden[h.index] !== 0) continue;
        const c = worldCentre(h.col, h.row);
        const v = mistValue(f, c.x, c.y);
        // Unbent: the planning view's own soft edge with no reach.
        expect(planning.planningMistCover(v, c.x, c.y), `${name} hex ${h.index}`).toBeCloseTo(planning.planningMistCover(v + planning.planningMistReach(c.x, c.y), c.x, c.y), 12);
        expect(planning.planningMistReach(c.x, c.y)).toBe(0);
      }
      // Wherever the bent edge covers at least half and the unbent one does not, a point the unbent one
      // covers (or one off the map) lies within 0.3 of a hex.
      const r = mapRect(map);
      const step = 0.05;
      const nx = Math.ceil((r.x1 - r.x0) / step) + 1;
      const nz = Math.ceil((r.z1 - r.z0) / step) + 1;
      const unbent = new Uint8Array(nx * nz);
      const bent = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const x = r.x0 + i * step;
          const z = r.z0 + j * step;
          const v = mistValue(f, x, z);
          const reach = planning.planningMistReach(x, z);
          const { col, row } = hexAtWorld(x, z);
          const off = col < 0 || row < 0 || col >= map.cols || row >= map.rows;
          unbent[j * nx + i] = off || planning.planningMistCover(v + reach, x, z) >= 0.5 ? 1 : 0;
          bent[j * nx + i] = planning.planningMistCover(v, x, z) >= 0.5 ? 1 : 0;
        }
      }
      const k = Math.round(0.3 / step);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          if (!bent[j * nx + i] || unbent[j * nx + i]) continue;
          let near = false;
          for (let b = Math.max(0, j - k); b <= Math.min(nz - 1, j + k) && !near; b++) for (let a = Math.max(0, i - k); a <= Math.min(nx - 1, i + k) && !near; a++) near = unbent[b * nx + a] === 1 && Math.hypot(a - i, b - j) <= k;
          expect(near, `${name} ${(r.x0 + i * step).toFixed(2)},${(r.z0 + j * step).toFixed(2)}`).toBe(true);
        }
      }
    }
  });

  it('draws the mist’s and the plain’s edge as the shader does: the planning view’s fields take the reach', () => {
    expect(PLANNING_MIST_SOFT).toBeGreaterThan(0.1);
    expect(PLANNING_RIVER_EASE).toBeGreaterThan(PLANNING_MIST_SOFT);
    expect(PLANNING_FIELDS).toContain('vec3 planningFields(vec2 p, vec3 c, float a, float reach)');
    expect(PLANNING_FIELDS).toContain(`float mv = frontierAt(f) - f.a * ${TONGUE_SCALE.toFixed(4)} + mistDrift(p) - reach;`);
    // Full where the land's mist is full (nothing more of hidden land shows), clear further into shown land.
    expect(PLANNING_FIELDS).toContain(`float cover = 1.0 - smoothstep(${MIST_FULL.toFixed(4)}, ${(MIST_CLEAR + PLANNING_MIST_SOFT).toFixed(4)}, mv);`);
    expect(PLANNING_FIELDS).toContain(`float eased = (1.0 - smoothstep(${MIST_FULL.toFixed(4)}, ${(MIST_CLEAR + PLANNING_RIVER_EASE).toFixed(4)}, mv)) * river;`);
    expect(PLANNING_FIELDS).toContain('return mix(c, uMist, max(cover, eased));');
    expect(PLANNING_FIELDS).toContain(`max(plainAt(f), 1.0 - smoothstep(${PLAIN_FULL.toFixed(4)}, ${PLAIN_CLEAR.toFixed(4)}, frontierAt(f) - reach))`);
    // The planning view's own shader passes its reach, from the same waves as planningMistReach.
    expect(planning.PLANNING_FRAGMENT).toContain(`c = planningFields(p, c, tex.a, planningMistReach(p) + ${planning.NOTCH_REACH.toFixed(4)} * planningNotch(p));`);
    expect(planning.PLANNING_FRAGMENT).toContain(`float r = ${planning.PLANNING_MIST_LIFT.toFixed(4)};`);
    expect(planning.PLANNING_FRAGMENT).toContain(`return max(0.0, r) * max(hid, smoothstep(${planning.PLANNING_MIDDLE_CLEAR[0].toFixed(4)}, ${planning.PLANNING_MIDDLE_CLEAR[1].toFixed(4)}, length(p - middleOf(h))));`);
    expect(planning.PLANNING_FRAGMENT).toContain('ivec2 k = clamp(h, ivec2(0), ivec2(uMapSize) - 1);\n  float hid = step(0.5, mix(texelFetch(uHiddenA, k, 0).r, texelFetch(uHiddenB, k, 0).r, uFieldMix));');
    for (const w of planning.PLANNING_MIST_BEND) expect(planning.PLANNING_FRAGMENT).toContain(`r += ${w.height.toFixed(4)} * sin(${((2 * Math.PI) / w.length).toFixed(5)} * dot(p, vec2(${Math.cos(w.angle).toFixed(5)}, ${Math.sin(w.angle).toFixed(5)})) + ${w.phase.toFixed(4)});`);
  });

  // One case per fixture of distinct fields (distinctViews): each measures its whole picture.
  for (const { name, f } of distinctViews) {
  it(`keeps no run of the explored land’s edge straight for half a hex along one of the hexes’ rows, up to the world’s rim (${name})`, () => {
    const rect = mapRect(map);
    // The whole picture, the rim and the notches between the rows' ends with it.
    const whole = { x0: rect.x0 - planning.PLANNING_RIM, z0: rect.z0 - planning.PLANNING_RIM, x1: rect.x1 + planning.PLANNING_RIM, z1: rect.z1 + planning.PLANNING_RIM };
    let rimEdges = 0;
    {
      const hidden = (i: number): boolean => f.hidden[i] !== 0;
      const notch = (x: number, z: number): number => planning.planningNotch(map, hidden, x, z);
      for (const [what, exact] of [
        ['mist', (x: number, z: number): number => Math.max(planning.planningMistCover(mistValue(f, x, z), x, z, notch(x, z), planning.planningHiddenAt(map, hidden, x, z)), planning.rimMistAt(rect, x, z))],
        ['plain', (x: number, z: number): number => Math.max(planning.planningPlainCover(frontierValue(f, x, z), x, z, notch(x, z), planning.planningHiddenAt(map, hidden, x, z)), planning.rimMistAt(rect, x, z))],
      ] as const) {
        // Worked out once for the three measures below, on the grid they read.
        const fn = sampledOnce(whole, exact);
        // Straight as outline-measure.ts counts it (within a hundredth of a hex of its chord): before
        // this step the mist's edge ran so for 0.63 to 0.69 of a hex along a row on these fixtures.
        const fine = measureLattice(whole, fn, STRAIGHT_TOL);
        expect(fine.edge, `${name} ${what}: an edge was measured`).toBeGreaterThan(0);
        rimEdges += fine.nearRim(rect);
        expect(fine.longest, `${name} ${what} at ${fine.at.map((v) => v.toFixed(2)).join(',')}`).toBeLessThan(0.5);
        // And within a twentieth of a hex, as a soft edge is seen at the planning view's scale (about
        // three pixels): before, 1.9 to 2.5 hexes along a row; measured now, at most 0.99 on the map's
        // rectangle. The rim beyond it wanders in long gentle waves (a sharper wander reads as a row of
        // teeth), and is held to a looser limit: measured, at most 1.17.
        const onMap = (x: number, z: number): boolean => x >= rect.x0 - 0.02 && x <= rect.x1 + 0.02 && z >= rect.z0 - 0.02 && z <= rect.z1 + 0.02;
        const coarse = measureLattice(whole, fn, 0.05, onMap);
        expect(coarse.longest, `${name} ${what} (coarse) at ${coarse.at.map((v) => v.toFixed(2)).join(',')}`).toBeLessThan(1.05);
        const rimCoarse = measureLattice(whole, fn, 0.05, (x, z) => !onMap(x, z));
        expect(rimCoarse.longest, `${name} ${what} (coarse, rim) at ${rimCoarse.at.map((v) => v.toFixed(2)).join(',')}`).toBeLessThan(1.25);
      }
    }
    // The rim's own edge was among what was measured wherever a hex of the outermost ring is told
    // (where none is, the rim's mist runs into the hidden land's, with no edge between).
    const outer = map.hexes.some((h) => f.hidden[h.index] === 0 && (h.col === 0 || h.row === 0 || h.col === map.cols - 1 || h.row === map.rows - 1));
    if (outer) expect(rimEdges, `${name}: the rim's edge`).toBeGreaterThan(2);
  });
  }

  it('measures the edge on one fixture of each set that tells the same land, and on more than one', () => {
    expect(distinctViews.length).toBeGreaterThan(2);
    expect(distinctViews.filter(({ f }) => map.hexes.some((h) => f.hidden[h.index] === 0 && (h.col === 0 || h.row === 0 || h.col === map.cols - 1 || h.row === map.rows - 1))).length).toBeGreaterThan(2);
    for (const { view } of views) {
      const f = fieldsFor(map, view);
      expect(distinctViews.some((d) => d.f.hidden.every((v, i) => v === f.hidden[i]) && d.f.data.every((v, i) => v === f.data[i]))).toBe(true);
    }
  });

  it('measures what it should: the land’s own mist edge, unbent, runs straight along a row for longer', () => {
    const f = fieldsFor(map, playerView(fixtureState('midgame')));
    const rect = mapRect(map);
    const inner = { x0: rect.x0 + 0.6, z0: rect.z0 + 0.6, x1: rect.x1 - 0.6, z1: rect.z1 - 0.6 };
    const unbent = measureLattice(inner, (x, z) => mistCover(mistValue(f, x, z)), STRAIGHT_TOL);
    expect(unbent.longest).toBeGreaterThan(0.55);
  });
});

describe('the planning view’s region washes', () => {
  /** Each wash's outline where it is seen (its half strength, where the planning mist covers less than half), read as `at` moves the point. */
  const washes = (at: (x: number, z: number) => [number, number]) => {
    const out: { name: string; channel: 1 | 2; fine: number; coarse: number }[] = [];
    const rect = mapRect(map);
    for (const { name, f } of distinctViews) {
      for (const channel of [1, 2] as const) {
        let most = 0;
        for (let z = rect.z0; z < rect.z1; z += 0.1) for (let x = rect.x0; x < rect.x1; x += 0.1) most = Math.max(most, sampleField(f, channel, x, z));
        if (most < 20) continue;
        const seen = (x: number, z: number): boolean => planning.planningMistCover(mistValue(f, x, z), x, z) < 0.5;
        const fn = (x: number, z: number): number => {
          const [u, v] = at(x, z);
          return sampleField(f, channel, u, v) / most;
        };
        const once = sampledOnce(rect, fn);
        out.push({ name, channel, fine: measureLattice(rect, once, STRAIGHT_TOL, seen).longest, coarse: measureLattice(rect, once, 0.05, seen).longest });
      }
    }
    return out;
  };

  it('draws no wash’s outline straight along one of the hexes’ rows for half a hex where it is seen', () => {
    const bent = washes(planningWashPoint);
    expect(bent.length).toBeGreaterThan(5);
    // Measured: at most 0.48 of a hex within a hundredth of its chord, 1.22 within a twentieth (the land's own: 0.61 and 1.96).
    for (const w of bent) {
      expect(w.fine, `${w.name} ${w.channel}`).toBeLessThan(0.5);
      expect(w.coarse, `${w.name} ${w.channel}`).toBeLessThan(1.3);
    }
    // The land's own outline, read at the point itself, runs longer: the measure finds what it should.
    expect(Math.max(...washes((x, z) => [x, z]).map((w) => w.fine))).toBeGreaterThan(0.55);
  });

  it('reads the washes at most 0.21 of a hex off each point, by waves that each run across a row of hexes, as the shader does', () => {
    let most = 0;
    for (let z = -2; z < 16; z += 0.031) {
      for (let x = -2; x < 27; x += 0.029) {
        const [u, v] = planningWashPoint(x, z);
        most = Math.max(most, Math.hypot(u - x, v - z));
      }
    }
    expect(most).toBeLessThan(0.21);
    expect(most).toBeGreaterThan(0.1);
    for (const set of PLANNING_WASH_BEND) {
      for (const a of set.angles) expect(offLattice(a), String(a)).toBeLessThan((10 * Math.PI) / 180);
      for (const row of [0, Math.PI / 3, (2 * Math.PI) / 3]) expect(set.angles.some((a) => Math.abs(Math.cos(a - row)) > 0.98)).toBe(true);
    }
    expect(PLANNING_FIELDS).toContain('vec4 w = fieldAt(planningWashPoint(p));');
    for (const set of PLANNING_WASH_BEND) set.angles.forEach((a, i) => expect(PLANNING_FIELDS).toContain(`d += vec2(${(-Math.sin(a)).toFixed(5)}, ${Math.cos(a).toFixed(5)}) * (${set.height.toFixed(4)} * sin(${((2 * Math.PI) / set.length).toFixed(5)} * dot(p, vec2(${Math.cos(a).toFixed(5)}, ${Math.sin(a).toFixed(5)})) + ${(set.phases[i] as number).toFixed(4)}));`));
  });
});

describe('the planning view’s world rim', () => {
  it('begins its mist on one line just outside the outermost hexes’ corners, wandering outward, full before the picture ends', () => {
    const rect = mapRect(map);
    const most = 2 * planning.RIM_WANDER.reduce((a, w) => a + w.height, 0);
    expect(planning.RIM.margin + most + planning.RIM.full).toBeLessThan(planning.PLANNING_RIM);
    let bend = 0;
    for (const side of [0, 1, 2, 3] as const) {
      for (let t = -2; t < 30; t += 0.013) {
        const w = planning.rimWander(t, side);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(most + 1e-9);
        bend = Math.max(bend, Math.abs(planning.rimWander(t - 0.01, side) - 2 * w + planning.rimWander(t + 0.01, side)) / 1e-4);
      }
    }
    // Bent gently: rims of short high waves (curving up to 17 and 36 per world unit) read as a row of teeth.
    expect(bend).toBeLessThan(9);
    // None on the map's hexes, and none up to the margin beyond its rectangle; full past the farthest wander.
    for (let z = rect.z0 - 1; z <= rect.z1 + 1; z += 0.037) {
      for (let x = rect.x0 - 1; x <= rect.x1 + 1; x += 0.037) {
        const out = Math.max(rect.x0 - x, x - rect.x1, rect.z0 - z, z - rect.z1);
        const v = planning.rimMistAt(rect, x, z);
        if (out <= planning.RIM.margin) expect(v, `${x.toFixed(2)},${z.toFixed(2)}`).toBe(0);
        if (out >= planning.RIM.margin + most + planning.RIM.full) expect(v).toBe(1);
      }
    }
    // The shader draws it from the same waves.
    const frag = planning.PLANNING_FRAGMENT;
    expect(frag).toContain('c = mix(c, uMist, rimMist(p));');
    for (const w of planning.RIM_WANDER) expect(frag).toContain(`${w.height.toFixed(4)} * (1.0 + sin(${((2 * Math.PI) / w.length).toFixed(5)} * p.`);
    expect(frag).toContain(`return smoothstep(0.0, ${planning.RIM.full.toFixed(4)}, d);`);
  });

  it('fills the notches between the rows’ ends beside hidden land with mist, and leaves those beside told land as ground', () => {
    const smooth = (a: number, b: number, v: number): number => {
      const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const rect = mapRect(map);
    let misted = 0;
    let ground = 0;
    for (const { name, view } of views) {
      const f = fieldsFor(map, view);
      const hidden = (i: number): boolean => f.hidden[i] !== 0;
      for (let z = rect.z0 - 0.3; z <= rect.z1 + 0.3; z += 0.041) {
        for (let x = rect.x0 - 0.3; x <= rect.x1 + 0.3; x += 0.041) {
          const { col, row } = hexAtWorld(x, z);
          if (col >= 0 && row >= 0 && col < map.cols && row < map.rows) {
            expect(planning.planningNotch(map, hidden, x, z)).toBe(0);
            continue;
          }
          if (planning.rimMistAt(rect, x, z) > 0) continue;
          // The map's hexes round the point, and how far it lies off them and from a hidden one.
          let off = Infinity;
          let toHidden = Infinity;
          let near = 0;
          for (const h of map.hexes) {
            const c = worldCentre(h.col, h.row);
            if (Math.abs(c.x - x) > 2.6 || Math.abs(c.y - z) > 2.6) continue;
            const d = hexEdge(x, z, c.x, c.y);
            off = Math.min(off, d);
            if (hidden(h.index)) {
              toHidden = Math.min(toHidden, d);
              near = Math.max(near, 1 - smooth(planning.NOTCH_NEAR[0], planning.NOTCH_NEAR[1], d));
            }
          }
          const n = planning.planningNotch(map, hidden, x, z);
          // As its rule says, over all the map's hexes: no hidden hex near enough drops out of its search
          // (that cut the notch's mist with a straight line where the search moved on by a column).
          expect(n, `${name} ${x.toFixed(2)},${z.toFixed(2)}`).toBeCloseTo(near * smooth(0, planning.NOTCH_RISE, off), 9);
          const cover = planning.planningMistCover(mistValue(f, x, z) + MIST_DRIFT, x, z, n);
          if (off >= planning.NOTCH_RISE && toHidden <= planning.NOTCH_NEAR[0]) {
            expect(cover, `${name} ${x.toFixed(2)},${z.toFixed(2)}`).toBeGreaterThan(0.99);
            misted++;
          }
          if (toHidden >= planning.NOTCH_NEAR[1] + 0.3) {
            expect(n).toBe(0);
            ground++;
          }
        }
      }
    }
    expect(misted).toBeGreaterThan(100);
    expect(ground).toBeGreaterThan(100);
    // A full notch hides the clearest land the field can hold (off the map it reads told and hidden end hexes by turns).
    for (let x = -1; x < 26; x += 0.37) for (let z = -1; z < 15; z += 0.41) expect(planning.planningMistCover(MIST_RANGE + MIST_DRIFT, x, z, 1)).toBeGreaterThan(0.999);
  });
});

/** Distance from a point to a hex of width 1 (0 inside), by sampling its outline. */
function hexEdge(x: number, z: number, cx: number, cz: number): number {
  const r = 1 / Math.sqrt(3);
  const corners = [0, 1, 2, 3, 4, 5].map((k) => [cx + r * Math.cos(Math.PI / 6 + (k * Math.PI) / 3), cz + r * Math.sin(Math.PI / 6 + (k * Math.PI) / 3)] as const);
  let inside = true;
  let best = Infinity;
  for (let k = 0; k < 6; k++) {
    const [ax, az] = corners[k] as readonly [number, number];
    const [bx, bz] = corners[(k + 1) % 6] as readonly [number, number];
    if ((bx - ax) * (z - az) - (bz - az) * (x - ax) < 0) inside = false;
    const ex = bx - ax;
    const ez = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return inside ? 0 : best;
}

/** The longest stretch of `fn`'s 0.5 line that keeps within `tol` of its chord and runs within 10 degrees of one of the hexes' three row directions; and how many straight stretches were looked at. */
function measureLattice(rect: { x0: number; z0: number; x1: number; z1: number }, fn: (x: number, z: number) => number, tol: number, seen: (x: number, z: number) => boolean = () => true): { longest: number; at: [number, number]; edge: number; nearRim: (map: { x0: number; z0: number; x1: number; z1: number }) => number } {
  // outline-measure.ts's straight stretches, kept only where they run along a row of hexes.
  const lines: [number, number, number, number][] = [];
  measure(rect, fn, 0.5, () => 0, () => true, (ax, az, bx, bz) => lines.push([ax, az, bx, bz]), tol);
  let longest = 0;
  let at: [number, number] = [0, 0];
  for (const [ax, az, bx, bz] of lines) {
    const len = Math.hypot(bx - ax, bz - az);
    if (!seen(ax, az) || !seen(bx, bz) || !seen((ax + bx) / 2, (az + bz) / 2)) continue;
    if (offLattice(Math.atan2(bz - az, bx - ax)) < (10 * Math.PI) / 180 && len > longest) {
      longest = len;
      at = [(ax + bx) / 2, (az + bz) / 2];
    }
  }
  // How many of the straight stretches lie within half a hex of the map's rectangle's sides (the rim's edge).
  const nearRim = (m: { x0: number; z0: number; x1: number; z1: number }): number =>
    lines.filter(([ax, az, bx, bz]) => {
      const x = (ax + bx) / 2;
      const z = (az + bz) / 2;
      return Math.min(Math.abs(x - m.x0), Math.abs(x - m.x1), Math.abs(z - m.z0), Math.abs(z - m.z1)) < 0.5;
    }).length;
  return { longest, at, edge: lines.length, nearRim };
}

describe('the planning view fills the window at every yaw', () => {
  it('lays its plane under every corner of the window at the farthest zoom and wherever the planning view is complete, at every yaw, in the three windows', () => {
    const rect = mapRect(map);
    const pad = planning.PLANNING_RIM + planning.PLANNING_PLANE_PAD;
    const plane = { x0: rect.x0 - pad, z0: rect.z0 - pad, x1: rect.x1 + pad, z1: rect.z1 + pad };
    for (const [w, h] of [
      [1440, 900],
      [1180, 820],
      [844, 390],
    ] as const) {
      const rig = new CameraRig(rect, () => 0, { turns: true });
      rig.resize(w, h);
      for (let d = 0; d < 360; d += 7.5) {
        const yaw = (d * Math.PI) / 180;
        const far = rig.maxAt(yaw);
        for (const dist of [far, far * 0.9, far * 0.8]) {
          if (rig.planningOf(dist) < 1) continue;
          for (const [gx, gz] of [
            [rect.x0, rect.z0],
            [rect.x1, rect.z1],
            [(rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2],
          ] as const) {
            const state = rig.clamp({ x: gx, z: gz, dist, yaw });
            for (const [px, py] of [
              [0, 0],
              [w, 0],
              [0, h],
              [w, h],
            ] as const) {
              const p = rig.onPlane(state, px, py, 0);
              expect(p, `${w}x${h} yaw ${d}`).not.toBeNull();
              if (!p) continue;
              expect(p.x >= plane.x0 && p.x <= plane.x1 && p.z >= plane.z0 && p.z <= plane.z1, `${w}x${h} yaw ${d} corner ${px},${py}: ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBe(true);
            }
          }
        }
      }
    }
  });
});

describe('the planning view’s building ground', () => {
  it('paints the building ground with uneven ends: its left and right edges wander, row by row', () => {
    const g = buildingGround(map);
    expect(g).not.toBeNull();
    if (!g) return;
    const model = groundModel(map);
    const s = newSample();
    const ark = map.hexes.filter((h) => h.terrain === 'ark').map((h) => worldCentre(h.col, h.row));
    const x0 = Math.min(...ark.map((c) => c.x)) - 1;
    const x1 = Math.max(...ark.map((c) => c.x)) + 1;
    const ends: { left: number; right: number }[] = [];
    for (let z = g.y0 + 0.04; z <= g.y1 - 0.04; z += 0.01) {
      let left = Infinity;
      let right = -Infinity;
      for (let x = x0; x <= x1; x += 0.004) {
        samplePlanning(model, x, z, s);
        if (s.mat === MAT.site) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
      if (Number.isFinite(left)) ends.push({ left, right });
    }
    expect(ends.length).toBeGreaterThan(10);
    // Not a straight end, and not two straight pieces meeting at a hex's corner: the edge moves
    // back and forth along it.
    for (const side of ['left', 'right'] as const) {
      const xs = ends.map((e) => e[side]);
      expect(Math.max(...xs) - Math.min(...xs), side).toBeGreaterThan(0.03);
      let turns = 0;
      for (let i = 2; i < xs.length; i++) if (Math.sign((xs[i] as number) - (xs[i - 1] as number)) * Math.sign((xs[i - 1] as number) - (xs[i - 2] as number)) < 0) turns++;
      expect(turns, side).toBeGreaterThanOrEqual(2);
    }
  });
});

