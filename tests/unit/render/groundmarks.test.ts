import type { BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { riverCourse } from '../../../src/art/placement.ts';
import { hexAtPoint, hexCentre, mapRect, sceneOfMm, unitsOfMm } from '../../../src/render/coords.ts';
import { shownAt } from '../../../src/render/explored.ts';
import {
  AIM_DIAMOND,
  diamondSize,
  diamondTriangles,
  FADE_TIME,
  GAP_MIN,
  GroundMarks,
  HEAVIER,
  MEMBER_DIAMOND,
  SEE_THROUGH_PX,
  seeThrough,
  STROKE_MIN,
  WANDER_MAX,
  WANDER_MIN,
  WIDE_MIN,
  ZONE_HALF_WIDTH,
  zoneGround,
  zonePlan,
  zoneSeed,
  zoneStrokes,
  zoneWander,
} from '../../../src/render/groundmarks.ts';
import type { GroundPoint } from '../../../src/render/groundmarks.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { demoMarks } from '../../../src/render/marks-demo.ts';
import { pathShape } from '../../../src/render/marks.ts';
import { tone } from '../../../src/render/standins.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';

const map = getMap();
const r = mapRect(map);
const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.25);
const TAU = Math.PI * 2;
const everywhere = (): boolean => true;

afterEach(() => {
  vi.restoreAllMocks();
});

/** The points of a triangle list (x, z pairs). */
function points(tris: ArrayLike<number>): GroundPoint[] {
  const out: GroundPoint[] = [];
  for (let i = 0; i + 1 < tris.length; i += 2) out.push({ x: tris[i] as number, z: tris[i + 1] as number });
  return out;
}

/** Whether point p lies inside triangle abc (strictly). */
function inside(p: GroundPoint, a: GroundPoint, b: GroundPoint, c: GroundPoint): boolean {
  const s = (u: GroundPoint, v: GroundPoint, w: GroundPoint): number => (v.x - u.x) * (w.z - u.z) - (v.z - u.z) * (w.x - u.x);
  const d1 = s(p, a, b);
  const d2 = s(p, b, c);
  const d3 = s(p, c, a);
  return (d1 > 1e-12 && d2 > 1e-12 && d3 > 1e-12) || (d1 < -1e-12 && d2 < -1e-12 && d3 < -1e-12);
}

