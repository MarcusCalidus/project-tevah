import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { siteWork } from '../../../src/art/ark.ts';
import { handleAxis, posing, riseOf } from '../../../src/render/tools.ts';
import type { ToolKind } from '../../../src/render/tools.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

const map = getMap();
const FILES: Readonly<Record<ToolKind, string>> = { axe: 'tool_axe', adze: 'tool_adze', mallet: 'tool_mallet' };

/** The positions of every primitive of one material in a model file (glTF axes: y up, +z towards the viewer). */
function positionsOf(file: string, material: string): Float32Array {
  const b = readFileSync(join('assets', 'models', `${file}.glb`));
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as {
    meshes: { primitives: { attributes: { POSITION: number }; material: number }[] }[];
    materials: { name: string }[];
    accessors: { bufferView: number; byteOffset?: number; count: number }[];
    bufferViews: { byteOffset?: number }[];
  };
  const bin = b.subarray(20 + len + 8);
  const out: number[] = [];
  for (const m of json.meshes) {
    for (const p of m.primitives) {
      if (json.materials[p.material]?.name !== material) continue;
      const a = json.accessors[p.attributes.POSITION];
      if (!a) continue;
      const offset = (json.bufferViews[a.bufferView]?.byteOffset ?? 0) + (a.byteOffset ?? 0);
      for (let i = 0; i < a.count * 3; i++) out.push(bin.readFloatLE(offset + i * 4));
    }
  }
  return Float32Array.from(out);
}

const deg = (r: number): number => (r * 180) / Math.PI;

describe('tools lying by themselves (render/tools.ts)', () => {
  it('pose each tool at a slant: no handle within 25 degrees of level or of upright, at every turn (since step 26f no tool is laid: tests/unit/art/tools-lying.test.ts)', () => {
    // The building ground laid three tools until step 26f; it lays none now (a tool by itself shows a T
    // from some side once the view turns), so the pose is held on its own, turned as objects.ts would.
    expect(FIXTURES.every((f) => siteWork(map, playerView(fixtureState(f))).tools.length === 0)).toBe(true);
    for (const kind of ['axe', 'adze', 'mallet'] as const) {
      const file = FILES[kind];
      const axis = handleAxis(positionsOf(file, 'wood_hewn'), kind === 'mallet' ? null : positionsOf(file, 'iron'));
      const rim = kind === 'axe' ? Math.max(...Array.from(positionsOf(file, 'bark_conifer')).filter((_, i) => i % 3 === 2)) : null;
      for (const turn of [-0.4, 0, 0.35, 0.4]) {
        const m = new Matrix4().makeRotationY(-turn).multiply(new Matrix4().makeScale(1.6, 1.6, 1.6)).multiply(posing(axis, kind, rim));
        const rise = deg(riseOf(axis, m));
        expect(rise).toBeGreaterThanOrEqual(25);
        expect(rise).toBeLessThanOrEqual(65);
      }
    }
  });

  it('keeps the axe’s head in its block’s top and brings its handle down to the ground in front of the block, not through it', () => {
    const axis = handleAxis(positionsOf('tool_axe', 'wood_hewn'), positionsOf('tool_axe', 'iron'));
    const bark = positionsOf('tool_axe', 'bark_conifer');
    const rim = Math.max(...Array.from(bark).filter((_, i) => i % 3 === 2));
    const m = posing(axis, 'axe', rim);
    const head = axis.head.clone().applyMatrix4(m);
    const butt = axis.butt.clone().applyMatrix4(m);
    // In the block's top, a little in from its front edge, at the same height.
    expect(head.z).toBeLessThan(rim);
    expect(head.z).toBeGreaterThan(rim - 0.15);
    expect(Math.abs(head.y - axis.head.y)).toBeLessThan(1e-6);
    // The handle leaves the block within its upper part: below the top by less than the head's room.
    const exit = (rim - head.z) / Math.cos((45 * Math.PI) / 180);
    expect(exit * Math.sin((45 * Math.PI) / 180)).toBeLessThan(0.15);
    expect(butt.z).toBeGreaterThan(head.z);
    expect(butt.y).toBeLessThan(head.y);
    expect(Math.abs(butt.y)).toBeLessThan(0.1);
    expect(deg(riseOf(axis, m))).toBeCloseTo(45, 3);
    // The model set's own pose was the low one the review saw.
    expect(deg(riseOf(axis, new Matrix4()))).toBeLessThan(35);
  });

  it('finds the head at the end with the iron, or (the mallet) where the wood spreads widest', () => {
    for (const kind of ['axe', 'adze', 'mallet'] as const) {
      const file = FILES[kind];
      const axis = handleAxis(positionsOf(file, 'wood_hewn'), kind === 'mallet' ? null : positionsOf(file, 'iron'));
      expect(axis.head.distanceTo(axis.butt)).toBeGreaterThan(0.4);
      // The head lies low (in the block or on the ground), the butt higher, except for the axe's.
      if (kind !== 'axe') expect(axis.head.y).toBeLessThan(axis.butt.y);
      expect(new Vector3().copy(axis.head).y).toBeGreaterThan(-0.1);
    }
  });
});
