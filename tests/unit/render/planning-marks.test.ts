import { describe, expect, it } from 'vitest';
import { neighbourList } from '../../../src/art/features.ts';
import { hexAtWorld, worldCentre } from '../../../src/art/hex.ts';
import { groundModel, MAT, newSample, planningHillHeight, samplePlanning } from '../../../src/art/ground.ts';
import { buildingGround } from '../../../src/art/site.ts';
import { CameraRig } from '../../../src/render/camera.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { fieldsFor, shownHex } from '../../../src/render/explored.ts';
import { frontierValue, MIST_CLEAR, MIST_DRIFT, MIST_FULL, mistCover, mistValue, plainCover, PLAIN_CLEAR, PLAIN_FULL, TONGUE_SCALE } from '../../../src/render/fields.ts';
import { PLANNING_FIELDS, PLANNING_MIST_SOFT, PLANNING_RIVER_EASE } from '../../../src/render/shaders.ts';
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
  planningMistReach(x: number, z: number): number;
  planningMistCover(value: number, x: number, z: number): number;
  planningPlainCover(frontier: number, x: number, z: number): number;
}
const painterPath = '../../../src/art/painter.ts';
const planningPath = '../../../src/render/planning.ts';
const painter = (await import(/* @vite-ignore */ painterPath)) as Painter;
const planning = (await import(/* @vite-ignore */ planningPath)) as PlanningModule;
const { planningMarks, markSpacing, inLatticeRow, twoByTwo, offLattice } = painter;

const views = FIXTURES.map((f) => ({ name: f, view: playerView(fixtureState(f)) }));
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
      expect(sameCount / big, `${kind}: masses marked once per hex in number`).toBeLessThan(0.34);
      // One mark in a hex happens, but far from in every hex.
      expect(onePerHex / hexesInBig, `${kind}: hexes holding exactly one mark`).toBeLessThan(0.6);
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
    for (const { view } of views) {
      const f = fieldsFor(map, view);
      const r = mapRect(map);
      for (let z = r.z0; z <= r.z1; z += 0.07) {
        for (let x = r.x0; x <= r.x1; x += 0.07) {
          const v = mistValue(f, x, z);
          for (const drift of [-MIST_DRIFT, 0, MIST_DRIFT]) {
            const plan = planning.planningMistCover(v + drift, x, z);
            const land = mistCover(v + drift);
            expect(plan, `${x.toFixed(2)},${z.toFixed(2)}`).toBeGreaterThanOrEqual(land - 1e-12);
            if (plan > land + 0.05) more++;
          }
          const fr = frontierValue(f, x, z);
          expect(planning.planningPlainCover(fr, x, z)).toBeGreaterThanOrEqual(plainCover(fr) - 1e-12);
        }
      }
    }
    expect(more).toBeGreaterThan(100);
    // The lift keeps the reach above 0 wherever the picture reaches (so it is never held at 0, where
    // the edge would be the land's own again), and it is never more than the lift and the heights.
    const rect = mapRect(map);
    const pad = planning.PLANNING_RIM + 0.2;
    let lo = Infinity;
    let hi = -Infinity;
    for (let z = rect.z0 - pad; z < rect.z1 + pad; z += 0.023) {
      for (let x = rect.x0 - pad; x < rect.x1 + pad; x += 0.023) {
        const v = planning.planningMistReach(x, z);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    expect(lo).toBeGreaterThan(0);
    expect(hi).toBeLessThanOrEqual(planning.PLANNING_MIST_LIFT + planning.PLANNING_MIST_BEND.reduce((a, w) => a + w.height, 0) + 1e-9);
    // No crest of the bend's waves lies along a row of hexes (each travels across one), and every row's direction has a wave that bends an edge along it.
    for (const w of planning.PLANNING_MIST_BEND) expect(offLattice(w.angle + Math.PI / 2), String(w.angle)).toBeGreaterThan((20 * Math.PI) / 180);
    for (const row of [0, Math.PI / 3, (2 * Math.PI) / 3]) expect(planning.PLANNING_MIST_BEND.some((w) => Math.abs(Math.cos(w.angle - row)) > 0.95)).toBe(true);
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
    expect(planning.PLANNING_FRAGMENT).toContain('c = planningFields(p, c, tex.a, planningMistReach(p));');
    expect(planning.PLANNING_FRAGMENT).toContain(`float r = ${planning.PLANNING_MIST_LIFT.toFixed(4)};`);
    expect(planning.PLANNING_FRAGMENT).toContain('return max(0.0, r);');
    for (const w of planning.PLANNING_MIST_BEND) expect(planning.PLANNING_FRAGMENT).toContain(`r += ${w.height.toFixed(4)} * sin(${((2 * Math.PI) / w.length).toFixed(5)} * dot(p, vec2(${Math.cos(w.angle).toFixed(5)}, ${Math.sin(w.angle).toFixed(5)})) + ${w.phase.toFixed(4)});`);
  });

  it('keeps no run of the explored land’s edge straight for half a hex along one of the hexes’ rows, on every fixture', () => {
    const rect = mapRect(map);
    // Away from the map's rim, where the rim's own mist lies.
    const inner = { x0: rect.x0 + 0.6, z0: rect.z0 + 0.6, x1: rect.x1 - 0.6, z1: rect.z1 - 0.6 };
    let edges = 0;
    for (const { name, view } of views) {
      const f = fieldsFor(map, view);
      for (const [what, fn] of [
        ['mist', (x: number, z: number): number => planning.planningMistCover(mistValue(f, x, z), x, z)],
        ['plain', (x: number, z: number): number => planning.planningPlainCover(frontierValue(f, x, z), x, z)],
      ] as const) {
        // Straight as outline-measure.ts counts it (within a hundredth of a hex of its chord): before
        // this step the mist's edge ran so for 0.63 to 0.69 of a hex along a row on these fixtures.
        const fine = measureLattice(inner, fn, STRAIGHT_TOL);
        if (fine.edge > 0) edges++;
        expect(fine.longest, `${name} ${what} at ${fine.at.map((v) => v.toFixed(2)).join(',')}`).toBeLessThan(0.5);
        // And within a twentieth of a hex, as a soft edge is seen at the planning view's scale (about
        // three pixels): before, 1.9 to 2.5 hexes along a row.
        const coarse = measureLattice(inner, fn, 0.05);
        expect(coarse.longest, `${name} ${what} (coarse) at ${coarse.at.map((v) => v.toFixed(2)).join(',')}`).toBeLessThan(1.45);
      }
    }
    expect(edges).toBeGreaterThan(8);
  });

  it('measures what it should: the land’s own mist edge, unbent, runs straight along a row for longer', () => {
    const f = fieldsFor(map, playerView(fixtureState('midgame')));
    const rect = mapRect(map);
    const inner = { x0: rect.x0 + 0.6, z0: rect.z0 + 0.6, x1: rect.x1 - 0.6, z1: rect.z1 - 0.6 };
    const unbent = measureLattice(inner, (x, z) => mistCover(mistValue(f, x, z)), STRAIGHT_TOL);
    expect(unbent.longest).toBeGreaterThan(0.55);
  });
});

