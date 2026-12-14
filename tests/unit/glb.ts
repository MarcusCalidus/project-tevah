import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Reads the shapes of a model file of ours in plain Node: no textures, no scene, only what the tests measure. */

interface Glb {
  nodes: { mesh?: number; rotation?: number[]; scale?: number[]; translation?: number[]; matrix?: number[] }[];
  meshes: { primitives: { material?: number; indices?: number; attributes: Record<string, number> }[] }[];
  materials: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

export interface GlbPart {
  readonly material: string;
  /** x, y, z of each vertex, metres, y up. */
  readonly position: number[];
  /** x, y, z of each vertex's normal as the file has it (the model's own normals), or empty if it has none. */
  readonly normal: number[];
  readonly index: number[];
}

/** The parts of `assets/models/<file>.glb`. */
export function readGlb(file: string): GlbPart[] {
  const b = readFileSync(join('assets', 'models', `${file}.glb`));
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as Glb;
  const bin = b.subarray(20 + len + 8);
  for (const n of json.nodes) {
    if (n.mesh === undefined) continue;
    if (n.matrix || n.scale || (n.rotation && Math.abs((n.rotation[3] ?? 1) - 1) > 1e-6) || n.translation?.some((t) => Math.abs(t) > 1e-6)) throw new Error(`${file}: a node that is moved, turned or scaled is not read here`);
  }
  const start = (a: Glb['accessors'][number]): number => (json.bufferViews[a.bufferView]?.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return json.meshes.flatMap((m) =>
    m.primitives.map((p) => {
      const pa = json.accessors[p.attributes['POSITION'] ?? -1];
      const ia = json.accessors[p.indices ?? -1];
      if (!pa || !ia) throw new Error(`${file}: no positions or no indices`);
      const stride = json.bufferViews[pa.bufferView]?.byteStride ?? 12;
      const position: number[] = [];
      for (let i = 0; i < pa.count; i++) for (let k = 0; k < 3; k++) position.push(bin.readFloatLE(start(pa) + i * stride + k * 4));
      const na = json.accessors[p.attributes['NORMAL'] ?? -1];
      const normal: number[] = [];
      if (na) {
        const nStride = json.bufferViews[na.bufferView]?.byteStride ?? 12;
        for (let i = 0; i < na.count; i++) for (let k = 0; k < 3; k++) normal.push(bin.readFloatLE(start(na) + i * nStride + k * 4));
      }
      const index: number[] = [];
      for (let k = 0; k < ia.count; k++) index.push(ia.componentType === 5125 ? bin.readUInt32LE(start(ia) + k * 4) : ia.componentType === 5123 ? bin.readUInt16LE(start(ia) + k * 2) : bin.readUInt8(start(ia) + k));
      return { material: json.materials[p.material ?? -1]?.name ?? '', position, normal, index };
    }),
  );
}