/** Whether segments ab and cd cross (properly or touching). */
function crosses(a: GroundPoint, b: GroundPoint, c: GroundPoint, d: GroundPoint): boolean {
  const o = (p: GroundPoint, q: GroundPoint, s: GroundPoint): number => Math.sign((q.x - p.x) * (s.z - p.z) - (q.z - p.z) * (s.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

describe('the member mark and the aim mark', () => {
  it('are hollow diamonds: four sides between an outer and an inner diamond, a corner towards the view at every yaw, the middle open', () => {
    for (const spec of [MEMBER_DIAMOND, AIM_DIAMOND]) {
      for (const yaw of [0, Math.PI / 4, Math.PI / 2, 1.1, Math.PI, (3 * Math.PI) / 2]) {
        const cx = 3.2;
        const cz = 5.7;
        const pts = points(diamondTriangles(cx, cz, spec.radius, spec.width, yaw));
        const ro = spec.radius + (spec.width / 2) * Math.SQRT2;
        const ri = spec.radius - (spec.width / 2) * Math.SQRT2;
        // In the view's frame (across, along) every vertex lies on the outer or the inner diamond: |u| + |v| is ro or ri.
        const ax = Math.cos(yaw);
        const az = Math.sin(yaw);
        const fx = Math.sin(yaw);
        const fz = -Math.cos(yaw);
        const corners = new Set<string>();
        for (const p of pts) {
          const u = (p.x - cx) * ax + (p.z - cz) * az;
          const v = (p.x - cx) * fx + (p.z - cz) * fz;
          const l1 = Math.abs(u) + Math.abs(v);
          expect(Math.min(Math.abs(l1 - ro), Math.abs(l1 - ri))).toBeLessThan(1e-9);
          if (Math.abs(l1 - ro) < 1e-9 && (Math.abs(u) < 1e-9 || Math.abs(v) < 1e-9)) corners.add(`${Math.sign(Math.round(u * 1e6))},${Math.sign(Math.round(v * 1e6))}`);
        }
        // The four outer corners lie across and along the view: a diamond on screen, never a square.
        expect([...corners].sort()).toEqual(['-1,0', '0,-1', '0,1', '1,0']);
        // Open middle: the inner diamond is well over half the size, and no triangle covers the middle or a point near it.
        expect(ri).toBeGreaterThan(spec.radius * 0.5);
        for (let i = 0; i < pts.length; i += 3) {
          for (const q of [
            { x: cx, z: cz },
            { x: cx + ri * 0.5 * ax, z: cz + ri * 0.5 * az },
            { x: cx + ri * 0.5 * fx, z: cz + ri * 0.5 * fz },
          ]) {
            expect(inside(q, pts[i] as GroundPoint, pts[i + 1] as GroundPoint, pts[i + 2] as GroundPoint)).toBe(false);
          }
        }
      }
    }
  });

  it('the aim mark is the path end’s diamond: as big, with as heavy a line (marks.ts pathShape)', () => {
    // pathShape of one hex is its end diamond alone: a band of the line's width round the corners at the radius.
    const end = points(pathShape(map, [map.home], 0.022).tris);
    const c = hexCentre(map, map.home);
    const reach = Math.max(...end.map((p) => Math.max(Math.abs(p.x - c.x), Math.abs(p.z - c.z))));
    const least = Math.min(...end.map((p) => Math.abs(p.x - c.x) + Math.abs(p.z - c.z)));
    expect(reach).toBeCloseTo(AIM_DIAMOND.radius + AIM_DIAMOND.width / 2, 9);
    expect(reach - least).toBeGreaterThan(AIM_DIAMOND.width * 0.9);
  });

  it(`the member’s line is at least ${HEAVIER} times as heavy as the aim’s at every scale, and each keeps a least size on the screen`, () => {
    expect(MEMBER_DIAMOND.width / AIM_DIAMOND.width).toBeGreaterThanOrEqual(HEAVIER);
    expect(MEMBER_DIAMOND.minWidthPx / AIM_DIAMOND.minWidthPx).toBeGreaterThanOrEqual(HEAVIER - 1e-9);
    for (let ppu = 5; ppu <= 3000; ppu *= 1.07) {
      const m = diamondSize(MEMBER_DIAMOND, ppu);
      const a = diamondSize(AIM_DIAMOND, ppu);
      expect(m.width / a.width).toBeGreaterThanOrEqual(HEAVIER - 1e-9);
      // Never a speck: at least 9 px from the middle to a corner, and a line of at least 1.6 px (the aim) and 2.6 px (the member).
      expect(m.radius * ppu).toBeGreaterThanOrEqual(9 - 1e-9);
      expect(a.radius * ppu).toBeGreaterThanOrEqual(9 - 1e-9);
      expect(a.width * ppu).toBeGreaterThanOrEqual(1.6 - 1e-9);
      expect(m.width * ppu).toBeGreaterThanOrEqual(2.6 - 1e-9);
      // Still hollow at every scale.
      expect(m.radius - (m.width / 2) * Math.SQRT2).toBeGreaterThan(m.radius * 0.5);
    }
  });

  it('are drawn in two colours of the palette: the household’s terracotta for the member, the paper tone of a path’s end for the aim', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    const colour = (m: Mesh): string => (m.material as MeshBasicMaterial).color.getHexString();
    expect(colour(marks.parts.member.draped)).toBe(tone('household', 'base').getHexString());
    expect(colour(marks.parts.aim.draped)).toBe(tone('paper', 'pale').getHexString());
    expect(colour(marks.parts.member.draped)).not.toBe(colour(marks.parts.aim.draped));
    marks.dispose();
  });

  it('lie on the land and follow its slope, and lie flat in the planning view', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    const c = hexCentre(map, map.home);
    marks.setMember({ x: c.x + 0.1, z: c.z });
    const pos = marks.parts.member.draped.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeCloseTo(heights.at(pos.getX(i), pos.getZ(i)) + 0.012, 6);
    const flat = marks.parts.member.flat.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < flat.count; i++) expect(flat.getY(i)).toBeCloseTo(0.002, 9);
    marks.dispose();
  });
});

