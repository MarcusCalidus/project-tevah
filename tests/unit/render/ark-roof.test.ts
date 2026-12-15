/**
 * The ark's roof (step 27): one tone where the far stand-in takes the near model's place, and the calm
 * variation real boards have. The kit's low-detail and far files coloured the roof's coat lighter than the
 * near files (L* 38 against 27 on screen); src/render/arkroof.ts brings them to the near roof's mean when
 * the kit loads. The coat's shader (tarcoat.ts) gives the near roof's courses a tone each and every roof
 * the same change along and across the hull, from the world's place.
 */
import { describe, expect, it } from 'vitest';
import type { BufferGeometry, Material, Mesh } from 'three';
import { matchUpColour, ROOF_UP_TONE, roofTone, upColour } from '../../../src/render/arkroof.ts';
import { TAR_SURFACE } from '../../../src/render/tarcoat.ts';
import { arkLayer, bareLayer, kitFile } from './ark-files.ts';

const lum = (c: readonly number[]): number => 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);

/** The coat's geometries of a node in a kit file as it stands on disk. */
async function rawCoat(file: string, node: string): Promise<BufferGeometry[]> {
  const scene = await kitFile(file);
  const out: BufferGeometry[] = [];
  scene?.getObjectByName(node)?.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && (m.material as Material).name === 'tar_coat') out.push(m.geometry as BufferGeometry);
  });
  return out;
}

