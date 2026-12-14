import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { siteWork } from '../../../src/art/ark.ts';
import { familyLayout } from '../../../src/art/family.ts';
import { heightAt } from '../../../src/art/ground.ts';
import { villageLayout } from '../../../src/art/people.ts';
import { homeLayout, settlementLayout } from '../../../src/art/placement.ts';
import { PEOPLE_TILTS, POT_MIDDLE, POT_R, STALL_POTS, STALL_SIZE } from '../../../src/art/rounds.ts';
import { pitchAtZoom } from '../../../src/render/camera.ts';
import { HEIGHT_SCALE } from '../../../src/render/heights.ts';
import { EMPTY_HANDED, ROUND_PROPS } from '../../../src/render/figures.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

/**
 * CONTRIBUTING section 3: a round thing (a jar, a pot, a bowl, the tar pot, the chips' heap) that lies
 * just behind a head reads as a ring round it. For every fixture, the heads of the people at the
 * settlements, at home and on the building ground, and the round things there (the pots baked into the
 * model set's houses, stalls and smithy, the tar pot and the chips, the bowls and jars in hands),
 * projected as the camera sees them, tilted from 26 degrees at the closest zoom to the middle zoom's
 * tilt. At the settlements it looks from eight directions (step 26e: the camera turns); at home and on
 * the building ground, whose people the family's layout places (src/art/family.ts, and the ark's
 * working places of step 29b), from the north as the published camera does. The pen is not a round
 * thing since step 26e: its wall is straight runs (tests/unit/art/pen.test.ts holds that no head has a
 * ring of it behind it from eight directions).
 */

const map = getMap();
/** Metres to world units and back. */
const W = 20;
const HEAD_WIDTH = 0.2;
const CLEAR = 1.5 * HEAD_WIDTH;
/** From how round (`roundness`) a piece counts as a round thing. */
const ROUND = 0.8;

