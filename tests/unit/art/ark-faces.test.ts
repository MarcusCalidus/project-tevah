/**
 * No face of the ark is missing where the camera can see (CONTRIBUTING section 4: "In 3D a shape is
 * seen from many angles"; decision 162: the camera turns). The test reads the built kit files and, for
 * every build step of every kind of bay (the walls with the side entrance, at the seam, an entrance
 * on top or in the end, compartments or open holds, a fourth deck), puts the step's node where it
 * stands with what is built before it, in its own bay and in the bays beside it. Then it looks at it
 * from the eight directions the camera can face, at tilts from 11 degrees (the shallowest ray of the
 * closest zoom: its tilt of 26 degrees less half the field of view) to straight down: wherever a
 * triangle shows its back (it faces away from that camera) and a ray from it toward the camera meets
 * no triangle that faces the camera (one that faces away is not drawn and hides nothing), the camera
 * would look through the model at a face that is not there.
 *
 * The full-detail bays are seen beside bays that are one step behind (a step goes on bay by bay, so
 * the end of a wall's course at a bay border is open to the camera while the next bay lacks it); the
 * low-detail bays beside bays of the same step (at their zoom a plank's end is below a pixel), and the
 * far stand-ins are the whole ark. Downward faces are never seen (every ray of the camera goes down)
 * and are not asked for.
 */
import { describe, expect, it } from 'vitest';
import { arkPlan, HALF_HI, HALF_LO, halfAt, nodeHalf } from '../../../src/art/ark.ts';
import type { ArkPiece } from '../../../src/art/ark.ts';
import { getMap } from '../../../src/sim/index.ts';
import type { StageId } from '../../../src/sim/index.ts';
import { Bvh, cross, dot, glbNodes, moved } from './ark-glb.ts';
import type { NodeTris } from './ark-glb.ts';
import { DESIGNS as VIEW_DESIGNS, stageAt } from './ark-views.ts';

const BAY = 25 * 0.445;
const HW = 30 * 0.445 - 0.445;
const Z1 = 0.88;
const STOREY = (HW - Z1) / 3;

const DECKS = ['deck1_1', 'deck1_2', 'deck2_1', 'deck2_2', 'deck3_1', 'deck3_2'];
const FRAME = ['frame_1', 'frame_2', 'frame_3', 'frame_4'];
const ROOMS = ['rooms_a_1', 'rooms_a_2', 'rooms_a_3'];
const COAT = ['tar_out_1', 'tar_out_2', 'tar_out_3', 'tar_in_1', 'tar_in_2'];
const ROOF = ['roof_1', 'roof_2', 'roof_3', 'roof_tar'];
/** The steps of a bay in the order of the stages (frame, entrance, decks, compartments, coating, window). */
const PLAIN = [...FRAME, ...DECKS, ...ROOMS, ...COAT, ...ROOF];
const v = (names: string[], suffix: string, which: string[]): string[] => names.map((n) => (which.includes(n) ? n + suffix : n));
const WALLS = ['frame_2', 'frame_3', 'frame_4', 'tar_out_1', 'tar_out_2', 'tar_out_3', 'tar_in_1', 'tar_in_2'];
const SEAMS = ['frame_2', 'frame_3', 'frame_4', 'tar_out_1', 'tar_out_2', 'tar_out_3'];

interface Path {
  readonly name: string;
  readonly nodes: readonly string[];
}

function paths(kind: 'mid' | 'end'): Path[] {
  const holds = PLAIN.map((n) => (n === 'rooms_a_1' ? 'rooms_b_1' : n)).filter((n) => !n.startsWith('rooms_a'));
  const decks4 = [...FRAME, ...DECKS, 'deck4_1', 'deck4_2'];
  const out: Path[] = [
    { name: 'plain', nodes: PLAIN },
    { name: 'open holds', nodes: holds },
    { name: 'four decks', nodes: decks4 },
  ];
  if (kind === 'mid') {
    const side = v(PLAIN, '_door', WALLS);
    side.splice(4, 0, 'door_side');
    out.push({ name: 'side entrance', nodes: side });
    const top = v(v(PLAIN, '_seam', SEAMS), '_door', ['roof_2', 'roof_3', 'roof_tar']);
    out.push({ name: 'seam, entrance on top', nodes: [...top, 'door_top'] });
  } else {
    const end = v(PLAIN, '_door', WALLS);
    end.splice(4, 0, 'door_end');
    out.push({ name: 'end entrance', nodes: end });
  }
  return out;
}

/** The node's base step (without `_door`, `_seam`). */
const base = (n: string): string => n.replace(/_(door|seam)$/, '');

