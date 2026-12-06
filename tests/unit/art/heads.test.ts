import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { siteWork } from '../../../src/art/ark.ts';
import { familyLayout } from '../../../src/art/family.ts';
import { heightAt } from '../../../src/art/ground.ts';
import { villageLayout } from '../../../src/art/people.ts';
import { homeLayout, settlementLayout } from '../../../src/art/placement.ts';
import { pitchAtZoom } from '../../../src/render/camera.ts';
import { HEIGHT_SCALE } from '../../../src/render/heights.ts';
import { EMPTY_HANDED, ROUND_PROPS } from '../../../src/render/figures.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

/**
 * CONTRIBUTING section 3: a round thing (a jar, a pot, a bowl, the tar pot, the chips' heap, the
 * pen's ring) that lies just behind a head reads as a ring round it. For every fixture, the heads of
 * the people at the settlements, at home and on the building ground, and the round things there (the
 * pots baked into the model set's houses, stalls and smithy, the pen's ring, the tar pot and the chips,
 * the bowls and jars in hands), projected as the camera sees them: it looks north (its yaw is fixed),
 * tilted from 26 degrees at the closest zoom to the middle zoom's tilt.
 */

const map = getMap();
/** Metres to world units and back. */
const W = 20;
const HEAD_WIDTH = 0.2;
const CLEAR = 1.5 * HEAD_WIDTH;

type Vec = { x: number; y: number; z: number };
interface Round {
  readonly at: Vec;
  readonly r: number;
  readonly what: string;
}
interface Head {
  readonly at: Vec;
  readonly who: string;
}

// ----- The model files: the round things in them -----

interface Glb {
  json: {
    meshes: { primitives: { attributes: { POSITION: number }; indices: number; material: number }[] }[];
    materials: { name: string }[];
    accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[];
    bufferViews: { byteOffset?: number }[];
  };
  bin: Buffer;
}
const glbs = new Map<string, Glb>();
function glb(name: string): Glb {
  let g = glbs.get(name);
  if (!g) {
    const b = readFileSync(join('assets', 'models', `${name}.glb`));
    const len = b.readUInt32LE(12);
    g = { json: JSON.parse(b.subarray(20, 20 + len).toString()) as Glb['json'], bin: b.subarray(20 + len + 8) };
    glbs.set(name, g);
  }
  return g;
}

/** Each separate piece of a material in a model file (its faces joined by shared corners): its middle and its radius across. */
const pieceCache = new Map<string, { c: Vec; r: number; lo: Vec; hi: Vec }[]>();
function pieces(file: string, materials: readonly string[]): { c: Vec; r: number; lo: Vec; hi: Vec }[] {
  const key = `${file}:${materials.join(',')}`;
  const hit = pieceCache.get(key);
  if (hit) return hit;
  const { json, bin } = glb(file);
  const out: { c: Vec; r: number; lo: Vec; hi: Vec }[] = [];
  for (const m of json.meshes) {
    for (const p of m.primitives) {
      if (!materials.includes(json.materials[p.material]?.name ?? '')) continue;
      const pa = json.accessors[p.attributes.POSITION];
      const ia = json.accessors[p.indices];
      if (!pa || !ia) continue;
      const po = (json.bufferViews[pa.bufferView]?.byteOffset ?? 0) + (pa.byteOffset ?? 0);
      const io = (json.bufferViews[ia.bufferView]?.byteOffset ?? 0) + (ia.byteOffset ?? 0);
      const pos = (i: number): Vec => ({ x: bin.readFloatLE(po + i * 12), y: bin.readFloatLE(po + i * 12 + 4), z: bin.readFloatLE(po + i * 12 + 8) });
      const idx = (k: number): number => (ia.componentType === 5125 ? bin.readUInt32LE(io + k * 4) : bin.readUInt16LE(io + k * 2));
      const parent = Array.from({ length: pa.count }, (_, i) => i);
      const find = (i: number): number => {
        while (parent[i] !== i) {
          parent[i] = parent[parent[i] as number] as number;
          i = parent[i] as number;
        }
        return i;
      };
      for (let k = 0; k + 2 < ia.count; k += 3) {
        const a = find(idx(k));
        parent[find(idx(k + 1))] = a;
        parent[find(idx(k + 2))] = a;
      }
      // Corners at the same place belong together too (a piece may be split at its seams).
      const seen = new Map<string, number>();
      for (let i = 0; i < pa.count; i++) {
        const q = pos(i);
        const key2 = `${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)}`;
        const j = seen.get(key2);
        if (j === undefined) seen.set(key2, i);
        else parent[find(i)] = find(j);
      }
      const groups = new Map<number, Vec[]>();
      for (let i = 0; i < pa.count; i++) {
        const g = find(i);
        const list = groups.get(g) ?? [];
        list.push(pos(i));
        groups.set(g, list);
      }
      for (const list of groups.values()) {
        const lo = { x: Infinity, y: Infinity, z: Infinity };
        const hi = { x: -Infinity, y: -Infinity, z: -Infinity };
        for (const q of list) {
          lo.x = Math.min(lo.x, q.x);
          lo.y = Math.min(lo.y, q.y);
          lo.z = Math.min(lo.z, q.z);
          hi.x = Math.max(hi.x, q.x);
          hi.y = Math.max(hi.y, q.y);
          hi.z = Math.max(hi.z, q.z);
        }
        out.push({ c: { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 }, r: Math.max(hi.x - lo.x, hi.z - lo.z, hi.y - lo.y) / 2, lo, hi });
      }
    }
  }
  pieceCache.set(key, out);
  return out;
}

