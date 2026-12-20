import { Color, MeshStandardMaterial, ShaderLib } from 'three';
import type { MeshBasicMaterial, WebGLProgramParametersWithUniforms } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hexAtPoint, hexCentre, mapRect, sceneOfMm, unitsOfMm } from '../../../src/render/coords.ts';
import { shownAtFor } from '../../../src/render/explored.ts';
import { FADE_TIME, GroundMarks, riverWater, washGround, zoneGround, zonePlan, zoneSeed, zoneSettled, zoneWander } from '../../../src/render/groundmarks.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { demoMarks } from '../../../src/render/marks-demo.ts';
import { patchGround, shared, ZONE_WASH_OVER_UNSAFE } from '../../../src/render/shaders.ts';
import { tone } from '../../../src/render/standins.ts';
import {
  fieldAt,
  rimReach,
  RIM_SMOOTH_DEG,
  smoothRim,
  WASH_FADE,
  WASH_RIM,
  WASH_SOFT_CELLS,
  WASH_STEP,
  WASH_STRENGTH,
  washField,
  washMask,
  washRim,
  washShare,
  washStrength,
  washedPoints,
} from '../../../src/render/zonewash.ts';
import type { WashZone } from '../../../src/render/zonewash.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';
import { THREAT_LOOKS, THREAT_WASH, UNSAFE_STRENGTH, UNSAFE_WASH } from '../../../src/art/washes.ts';

const map = getMap();
const r = mapRect(map);
const heights = HeightGrid.forMap(map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.25);
const everywhere = (): boolean => true;
const TAU = Math.PI * 2;

afterEach(() => {
  vi.restoreAllMocks();
});

/** A zone as the marks make it: the outline's settled curve on this map, smoothed. */
function zoneAt(mm: { x: number; y: number }, reachMm = 50000): WashZone {
  const centre = sceneOfMm(mm);
  const reach = unitsOfMm(reachMm);
  const plan = zoneSettled(centre, reach, zonePlan(zoneSeed(mm.x, mm.y)), map);
  return { centre, rim: smoothRim((a) => reach * zoneWander(plan, a)) };
}

describe('the wash’s rim (washRim)', () => {
  it('is full inside, eases to nothing at the outline’s curve and is nothing beyond it, never rising outwards (no ring)', () => {
    expect(washRim(0)).toBe(1);
    expect(washRim(WASH_RIM.from)).toBe(1);
    expect(washRim(1)).toBe(0);
    expect(washRim(1.4)).toBe(0);
    let last = 1;
    for (let rho = 0; rho <= 1.5; rho += 0.005) {
      const v = washRim(rho);
      expect(v).toBeLessThanOrEqual(last + 1e-12);
      last = v;
    }
    // Soft: over the last fifth of the way, no step of a hundredth of the way changes it by more than a tenth.
    expect(WASH_RIM.to - WASH_RIM.from).toBeGreaterThanOrEqual(0.15);
    for (let rho = WASH_RIM.from; rho < 1; rho += 0.01) expect(Math.abs(washRim(rho + 0.01) - washRim(rho))).toBeLessThan(0.1);
  });

  it('follows the outline’s uneven curve, so it is never a disc', () => {
    const z = zoneAt({ x: 182000, y: 151000 });
    const far: number[] = [];
    for (let i = 0; i < 72; i++) far.push(z.rim((i / 72) * TAU));
    expect(Math.max(...far) - Math.min(...far)).toBeGreaterThan(0.1 * unitsOfMm(50000));
    // At the curve itself it has gone, at 70 % of it it is full, in every direction.
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU;
      const d = z.rim(a);
      expect(washShare(z, z.centre.x + Math.cos(a) * d * 1.001, z.centre.z + Math.sin(a) * d * 1.001)).toBe(0);
      expect(washShare(z, z.centre.x + Math.cos(a) * d * 0.7, z.centre.z + Math.sin(a) * d * 0.7)).toBe(1);
    }
  });
});