/** A node as it stands: the rooms on every storey of three. */
function placed(file: string, node: string): NodeTris[] {
  const t = glbNodes(file).get(node);
  if (!t) throw new Error(`no node ${node} in ${file}`);
  if (node.startsWith('rooms_')) return [0, 1, 2].map((j) => moved(t, 0, j * STOREY));
  return [t];
}

/** The camera's rays back toward it: eight directions, tilts from 11 degrees to straight down. */
const TOWARD: number[][] = (() => {
  const out: number[][] = [];
  for (let yaw = 0; yaw < 360; yaw += 45) {
    for (const tilt of [11, 26, 45, 65, 80]) {
      const y = (yaw * Math.PI) / 180;
      const p = (tilt * Math.PI) / 180;
      // The camera looks along (sin yaw, -, -cos yaw) in glTF's frame (z south); the ray back is the opposite.
      out.push([-Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)]);
    }
  }
  out.push([0, 1, 0]);
  return out;
})();

const SAMPLES = [
  [1 / 3, 1 / 3, 1 / 3],
  [0.7, 0.15, 0.15],
  [0.15, 0.7, 0.15],
  [0.15, 0.15, 0.7],
];

interface Hole {
  node: string;
  at: number[];
  toward: number[];
  corners: number[];
}

/** The triangles of `node` that show their back to a camera with nothing in front of them. */
function holes(node: string, own: readonly NodeTris[], scene: Bvh, offset: number, limit = 5): { count: number; first: Hole[] } {
  let count = 0;
  const first: Hole[] = [];
  let index = offset;
  for (const set of own) {
    const p = set.pos;
    for (let i = 0; i < p.length; i += 9, index++) {
      const a = [p[i] as number, p[i + 1] as number, p[i + 2] as number];
      const e1 = [(p[i + 3] as number) - (a[0] as number), (p[i + 4] as number) - (a[1] as number), (p[i + 5] as number) - (a[2] as number)];
      const e2 = [(p[i + 6] as number) - (a[0] as number), (p[i + 7] as number) - (a[1] as number), (p[i + 8] as number) - (a[2] as number)];
      const n = cross(e1, e2);
      const area = Math.hypot(n[0] as number, n[1] as number, n[2] as number);
      if (area < 1e-6) continue;
      const nn = n.map((x) => x / area);
      for (const r of TOWARD) {
        if (dot(nn, r) > -0.02) continue; // faces the camera, or edge on
        let open = false;
        let at: number[] = [];
        for (const s of SAMPLES) {
          at = [0, 1, 2].map((k) => (s[0] as number) * (p[i + k] as number) + (s[1] as number) * (p[i + 3 + k] as number) + (s[2] as number) * (p[i + 6 + k] as number));
          // From a hair behind the face, so that a face lying on it (the other side of a board) counts.
          const o = at.map((x, k) => x - (r[k] as number) * 1e-4);
          if (!scene.hits(o, r, 0, index)) {
            open = true;
            break;
          }
        }
        if (open) {
          count++;
          if (first.length < limit) first.push({ node, at: at.map((x) => Math.round(x * 100) / 100), toward: r.map((x) => Math.round(x * 100) / 100), corners: Array.from(p.subarray(i, i + 9), (x) => Math.round(x * 100) / 100) });
          break;
        }
      }
    }
  }
  return { count, first };
}

/** Checks every step of a file's paths; returns the holes found, by node. */
function check(file: string, kind: 'mid' | 'end', neighbour: string, behind: boolean): Map<string, { count: number; first: Hole[] }> {
  const found = new Map<string, { count: number; first: Hole[] }>();
  const done = new Set<string>();
  for (const path of paths(kind)) {
    path.nodes.forEach((node, i) => {
      const before = path.nodes.slice(0, i);
      const key = `${node}|${before.join(',')}`;
      if (done.has(key)) return;
      done.add(key);
      // The bays beside it: plain middle bays, one step behind (full detail) or at the same step.
      const at = PLAIN.indexOf(base(node));
      const upTo = at >= 0 ? at : PLAIN.indexOf('deck1_1');
      const theirs = PLAIN.slice(0, behind || at < 0 ? upTo : upTo + 1).filter((n) => n !== 'rooms_b_1');
      const near: NodeTris[] = [];
      // three bays each way (a ray at a low tilt runs far inside the hull before it meets a wall)
      for (const dx of kind === 'mid' ? [-3, -2, -1, 1, 2, 3] : [1, 2, 3]) for (const n of theirs) for (const t of placed(neighbour, n)) near.push(moved(t, dx * BAY));
      const own = placed(file, node);
      const rest = before.flatMap((n) => placed(file, n));
      const scene = new Bvh([...own, ...rest, ...near]);
      const h = holes(node, own, scene, 0);
      if (h.count === 0) return;
      const prev = found.get(`${path.name}: ${node}`);
      if (!prev) found.set(`${path.name}: ${node}`, h);
    });
  }
  return found;
}