/** The model files of a kind, in the manifest's order (models.ts picks a variant by index in this list). */
const manifest = (JSON.parse(readFileSync(join('assets', 'manifest.json'), 'utf8')) as { files: { path: string }[] }).files.map((f) => /^assets\/models\/([a-z0-9_]+)\.glb$/.exec(f.path)?.[1]).filter((n): n is string => !!n && !n.endsWith('_lod1'));
const filesOf = (re: RegExp): string[] => manifest.filter((n) => re.test(n));
const variantFile = (re: RegExp, variant: number): string => {
  const list = filesOf(re);
  return list[((variant % list.length) + list.length) % list.length] as string;
};

/** The ground under a world point, metres. */
const ground = (x: number, y: number): number => heightAt(map, x, y) * HEIGHT_SCALE * W;

/** Round things of a model placed as objects.ts places it (turn −rotation about the upright, real size × scale). */
function placed(file: string, x: number, y: number, rotation: number, scale: number, materials: readonly string[], what: string): Round[] {
  const yaw = -rotation;
  const base = ground(x, y);
  return pieces(file, materials)
    .filter((p) => p.r >= 0.04)
    .map((p) => {
      const px = p.c.x * scale;
      const pz = p.c.z * scale;
      return { at: { x: x * W + px * Math.cos(yaw) + pz * Math.sin(yaw), y: base + p.c.y * scale, z: y * W - px * Math.sin(yaw) + pz * Math.cos(yaw) }, r: p.r * scale, what };
    });
}

// ----- Heads, and what hands hold -----

const HEAD_AT: Readonly<Record<string, number>> = { sit_a: 1.0, sit_b: 1.0, stoop: 1.25, gather: 1.25 };
const headOf = (who: string, move: string, x: number, y: number, body = ''): Head => ({ at: { x: x * W, y: ground(x, y) + (body.startsWith('nephilim') ? 2.05 : (HEAD_AT[move] ?? 1.62)), z: y * W }, who });
/** What a movement holds in its hands that is round, and where (forward of the figure, height), metres. */
const HELD: Readonly<Record<string, { fwd: number; up: number; r: number; what: string }>> = {
  eat: { fwd: 0.3, up: 1.15, r: 0.1, what: 'bowl in hand' },
  carry_jar: { fwd: 0.3, up: 1.0, r: 0.16, what: 'jar in hand' },
  // A seller's pot at chest height, unless the figures leave it out (render/figures.ts).
  ...(EMPTY_HANDED.has('sell') && ROUND_PROPS.has('prop_pot') ? {} : { sell: { fwd: 0.25, up: 1.3, r: 0.13, what: 'pot in a seller’s hand' } }),
};
const held = (move: string, x: number, y: number, rotation: number): Round[] => {
  const h = HELD[move];
  if (!h) return [];
  return [{ at: { x: x * W + Math.sin(rotation) * h.fwd, y: ground(x, y) + h.up, z: y * W + Math.cos(rotation) * h.fwd }, r: h.r, what: h.what }];
};

// ----- The scenes -----

interface Scene {
  readonly name: string;
  readonly heads: Head[];
  readonly rounds: Round[];
}

