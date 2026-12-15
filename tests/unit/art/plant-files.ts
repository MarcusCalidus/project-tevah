/**
 * The ground's plant files as the shape tests read them (reeds.test.ts, tufts.test.ts): a model's card triangles with their
 * corners and picture coordinates, and a plant card's picture as its alpha. Plain Node: no renderer, no scene.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

interface GlbJson {
  nodes: { mesh?: number; rotation?: number[]; scale?: number[]; translation?: number[]; matrix?: number[] }[];
  meshes: { primitives: { material?: number; indices?: number; attributes: Record<string, number> }[] }[];
  materials: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

export type V3 = [number, number, number];

/** One card triangle: corners in metres (glTF frame: x east, y up, z south) and their picture coordinates (u across, v down the picture). */
export interface CardTri {
  readonly p: readonly [V3, V3, V3];
  readonly uv: readonly [[number, number], [number, number], [number, number]];
}

/** The card triangles of one material in a model file, `file` a path to the `.glb` (or a name under assets/models). */
export function cardTris(file: string, material: string): CardTri[] {
  const path = file.endsWith('.glb') ? file : join('assets', 'models', `${file}.glb`);
  const b = readFileSync(path);
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as GlbJson;
  const bin = b.subarray(20 + len + 8);
  for (const n of json.nodes) {
    if (n.mesh === undefined) continue;
    if (n.matrix || n.scale || (n.rotation && Math.abs((n.rotation[3] ?? 1) - 1) > 1e-6) || n.translation?.some((t) => Math.abs(t) > 1e-6)) throw new Error(`${file}: a node that is moved, turned or scaled is not read here`);
  }
  const start = (a: GlbJson['accessors'][number]): number => (json.bufferViews[a.bufferView]?.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out: CardTri[] = [];
  for (const m of json.meshes) {
    for (const prim of m.primitives) {
      if (json.materials[prim.material ?? -1]?.name !== material) continue;
      const pa = json.accessors[prim.attributes['POSITION'] ?? -1];
      const ta = json.accessors[prim.attributes['TEXCOORD_0'] ?? -1];
      const ia = json.accessors[prim.indices ?? -1];
      if (!pa || !ta || !ia) throw new Error(`${file}: a card without positions, picture coordinates or indices`);
      const ps = json.bufferViews[pa.bufferView]?.byteStride ?? 12;
      const ts = json.bufferViews[ta.bufferView]?.byteStride ?? 8;
      const pos = (i: number): V3 => [0, 1, 2].map((k) => bin.readFloatLE(start(pa) + i * ps + k * 4)) as V3;
      const uv = (i: number): [number, number] => [bin.readFloatLE(start(ta) + i * ts), bin.readFloatLE(start(ta) + i * ts + 4)];
      const idx = (k: number): number => (ia.componentType === 5125 ? bin.readUInt32LE(start(ia) + k * 4) : ia.componentType === 5123 ? bin.readUInt16LE(start(ia) + k * 2) : bin.readUInt8(start(ia) + k));
      for (let k = 0; k < ia.count; k += 3) {
        const [a, c, d] = [idx(k), idx(k + 1), idx(k + 2)];
        out.push({ p: [pos(a), pos(c), pos(d)], uv: [uv(a), uv(c), uv(d)] });
      }
    }
  }
  return out;
}

/** A picture's alpha, 0 to 1, row by row from the top. */
export interface Alpha {
  readonly width: number;
  readonly height: number;
  readonly a: Float32Array;
}

/** The alpha of an 8-bit RGBA or grey-and-alpha PNG (no interlace), `file` a path or a name under assets/textures/plant_cards. */
export function readAlpha(file: string): Alpha {
  const path = file.endsWith('.png') ? file : join('assets', 'textures', 'plant_cards', `${file}.png`);
  const b = readFileSync(path);
  let o = 8;
  let width = 0;
  let height = 0;
  let type = 0;
  const data: Buffer[] = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o);
    const kind = b.toString('latin1', o + 4, o + 8);
    const body = b.subarray(o + 8, o + 8 + len);
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12] !== 0) throw new Error(`${file}: only 8-bit, not interlaced`);
      type = body[9] as number;
    } else if (kind === 'IDAT') data.push(body);
    o += 12 + len;
  }
  const channels = type === 6 ? 4 : type === 4 ? 2 : 0;
  if (!channels) throw new Error(`${file}: a picture with alpha (RGBA or grey and alpha) is read here`);
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)] as number;
    for (let x = 0; x < stride; x++) {
      const cur = raw[y * (stride + 1) + 1 + x] as number;
      const left = x >= channels ? (rows[y * stride + x - channels] as number) : 0;
      const up = y > 0 ? (rows[(y - 1) * stride + x] as number) : 0;
      const ul = y > 0 && x >= channels ? (rows[(y - 1) * stride + x - channels] as number) : 0;
      let v = cur;
      if (f === 1) v += left;
      else if (f === 2) v += up;
      else if (f === 3) v += Math.floor((left + up) / 2);
      else if (f === 4) {
        const p = left + up - ul;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - ul);
        v += pa <= pb && pa <= pc ? left : pb <= pc ? up : ul;
      }
      rows[y * stride + x] = v & 255;
    }
  }
  const a = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) a[i] = (rows[i * channels + channels - 1] as number) / 255;
  return { width, height, a };
}