function report(found: Map<string, { count: number; first: Hole[] }>): string[] {
  return [...found].map(([k, h]) => `${k}: ${h.count} triangles seen from behind, e.g. ${h.first.map((x) => `at ${x.at.join(' ')} toward ${x.toward.join(' ')}${process.env.ARK_FACES_DEBUG ? ` [${x.corners.join(' ')}]` : ''}`).join('; ')}`);
}

describe('the ark seen from every side (no face missing where the camera can look)', () => {
  it('in full detail, a middle bay', () => {
    expect(report(check('ark_bay_mid', 'mid', 'ark_bay_mid', true))).toEqual([]);
  }, 300_000);
  it('in full detail, an end bay', () => {
    expect(report(check('ark_bay_end', 'end', 'ark_bay_mid', true))).toEqual([]);
  }, 300_000);
  it('in low detail, a middle bay', () => {
    expect(report(check('ark_bay_mid_lod1', 'mid', 'ark_bay_mid_lod1', false))).toEqual([]);
  }, 300_000);
  it('in low detail, an end bay', () => {
    expect(report(check('ark_bay_end_lod1', 'end', 'ark_bay_mid_lod1', false))).toEqual([]);
  }, 300_000);
  it('the far stand-ins of the whole ark', () => {
    const nodes = ['far_shell', 'far_floor', 'far_coat', 'far_gap', 'far_roof', 'far_roof_tar'];
    const found = new Map<string, { count: number; first: Hole[] }>();
    nodes.forEach((node, i) => {
      // the floor is shown only while there is no roof
      const before = nodes.slice(0, i).filter((n) => !(n === 'far_floor' && node.startsWith('far_roof')));
      const own = placed('ark_far', node);
      const scene = new Bvh([...own, ...before.flatMap((n) => placed('ark_far', n))]);
      const h = holes(node, own, scene, 0);
      if (h.count > 0) found.set(node, h);
    });
    expect(report(found)).toEqual([]);
  }, 300_000);
});

/**
 * A deck laid bay by bay (step 26d), each state as the plan itself shows it (`arkPlan`, which takes
 * the nodes from art/ark.ts `shownNodes`): a bay at the deck's front (its first unit done: in a bay as
 * it is, the first step and the west half of the second; in a mirrored bay, the half of the second
 * toward the laid bays alone) and a bay laid whole with the next one still bare; in a middle bay west
 * of the seam and one east of it (mirrored), and in both end bays. Around it stand the plan's own
 * pieces of the three bays on either side: laid whole to the west, two steps behind to the east. The
 * kit's nodes keep the heights and widths the kit has (the design's scales are left out, as above).
 * Besides no face missing: the front bay's floor reaches the laid bays (a half shown the wrong way
 * round would leave a gap there that shows no face from behind).
 */
const DECK_CASES: { design: number; decks: number[] }[] = [
  { design: 0, decks: [1, 2, 3] },
  { design: 2, decks: [4] },
];

/** A node's triangles mirrored along x (as a mirrored bay stands), turned the right way round again. */
function mirroredTris(t: NodeTris): NodeTris {
  const pos = Float64Array.from(t.pos);
  for (let i = 0; i < pos.length; i += 9) {
    for (const j of [0, 3, 6]) pos[i + j] = -pos[i + j]!;
    for (let k = 0; k < 3; k++) {
      const b = pos[i + 3 + k]!;
      pos[i + 3 + k] = pos[i + 6 + k]!;
      pos[i + 6 + k] = b;
    }
  }
  return { pos, material: t.material };
}

/** A piece of the plan as it stands, in the frame of the bay `around` (the kit's own heights). */
function standing(p: ArkPiece, low: boolean, around: number): NodeTris[] {
  const { node, half } = nodeHalf(p.node);
  const file = `ark_bay_${p.file}`;
  const t = (low ? glbNodes(`${file}_lod1`).get(node) : undefined) ?? glbNodes(file).get(node);
  if (!t) throw new Error(`no node ${node} in ${file}`);
  let own = half ? halfOf(t, half) : t;
  if (p.mirror) own = mirroredTris(own);
  const sets = node.startsWith('rooms_') ? [0, 1, 2].map((j) => moved(own, 0, j * STOREY)) : [own];
  return sets.map((x) => moved(x, (p.bay - around) * BAY));
}

function halfOf(t: NodeTris, half: string): NodeTris {
  const keep: number[] = [];
  const material: string[] = [];
  for (let i = 0; i < t.pos.length; i += 9) {
    if (halfAt((t.pos[i]! + t.pos[i + 3]! + t.pos[i + 6]!) / 3) !== half) continue;
    keep.push(...t.pos.subarray(i, i + 9));
    material.push(t.material[i / 9] ?? '');
  }
  return { pos: Float64Array.from(keep), material };
}