describe('the smoothed rim (smoothRim)', () => {
  it('keeps a curve’s slow waves and its mean, and takes the steep sides off a step where the outline was moved off a path', () => {
    // A step out by a third over two degrees, as zoneOffWays can make it.
    const step = (a: number): number => {
      const d = ((a / TAU) * 360 + 360) % 360;
      return 2.5 * (1 + 0.1 * Math.sin(2 * a)) + (d > 60 && d < 100 ? 0.8 : 0);
    };
    const s = smoothRim(step);
    let meanRaw = 0;
    let meanSmooth = 0;
    let steepRaw = 0;
    let steepSmooth = 0;
    for (let i = 0; i < 720; i++) {
      const a = (i / 720) * TAU;
      const b = ((i + 1) / 720) * TAU;
      meanRaw += step(a) / 720;
      meanSmooth += s(a) / 720;
      steepRaw = Math.max(steepRaw, Math.abs(step(b) - step(a)));
      steepSmooth = Math.max(steepSmooth, Math.abs(s(b) - s(a)));
    }
    expect(meanSmooth).toBeCloseTo(meanRaw, 2);
    expect(steepSmooth).toBeLessThan(steepRaw / 10);
    // The step's bulge stays (smaller), the slow wave stays.
    expect(s((80 / 360) * TAU)).toBeGreaterThan(step((10 / 360) * TAU) + 0.3);
    expect(RIM_SMOOTH_DEG).toBeGreaterThan(5);
    const wave = smoothRim((a) => 2.5 * (1 + 0.1 * Math.sin(2 * a)));
    expect(wave(TAU / 8) - wave((3 * TAU) / 8)).toBeGreaterThan(0.35);
  });
});

describe('the mask of where the wash may lie (washMask)', () => {
  it('keeps clear of land it may not lie on and comes in over the soft cells, also beside a narrow strip (the river with its bank, a little wider than a cell)', () => {
    // The river's water counts with a bank of 1 m to either side (groundmarks.ts riverWater): at least a cell (2 m) and a little.
    const lo = 0.98;
    const hi = 1.12;
    const m = washMask({ x0: 0, z0: 0, x1: 2.2, z1: 1 }, (x) => !(x >= lo && x <= hi));
    const at = (x: number): number => fieldAt(m, x, 0.5);
    for (let x = 0; x <= 2.2; x += 0.005) {
      // Never on the strip, nor within half a cell of it.
      if (x >= lo - WASH_STEP / 2 && x <= hi + WASH_STEP / 2) expect(at(x), `${x}`).toBeLessThan(1e-9);
    }
    // Full again WASH_SOFT_CELLS + 1 cells beyond it, and rising in between.
    expect(at(hi + (WASH_SOFT_CELLS + 1) * WASH_STEP)).toBeCloseTo(1, 6);
    expect(at(hi + 2 * WASH_STEP)).toBeGreaterThan(0);
    expect(at(hi + 2 * WASH_STEP)).toBeLessThan(at(hi + 3 * WASH_STEP));
  });
});