describe('the seen-through forms', () => {
  it('are drawn from the middle zoom out and fade away towards the people’s scale, where a faint line across a standing figure could read as a cross', () => {
    expect(seeThrough(100)).toBe(1);
    expect(seeThrough(SEE_THROUGH_PX.full)).toBe(1);
    expect(seeThrough(350)).toBeGreaterThan(0);
    expect(seeThrough(350)).toBeLessThan(1);
    expect(seeThrough(SEE_THROUGH_PX.gone)).toBe(0);
    expect(seeThrough(866)).toBe(0);
    const marks = new GroundMarks(heights, 0, everywhere);
    const c = hexCentre(map, map.home);
    marks.setMember(c);
    marks.setZone({ centre: c, reach: 2.5, seed: 3 });
    marks.step(1, true);
    marks.setCamera(0, 150);
    expect(marks.parts.member.through.visible).toBe(true);
    expect(marks.parts.zone.through.visible).toBe(true);
    expect((marks.parts.member.through.material as MeshBasicMaterial).opacity).toBeGreaterThan(0.3);
    marks.setCamera(0, 700);
    expect(marks.parts.member.through.visible).toBe(false);
    expect(marks.parts.zone.through.visible).toBe(false);
    // The draped forms stay.
    expect(marks.parts.member.draped.visible).toBe(true);
    expect(marks.parts.zone.draped.visible).toBe(true);
    marks.dispose();
  });
});

describe('the fades', () => {
  it(`take ${FADE_TIME} s (at least 0.4) to come up and to go, for each mark, and are at once for reduced motion`, () => {
    expect(FADE_TIME).toBeGreaterThanOrEqual(0.4);
    const marks = new GroundMarks(heights, 0, everywhere);
    const c = hexCentre(map, map.home);
    marks.setMember(c);
    marks.setAim({ x: c.x + 1, z: c.z });
    marks.setZone({ centre: c, reach: 2.5, seed: 7 });
    expect(marks.state.levels).toEqual({ member: 0, zone: 0, aim: 0 });
    expect(marks.step(0.2, false)).toBe(true);
    for (const v of Object.values(marks.state.levels)) expect(v).toBeCloseTo(0.2 / FADE_TIME, 9);
    // Not up before 0.4 s.
    expect(marks.step(0.19, false)).toBe(true);
    for (const v of Object.values(marks.state.levels)) expect(v).toBeLessThan(1);
    marks.step(0.1, false);
    expect(marks.state.levels).toEqual({ member: 1, zone: 1, aim: 1 });
    expect(marks.step(0.1, false)).toBe(false);
    // Going: the same time down, and still drawn while it fades.
    marks.setMember(null);
    marks.setZone(null);
    marks.setAim(null);
    expect(marks.step(0.2, false)).toBe(true);
    for (const v of Object.values(marks.state.levels)) expect(v).toBeCloseTo(1 - 0.2 / FADE_TIME, 9);
    expect(marks.drawn).toBeGreaterThan(0);
    marks.step(0.3, false);
    expect(marks.state.levels).toEqual({ member: 0, zone: 0, aim: 0 });
    expect(marks.drawn).toBe(0);
    // Reduced motion: at once, both ways.
    marks.setMember(c);
    marks.setZone({ centre: c, reach: 2.5, seed: 7 });
    expect(marks.step(0.016, true)).toBe(false);
    expect(marks.state.levels.member).toBe(1);
    expect(marks.state.levels.zone).toBe(1);
    marks.setMember(null);
    marks.step(0.016, true);
    expect(marks.state.levels.member).toBe(0);
    marks.dispose();
  });

  it('moving the member mark (set again many times a second) keeps its fade and its geometry: it only writes the new place', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    const c = hexCentre(map, map.home);
    marks.setMember(c);
    marks.step(0.1, false);
    const level = marks.state.levels.member;
    const geometry = marks.parts.member.draped.geometry;
    const flatGeometry = marks.parts.member.flat.geometry;
    const built = marks.built;
    const before = Array.from((geometry.getAttribute('position') as BufferAttribute).array);
    for (let i = 1; i <= 30; i++) marks.setMember({ x: c.x + i * 0.004, z: c.z - i * 0.002 });
    expect(marks.state.levels.member).toBe(level);
    expect(marks.parts.member.draped.geometry).toBe(geometry);
    expect(marks.parts.member.through.geometry).toBe(geometry);
    expect(marks.parts.member.flat.geometry).toBe(flatGeometry);
    expect(marks.built).toBe(built);
    const after = Array.from((geometry.getAttribute('position') as BufferAttribute).array);
    expect(after[0]).toBeCloseTo((before[0] as number) + 0.12, 5);
    // Fully up, it stays up as it moves; so does the aim.
    marks.step(1, false);
    marks.setMember({ x: c.x, z: c.z });
    expect(marks.state.levels.member).toBe(1);
    marks.setAim(c);
    marks.step(1, false);
    marks.setAim({ x: c.x + 0.3, z: c.z });
    expect(marks.state.levels.aim).toBe(1);
    expect(marks.built).toBe(built);
    // Turning the view and zooming write into the same buffers too.
    marks.setCamera(1.2, 40);
    marks.setCamera(2.2, 400);
    expect(marks.built).toBe(built);
    expect(marks.parts.member.draped.geometry).toBe(geometry);
    marks.dispose();
  });

  it('the same zone set again changes nothing; another zone comes up from nothing', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    const c = hexCentre(map, map.home);
    marks.setZone({ centre: c, reach: 2.5, seed: 9 });
    marks.step(1, false);
    const built = marks.built;
    marks.setZone({ centre: c, reach: 2.5, seed: 9 });
    expect(marks.built).toBe(built);
    expect(marks.state.levels.zone).toBe(1);
    marks.setZone({ centre: { x: c.x + 1, z: c.z }, reach: 2.5, seed: 10 });
    expect(marks.state.levels.zone).toBe(0);
    marks.dispose();
  });
});

