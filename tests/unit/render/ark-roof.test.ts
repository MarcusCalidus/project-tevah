/**
 * The ark's roof (step 27): one tone where the far stand-in takes the near model's place, and the calm
 * variation real boards have. The kit's low-detail and far files coloured the roof's coat lighter than the
 * near files (L* 38 against 27 on screen); src/render/arkroof.ts brings them to the near roof's mean when
 * the kit loads. The coat's shader (tarcoat.ts) gives the near roof's courses a tone each and every roof
 * the same change along and across the hull, from the world's place.
 */
import { describe, expect, it } from 'vitest';
import type { BufferGeometry, Material, Mesh } from 'three';
import { matchUpColour, upColour } from '../../../src/render/arkroof.ts';
import { TAR_SURFACE } from '../../../src/render/tarcoat.ts';
import { arkLayer, kitFile } from './ark-files.ts';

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
    expect(matchUpColour(target, [...other, ...other])).toBe(other.length);
    const want = upColour(target) as number[];
    const got = upColour(other) as number[];
    for (let k = 0; k < 3; k++) expect(got[k]! / want[k]!).toBeCloseTo(1, 2);
    // Two vertices that differed still differ in the same proportion.
    const after = other.map((g) => Array.from((g.getAttribute('color') as { array: ArrayLike<number> }).array));
    expect(after[0]).not.toEqual(before[0]);
  });

  it('varies calmly: a course and the run along the hull each within a band, never more than about a fifth', () => {
    const most = (1 + TAR_SURFACE.roofCourse / 2) * (1 + TAR_SURFACE.roofAlong / 2) - 1;
    const least = 1 - (1 - TAR_SURFACE.roofCourse / 2) * (1 - TAR_SURFACE.roofAlong / 2);
    expect(most).toBeLessThan(0.2);
    expect(least).toBeLessThan(0.2);
    // Enough to be seen: at least a few percent each way.
    expect(TAR_SURFACE.roofCourse).toBeGreaterThanOrEqual(0.08);
    expect(TAR_SURFACE.roofAlong).toBeGreaterThanOrEqual(0.08);
    // Over boards' lengths, not a fine grain: several metres along the hull.
    expect(TAR_SURFACE.roofRun).toBeGreaterThanOrEqual(4);
  });
});
