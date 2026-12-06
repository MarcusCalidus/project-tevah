import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kindOfFile, lodBaseOf } from '../../../src/render/models.ts';

/**
 * The herd's animated files (decision 102; tools/blender/animals_build.py is their contract): what the
 * renderer will rely on when it wires them, and that today's loader leaves them alone until then.
 */

const MODELS = join(process.cwd(), 'assets', 'models');
const CLIPS = ['walk', 'idle', 'idle_headlow', 'eating'];

interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  scale?: number[];
}
interface Gltf {
  nodes: GltfNode[];
  meshes?: unknown[];
  skins?: { joints: number[]; inverseBindMatrices?: number; skeleton?: number }[];
  animations?: { name: string; channels: { target: { node: number; path: string } }[] }[];
  extras?: { walkSpeed?: Record<string, number>; size?: Record<string, number> };
}

/** The JSON chunk of a binary glTF file. */
function readGlb(name: string): Gltf {
  const data = readFileSync(join(MODELS, `${name}.glb`));
  expect(data.readUInt32LE(0)).toBe(0x46546c67);
  const length = data.readUInt32LE(12);
  expect(data.readUInt32LE(16)).toBe(0x4e4f534a);
  return JSON.parse(data.subarray(20, 20 + length).toString('utf8')) as Gltf;
}

const files = readdirSync(MODELS)
  .filter((f) => f.startsWith('herd_') && f.endsWith('.glb'))
  .map((f) => f.slice(0, -'.glb'.length));
const animals = files.filter((n) => n !== 'herd_moves' && lodBaseOf(n) === null).map((n) => n.slice('herd_'.length));

describe('the herd files', () => {
  it('are there: six animals and the moves', () => {
    expect(animals.sort()).toEqual(['billy', 'bull', 'cow', 'ewe', 'lamb', 'nanny']);
    expect(files).toContain('herd_moves');
  });

  const moves = readGlb('herd_moves');

  it('the moves file holds the four clips, each moving joints of the skeleton', () => {
    const names = (moves.animations ?? []).map((a) => a.name);
    expect(names.sort()).toEqual([...CLIPS].sort());
    for (const a of moves.animations ?? []) {
      expect(a.channels.length).toBeGreaterThan(0);
      for (const c of a.channels) expect(moves.nodes[c.target.node]?.name).toBeTruthy();
    }
  });

  it('gives every animal a walking speed above zero and its size', () => {
    for (const a of animals) {
      expect(moves.extras?.walkSpeed?.[a] ?? 0).toBeGreaterThan(0);
      expect(moves.extras?.size?.[a] ?? 0).toBeGreaterThan(0);
    }
  });

  for (const a of animals) {
    for (const name of [`herd_${a}`, `herd_${a}_lod1`]) {
      it(`${name} is a skinned mesh on the herd's skeleton, its size in the joint "size"`, () => {
        const doc = readGlb(name);
        const skin = doc.skins?.[0];
        expect(skin).toBeDefined();
        expect(doc.meshes?.length ?? 0).toBeGreaterThan(0);
        expect(doc.nodes.some((n) => n.mesh !== undefined && n.skin === 0)).toBe(true);
        const joints = (skin?.joints ?? []).map((j) => doc.nodes[j]?.name);
        expect(joints.slice(0, 3)).toEqual(['root', 'size', 'body']);
        expect(skin?.inverseBindMatrices).toBeDefined();
        const size = doc.nodes.find((n) => n.name === 'size')?.scale?.[0];
        expect(size).toBeCloseTo(moves.extras?.size?.[a] ?? -1, 6);
        // every joint a clip moves is a joint of this file, so the tracks bind by name
        const own = new Set(joints);
        for (const clip of moves.animations ?? []) for (const c of clip.channels) expect(own.has(moves.nodes[c.target.node]?.name)).toBe(true);
      });
    }
  }

  it('are not taken by the static model loader for any kind it places on the map', () => {
    for (const n of files) expect(kindOfFile(n)).toBeNull();
    expect(kindOfFile('herd_cow')).toBeNull();
    // the still models the map shows today keep their kind
    for (const n of ['cattle_standing', 'cattle_grazing', 'sheep_standing', 'sheep_grazing', 'goat_standing', 'goat_grazing']) expect(kindOfFile(n)).toBe('animal');
  });
});