/** The west end of a floor's top faces (the highest level faces that face up), in the bay's frame. */
function floorWest(sets: readonly NodeTris[]): number {
  let top = -Infinity;
  for (const t of sets) for (let i = 0; i < t.pos.length; i += 9) if (Math.max(t.pos[i + 1]!, t.pos[i + 4]!, t.pos[i + 7]!) - Math.min(t.pos[i + 1]!, t.pos[i + 4]!, t.pos[i + 7]!) < 1e-4) top = Math.max(top, t.pos[i + 1]!);
  let west = Infinity;
  for (const t of sets)
    for (let i = 0; i < t.pos.length; i += 9) {
      const ys = [t.pos[i + 1]!, t.pos[i + 4]!, t.pos[i + 7]!];
      if (Math.max(...ys) - Math.min(...ys) > 1e-4 || Math.abs(ys[0]! - top) > 1e-3) continue;
      west = Math.min(west, t.pos[i]!, t.pos[i + 3]!, t.pos[i + 6]!);
    }
  return west;
}

/** Every deck state of the file's kind, from the plan; the holes found, by state, and the faults of the floor's reach. */
function deckStates(kind: 'mid' | 'end', low: boolean): { found: Map<string, { count: number; first: Hole[] }>; reach: string[]; seen: string[] } {
  const map = getMap();
  const found = new Map<string, { count: number; first: Hole[] }>();
  const reach: string[] = [];
  const seen: string[] = [];
  for (const { design: d, decks } of DECK_CASES) {
    const design = VIEW_DESIGNS[d]!;
    const n = (design.hull_length as number) / 25;
    const door = Math.floor(n / 2);
    const bays = kind === 'mid' ? [2, n - 3] : [0, n - 1];
    for (const k of decks) {
      for (const b of bays) {
        for (const [state, done] of [
          ['front', 2 * b + 1],
          ['whole', 2 * b + 2],
        ] as const) {
          const plan = arkPlan(map, stageAt(design, `deck_${k}` as StageId, Math.min(1, (done + 0.5) / (2 * n))));
          if (!plan) throw new Error('no plan');
          // The bays as the near and middle zooms draw them, in full or low detail (farther out the walls
          // are the far stand-ins, checked above; the deck pieces there are the same, ark.test).
          const list = plan.pieces;
          const mine = (p: ArkPiece): boolean => p.bay === b && new RegExp(`^deck${k}_`).test(p.node);
          const ownPieces = list.filter(mine);
          const name = `${n} bays, deck ${k}, bay ${b}${b > door ? ' (mirrored)' : ''} ${state}: ${ownPieces.map((p) => p.node).join(' ')}`;
          seen.push(name);
          if (ownPieces.length === 0) {
            reach.push(`${name}: nothing laid`);
            continue;
          }
          const own = ownPieces.flatMap((p) => standing(p, low, b));
          const near = list.filter((p) => p.bay >= 0 && Math.abs(p.bay - b) <= 3 && !mine(p)).flatMap((p) => standing(p, low, b));
          const h = holes(`deck${k}`, own, new Bvh([...own, ...near]), 0);
          if (h.count > 0) found.set(name, h);
          // The floor runs on from the laid bays (west), or from the hull's west end wall (0.12 m in).
          const west = floorWest(own);
          if (west > -BAY / 2 + 0.15) reach.push(`${name}: its floor starts ${(west + BAY / 2).toFixed(2)} m east of the bay's west border`);
        }
      }
    }
  }
  return { found, reach, seen };
}

describe('a deck laid bay by bay, seen from every side beside bare bays (step 26d)', () => {
  for (const [kind, low] of [
    ['mid', false],
    ['end', false],
    ['mid', true],
    ['end', true],
  ] as const) {
    it(`ark_bay_${kind}${low ? '_lod1' : ''}: at the front and whole, beside laid bays west and bare bays east, as the plan shows them`, () => {
      const { found, reach, seen } = deckStates(kind, low);
      expect(seen.length).toBe(16);
      // The mirrored bay at its front shows the half of the second step alone (round 2 of step 26d).
      expect(seen.filter((s) => s.includes('(mirrored) front') && new RegExp(`: deck\\d_2${HALF_HI}$`).test(s)).length).toBe(4);
      expect(seen.filter((s) => !s.includes('(mirrored)') && s.includes(' front:') && new RegExp(`: deck\\d_1 deck\\d_2${HALF_LO}$`).test(s)).length).toBe(4);
      expect(reach).toEqual([]);
      expect(report(found)).toEqual([]);
    }, 300_000);
  }
});