describe('the wash of a zone (washField)', () => {
  it('is 0 on its border all round, full at its point, and 0 beyond the outline', () => {
    const z = zoneAt({ x: 182000, y: 151000 });
    const f = washField(z, everywhere);
    for (let i = 0; i < f.nx; i++) {
      expect(f.data[i]).toBe(0);
      expect(f.data[(f.nz - 1) * f.nx + i]).toBe(0);
    }
    for (let j = 0; j < f.nz; j++) {
      expect(f.data[j * f.nx]).toBe(0);
      expect(f.data[j * f.nx + f.nx - 1]).toBe(0);
    }
    expect(fieldAt(f, z.centre.x, z.centre.z)).toBeCloseTo(1, 6);
    for (let j = 0; j < f.nz; j++) {
      for (let i = 0; i < f.nx; i++) {
        const x = f.x0 + i * f.step;
        const zz = f.z0 + j * f.step;
        const d = Math.hypot(x - z.centre.x, zz - z.centre.z);
        if (d >= z.rim(Math.atan2(zz - z.centre.z, x - z.centre.x))) expect(f.data[j * f.nx + i]).toBe(0);
      }
    }
    expect(rimReach(z)).toBeGreaterThan(unitsOfMm(50000) * 0.9);
    // About the outline's area, measured in points.
    const area = washedPoints(f) * f.step * f.step;
    expect(area).toBeGreaterThan(Math.PI * (unitsOfMm(50000) * 0.7) ** 2);
    expect(area).toBeLessThan(Math.PI * (unitsOfMm(50000) * 1.3) ** 2);
  });

  it('lies on shown land only: never over the mist, the river or off the map (the demo zones of the fixture early), and keeps most of the shown land inside the outline', () => {
    const view = playerView(fixtureState('early'));
    const ground = zoneGround(map, view);
    const may = washGround(ground);
    const shown = shownAtFor(map, view);
    const water = riverWater(map);
    const bad = (x: number, z: number): boolean => hexAtPoint(map, x, z) < 0 || !shown(x, z) || water(x, z);
    let cut = 0;
    for (const which of ['demo', 'water', 'mist'] as const) {
      const d = demoMarks(map, which, []);
      const z = zoneAt(d.zone.centre, d.zone.reachMm);
      const f = washField(z, may);
      let inside = 0;
      let washed = 0;
      for (let j = 0; j < f.nz; j++) {
        for (let i = 0; i < f.nx; i++) {
          const x = f.x0 + i * f.step;
          const zz = f.z0 + j * f.step;
          const v = f.data[j * f.nx + i] as number;
          if (bad(x, zz)) {
            expect(v, `${which} at ${x.toFixed(2)},${zz.toFixed(2)}`).toBe(0);
            if (washShare(z, x, zz) > 0) cut++;
          } else if (washShare(z, x, zz) >= 1) {
            inside++;
            if (v > 0) washed++;
          }
        }
      }
      // Between its points too (as the shader samples it), at most a trace over land it may not lie on.
      for (let x = f.x0; x < f.x0 + f.nx * f.step; x += 0.023) {
        for (let zz = f.z0; zz < f.z0 + f.nz * f.step; zz += 0.023) if (bad(x, zz)) expect(fieldAt(f, x, zz)).toBeLessThan(0.05);
      }
      expect(washed / inside, which).toBeGreaterThan(0.75);
    }
    // The check meant something: the zones met the mist and the water.
    expect(cut).toBeGreaterThan(100);
  });

  it('lies over built ground and worn paths, where the outline has its gaps', () => {
    const view = playerView(fixtureState('early'));
    const home = hexCentre(map, map.home);
    const f = washField({ centre: home, rim: () => unitsOfMm(50000) }, washGround(zoneGround(map, view)));
    expect(fieldAt(f, home.x, home.z)).toBeCloseTo(1, 6);
    // The outline may not lie there.
    expect(zoneGround(map, view)(home.x, home.z)).toBe(false);
  });
});

describe('how strong it is', () => {
  it('is faint, fainter close up than far, paler than the threatened wash and fainter than the unsafe one', () => {
    expect(washStrength(50)).toBeCloseTo(WASH_STRENGTH.far, 9);
    expect(washStrength(2000)).toBeCloseTo(WASH_STRENGTH.close, 9);
    expect(washStrength(900)).toBeLessThan(washStrength(200));
    for (const ppu of [20, 200, 400, 900]) {
      expect(washStrength(ppu)).toBeGreaterThan(0.08);
      expect(washStrength(ppu)).toBeLessThanOrEqual(0.3);
    }
    expect(WASH_STRENGTH.flat).toBeLessThanOrEqual(0.35);
    // Fainter than either region's wash, in a tone of its own: neutral paper, not the threatened amber nor the unsafe tar.
    expect(WASH_STRENGTH.far).toBeLessThan(UNSAFE_STRENGTH / 2);
    for (const look of Object.values(THREAT_LOOKS)) expect(WASH_STRENGTH.far).toBeLessThan(look.strength / 2);
    const paper = tone('paper', 'pale');
    const chroma = (c: { r: number; g: number; b: number }): number => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
    const asColour = (rgb: number): Color => new Color(rgb);
    expect(chroma(paper)).toBeLessThan(chroma(asColour(THREAT_WASH)));
    const lum = (c: { r: number; g: number; b: number }): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    expect(lum(paper)).toBeGreaterThan(lum(asColour(UNSAFE_WASH)) + 0.5);
  });
});