describe('the zone mark', () => {
  const seeds = Array.from({ length: 300 }, (_, i) => zoneSeed(100000 + i * 7919, 200000 - i * 3571));

  it('is seeded from its point alone, never from Math.random, and is the same every time', () => {
    const random = vi.spyOn(Math, 'random');
    const c = { x: 4.1, z: 6.3 };
    const a = zoneStrokes(c, 2.5, zonePlan(zoneSeed(182000, 151000)), everywhere, ZONE_HALF_WIDTH);
    const b = zoneStrokes(c, 2.5, zonePlan(zoneSeed(182000, 151000)), everywhere, ZONE_HALF_WIDTH);
    expect(b).toEqual(a);
    expect(random).not.toHaveBeenCalled();
    expect(zoneSeed(182000, 151000)).not.toBe(zoneSeed(182001, 151000));
    expect(zonePlan(zoneSeed(182000, 151000))).not.toEqual(zonePlan(zoneSeed(150000, 151000)));
  });

  it('is broken into at least five strokes with gaps between them, of unequal length (the widest at least twice the narrowest), never closed', () => {
    for (const seed of seeds) {
      const plan = zonePlan(seed);
      expect(plan.strokes.length).toBeGreaterThanOrEqual(5);
      const gaps = plan.strokes.map((s, i) => (i + 1 < plan.strokes.length ? (plan.strokes[i + 1] as readonly [number, number])[0] : TAU) - s[1]);
      expect(gaps.length).toBeGreaterThanOrEqual(5);
      for (const g of gaps) expect(g).toBeGreaterThanOrEqual(GAP_MIN * TAU - 1e-9);
      expect(Math.max(...gaps)).toBeGreaterThanOrEqual(2 * Math.min(...gaps));
      // The gap that closes the turn is wide: the outline is open.
      expect(gaps[gaps.length - 1]).toBeGreaterThanOrEqual(WIDE_MIN * TAU - 1e-9);
      // Strokes of unequal length.
      const lengths = plan.strokes.map((s) => s[1] - s[0]);
      for (const l of lengths) expect(l).toBeGreaterThanOrEqual(STROKE_MIN * TAU * 0.7 - 1e-9);
      expect(Math.max(...lengths) - Math.min(...lengths)).toBeGreaterThan(0.02 * TAU);
      // As drawn: the ends of two strokes never meet.
      const lines = zoneStrokes({ x: 0, z: 0 }, 2.5, plan, everywhere, ZONE_HALF_WIDTH);
      expect(lines.length).toBe(plan.strokes.length);
      for (let i = 0; i < lines.length; i++) {
        const end = (lines[i] as GroundPoint[])[(lines[i] as GroundPoint[]).length - 1] as GroundPoint;
        const next = (lines[(i + 1) % lines.length] as GroundPoint[])[0] as GroundPoint;
        expect(Math.hypot(end.x - next.x, end.z - next.z)).toBeGreaterThan(GAP_MIN * TAU * 2.5 * WANDER_MIN * 0.9);
      }
    }
  });

  it(`wanders: its distance from the point stays within ${WANDER_MIN} to ${WANDER_MAX} of the reach and is never constant`, () => {
    for (const seed of seeds) {
      const plan = zonePlan(seed);
      const reach = 2.5;
      const lines = zoneStrokes({ x: 1, z: 2 }, reach, plan, everywhere, ZONE_HALF_WIDTH);
      let lo = Infinity;
      let hi = -Infinity;
      for (const line of lines)
        for (const p of line) {
          const d = Math.hypot(p.x - 1, p.z - 2) / reach;
          lo = Math.min(lo, d);
          hi = Math.max(hi, d);
        }
      expect(lo).toBeGreaterThanOrEqual(WANDER_MIN);
      expect(hi).toBeLessThanOrEqual(WANDER_MAX);
      expect(hi - lo).toBeGreaterThan(0.03);
    }
  });

  it('has no two strokes that cross or touch, and no stroke that crosses itself', () => {
    const found: string[] = [];
    let pairs = 0;
    for (const seed of seeds.slice(0, 12)) {
      const lines = zoneStrokes({ x: 0, z: 0 }, 3, zonePlan(seed), everywhere, ZONE_HALF_WIDTH);
      const segs: { a: GroundPoint; b: GroundPoint; line: number; i: number }[] = [];
      lines.forEach((line, li) => {
        for (let i = 1; i < line.length; i++) segs.push({ a: line[i - 1] as GroundPoint, b: line[i] as GroundPoint, line: li, i });
      });
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i] as (typeof segs)[number];
        for (let j = i + 1; j < segs.length; j++) {
          const t = segs[j] as (typeof segs)[number];
          // Neighbours on one stroke share a point.
          if (s.line === t.line && Math.abs(s.i - t.i) <= 1) continue;
          pairs++;
          if (crosses(s.a, s.b, t.a, t.b)) found.push(`seed ${seed}: stroke ${s.line} piece ${s.i} and stroke ${t.line} piece ${t.i}`);
        }
      }
    }
    expect(pairs).toBeGreaterThan(100000);
    expect(found).toEqual([]);
  });

  /** The land an outline may not lie on, checked apart from the module's own test: off the map, hidden or in the mist's edge, the river's water, or built ground. */
  function forbidden(view: PlayerView): (x: number, z: number) => boolean {
    const rivers = riverCourse(map).rivers;
    const built = [map.home, map.ark, ...map.arkFootprint, ...map.settlements].map((h) => hexCentre(map, h));
    return (x, z) => {
      if (hexAtPoint(map, x, z) < 0 || !shownAt(map, view, x, z)) return true;
      // Within the hex of home, of the ark's ground or of a settlement (half a unit from its middle).
      if (built.some((c) => Math.hypot(c.x - x, c.z - z) < 0.5)) return true;
      for (const river of rivers) {
        for (let i = 1; i < river.length; i++) {
          const a = river[i - 1] as { x: number; y: number; width: number };
          const b = river[i] as { x: number; y: number; width: number };
          const dx = b.x - a.x;
          const dz = b.y - a.y;
          const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1)));
          if (Math.hypot(x - (a.x + dx * t), z - (a.y + dz * t)) < Math.max(a.width, b.width) / 2) return true;
        }
      }
      return false;
    };
  }

  it('is never drawn over water, hidden land, the mist’s edge, built ground (home, the ark’s ground, a settlement) or off the map, on the game’s map for zones at many places; there it simply has a gap', () => {
    for (const fixture of FIXTURES) {
      const view = playerView(fixtureState(fixture));
      const ground = zoneGround(map, view);
      const bad = forbidden(view);
      // Every explored wood and field of the map, and a point off the map's corner.
      const centres = map.hexes.filter((h) => (view.explored[h.index] ?? 0) > 0 && (h.terrain === 'forest' || h.terrain === 'field')).map((h) => hexCentre(map, h.index));
      centres.push({ x: r.x0 + 0.3, z: r.z0 + 0.3 });
      let cut = 0;
      for (const c of centres) {
        const seed = zoneSeed(c.x * 20000, c.z * 20000);
        const plan = zonePlan(seed);
        const reach = 2.5;
        const lines = zoneStrokes(c, reach, plan, ground, ZONE_HALF_WIDTH);
        const whole = zoneStrokes(c, reach, plan, everywhere, ZONE_HALF_WIDTH);
        if (lines.flat().length < whole.flat().length) cut++;
        for (const line of lines) {
          for (let i = 0; i < line.length; i++) {
            const p = line[i] as GroundPoint;
            const q = line[Math.min(line.length - 1, i + 1)] as GroundPoint;
            const o = line[Math.max(0, i - 1)] as GroundPoint;
            const tl = Math.hypot(q.x - o.x, q.z - o.z) || 1;
            const nx = -(q.z - o.z) / tl;
            const nz = (q.x - o.x) / tl;
            // The line and both edges of its band.
            for (const k of [-1, 0, 1]) expect(bad(p.x + nx * ZONE_HALF_WIDTH * k, p.z + nz * ZONE_HALF_WIDTH * k), `${fixture} at ${p.x.toFixed(3)}, ${p.z.toFixed(3)}`).toBe(false);
            // Its shape is the zone's own: a cut only leaves a gap, it never moves the line.
            const ang = Math.atan2(p.z - c.z, p.x - c.x);
            expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeCloseTo(reach * zoneWander(plan, ang), 9);
          }
        }
      }
      // The check meant something: many outlines met water, the mist or the rim.
      expect(cut, fixture).toBeGreaterThan(5);
    }
  });

  it('half in the mist and by the river (the demo zones of the fixture early): the outline has gaps there, and only there', () => {
    const view = playerView(fixtureState('early'));
    const ground = zoneGround(map, view);
    const bad = forbidden(view);
    const share = (which: 'water' | 'mist' | 'demo'): { hidden: number; drawn: number } => {
      const d = demoMarks(map, which, []);
      const c = sceneOfMm(d.zone.centre);
      const reach = unitsOfMm(d.zone.reachMm);
      const plan = zonePlan(zoneSeed(d.zone.centre.x, d.zone.centre.y));
      const whole = zoneStrokes(c, reach, plan, everywhere, ZONE_HALF_WIDTH).flat();
      const drawn = zoneStrokes(c, reach, plan, ground, ZONE_HALF_WIDTH).flat();
      for (const p of drawn) expect(bad(p.x, p.z)).toBe(false);
      return { hidden: whole.filter((p) => bad(p.x, p.z)).length / whole.length, drawn: drawn.length / whole.length };
    };
    const mist = share('mist');
    expect(mist.hidden).toBeGreaterThan(0.3);
    expect(mist.drawn).toBeGreaterThan(0.2);
    expect(mist.drawn).toBeLessThan(1 - mist.hidden);
    const water = share('water');
    expect(water.hidden).toBeGreaterThan(0.03);
    expect(water.drawn).toBeGreaterThan(0.5);
    // The wood south-west of home: its outline meets the ark's ground and the mist, and keeps a good part.
    const wood = share('demo');
    expect(wood.hidden).toBeGreaterThan(0.2);
    expect(wood.drawn).toBeGreaterThan(0.3);
  });

  it('as the marks draw it: the outline’s strokes are those of zoneStrokes for its ground, made anew only when they change', () => {
    const view = playerView(fixtureState('early'));
    const marks = new GroundMarks(heights, 0, zoneGround(map, null));
    const d = demoMarks(map, 'mist', []);
    const zone = { centre: sceneOfMm(d.zone.centre), reach: unitsOfMm(d.zone.reachMm), seed: zoneSeed(d.zone.centre.x, d.zone.centre.y) };
    marks.setZone(zone);
    const before = marks.strokes.flat().length;
    marks.refresh(zoneGround(map, view), false);
    expect(marks.strokes.flat().length).toBeGreaterThan(before);
    const built = marks.built;
    marks.refresh(zoneGround(map, view), false);
    expect(marks.built).toBe(built);
    expect(marks.state.zone?.strokes).toBe(marks.strokes.length);
    // The draped band lies on the land, its soft edges transparent and its core opaque.
    const g = marks.parts.zone.draped.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const col = g.getAttribute('color') as BufferAttribute;
    expect(col.itemSize).toBe(4);
    for (let i = 0; i < pos.count; i += 7) expect(pos.getY(i)).toBeCloseTo(heights.at(pos.getX(i), pos.getZ(i)) + 0.012, 6);
    const alphas = new Set<number>();
    for (let i = 0; i < col.count; i++) alphas.add(col.getW(i));
    expect([...alphas].sort()).toEqual([0, 1]);
    marks.dispose();
  });
});