function scenes(fixture: (typeof FIXTURES)[number]): Scene[] {
  const view = playerView(fixtureState(fixture));
  const out: Scene[] = [];
  const family = familyLayout(map, view);
  for (const s of map.settlements) {
    const l = settlementLayout(map, s);
    const rounds: Round[] = [];
    for (const c of l.clusters) rounds.push(...placed(variantFile(/^settlement_cluster_[a-z]$/, Math.floor(c.variation * 97)), c.x, c.y, c.rotation, c.scale, ['pottery'], 'pot of a house'));
    for (const d of l.dwellings) rounds.push(...placed(variantFile(/^dwelling_[a-z]$/, Math.floor(d.variation * 89)), d.x, d.y, d.rotation, d.scale, ['pottery'], 'pot of a house'));
    for (const t of l.stalls) rounds.push(...placed(variantFile(/^market_stall_[a-z]$/, Math.floor(t.variation * 37)), t.x, t.y, t.rotation, t.scale, ['pottery'], 'pot on a stall'));
    if (l.smithy) rounds.push(...placed('smithy', l.smithy.x, l.smithy.y, l.smithy.rotation, l.smithy.scale, ['pottery'], 'smithy pot'));
    if (l.pen) {
      // The pen's wall as a ring of round stones, as wide and as deep as the file's stones lie.
      const p = pieces('pen_stone', ['rock']);
      const x0 = Math.min(...p.map((q) => q.lo.x));
      const x1 = Math.max(...p.map((q) => q.hi.x));
      const z0 = Math.min(...p.map((q) => q.lo.z));
      const z1 = Math.max(...p.map((q) => q.hi.z));
      const rx = (x1 - x0) / 2;
      const rz = (z1 - z0) / 2;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const yaw = -l.pen.rotation;
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        const px = (cx + Math.cos(a) * rx) * l.pen.scale;
        const pz = (cz + Math.sin(a) * rz) * l.pen.scale;
        const x = l.pen.x + (px * Math.cos(yaw) + pz * Math.sin(yaw)) / W;
        const y = l.pen.y + (-px * Math.sin(yaw) + pz * Math.cos(yaw)) / W;
        rounds.push({ at: { x: x * W, y: ground(l.pen.x, l.pen.y) + 0.5, z: y * W }, r: 0.25, what: 'the pen’s ring' });
      }
    }
    const people = villageLayout(map, s);
    for (const p of people) rounds.push(...held(p.move, p.x, p.y, p.rotation));
    const heads = [...people.map((p) => headOf(p.key, p.move, p.x, p.y, p.body)), ...family.filter((f) => f.hex === s).map((f) => headOf(f.member, f.move, f.x, f.y))];
    out.push({ name: `${fixture} settlement ${s}`, heads, rounds });
  }
  // Home: the courtyard house and the store, the family there.
  const home = homeLayout(map);
  const homeRounds: Round[] = [];
  for (const b of home.buildings) homeRounds.push(...placed(b.role === 'store' ? 'store_home' : 'home_courtyard', b.x, b.y, b.rotation, 1, ['pottery'], 'pot at home'));
  out.push({ name: `${fixture} home`, heads: family.filter((f) => f.hex === map.home).map((f) => headOf(f.member, f.move, f.x, f.y)), rounds: homeRounds });
  // The building ground: the tar pot and the chips, the family at work.
  const site = siteWork(map, view);
  const siteRounds: Round[] = [];
  for (const g of site.gear) {
    if (g.kind === 'tarPot') siteRounds.push(...placed('ark_tar_pot', g.x, g.y, g.rotation, 1, ['pottery'], 'tar pot'));
    if (g.kind === 'chips') siteRounds.push({ at: { x: g.x * W, y: ground(g.x, g.y) + 0.15, z: g.y * W }, r: 1.5, what: 'chips' });
  }
  const onSite = new Set([map.ark, ...(map.arkFootprint ?? [])]);
  out.push({ name: `${fixture} building ground`, heads: family.filter((f) => onSite.has(f.hex)).map((f) => headOf(f.member, f.move, f.x, f.y)), rounds: siteRounds });
  return out;
}

/** Where a point shows for a camera looking north, tilted down by `pitch`: across, up the screen, and how far back (metres). */
function screen(p: Vec, pitch: number): { u: number; v: number; depth: number } {
  return { u: p.x, v: p.y * Math.cos(pitch) - p.z * Math.sin(pitch), depth: -p.y * Math.sin(pitch) - p.z * Math.cos(pitch) };
}

describe('no round thing lies just behind a head (CONTRIBUTING section 3)', () => {
  it('for every fixture, every head at the settlements, at home and on the building ground, at the closest tilt, the middle zoom’s and one between', () => {
    const tilts = [26, (26 + (pitchAtZoom(0.53) * 180) / Math.PI) / 2, (pitchAtZoom(0.53) * 180) / Math.PI].map((d) => (d * Math.PI) / 180);
    const problems: string[] = [];
    let pairs = 0;
    let heads = 0;
    let rounds = 0;
    for (const fixture of FIXTURES) {
      for (const s of scenes(fixture)) {
        heads += s.heads.length;
        rounds += s.rounds.length;
        for (const h of s.heads) {
          for (const r of s.rounds) {
            for (const pitch of tilts) {
              pairs++;
              const a = screen(h.at, pitch);
              const b = screen(r.at, pitch);
              // Behind the head (further from the camera), and on screen within a head and a half of it.
              if (b.depth <= a.depth + 0.05) continue;
              const gap = Math.hypot(a.u - b.u, a.v - b.v) - r.r;
              if (gap < CLEAR) problems.push(`${s.name}: ${r.what} behind ${h.who} at ${Math.round((pitch * 180) / Math.PI)}° (${gap.toFixed(2)} m)`);
            }
          }
        }
      }
    }
    expect(problems).toEqual([]);
    // How much it looks at (for the report).
    expect(heads).toBeGreaterThan(100);
    expect(rounds).toBeGreaterThan(50);
    expect(pairs).toBeGreaterThan(10_000);
    console.info(`heads ${heads}, round things ${rounds}, head–thing pairs at three tilts ${pairs}`);
  });
});