/** The alpha at picture coordinates (u, v), nearest pixel; glTF's v runs down the picture. */
export function alphaAt(pic: Alpha, u: number, v: number): number {
  const x = Math.min(pic.width - 1, Math.max(0, Math.floor(u * pic.width)));
  const y = Math.min(pic.height - 1, Math.max(0, Math.floor(v * pic.height)));
  return pic.a[y * pic.width + x] as number;
}

/**
 * The model's outline as the camera sees it from a direction: the cards drawn with their picture's alpha (what is more than half
 * opaque) into a grid of `cell` metres, by onScreen's frame (u across the view, v up the screen). Each row's covered width
 * (from its leftmost to its rightmost covered cell), from the bottom of the outline up.
 */
export function silhouetteRows(tris: readonly CardTri[], pic: Alpha, project: (p: V3) => { u: number; v: number }, cell: number): number[] {
  const flat = tris.map((t) => ({ s: t.p.map(project), uv: t.uv }));
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const t of flat) {
    for (const s of t.s) {
      v0 = Math.min(v0, s.v);
      v1 = Math.max(v1, s.v);
    }
  }
  const rows = Math.max(1, Math.ceil((v1 - v0) / cell));
  const lo = new Array<number>(rows).fill(Infinity);
  const hi = new Array<number>(rows).fill(-Infinity);
  for (const t of flat) {
    const [a, b, c] = t.s as [{ u: number; v: number }, { u: number; v: number }, { u: number; v: number }];
    const det = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
    if (Math.abs(det) < 1e-12) continue;
    const ua = Math.min(a.u, b.u, c.u);
    const ub = Math.max(a.u, b.u, c.u);
    const va = Math.min(a.v, b.v, c.v);
    const vb = Math.max(a.v, b.v, c.v);
    for (let r = Math.max(0, Math.floor((va - v0) / cell)); r <= Math.min(rows - 1, Math.floor((vb - v0) / cell)); r++) {
      const v = v0 + (r + 0.5) * cell;
      for (let u = Math.floor(ua / cell) * cell + cell / 2; u <= ub; u += cell) {
        const l1 = ((b.u - u) * (c.v - v) - (c.u - u) * (b.v - v)) / det;
        const l2 = ((c.u - u) * (a.v - v) - (a.u - u) * (c.v - v)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const tu = l1 * t.uv[0][0] + l2 * t.uv[1][0] + l3 * t.uv[2][0];
        const tv = l1 * t.uv[0][1] + l2 * t.uv[1][1] + l3 * t.uv[2][1];
        if (alphaAt(pic, tu, tv) <= 0.5) continue;
        lo[r] = Math.min(lo[r] as number, u);
        hi[r] = Math.max(hi[r] as number, u);
      }
    }
  }
  return lo.map((l, r) => (Number.isFinite(l) ? (hi[r] as number) - l + cell : 0));
}