describe('on the ground (the ground’s shader)', () => {
  it('is laid on the ground’s colour before it is lit, from the shared uniforms, after the region washes and fainter over an unsafe one', () => {
    const m = new MeshStandardMaterial();
    patchGround(m);
    const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {}, defines: {} } as unknown as WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, undefined as never);
    const frag = shader.fragmentShader;
    expect(frag).toContain('zoneWashAt(uZoneWashA');
    expect(frag).toContain('zoneWashAt(uZoneWashB');
    expect(frag.indexOf('uZoneWashTone, min(1.0, zw)')).toBeGreaterThan(frag.indexOf('uUnsafe, min(1.0, fld.b'));
    expect(frag.indexOf('uZoneWashTone, min(1.0, zw)')).toBeLessThan(frag.indexOf('#include <lights_fragment_begin>'));
    expect((shader.uniforms as Record<string, unknown>)['uZoneWashK']).toBe(shared.uZoneWashK);
    // Fainter over an unsafe region (its dark wash stays dark), by ZONE_WASH_OVER_UNSAFE.
    expect(ZONE_WASH_OVER_UNSAFE).toBeGreaterThan(0.2);
    expect(ZONE_WASH_OVER_UNSAFE).toBeLessThan(0.8);
    expect(frag).toContain(`zw *= 1.0 - ${ZONE_WASH_OVER_UNSAFE.toFixed(3)} * min(1.0, fld.b`);
  });
});

