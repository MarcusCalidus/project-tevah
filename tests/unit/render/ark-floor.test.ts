/**
 * The ark's floors keep close round their tone (step 26n). The kit lays the hull's bottom and each deck in courses cut into
 * pieces, each piece with a tone of its own from a wide spread, so the same pattern of light and dark pieces stood out bay after
 * bay along the open hull (the sweep of 2026-12-15). When the kit loads, src/render/arkfloor.ts sets each piece's tone close
 * round its floor's mean, two pieces side by side never in one tone; the floor's mean stays the kit's, which the low-detail
 * files draw as one tone.
 *
 * Their grain (step 27): the texture ran on from piece to piece in metres, so with the tones even its tile of
 * about a metre showed every metre along a course and in step from course to course. Each piece's texture now
 * slides by a length of its own (arkfloor.ts shiftGrain).
 */
import { describe, expect, it } from 'vitest';
import type { BufferGeometry, Mesh, Material, Object3D } from 'three';
import { GRAIN_SHIFT, floorNeighbours, floorPieces, floorTop, pieceTone } from '../../../src/render/arkfloor.ts';
import type { FloorPiece } from '../../../src/render/arkfloor.ts';
import { arkLayer, kitFile } from './ark-files.ts';

const lum = (c: readonly number[]): number => 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);

/** The pieces of a floor (its plank geometries) with their tone and area. */
function floor(geos: readonly BufferGeometry[]): { lum: number; area: number }[] {
  const top = floorTop(geos[0] as BufferGeometry) as number;
  return geos.flatMap((g) => floorPieces(g, top)).map((p) => ({ lum: lum(pieceTone(p)), area: (p.x1 - p.x0) * (p.z1 - p.z0) }));
}

const mean = (ps: readonly { lum: number; area: number }[]): number => ps.reduce((a, p) => a + p.lum * p.area, 0) / ps.reduce((a, p) => a + p.area, 0);

/** The plank geometries of nodes in a kit file as it stands on disk (before the layer touches it). */
function raw(scene: Object3D, nodes: readonly string[]): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  for (const node of nodes) {
    scene.getObjectByName(node)?.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && (m.material as Material).name === 'wood_adzed') out.push(m.geometry as BufferGeometry);
    });
  }
  return out;
}

describe("the ark's floors", () => {
  it('keep every piece within 8 % of the floor mean the kit gives, in both kinds of bay and mirrored', async () => {
    const layer = await arkLayer('high');
    const floors = [['frame_1'], ['deck1_1', 'deck1_2'], ['deck2_1', 'deck2_2'], ['deck3_1', 'deck3_2']];
    const bad: string[] = [];
    for (const [file, disk] of [['mid', 'ark_bay_mid'], ['end', 'ark_bay_end']] as const) {
      const scene = await kitFile(disk);
      if (!scene) throw new Error(`no ${disk}`);
      for (const nodes of floors) {
        const kit = floor(raw(scene, nodes));
        expect(kit.length, `${file} ${nodes.join('+')}: pieces in the kit`).toBeGreaterThanOrEqual(40);
        for (const side of [file, `${file}~`]) {
          const geos = nodes.flatMap((n) => layer.kitNode(side, n).filter((p) => p.material === 'wood_adzed').map((p) => p.geometry));
          const ps = floor(geos);
          expect(ps.length, `${side} ${nodes.join('+')}: pieces`).toBe(kit.length);
          const m = mean(ps);
          expect(Math.abs(m / mean(kit) - 1), `${side} ${nodes.join('+')}: the floor's mean`).toBeLessThan(0.01);
          for (const p of ps) if (Math.abs(p.lum / m - 1) > 0.08) bad.push(`${side} ${nodes.join('+')}: a piece ${((p.lum / m - 1) * 100).toFixed(1)} % off the mean`);
        }
      }
    }
    expect(bad.slice(0, 10), `${bad.length} pieces`).toEqual([]);
  });

  it('were spread wide in the kit (what this keeps from coming back)', async () => {
    const scene = await kitFile('ark_bay_mid');
    if (!scene) throw new Error('no ark_bay_mid');
    const ps = floor(raw(scene, ['deck1_1', 'deck1_2']));
    const m = mean(ps);
    expect(Math.max(...ps.map((p) => Math.abs(p.lum / m - 1)))).toBeGreaterThan(0.15);
  });

  it("slide each piece's grain by a length of its own, so the texture's tile does not line up from piece to piece", async () => {
    const layer = await arkLayer('high');
    // Where a piece's texture starts in its tile, along the grain (v) and across (u): the uv of its corner nearest the node's origin, less the kit's.
    const phase = (p: FloorPiece, raw: FloorPiece): [number, number] => {
      const uv = p.geo.getAttribute('uv');
      const ru = raw.geo.getAttribute('uv');
      const i = p.vertices[0] as number;
      const j = raw.vertices[0] as number;
      return [uv.getX(i) - ru.getX(j), uv.getY(i) - ru.getY(j)];
    };
    const scene = await kitFile('ark_bay_mid');
    if (!scene) throw new Error('no ark_bay_mid');
    const same: string[] = [];
    let pairs = 0;
    for (const nodes of [['frame_1'], ['deck1_1', 'deck1_2'], ['deck2_1', 'deck2_2']]) {
      const geos = nodes.flatMap((n) => layer.kitNode('mid', n).filter((p) => p.material === 'wood_adzed').map((p) => p.geometry));
      const top = floorTop(geos[0] as BufferGeometry) as number;
      const ps = geos.flatMap((g) => floorPieces(g, top));
      const rawGeos = raw(scene, nodes);
      const kit = rawGeos.flatMap((g) => floorPieces(g, top));
      const key = (p: FloorPiece): string => [p.x0, p.x1, p.z0, p.z1].map((q) => Math.round(q * 100)).join(',');
      const byKey = new Map(kit.map((p) => [key(p), p]));
      const shift = ps.map((p) => {
        const r = byKey.get(key(p));
        if (!r) throw new Error(`no piece ${key(p)} in the kit`);
        const s = phase(p, r);
        // Every vertex of the piece slides alike: the texture is not stretched.
        const uv = p.geo.getAttribute('uv');
        const ru = r.geo.getAttribute('uv');
        p.vertices.forEach((v, k) => {
          const w = r.vertices[k] as number;
          expect(uv.getX(v) - ru.getX(w)).toBeCloseTo(s[0], 4);
          expect(uv.getY(v) - ru.getY(w)).toBeCloseTo(s[1], 4);
        });
        expect(Math.max(Math.abs(s[0]), Math.abs(s[1]))).toBeLessThanOrEqual(GRAIN_SHIFT);
        return s;
      });
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          if (!floorNeighbours(ps[i] as FloorPiece, ps[j] as FloorPiece)) continue;
          pairs++;
          const d = Math.hypot((shift[i] as number[])[0]! - (shift[j] as number[])[0]!, (shift[i] as number[])[1]! - (shift[j] as number[])[1]!);
          if (d < 0.1) same.push(`${nodes.join('+')}: two neighbours slid within ${d.toFixed(3)} m of each other`);
        }
      }
    }
    expect(pairs).toBeGreaterThan(100);
    // A few may land close by chance; most neighbours differ by a good part of a tile.
    expect(same.length / pairs, same.slice(0, 5).join('; ')).toBeLessThan(0.05);
  });
});