type Vec = { x: number; y: number; z: number };
interface Round {
  readonly at: Vec;
  readonly r: number;
  readonly what: string;
  /** Who holds it in their hands, if anyone: their own body stands between it and a camera behind them, and seen from the front it is before the head. */
  readonly holder?: string;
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

/**
 * How round a piece is seen from above: its outline's inner radius over its outer one, both from its
 * middle (1 for a circle, about 0.94 for a pot turned on nine sides, 0.71 for a square, less for an
 * oblong). A piece from 0.8 up counts as round; a square basket, an oblong trough or a tube lying
 * level does not (step 26e).
 */
function roundness(points: readonly Vec[]): number {
  const pts = points.map((q) => ({ x: q.x, y: q.z }));
  // The outline: the convex hull of the points (monotone chain).
  const sorted = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const turn = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: { x: number; y: number }[]): { x: number; y: number }[] => {
    const out: { x: number; y: number }[] = [];
    for (const q of list) {
      while (out.length >= 2 && turn(out[out.length - 2] as { x: number; y: number }, out[out.length - 1] as { x: number; y: number }, q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  const hull = [...half(sorted), ...half([...sorted].reverse())];
  if (hull.length < 3) return 0;
  const cx = hull.reduce((a, q) => a + q.x, 0) / hull.length;
  const cy = hull.reduce((a, q) => a + q.y, 0) / hull.length;
  let outer = 0;
  let inner = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i] as { x: number; y: number };
    const b = hull[(i + 1) % hull.length] as { x: number; y: number };
    outer = Math.max(outer, Math.hypot(a.x - cx, a.y - cy));
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    inner = Math.min(inner, Math.abs((b.x - a.x) * (a.y - cy) - (b.y - a.y) * (a.x - cx)) / len);
  }
  return inner / outer;
}

/** Each separate piece of a material in a model file (its faces joined by shared corners): its middle, its radius across, and how round it is from above. */
const pieceCache = new Map<string, { c: Vec; r: number; lo: Vec; hi: Vec; round: number }[]>();
function pieces(file: string, materials: readonly string[]): { c: Vec; r: number; lo: Vec; hi: Vec; round: number }[] {
  const key = `${file}:${materials.join(',')}`;
  const hit = pieceCache.get(key);
  if (hit) return hit;
  const { json, bin } = glb(file);
  const out: { c: Vec; r: number; lo: Vec; hi: Vec; round: number }[] = [];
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
        out.push({ c: { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 }, r: Math.max(hi.x - lo.x, hi.z - lo.z, hi.y - lo.y) / 2, lo, hi, round: roundness(list) });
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

/** Round things of a model placed as objects.ts places it (turn −rotation about the upright, real size × scale): its pieces that are round from above. */
function placed(file: string, x: number, y: number, rotation: number, scale: number, materials: readonly string[], what: string, seat: number | null = null): Round[] {
  const yaw = -rotation;
  const base = seat ?? ground(x, y);
  return pieces(file, materials)
    .filter((p) => p.r >= 0.04 && p.round >= ROUND)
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
const held = (move: string, x: number, y: number, rotation: number, holder: string): Round[] => {
  const h = HELD[move];
  if (!h) return [];
  return [{ at: { x: x * W + Math.sin(rotation) * h.fwd, y: ground(x, y) + h.up, z: y * W + Math.cos(rotation) * h.fwd }, r: h.r, what: h.what, holder }];
};

// ----- The scenes -----

interface Scene {
  readonly name: string;
  readonly heads: Head[];
  readonly rounds: Round[];
  /** The directions the camera faces here (radians from north towards east). */
  readonly yaws: readonly number[];
}

const EIGHT = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => (d * Math.PI) / 180);

function scenes(fixture: (typeof FIXTURES)[number]): Scene[] {
  const view = playerView(fixtureState(fixture));
  const out: Scene[] = [];
  const family = familyLayout(map, view);
  for (const s of map.settlements) {
    const l = settlementLayout(map, s);
    const rounds: Round[] = [];
    for (const c of l.clusters) rounds.push(...placed(variantFile(/^settlement_cluster_[a-z]$/, Math.floor(c.variation * 97)), c.x, c.y, c.rotation, c.scale, ['pottery'], 'pot of a house'));
    for (const d of l.dwellings) rounds.push(...placed(variantFile(/^dwelling_[a-z]$/, Math.floor(d.variation * 89)), d.x, d.y, d.rotation, d.scale, ['pottery'], 'pot of a house'));
    for (const t of l.stalls) {
      // Seated as objects.ts `real` seats a thing of the set: on the lowest ground within 0.35 of its widest extent, 0.002 world units down.
      const file = variantFile(/^market_stall_[a-z]$/, Math.floor(t.variation * 37));
      const all = pieces(file, ['pottery', 'thatch', 'wood_hewn', 'cloth', 'rock']);
      const size = Math.max(Math.max(...all.map((p) => p.hi.x)) - Math.min(...all.map((p) => p.lo.x)), Math.max(...all.map((p) => p.hi.z)) - Math.min(...all.map((p) => p.lo.z)));
      const r = (size * 0.35 * t.scale) / W;
      const seat = Math.min(...[[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]].map(([dx, dy]) => ground(t.x + (dx as number), t.y + (dy as number)))) - 0.002 * W;
      rounds.push(...placed(file, t.x, t.y, t.rotation, t.scale, ['pottery'], 'pot on a stall', seat));
    }
    if (l.smithy) rounds.push(...placed('smithy', l.smithy.x, l.smithy.y, l.smithy.rotation, l.smithy.scale, ['pottery'], 'smithy pot'));
    const people = villageLayout(map, s);
    for (const p of people) rounds.push(...held(p.move, p.x, p.y, p.rotation, p.key));
    const heads = [...people.map((p) => headOf(p.key, p.move, p.x, p.y, p.body)), ...family.filter((f) => f.hex === s).map((f) => headOf(f.member, f.move, f.x, f.y))];
    out.push({ name: `${fixture} settlement ${s}`, heads, rounds, yaws: EIGHT });
  }
  // Home: the courtyard house and the store, the family there.
  const home = homeLayout(map);
  const homeRounds: Round[] = [];
  for (const b of home.buildings) homeRounds.push(...placed(b.role === 'store' ? 'store_home' : 'home_courtyard', b.x, b.y, b.rotation, 1, ['pottery'], 'pot at home'));
  out.push({ name: `${fixture} home`, heads: family.filter((f) => f.hex === map.home).map((f) => headOf(f.member, f.move, f.x, f.y)), rounds: homeRounds, yaws: [0] });
  // The building ground: the tar pot and the chips, the family at work.
  const site = siteWork(map, view);
  const siteRounds: Round[] = [];
  for (const g of site.gear) {
    if (g.kind === 'tarPot') siteRounds.push(...placed('ark_tar_pot', g.x, g.y, g.rotation, 1, ['pottery'], 'tar pot'));
    if (g.kind === 'chips') siteRounds.push({ at: { x: g.x * W, y: ground(g.x, g.y) + 0.15, z: g.y * W }, r: 1.5, what: 'chips' });
  }
  const onSite = new Set([map.ark, ...(map.arkFootprint ?? [])]);
  out.push({ name: `${fixture} building ground`, heads: family.filter((f) => onSite.has(f.hex)).map((f) => headOf(f.member, f.move, f.x, f.y)), rounds: siteRounds, yaws: [0] });
  return out;
}

/** Where a point shows for a camera facing `yaw` (0 north, east at a quarter turn), tilted down by `pitch`: across, up the screen, and how far back (metres). */
function screen(p: Vec, pitch: number, yaw: number): { u: number; v: number; depth: number } {
  const u = p.x * Math.cos(yaw) + p.z * Math.sin(yaw);
  const fwd = p.x * Math.sin(yaw) - p.z * Math.cos(yaw);
  return { u, v: p.y * Math.cos(pitch) + fwd * Math.sin(pitch), depth: -p.y * Math.sin(pitch) + fwd * Math.cos(pitch) };
}

describe('no round thing lies just behind a head (CONTRIBUTING section 3)', () => {
  it('every stall carries two or three round clay pots (decision 66: pots and baskets), where rounds.ts tells the placement they stand', () => {
    const files = manifest.filter((n) => /^market_stall_[a-z]$/.test(n));
    expect(files.length).toBe(STALL_POTS.length);
    for (const [v, file] of files.entries()) {
      // Every pottery piece of a stall is a pot, round from above: counted by this file's round test, not exempt from it.
      const pots = pieces(file, ['pottery']);
      expect(pots.length, file).toBeGreaterThanOrEqual(2);
      expect(pots.length, file).toBeLessThanOrEqual(3);
      for (const p of pots) expect(p.round, file).toBeGreaterThanOrEqual(ROUND);
      // rounds.ts seats the pots as objects.ts seats the stall, by its widest extent in plan.
      const all = pieces(file, ['pottery', 'thatch', 'wood_hewn', 'cloth', 'rock']);
      const wide = Math.max(Math.max(...all.map((p) => p.hi.x)) - Math.min(...all.map((p) => p.lo.x)), Math.max(...all.map((p) => p.hi.z)) - Math.min(...all.map((p) => p.lo.z)));
      expect(Math.abs((STALL_SIZE[v] as number) - wide), file).toBeLessThan(0.06);
      const told = STALL_POTS[v] as readonly (readonly [number, number])[];
      expect(told.length, file).toBe(pots.length);
      for (const p of pots) {
        const near = told.find(([x, z]) => Math.hypot(x - p.c.x, z - p.c.z) < 0.03);
        expect(near, `${file}: pot at ${p.c.x.toFixed(2)}, ${p.c.z.toFixed(2)}`).toBeDefined();
        expect(Math.abs(p.c.y - POT_MIDDLE), file).toBeLessThan(0.03);
        expect(p.r, file).toBeLessThanOrEqual(POT_R + 0.01);
      }
    }
  });

  it('for every fixture, every head at the settlements (from eight directions), at home and on the building ground, at the closest tilt, the middle zoom’s and one between', () => {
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
            // What a figure holds in its own hands is below its chin, before its chest: never a ring round its own head.
            if (r.holder === h.who) continue;
            for (const yaw of s.yaws) {
              for (const pitch of tilts) {
                pairs++;
                const a = screen(h.at, pitch, yaw);
                const b = screen(r.at, pitch, yaw);
                // Behind the head (further from the camera), and on screen within a head and a half of it.
                if (b.depth <= a.depth + 0.05) continue;
                const gap = Math.hypot(a.u - b.u, a.v - b.v) - r.r;
                if (gap < CLEAR) problems.push(`${s.name}: ${r.what} behind ${h.who} facing ${Math.round((yaw * 180) / Math.PI)}° at ${Math.round((pitch * 180) / Math.PI)}° (${gap.toFixed(2)} m)`);
              }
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
    console.info(`heads ${heads}, round things ${rounds}, head–thing pairs at three tilts and their directions ${pairs}`);
  });
});

// ----- Posts behind heads -----

/** The upright posts of a model placed as objects.ts places it: its pieces of `material` standing taller than `tall` metres and thin. */
function posts(file: string, x: number, y: number, rotation: number, scale: number, material: string, tall: number): { at: Vec; top: number }[] {
  const yaw = -rotation;
  const base = ground(x, y);
  return pieces(file, [material])
    .filter((p) => p.hi.y - p.lo.y > tall && p.hi.x - p.lo.x < 0.25 && p.hi.z - p.lo.z < 0.25)
    .map((p) => ({ at: { x: x * W + p.c.x * scale * Math.cos(yaw) + p.c.z * scale * Math.sin(yaw), y: base, z: y * W - p.c.x * scale * Math.sin(yaw) + p.c.z * scale * Math.cos(yaw) }, top: base + p.hi.y * scale }));
}

describe('no stall post rises just behind a head (CONTRIBUTING section 3: with the shoulders it would make a T or a cross)', () => {
  it('for every head of the settlements’ people, from eight directions at the people’s tilts', () => {
    const problems: string[] = [];
    let looks = 0;
    for (const fixture of ['start'] as const) {
      for (const s of map.settlements) {
        const l = settlementLayout(map, s);
        const ps = l.stalls.flatMap((t) => posts(variantFile(/^market_stall_[a-z]$/, Math.floor(t.variation * 37)), t.x, t.y, t.rotation, t.scale, 'wood_hewn', 1.5));
        if (ps.length === 0) continue;
        // The settlement's people (the family's places there are family.ts's, step 29b's).
        const people = villageLayout(map, s);
        for (const h of people.map((p) => headOf(p.key, p.move, p.x, p.y, p.body))) {
          for (const yaw of EIGHT) {
            for (const tilt of PEOPLE_TILTS) {
              const a = screen(h.at, tilt, yaw);
              for (const p of ps) {
                looks++;
                const lo = screen(p.at, tilt, yaw);
                const hi = screen({ ...p.at, y: p.top }, tilt, yaw);
                if (hi.v < a.v + 0.15 || lo.v > a.v) continue;
                const f = (a.v - lo.v) / (hi.v - lo.v || 1);
                if (lo.depth + (hi.depth - lo.depth) * f <= a.depth + 0.05) continue;
                const off = Math.abs(lo.u + (hi.u - lo.u) * f - a.u);
                if (off < 0.15) problems.push(`${fixture} ${s}: a stall post behind ${h.who} facing ${Math.round((yaw * 180) / Math.PI)}° at ${Math.round((tilt * 180) / Math.PI)}° (${off.toFixed(2)} m)`);
              }
            }
          }
        }
      }
    }
    expect(looks).toBeGreaterThan(1000);
    expect(problems).toEqual([]);
  });
});