describe('the wash with the marks (GroundMarks)', () => {
  const home = hexCentre(map, map.home);

  it(`comes up and goes over ${WASH_FADE} s with the outline (at least 0.4), at once for reduced motion, and is gone without a zone`, () => {
    expect(WASH_FADE).toBe(FADE_TIME);
    const marks = new GroundMarks(heights, 0, everywhere);
    const wash = marks.washParts;
    expect(wash.drawn).toBe(0);
    expect(wash.onLand).toEqual([0, 0]);
    marks.setZone({ centre: home, reach: 2.5, seed: 7 });
    expect(marks.washReading.level).toBe(0);
    expect(marks.washReading.points).toBe(0);
    marks.step(0.2, false);
    expect(marks.washReading.level).toBeCloseTo(0.2 / WASH_FADE, 9);
    expect(marks.washReading.level).toBeCloseTo(marks.state.levels.zone, 9);
    expect(wash.onLand[0]).toBeCloseTo(washStrength(100) * (0.2 / WASH_FADE), 6);
    marks.step(0.19, false);
    expect(marks.washReading.level).toBeLessThan(1);
    marks.step(0.1, false);
    expect(marks.washReading.level).toBe(1);
    expect(marks.washReading.points).toBeGreaterThan(1000);
    expect(wash.drawn).toBe(1);
    marks.setZone(null);
    marks.step(0.2, false);
    expect(wash.onLand[0]).toBeCloseTo(washStrength(100) * (1 - 0.2 / WASH_FADE), 6);
    marks.step(0.3, false);
    expect(wash.drawn).toBe(0);
    expect(wash.onLand).toEqual([0, 0]);
    expect(marks.washReading.points).toBe(0);
    // Reduced motion: at once.
    marks.setZone({ centre: home, reach: 2.5, seed: 7 });
    marks.step(0.016, true);
    expect(marks.washReading.level).toBe(1);
    marks.setZone(null);
    marks.step(0.016, true);
    expect(wash.drawn).toBe(0);
    marks.dispose();
    expect(shared.uZoneWashK.value.x).toBe(0);
  });

  it('jumping to another place cross-fades: the old wash fades out over the fade while the new comes up, never stronger together than one', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    const wash = marks.washParts;
    marks.setZone({ centre: home, reach: 2.5, seed: 7 });
    marks.step(1, false);
    const full = washStrength(100);
    const first = wash.field;
    marks.setZone({ centre: { x: home.x + 1.5, z: home.z }, reach: 2.5, seed: 8 });
    expect(wash.field).not.toBe(first);
    // At once after the jump: the old one still full, the new one nothing; then each moves by the fade.
    expect(wash.onLand[1]).toBeCloseTo(full, 9);
    expect(wash.onLand[0]).toBe(0);
    for (let t = 0; t < 10; t++) {
      marks.step(0.05, false);
      const [now, old] = wash.onLand;
      expect(now + old).toBeLessThanOrEqual(full + 1e-9);
      if (t < 8) expect(old).toBeGreaterThan(0);
    }
    expect(wash.onLand[1]).toBe(0);
    expect(wash.onLand[0]).toBeCloseTo(full, 9);
    expect(wash.drawn).toBe(1);
    marks.dispose();
  });

  it('is made once a zone: the same zone again, a turn of the view, a zoom or a refresh of the same land makes no new picture', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    const wash = marks.washParts;
    marks.setZone({ centre: home, reach: 2.5, seed: 9 });
    marks.step(1, false);
    const built = wash.built;
    marks.setZone({ centre: home, reach: 2.5, seed: 9 });
    marks.setCamera(1.2, 40);
    marks.setCamera(2.2, 800);
    expect(wash.built).toBe(built);
    // The zoom changes only how strong it is laid on the land.
    expect(wash.onLand[0]).toBeCloseTo(washStrength(800), 6);
    marks.dispose();
  });

  it('in the planning view lies flat as one quad, and not on the land', () => {
    const marks = new GroundMarks(heights, 0, everywhere);
    const wash = marks.washParts;
    marks.setZone({ centre: home, reach: 2.5, seed: 9 });
    marks.step(1, false);
    const [flatA] = wash.flats;
    marks.setPlanning(1);
    expect(wash.onLand).toEqual([0, 0]);
    const shownFlat = wash.flats.filter((m) => m.visible);
    expect(shownFlat).toHaveLength(1);
    const quad = shownFlat[0] ?? flatA;
    expect(quad?.geometry.getIndex()?.count).toBe(6);
    expect((quad?.material as MeshBasicMaterial).opacity).toBeCloseTo(WASH_STRENGTH.flat, 9);
    expect((quad?.material as MeshBasicMaterial).alphaMap).toBe(wash.field);
    marks.setPlanning(0.5);
    expect(wash.onLand[0]).toBeGreaterThan(0);
    expect((quad?.material as MeshBasicMaterial).opacity).toBeCloseTo(WASH_STRENGTH.flat * 0.5, 9);
    marks.dispose();
  });

  it('is laid again when the land it may lie on changes (land explored), and is the same for the same zone and land', () => {
    const early = playerView(fixtureState('early'));
    const d = demoMarks(map, 'mist', []);
    const centre = sceneOfMm(d.zone.centre);
    const marks = new GroundMarks(heights, 0, zoneGround(map, early));
    marks.setZone({ centre, reach: unitsOfMm(d.zone.reachMm), seed: zoneSeed(d.zone.centre.x, d.zone.centre.y) });
    marks.step(1, true);
    const before = marks.washReading.points;
    const built = marks.washParts.built;
    // All the land told: the same zone washes more of it.
    const all = { ...early, explored: early.explored.map(() => 1) };
    marks.refresh(zoneGround(map, all), false);
    expect(marks.washParts.built).toBe(built + 1);
    expect(marks.washReading.points).toBeGreaterThan(before);
    // From the zone and the land alone (three.js draws its own ids from Math.random; the wash draws nothing).
    const random = vi.spyOn(Math, 'random');
    const zone = { centre, rim: smoothRim((a) => unitsOfMm(d.zone.reachMm) * zoneWander(zoneSettled(centre, unitsOfMm(d.zone.reachMm), zonePlan(zoneSeed(d.zone.centre.x, d.zone.centre.y)), map), a)) };
    const a = washField(zone, washGround(zoneGround(map, early)));
    const b = washField(zone, washGround(zoneGround(map, early)));
    expect(b.data).toEqual(a.data);
    expect(random).not.toHaveBeenCalled();
    marks.dispose();
  });
});