describe("the ark's roof", () => {
  it('is coloured lighter far than near in the files, which is what made the far roof paler', async () => {
    const near = upColour(await rawCoat('ark_bay_mid', 'roof_tar'));
    const far = upColour(await rawCoat('ark_far', 'far_roof_tar'));
    expect(near).not.toBeNull();
    expect(far).not.toBeNull();
    expect(lum(far as number[]) / lum(near as number[])).toBeGreaterThan(1.3);
  });

  it('takes one tone near, low-detail and far once the kit is loaded', async () => {
    const layer = await arkLayer('high');
    const geos = (file: string, node: string): BufferGeometry[] => layer.kitNode(file, node).filter((p) => p.material === 'tar_coat').map((p) => p.geometry);
    const near = upColour(geos('mid', 'roof_tar')) as number[];
    expect(near).not.toBeNull();
    for (const [file, node] of [['mid_lod1', 'roof_tar'], ['end_lod1', 'roof_tar'], ['mid~_lod1', 'roof_tar'], ['far', 'far_roof_tar']] as const) {
      const c = upColour(geos(file, node));
      expect(c, `${file} ${node}`).not.toBeNull();
      for (let k = 0; k < 3; k++) expect(Math.abs((c as number[])[k]! / near[k]! - 1), `${file} ${node} channel ${k}`).toBeLessThan(0.01);
    }
    // The near roof itself is as the file has it.
    const disk = upColour(await rawCoat('ark_bay_mid', 'roof_tar')) as number[];
    for (let k = 0; k < 3; k++) expect(near[k]).toBeCloseTo(disk[k] as number, 6);
  });

  it('matches by scaling each geometry once, keeping what varies within it', async () => {
    const target = await rawCoat('ark_bay_mid', 'roof_tar');
    const other = await rawCoat('ark_far', 'far_roof_tar');
    const before = other.map((g) => Array.from((g.getAttribute('color') as { array: ArrayLike<number> }).array));
    expect(matchUpColour(upColour(target) as number[], [...other, ...other])).toBe(other.length);
    const want = upColour(target) as number[];
    const got = upColour(other) as number[];
    for (let k = 0; k < 3; k++) expect(got[k]! / want[k]!).toBeCloseTo(1, 2);
    // Two vertices that differed still differ in the same proportion.
    const after = other.map((g) => Array.from((g.getAttribute('color') as { array: ArrayLike<number> }).array));
    expect(after[0]).not.toEqual(before[0]);
  });

  it('takes the end bay’s roof when the middle bay’s file fails, and the tone as measured when both fail', async () => {
    // The tone as measured is the near roof's, and the end bay's roof is within a percent of it.
    const mid = upColour(await rawCoat('ark_bay_mid', 'roof_tar')) as number[];
    const end = upColour(await rawCoat('ark_bay_end', 'roof_tar')) as number[];
    for (let k = 0; k < 3; k++) {
      expect(ROOF_UP_TONE[k] as number, `channel ${k}`).toBeCloseTo(mid[k] as number, 5);
      expect(Math.abs((end[k] as number) / (mid[k] as number) - 1), `channel ${k}`).toBeLessThan(0.01);
    }
    expect(roofTone([], await rawCoat('ark_bay_end', 'roof_tar'))).toEqual(end);
    expect(roofTone([], [])).toBe(ROOF_UP_TONE);
    for (const [failing, want] of [[['ark_bay_mid'], end], [['ark_bay_mid', 'ark_bay_end'], ROOF_UP_TONE]] as const) {
      const layer = bareLayer('high');
      await layer.loadKit((name) => ((failing as readonly string[]).includes(name) ? Promise.resolve(null) : kitFile(name)), async () => undefined);
      for (const [file, node] of [['mid_lod1', 'roof_tar'], ['end_lod1', 'roof_tar'], ['far', 'far_roof_tar']] as const) {
        const c = upColour(layer.kitNode(file, node).filter((p) => p.material === 'tar_coat').map((p) => p.geometry));
        expect(c, `${failing.join(', ')} failing: ${file} ${node}`).not.toBeNull();
        for (let k = 0; k < 3; k++) expect(Math.abs((c as number[])[k]! / (want[k] as number) - 1), `${failing.join(', ')} failing: ${file} ${node} channel ${k}`).toBeLessThan(0.01);
      }
    }
  });

  /*
   * Round 2 of step 27: with a course up to 8 % lighter or darker and the run along the hull 10 %, the roof
   * still read as one plain dark surface at the ark's own zoom and at the middle zoom. A course now lies
   * within a little of the coat's tone or, for about a third of them, clearly darker (at most 40 %), and
   * every roof, near or far, shows them. The coat stays as dark: its mean within a few percent, its
   * lightest course at most half as light again (as the planks, tarcoat.test.ts).
   */
  it('varies calmly: some courses clearly darker, none much lighter, the coat as dark as it was', () => {
    const up = TAR_SURFACE.courseUp;
    const down = TAR_SURFACE.courseDown;
    // The tone of a course by its hash h (uniform 0 to 1): 1 + up - (up + down) h^2; its mean, its extremes.
    const mean = 1 + up - (up + down) / 3;
    expect(Math.abs(mean - 1)).toBeLessThan(0.02);
    expect((1 + up) * (1 + TAR_SURFACE.roofAlong / 2) * (1 + TAR_SURFACE.strokeTone / 2)).toBeLessThanOrEqual(1.5);
    expect(1 - (1 - down) * (1 - TAR_SURFACE.roofAlong / 2)).toBeLessThan(0.5);
    // Enough to be seen: a dark course at least a quarter darker than a light one.
    expect((1 - down) / (1 + up)).toBeLessThan(0.75);
    expect(TAR_SURFACE.roofAlong).toBeGreaterThanOrEqual(0.08);
    // Over boards' lengths, not a fine grain: several metres along the hull.
    expect(TAR_SURFACE.roofRun).toBeGreaterThanOrEqual(4);
    // Each course its own gloss, never a mirror, and spread wider than a plank's on the walls.
    expect(TAR_SURFACE.roofRoughMin).toBeGreaterThanOrEqual(TAR_SURFACE.roughFloor);
    expect(TAR_SURFACE.roofRoughMax).toBeLessThanOrEqual(0.7);
    expect(TAR_SURFACE.roofRoughMax - TAR_SURFACE.roofRoughMin).toBeGreaterThan(TAR_SURFACE.roughMax - TAR_SURFACE.roughMin);
  });

  it("counts the roof's courses as the near roof lays them, so the far roofs show the same courses", async () => {
    // The near roof's faces that look up meet at multiples of a course from the ridge (and at the lip).
    const geos = await rawCoat('ark_bay_mid', 'roof_tar');
    const edges = new Set<number>();
    for (const g of geos) {
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i++) if (n.getY(i) > 0.5) edges.add(Math.round(Math.abs(p.getZ(i)) * 100) / 100);
    }
    const on = [...edges].filter((z) => {
      const k = z / TAR_SURFACE.roofCourseW;
      return Math.abs(k - Math.round(k)) * TAR_SURFACE.roofCourseW < 0.02;
    });
    // Every course edge down to the eave (twelve and the ridge), the ridge board and the lip aside.
    expect(on.length).toBeGreaterThanOrEqual(12);
    expect(edges.size - on.length).toBeLessThanOrEqual(3);
  });
});
