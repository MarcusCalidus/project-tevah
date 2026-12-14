import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Step 26f (owed from step 26d): the low-detail bays (`ark_bay_mid_lod1`, `ark_bay_end_lod1`,
 * tools/blender/models_ark_lod.py) gave each laid part of a deck a tone of its own, and the 0.93 m strip
 * at the west end of a bay's second part (`deck<k>_2`) came out darker (luma about 0.29 against 0.37):
 * with a deck laid whole, a faint line at every bay border at the middle and far zooms, a ladder of tone.
 * Read from the built files: the top faces of each deck's floor lie within a small band of tone inside a
 * middle bay and east of the entrance's ramp in the end bay (the plank's own variation, about 7 % either
 * way, and the shade baked in), and in a middle bay the west strip's mean tone is within 8 % of the
 * rest's. Round 2: tools/blender/ark_build.py `bake` pulled a floor's corners at a bay border only 1 cm
 * off the wall (a rule made for the walls' own corners), and they came out dark, a line across the deck
 * at every border; the floors are left out of that rule now, and the corners on a border lie in the same
 * band as the bay's middle third, their mean within 8 % of it.
 */

interface Glb {
  nodes: { name: string; mesh?: number; translation?: number[] }[];
  meshes: { primitives: { indices: number; attributes: Record<string, number> }[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

/** The top faces' corners of each node whose name starts with `deck`: x (along the bay), z (across) and the colour's luma, per node. */
function deckTops(file: string): Map<string, { x: number; z: number; luma: number }[]> {
  const b = readFileSync(join('assets', 'models', `${file}.glb`));
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as Glb;
  const bin = b.subarray(20 + len + 8);
  const read = (ai: number, i: number, k: number): number => {
    const a = json.accessors[ai];
    if (!a) throw new Error('no accessor');
    const v = json.bufferViews[a.bufferView];
    const size = a.componentType === 5126 ? 4 : a.componentType === 5123 ? 2 : 1;
    const n = a.type === 'VEC4' ? 4 : a.type === 'VEC3' ? 3 : a.type === 'VEC2' ? 2 : 1;
    const stride = v?.byteStride ?? size * n;
    const at = (v?.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * stride + k * size;
    if (a.componentType === 5126) return bin.readFloatLE(at);
    if (a.componentType === 5123) return bin.readUInt16LE(at) / 65535;
    return bin.readUInt8(at) / 255;
  };
  const index = (ai: number, i: number): number => {
    const a = json.accessors[ai];
    if (!a) throw new Error('no accessor');
    const at = (json.bufferViews[a.bufferView]?.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return a.componentType === 5125 ? bin.readUInt32LE(at + i * 4) : bin.readUInt16LE(at + i * 2);
  };
  const out = new Map<string, { x: number; z: number; luma: number }[]>();
  for (const node of json.nodes) {
    if (node.mesh === undefined || !node.name.startsWith('deck')) continue;
    const list: { x: number; z: number; luma: number }[] = [];
    for (const prim of json.meshes[node.mesh]?.primitives ?? []) {
      const P = prim.attributes.POSITION as number;
      const C = prim.attributes.COLOR_0;
      if (C === undefined) continue;
      const count = json.accessors[prim.indices]?.count ?? 0;
      for (let t = 0; t + 2 < count; t += 3) {
        const v = [index(prim.indices, t), index(prim.indices, t + 1), index(prim.indices, t + 2)];
        const p = v.map((i) => [read(P, i, 0), read(P, i, 1), read(P, i, 2)]) as [number, number, number][];
        const [a, c, d] = p as [[number, number, number], [number, number, number], [number, number, number]];
        const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
        const ny = (u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number);
        const nl = Math.hypot((u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number), ny, (u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number));
        if (nl < 1e-9 || ny / nl < 0.99) continue;
        for (const i of v) {
          const luma = 0.2126 * read(C, i, 0) + 0.7152 * read(C, i, 1) + 0.0722 * read(C, i, 2);
          list.push({ x: read(P, i, 0), z: read(P, i, 2), luma });
        }
      }
    }
    out.set(node.name, list);
  }
  return out;
}

const mean = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);

/** Half a bay (metres): a bay border lies at ±BAY_HALF in a bay's frame. */
const BAY_HALF = 11.125 / 2;
/** A vertex on a bay border (or, in the end bay, by the end wall): the bake's shade there is ark_build.py's, not the tone's. */
const onBorder = (x: number): boolean => Math.abs(Math.abs(x) - BAY_HALF) < 0.01;
/** In the end bay only east of its middle counts: the ramp's opening (decks 2 to 4) and the end wall shade the rest. */
const counted = (file: string, x: number): boolean => !file.includes('end') || x > 0.5;

describe('the low-detail decks are one tone across a bay (models_ark_lod.py)', () => {
  const files = ['ark_bay_mid_lod1', 'ark_bay_end_lod1'];
  const tops = new Map(files.map((f) => [f, deckTops(f)]));
  for (const k of [1, 2, 3, 4]) {
    it(`deck ${k}: one tone inside a middle bay (within 1.1 from darkest to lightest), the same east of the entrance's ramp in the end bay, and the west strip of its second part within 8 % of the rest`, () => {
      const inner: number[] = [];
      for (const [file, t] of tops) {
        for (const [name, list] of t) {
          if (!name.startsWith(`deck${k}_`)) continue;
          for (const q of list) if (counted(file, q.x)) inner.push(q.luma);
        }
      }
      expect(inner.length).toBeGreaterThan(0);
      const lo = Math.min(...inner);
      const hi = Math.max(...inner);
      expect(hi / lo, `deck ${k}: luma inside the bays ${lo.toFixed(3)} to ${hi.toFixed(3)}`).toBeLessThanOrEqual(1.1);
      const mid = tops.get('ark_bay_mid_lod1') as Map<string, { x: number; luma: number }[]>;
      // The west strip of deck<k>_2: west of the node's middle (development.md, "A deck is laid bay by bay").
      const strip = (mid.get(`deck${k}_2`) ?? []).filter((q) => q.x < 0).map((q) => q.luma);
      const rest = [...(mid.get(`deck${k}_1`) ?? []), ...(mid.get(`deck${k}_2`) ?? []).filter((q) => q.x >= 0)].map((q) => q.luma);
      expect(strip.length).toBeGreaterThan(0);
      expect(1 - mean(strip) / mean(rest), `deck ${k}: west strip ${mean(strip).toFixed(3)}, rest ${mean(rest).toFixed(3)}`).toBeLessThanOrEqual(0.08);
      // Across a bay border: the floor's corners on the border (by the walls too) against the bay's middle third, in both files.
      for (const [file, t] of tops) {
        const all = [...t].filter(([name]) => name.startsWith(`deck${k}_`)).flatMap(([, list]) => list).filter((q) => counted(file, q.x));
        const border = all.filter((q) => onBorder(q.x)).map((q) => q.luma);
        const middle = all.filter((q) => Math.abs(q.x) < BAY_HALF / 3).map((q) => q.luma);
        if (file.includes('mid')) expect(border.length).toBeGreaterThan(0);
        if (border.length === 0) continue;
        expect(Math.max(...middle, ...border) / Math.min(...middle, ...border), `deck ${k}, ${file}: border ${Math.min(...border).toFixed(3)} to ${Math.max(...border).toFixed(3)}, middle ${Math.min(...middle).toFixed(3)} to ${Math.max(...middle).toFixed(3)}`).toBeLessThanOrEqual(1.1);
        expect(Math.abs(1 - mean(border) / mean(middle)), `deck ${k}, ${file}: border ${mean(border).toFixed(3)}, middle ${mean(middle).toFixed(3)}`).toBeLessThanOrEqual(0.08);
      }
    });
  }
});
