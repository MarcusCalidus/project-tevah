import { Color, SRGBColorSpace } from 'three';
import type { BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { features } from '../../../src/art/features.ts';
import { MAT, newSample, PATH_WIDTH, planningColourOf } from '../../../src/art/ground.ts';
import { PLANNING_WASH_BOOST, THREAT_LOOKS, UNSAFE_GREY, UNSAFE_STRENGTH, UNSAFE_WASH } from '../../../src/art/washes.ts';
import { riverCourse } from '../../../src/art/placement.ts';
import { hexAtPoint, hexCentre, mapRect, sceneOfMm, unitsOfMm } from '../../../src/render/coords.ts';
import { shownAt } from '../../../src/render/explored.ts';
import {
  AIM_DIAMOND,
  clearOfOutline,
  DAB_GAP_MIN,
  DAB_MAX,
  DAB_MIN,
  diamondSize,
  diamondTriangles,
  FADE_TIME,
  GAP_MIN,
  GroundMarks,
  readMarks,
  HEAVIER,
  MEMBER_DIAMOND,
  SEE_THROUGH_PX,
  seeThrough,
  STROKE_MIN,
  WANDER_MAX,
  WANDER_MIN,
  WAY_ALONG_DEG,
  WAY_BESIDE,
  WIDE_MIN,
  wornWays,
  ZONE_EDGE,
  ZONE_HALF_WIDTH,
  ZONE_PX,
  zoneDabPattern,
  zoneDabs,
  zoneDrapedStrength,
  zoneGround,
  zoneHalfWidth,
  zonePlan,
  zoneSettled,
  zoneSeed,
  zoneStrokes,
  zoneWander,
} from '../../../src/render/groundmarks.ts';
import type { GroundPoint, OutlineBox } from '../../../src/render/groundmarks.ts';
import { FLAT_RIM, OUTLINE_PX, SHADOW_LIFT } from '../../../src/render/groundmarks.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { demoMarks } from '../../../src/render/marks-demo.ts';
import { pathShape } from '../../../src/render/marks.ts';
import { tone } from '../../../src/render/standins.ts';
import { FIXTURES, getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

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

describe('what a test reads of the marks (readMarks)', () => {
  it('says the levels and the strokes: none without a zone, the zone’s own with one, once the marks have come up', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    expect(readMarks(marks.state)).toEqual({ levels: { member: 0, zone: 0, aim: 0 }, zoneStrokes: 0 });
    const c = hexCentre(map, map.home);
    marks.setMember(c);
    marks.setAim(c);
    marks.setZone({ centre: c, reach: 2.5, seed: 9 });
    marks.step(1, false);
    const r = readMarks(marks.state);
    expect(r.levels).toEqual({ member: 1, zone: 1, aim: 1 });
    expect(r.zoneStrokes).toBeGreaterThanOrEqual(2);
    expect(r.zoneStrokes).toBe(marks.state.zone?.strokes);
    marks.setZone(null);
    marks.step(1, true);
    expect(readMarks(marks.state).zoneStrokes).toBe(0);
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

  it('is uneven over every quarter turn: its distance from the point varies there by at least 0.07 of the reach, so it never reads as arcs of one circle', () => {
    let least = Infinity;
    for (let seed = 1; seed <= 400; seed++) {
      const plan = zonePlan(zoneSeed(seed * 7919, seed * 104729));
      const n = 720;
      const rr: number[] = [];
      for (let i = 0; i < n; i++) rr.push(zoneWander(plan, (i / n) * TAU));
      for (let i = 0; i < n; i += 2) {
        let lo = Infinity;
        let hi = -Infinity;
        for (let j = 0; j <= n / 4; j++) {
          const v = rr[(i + j) % n] as number;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
        least = Math.min(least, hi - lo);
      }
    }
    expect(least).toBeGreaterThanOrEqual(0.07);
  });

  it(`is drawn in short, uneven dabs: none longer than ${DAB_MAX * 20} m, with gaps between them, from the same seed every time, and no dab of two strokes meets another`, () => {
    let dabsSeen = 0;
    for (const seed of seeds.slice(0, 60)) {
      const plan = zonePlan(seed);
      const c = { x: 3, z: 4 };
      const reach = 2.5;
      const pattern = zoneDabPattern(c, reach, plan);
      expect(zoneDabPattern(c, reach, plan)).toEqual(pattern);
      const lines = zoneStrokes(c, reach, plan, everywhere, ZONE_HALF_WIDTH);
      const dabs = zoneDabs(c, reach, plan, lines, pattern);
      // Every stroke is broken: several dabs each.
      expect(dabs.length).toBeGreaterThan(lines.length * 4);
      const lengths = new Set<number>();
      for (const d of dabs) {
        let len = 0;
        for (let i = 1; i < d.line.length; i++) len += Math.hypot((d.line[i] as GroundPoint).x - (d.line[i - 1] as GroundPoint).x, (d.line[i] as GroundPoint).z - (d.line[i - 1] as GroundPoint).z);
        // The longest unbroken dab (measured along it).
        expect(len).toBeLessThanOrEqual(DAB_MAX + 0.002);
        lengths.add(Math.round(len * 100));
        // On the zone's own curve.
        for (const p of d.line) expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeCloseTo(reach * zoneWander(plan, Math.atan2(p.z - c.z, p.x - c.x)), 9);
        expect(d.strength).toBeGreaterThan(0);
        expect(d.strength).toBeLessThanOrEqual(1);
      }
      // Uneven: dabs of many lengths.
      expect(lengths.size).toBeGreaterThan(4);
      // A gap of at least DAB_GAP_MIN between dabs that follow one another.
      for (let i = 1; i < dabs.length; i++) {
        const a = (dabs[i - 1] as { line: GroundPoint[] }).line;
        const b = (dabs[i] as { line: GroundPoint[] }).line;
        const end = a[a.length - 1] as GroundPoint;
        const start = b[0] as GroundPoint;
        expect(Math.hypot(start.x - end.x, start.z - end.z)).toBeGreaterThan(DAB_GAP_MIN * 0.9);
      }
      dabsSeen += dabs.length;
    }
    expect(dabsSeen).toBeGreaterThan(60 * 50);
    expect(DAB_MIN).toBeLessThan(DAB_MAX);
  });

  it('is slight: at most 9 px wide on the screen close up and 4 px far out, and fainter close up than far', () => {
    // The limits as numbers (decision 176's outline, widened in the cure round of step 24 from 3 to 7 px).
    expect(ZONE_PX).toEqual({ min: 4, max: 9 });
    expect(ZONE_HALF_WIDTH).toBe(0.017);
    // CSS pixels per world unit at 1440×900 at zoom 0, 0.53 and 1 (the planning view), and at 844×390.
    for (const [ppu, want] of [
      [866, 9],
      [219, 2 * 0.017 * 219],
      [57, 4],
      [572, 9],
      [98, 4],
      [26.7, 4],
    ] as const) {
      const px = 2 * zoneHalfWidth(ppu) * ppu;
      expect(px, `${ppu}`).toBeCloseTo(want, 6);
      expect(px).toBeLessThanOrEqual(ZONE_PX.max + 1e-9);
      expect(px).toBeGreaterThanOrEqual(ZONE_PX.min - 1e-9);
    }
    expect(zoneDrapedStrength(866)).toBeLessThan(zoneDrapedStrength(219));
    expect(zoneDrapedStrength(219)).toBeLessThanOrEqual(zoneDrapedStrength(57));
    expect(zoneDrapedStrength(866)).toBeGreaterThan(0.3);
    // As drawn: zooming in writes the band narrower into the same buffers, no new geometry.
    const marks = new GroundMarks(heights, 0, everywhere);
    const home = hexCentre(map, map.home);
    marks.setCamera(0, 219);
    marks.setZone({ centre: home, reach: 2.5, seed: 77 });
    const built = marks.built;
    marks.setCamera(0, 866);
    expect(marks.built).toBe(built);
    expect(2 * marks.zoneHalfWidth * 866).toBeCloseTo(ZONE_PX.max, 6);
    expect((marks.parts.zone.draped.material as MeshBasicMaterial).opacity).toBeLessThan(0.65);
    marks.dispose();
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

  /** The land an outline may not lie on, checked apart from the module's own test: off the map, hidden or in the mist's edge, the river's water, built ground, or a worn path. */
  function forbidden(view: PlayerView): (x: number, z: number) => boolean {
    const rivers = riverCourse(map).rivers;
    const paths = features(map).paths;
    const onPath = (x: number, z: number): boolean => {
      for (const c of paths) {
        for (let i = 1; i < c.xs.length; i++) {
          const ax = c.xs[i - 1] as number;
          const az = c.ys[i - 1] as number;
          const dx = (c.xs[i] as number) - ax;
          const dz = (c.ys[i] as number) - az;
          if (Math.abs(x - ax) > 1 || Math.abs(z - az) > 1) continue;
          const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < PATH_WIDTH / 2) return true;
        }
      }
      return false;
    };
    const built = [map.home, map.ark, ...map.arkFootprint, ...map.settlements].map((h) => hexCentre(map, h));
    return (x, z) => {
      if (hexAtPoint(map, x, z) < 0 || !shownAt(map, view, x, z)) return true;
      // Within the hex of home, of the ark's ground or of a settlement (half a unit from its middle).
      if (built.some((c) => Math.hypot(c.x - x, c.z - z) < 0.5)) return true;
      if (onPath(x, z)) return true;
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

  it('is never drawn over water, hidden land, the mist’s edge, built ground (home, the ark’s ground, a settlement), a worn path or off the map, on the game’s map for zones at many places; there it simply has a gap', () => {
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

  it('where it meets a worn path it has a gap: it never crosses one as a bar, nor runs along one as a second track', () => {
    const view = playerView(fixtureState('early'));
    const ground = zoneGround(map, view);
    const ways = wornWays(map);
    const paths = features(map).paths;
    const nearPath = (x: number, z: number): { d: number; dx: number; dz: number } => {
      let best = { d: Infinity, dx: 1, dz: 0 };
      for (const c of paths) {
        for (let i = 1; i < c.xs.length; i++) {
          const ax = c.xs[i - 1] as number;
          const az = c.ys[i - 1] as number;
          const dx = (c.xs[i] as number) - ax;
          const dz = (c.ys[i] as number) - az;
          if (Math.abs(x - ax) > 1.5 || Math.abs(z - az) > 1.5) continue;
          const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
          if (d < best.d) best = { d, dx, dz };
        }
      }
      return best;
    };
    const cosAlong = Math.cos((WAY_ALONG_DEG * Math.PI) / 180);
    let cutAtWays = 0;
    const centres = map.hexes.filter((h) => (view.explored[h.index] ?? 0) > 0 && (h.terrain === 'forest' || h.terrain === 'field')).map((h) => hexCentre(map, h.index));
    for (const [c, settle] of centres.flatMap((c) => [[c, false], [c, true]] as const)) {
      const raw = zonePlan(zoneSeed(c.x * 20000, c.z * 20000));
      // As cut, and as the marks draw it (moved off the paths it would run along, turned).
      const plan = settle ? zoneSettled(c, 2.5, raw, map) : raw;
      const lines = zoneStrokes(c, 2.5, plan, ground, ZONE_HALF_WIDTH, ways.beside);
      const without = zoneStrokes(c, 2.5, plan, zoneGround(map, view), ZONE_HALF_WIDTH);
      if (lines.flat().length < without.flat().length) cutAtWays++;
      for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1] as GroundPoint;
          const b = line[i] as GroundPoint;
          const n = nearPath(b.x, b.z);
          // Never on a path or its bank.
          expect(n.d).toBeGreaterThan(PATH_WIDTH / 2);
          // Never close beside one and running with it.
          if (n.d < WAY_BESIDE * 0.95) {
            const tx = b.x - a.x;
            const tz = b.z - a.z;
            const cos = Math.abs(tx * n.dx + tz * n.dz) / ((Math.hypot(tx, tz) || 1) * (Math.hypot(n.dx, n.dz) || 1));
            expect(cos).toBeLessThanOrEqual(cosAlong + 0.05);
          }
        }
      }
    }
    // Some outlines met a path, so the check meant something.
    expect(cutAtWays).toBeGreaterThan(3);
  });

  it('as the marks draw it, moved off the paths it would run along and turned so that its gaps fall on the land’s own cuts: no third of the turn bare where the land is open and shown', () => {
    const ways = wornWays(map);
    const bareOf = (c: GroundPoint, lines: readonly (readonly GroundPoint[])[], open: (x: number, z: number) => boolean, reach: number, plan: ReturnType<typeof zonePlan>): number => {
      // The largest stretch of the turn (degrees) with no drawn point, counting only angles where the
      // curve lies on open land.
      const on = new Array<boolean>(360).fill(false);
      for (const l of lines) for (const p of l) on[Math.floor((((Math.atan2(p.z - c.z, p.x - c.x) / (Math.PI * 2)) % 1) + 1) % 1 * 360)] = true;
      let most = 0;
      let run = 0;
      for (let i = 0; i < 720; i++) {
        const a = ((i % 360) + 0.5) * (Math.PI / 180);
        const r = reach * zoneWander(plan, a);
        if (on[i % 360] || !open(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r)) run = 0;
        else most = Math.max(most, ++run);
      }
      return most;
    };
    let raw = 0;
    let settled = 0;
    for (const name of ['early', 'midgame'] as const) {
      const view = playerView(fixtureState(name));
      const ground = zoneGround(map, view);
      for (const which of ['demo', 'water', 'mist'] as const) {
        const d = demoMarks(map, which, []);
        const c = sceneOfMm(d.zone.centre);
        const reach = unitsOfMm(d.zone.reachMm);
        const plan = zonePlan(zoneSeed(d.zone.centre.x, d.zone.centre.y));
        const done = zoneSettled(c, reach, plan, map);
        const a = zoneStrokes(c, reach, plan, ground, ZONE_HALF_WIDTH, ways.beside);
        const b = zoneStrokes(c, reach, done, ground, ZONE_HALF_WIDTH, ways.beside);
        // Open: shown land off the water and built ground (a worn path counts: running along it is what leaves an outline bare).
        const open = (x: number, z: number): boolean => ground(x, z) || ways.on(x, z);
        raw = Math.max(raw, bareOf(c, a, open, reach, plan));
        settled = Math.max(settled, bareOf(c, b, open, reach, done));
        // The marks draw the settled plan: every point of theirs on its curve, their strokes as its.
        const marks = new GroundMarks(heights, 0, ground, ways.beside);
        marks.setZone({ centre: c, reach, seed: zoneSeed(d.zone.centre.x, d.zone.centre.y) });
        for (const p of marks.strokes.flat()) expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeCloseTo(reach * zoneWander(done, Math.atan2(p.z - c.z, p.x - c.x)), 6);
        expect(Math.abs(marks.strokes.flat().length - b.flat().length)).toBeLessThan(b.flat().length * 0.05);
        marks.dispose();
      }
    }
    // The water demo on the midgame fixture left a long stretch bare as cut from the raw plan: the outline ran on a worn path and beside it.
    // (79 degrees as cut from the raw plan, 16 as settled; the wide gap alone is up to 29 degrees, WIDE_MAX.)
    expect(raw).toBeGreaterThan(70);
    expect(settled).toBeLessThan(40);
    // Moved off the paths, the curve stays within WAY_BESIDE and its margin of where the waves put it.
    for (let s = 1; s < 40; s++) {
      const c = { x: 3 + (s % 17), z: 3 + (s % 11) * 0.9 };
      const plan = zonePlan(zoneSeed(c.x * 20000, c.z * 20000));
      const done = zoneSettled(c, 2.5, plan, map);
      for (let a = 0; a < Math.PI * 2; a += 0.05) expect(Math.abs(zoneWander(done, a) - zoneWander(plan, a)) * 2.5).toBeLessThan(0.8 + 1e-9);
    }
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
    // The draped dabs lie on the land, with its normals; soft: nothing at either edge, their strength
    // falling off towards both edges and both ends, never a hard rim.
    const g = marks.parts.zone.draped.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const col = g.getAttribute('color') as BufferAttribute;
    const nor = g.getAttribute('normal') as BufferAttribute;
    expect(col.itemSize).toBe(4);
    expect(nor.count).toBe(pos.count);
    for (let i = 0; i < pos.count; i += 7) expect(pos.getY(i)).toBeCloseTo(heights.at(pos.getX(i), pos.getZ(i)) + 0.012, 6);
    for (let i = 0; i < nor.count; i += 11) expect(nor.getY(i)).toBeGreaterThan(0.5);
    // Every triangle faces up, so the light falls on its front (a face seen from behind is lit as from below, dark).
    const idx = g.getIndex() as BufferAttribute;
    for (let i = 0; i < idx.count; i += 3) {
      const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      const ux = pos.getX(b) - pos.getX(a);
      const uz = pos.getZ(b) - pos.getZ(a);
      const vx = pos.getX(c) - pos.getX(a);
      const vz = pos.getZ(c) - pos.getZ(a);
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
    }
    let middling = 0;
    for (let i = 0; i < col.count; i++) {
      const a = col.getW(i);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
      // Nine rows across: the two outer ones are clear; the next ones in are the faint darker edge.
      if (i % 9 === 0 || i % 9 === 8) expect(a).toBe(0);
      if (i % 9 === 1 || i % 9 === 7) {
        expect(a).toBeLessThanOrEqual(ZONE_EDGE.alpha + 1e-6);
        expect(col.getX(i)).toBeCloseTo(ZONE_EDGE.shade, 6);
      }
      if (i % 9 >= 2 && i % 9 <= 6) expect(col.getX(i)).toBe(1);
      if (a > 0.05 && a < 0.95) middling++;
    }
    expect(middling).toBeGreaterThan(col.count / 4);
    // Lit as the ground is, and in its shadows (looked up a little above it); the diamonds and the flat forms are not.
    const draped = marks.parts.zone.draped as Mesh;
    expect(draped.receiveShadow).toBe(true);
    expect((draped.material as { type: string }).type).toBe('MeshStandardMaterial');
    const shader = { vertexShader: 'a\n#include <shadowmap_vertex>\nb', fragmentShader: '', uniforms: {} };
    (draped.material as unknown as { onBeforeCompile(s: unknown): void }).onBeforeCompile(shader);
    expect(shader.vertexShader).toContain(`worldPosition.y += ${SHADOW_LIFT.toFixed(3)}`);
    expect((marks.parts.zone.flat.material as { type: string }).type).toBe('MeshBasicMaterial');
    expect((marks.parts.member.draped.material as { type: string }).type).toBe('MeshBasicMaterial');
    marks.dispose();
  });
});

describe('the flat diamonds and the ark’s outline in the planning view', () => {
  const box: OutlineBox = { x0: 8, z0: 6.7, x1: 14, z1: 7.35, fill: 9.5 };
  const ppu = 57;
  const px = 1 / ppu;

  /** Whether a flat diamond, drawn at q, touches the outline's line or the fill's line (with the clearance kept). */
  function touches(q: GroundPoint, extent: number, yaw: number): boolean {
    const outer = points(diamondTriangles(q.x, q.z, extent - 0.0001, 0, yaw)).slice(0);
    // The outer diamond's corners and points along its sides.
    const pts: GroundPoint[] = [];
    const ax = Math.cos(yaw);
    const az = Math.sin(yaw);
    const corners = [
      { x: q.x + extent * ax, z: q.z + extent * az },
      { x: q.x + extent * Math.sin(yaw), z: q.z - extent * Math.cos(yaw) },
      { x: q.x - extent * ax, z: q.z - extent * az },
      { x: q.x - extent * Math.sin(yaw), z: q.z + extent * Math.cos(yaw) },
    ];
    for (let k = 0; k < 4; k++) {
      const a = corners[k] as GroundPoint;
      const b = corners[(k + 1) % 4] as GroundPoint;
      for (let t = 0; t <= 1; t += 0.05) pts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
    void outer;
    const clear = (OUTLINE_PX.clear - 0.01) * px;
    const line = OUTLINE_PX.line * px;
    const isOut = pts.every((p) => p.x < box.x0 - clear || p.x > box.x1 + clear || p.z < box.z0 - clear || p.z > box.z1 + clear);
    const isIn = pts.every((p) => p.x > box.x0 + line + clear && p.x < box.x1 - line - clear && p.z > box.z0 + line + clear && p.z < box.z1 - line - clear);
    if (!isOut && !isIn) return true;
    if (isIn && box.fill !== null) {
      const side = pts.map((p) => Math.sign(p.x - box.fill!));
      if (!side.every((v) => v === side[0])) return true;
      if (pts.some((p) => Math.abs(p.x - box.fill!) < (OUTLINE_PX.fill / 2 + OUTLINE_PX.clear - 0.01) * px)) return true;
    }
    return false;
  }

  it('stand clear of the outline and of the fill’s end at the ark’s ends and along both long sides, at yaw 0, 45 and 90, moving as little as needed', () => {
    for (const spec of [MEMBER_DIAMOND, AIM_DIAMOND]) {
      const size = diamondSize(spec, ppu);
      const extent = size.radius + (size.width / 2) * Math.SQRT2;
      for (const deg of [0, 45, 90]) {
        const yaw = (deg * Math.PI) / 180;
        const places: GroundPoint[] = [];
        // Along both long sides, both ends, the corners and the fill's end, on the line and a little to either side.
        for (let x = box.x0 - 0.3; x <= box.x1 + 0.3; x += 0.05) for (const z of [box.z0, box.z1, box.z0 + 0.05, box.z1 - 0.05, box.z0 - 0.05, box.z1 + 0.05]) places.push({ x, z });
        for (let z = box.z0 - 0.3; z <= box.z1 + 0.3; z += 0.03) for (const x of [box.x0, box.x1, box.fill as number, box.x0 + 0.04, box.x1 - 0.04]) places.push({ x, z });
        for (const p of places) {
          const q = clearOfOutline(p, extent, yaw, ppu, box);
          expect(touches(q, extent, yaw), `${deg} degrees at ${p.x.toFixed(2)}, ${p.z.toFixed(2)} moved to ${q.x.toFixed(3)}, ${q.z.toFixed(3)}`).toBe(false);
          // Never further than the diamond's size and the line's width with its clearance on both sides.
          expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThanOrEqual(2 * extent + (OUTLINE_PX.line + 2 * OUTLINE_PX.clear) * px + 1e-9);
          // A diamond that is clear already stays where it is.
          if (!touches(p, extent, yaw)) expect(q).toEqual(p);
        }
      }
    }
    // Without an ark there is nothing to keep clear of.
    expect(clearOfOutline({ x: 8, z: 6.7 }, 0.2, 0, ppu, null)).toEqual({ x: 8, z: 6.7 });
  });

  it('as the marks draw it: the member’s flat diamond moves off the ark’s outline, its draped one stays at the feet', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    marks.setPlanningScale(ppu);
    marks.setOutline(box);
    const at = { x: box.x1, z: (box.z0 + box.z1) / 2 };
    marks.setMember(at);
    const flat = marks.parts.member.flat.geometry.getAttribute('position') as BufferAttribute;
    const draped = marks.parts.member.draped.geometry.getAttribute('position') as BufferAttribute;
    const middle = (a: BufferAttribute): GroundPoint => {
      let x = 0;
      let z = 0;
      for (let i = 0; i < a.count; i++) {
        x += a.getX(i);
        z += a.getZ(i);
      }
      return { x: x / a.count, z: z / a.count };
    };
    expect(middle(draped).x).toBeCloseTo(at.x, 4);
    expect(Math.abs(middle(flat).x - at.x)).toBeGreaterThan(0.05);
    marks.setOutline(null);
    expect(middle(flat).x).toBeCloseTo(at.x, 4);
    marks.dispose();
  });
});

describe('the aim’s and the member’s diamonds together', () => {
  it('cuts the outline again only when the land or the mist changed: a view’s path may refresh many times a second', () => {
    const view = playerView(fixtureState('early'));
    const marks = new GroundMarks(heights, 0, zoneGround(map, view));
    marks.setCamera(0, 219);
    marks.setZone({ centre: hexCentre(map, map.home), reach: 0.8, seed: 7 });
    const cuts = marks.cuts;
    const built = marks.built;
    for (let i = 0; i < 20; i++) marks.refresh(zoneGround(map, playerView(fixtureState('early'))), false);
    expect(marks.cuts).toBe(cuts);
    expect(marks.built).toBe(built);
    // Land explored: cut again.
    marks.refresh(zoneGround(map, playerView(fixtureState('midgame'))), false);
    expect(marks.cuts).toBe(cuts + 1);
    // The land's shape changed: cut again even with the same flags.
    marks.refresh(zoneGround(map, playerView(fixtureState('midgame'))), true);
    expect(marks.cuts).toBe(cuts + 2);
    marks.dispose();
  });

  it('the aim’s diamond fades out where it would lie on the member’s (their sides would cross at right angles), and comes back when they part', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    marks.setCamera(0, 219);
    marks.setPlanningScale(57);
    const home = hexCentre(map, map.home);
    marks.setMember(home);
    marks.setAim({ x: home.x + 0.05, z: home.z });
    marks.step(1, true);
    const aim = marks.parts.aim;
    expect(aim.draped.visible).toBe(false);
    // Shown apart, then moved onto the member's: gone at once, not over a fade (their sides would cross meanwhile).
    marks.setAim({ x: home.x + 0.6, z: home.z });
    marks.step(1, true);
    expect(aim.draped.visible).toBe(true);
    marks.setAim({ x: home.x + 0.05, z: home.z });
    expect(aim.draped.visible).toBe(false);
    expect(aim.through.visible).toBe(false);
    marks.step(0.01, false);
    expect(aim.draped.visible).toBe(false);
    marks.setAim({ x: home.x + 0.05, z: home.z });
    // Far enough apart for both forms: the draped one comes back over the fade, not at once.
    marks.setAim({ x: home.x + 0.6, z: home.z });
    marks.step(FADE_TIME / 2, false);
    const half = (aim.draped.material as MeshBasicMaterial).opacity;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(0.9);
    marks.step(FADE_TIME, false);
    expect((aim.draped.material as MeshBasicMaterial).opacity).toBeCloseTo(0.95, 6);
    // In the planning view the diamonds are larger on the land: there they still lie together.
    marks.setPlanning(1);
    marks.setAim({ x: home.x + 0.2, z: home.z });
    marks.step(1, true);
    expect(aim.flat.visible).toBe(false);
    marks.setAim({ x: home.x + 0.8, z: home.z });
    marks.step(1, true);
    expect(aim.flat.visible).toBe(true);
    marks.dispose();
  });
});

describe('the aim’s diamond in the planning view', () => {
  const Lstar = (c: { r: number; g: number; b: number }): number => {
    const y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
  };
  it('stands out from every painted tone of the planning picture, bare and under each wash: its pale line lighter by 15 L* at least, its dark rim darker by 25 at least where the line is weakest', () => {
    const out = new Uint8ClampedArray(4);
    const s = newSample();
    const line = tone('paper', 'pale');
    const rim = tone('tar', 'base');
    let weakest = Infinity;
    let rimWeakest = Infinity;
    for (const mat of Object.values(MAT)) {
      for (const look of ['bare', 'sown', 'growing', 'ripe'] as const) {
        if (look !== 'bare' && mat !== MAT.soil) continue;
        s.mat = mat;
        planningColourOf(s, () => look, out, 0);
        const c = new Color().setRGB((out[0] as number) / 255, (out[1] as number) / 255, (out[2] as number) / 255, SRGBColorSpace);
        const under = [c.clone()];
        for (const l of Object.values(THREAT_LOOKS)) under.push(c.clone().lerp(new Color(l.colour), Math.min(1, l.strength * PLANNING_WASH_BOOST)));
        const grey = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        under.push(c.clone().lerp(new Color(grey, grey, grey), Math.min(1, UNSAFE_GREY)).lerp(new Color(UNSAFE_WASH), Math.min(1, UNSAFE_STRENGTH * PLANNING_WASH_BOOST)));
        for (const g of under) {
          const d = Lstar(line) - Lstar(g);
          weakest = Math.min(weakest, d);
          // Where the line is weak (the land is pale), the rim's dark tone sets it off: drawn at its strength over the land.
          if (d < 25) rimWeakest = Math.min(rimWeakest, Lstar(g) - Lstar(g.clone().lerp(rim, FLAT_RIM.alpha)));
        }
      }
    }
    expect(weakest).toBeGreaterThan(15);
    expect(rimWeakest).toBeGreaterThan(25);
  });

  it('draws its rim as bands just outside and just inside its line, in the same mesh, and keeps them clear of the ark’s outline with it', () => {
    const marks = new GroundMarks(heights, 0, zoneGround(map, null));
    marks.setPlanning(1);
    marks.setAim({ x: 10, z: 8 });
    const g = marks.parts.aim.flat.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const col = g.getAttribute('color') as BufferAttribute;
    const n = pos.count / 3;
    const reach = (from: number): { lo: number; hi: number } => {
      let lo = Infinity;
      let hi = 0;
      for (let i = from; i < from + n; i++) {
        // The diamond's corner reach (its sides at 45° to the axes after the turn: the larger of |dx|+|dz| over √2 suffices as a measure).
        const r = Math.hypot(pos.getX(i) - 10, pos.getZ(i) - 8);
        lo = Math.min(lo, r);
        hi = Math.max(hi, r);
      }
      return { lo, hi };
    };
    const lineR = reach(0);
    const outer = reach(n);
    const inner = reach(2 * n);
    expect(outer.hi).toBeGreaterThan(lineR.hi);
    expect(inner.lo).toBeLessThan(lineR.lo);
    for (let i = 0; i < n; i++) expect(col.getW(i)).toBe(1);
    for (let i = n; i < 3 * n; i++) expect(col.getW(i)).toBeCloseTo(FLAT_RIM.alpha, 6);
    marks.dispose();
  });
});