/** The longest stretch of `fn`'s 0.5 line that keeps within `tol` of its chord and runs within 10 degrees of one of the hexes' three row directions; and how many straight stretches were looked at. */
function measureLattice(rect: { x0: number; z0: number; x1: number; z1: number }, fn: (x: number, z: number) => number, tol: number): { longest: number; at: [number, number]; edge: number } {
  // outline-measure.ts's straight stretches, kept only where they run along a row of hexes.
  const lines: [number, number, number, number][] = [];
  measure(rect, fn, 0.5, () => 0, () => true, (ax, az, bx, bz) => lines.push([ax, az, bx, bz]), tol);
  let longest = 0;
  let at: [number, number] = [0, 0];
  for (const [ax, az, bx, bz] of lines) {
    const len = Math.hypot(bx - ax, bz - az);
    if (offLattice(Math.atan2(bz - az, bx - ax)) < (10 * Math.PI) / 180 && len > longest) {
      longest = len;
      at = [(ax + bx) / 2, (az + bz) / 2];
    }
  }
  return { longest, at, edge: lines.length };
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

  it('closes the land beyond the map’s rim in the mist’s tone before the painted picture ends', () => {
    // The rim's mist is full by RIM_MIST.full plus its wander beyond the rim; the picture reaches PLANNING_RIM.
    const frag = planning.PLANNING_FRAGMENT;
    expect(frag).toContain('c = mix(c, uMist, rimMist(p));');
    const m = /smoothstep\(([\d.]+), ([\d.]+), d\);\n}/.exec(frag);
    const w = /- 0\.5\) \* ([\d.]+);/.exec(frag);
    expect(m && w).toBeTruthy();
    if (!m || !w) return;
    expect(Number(m[2]) + Number(w[1]) / 2).toBeLessThan(planning.PLANNING_RIM);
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

