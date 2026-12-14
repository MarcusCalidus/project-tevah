import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { siteWork } from '../../../src/art/ark.ts';
import { onScreen, PEOPLE_TILTS } from '../../../src/art/rounds.ts';
import { handleAxis, posing } from '../../../src/render/tools.ts';
import type { ToolKind } from '../../../src/render/tools.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import { glbNodes } from './ark-glb.ts';

/**
 * Step 26f (CONTRIBUTING section 3: "a tool with a head across its handle, such as a mallet, an axe or an
 * adze, drawn hanging or lying by itself: draw it in a hand or at a slant"; section 4: "in 3D a shape is
 * seen from many angles"). A slant holds for one camera only. A head stands square to its handle in the
 * tool itself, and two lines square to each other are seen square on the screen whenever the line of
 * sight is square to either of them: for a handle leaning at any slant some direction of a camera that
 * turns all round and tilts from 26 to 50 degrees (or looks straight down) is square to the head or to
 * the handle, and there the tool shows a T. So no tool with a head across its handle lies by itself on
 * the map: the hewers hold their adzes and the fellers their axes (figure_props.glb), and the smith's
 * finished tools are heads without handles.
 *
 * The measure: the angle on the screen between a tool's head and its handle, from every direction round
 * (every 5 degrees) at the tilts where people show (`PEOPLE_TILTS`) and from straight above; a tool shows
 * a T where the angle is within 25 degrees of square and both the head and the handle show at least
 * 30 % of their length. It is run on the tools the building ground lays (art/ark.ts `siteWork`, posed as
 * render/objects.ts poses them: render/tools.ts `posing`, turned and scaled 1.6) and on the hafted tools
 * of the smithy's and the smith's wares' files (an iron piece at the end of a thin wooden shaft). Step
 * 26e's layout of three tools at the trestle and the smithy's two tools leaning on its low wall fail it.
 */

const map = getMap();
const FILES: Readonly<Record<ToolKind, string>> = { axe: 'tool_axe', adze: 'tool_adze', mallet: 'tool_mallet' };
const YAWS = Array.from({ length: 72 }, (_, i) => (i * 5 * Math.PI) / 180);
const TILTS = [...PEOPLE_TILTS, Math.PI / 2];
const SQUARE_OFF = (25 * Math.PI) / 180;
const SHOWN = 0.3;

type V3 = [number, number, number];

/** Every triangle corner of one material in a model file (glTF frame: x east, y up, z south). */
function pointsOf(file: string, material: string): V3[] {
  const out: V3[] = [];
  for (const t of glbNodes(file).values()) {
    for (let i = 0; i < t.material.length; i++) {
      if (t.material[i] !== material) continue;
      for (let k = 0; k < 3; k++) out.push([t.pos[i * 9 + k * 3] as number, t.pos[i * 9 + k * 3 + 1] as number, t.pos[i * 9 + k * 3 + 2] as number]);
    }
  }
  return out;
}

/** The main axis of a set of points (power iteration on their spread), their middle, and their extent along it and off it. */
function mainAxis(pts: readonly V3[]): { axis: Vector3; centre: Vector3; length: number; off: number } {
  const c = new Vector3();
  for (const p of pts) c.add(new Vector3(...p));
  c.divideScalar(Math.max(1, pts.length));
  const cov = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p[0] - c.x, p[1] - c.y, p[2] - c.z];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) cov[a * 3 + b] = (cov[a * 3 + b] as number) + (d[a] as number) * (d[b] as number);
  }
  const C = (i: number): number => cov[i] as number;
  let u = new Vector3(0.31, 0.53, 0.79).normalize();
  for (let k = 0; k < 60; k++) u = new Vector3(C(0) * u.x + C(1) * u.y + C(2) * u.z, C(3) * u.x + C(4) * u.y + C(5) * u.z, C(6) * u.x + C(7) * u.y + C(8) * u.z).normalize();
  let lo = Infinity;
  let hi = -Infinity;
  let off = 0;
  for (const p of pts) {
    const d = new Vector3(...p).sub(c);
    const t = d.dot(u);
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
    off = Math.max(off, d.addScaledVector(u, -t).length());
  }
  return { axis: u, centre: c, length: hi - lo, off };
}

/** The worst view of a head and a handle (unit directions in the world): how near square on the screen (radians off square) and where. */
function worstView(head: Vector3, handle: Vector3): { off: number; yaw: number; tilt: number } {
  let worst = { off: Infinity, yaw: 0, tilt: 0 };
  for (const yaw of YAWS) {
    for (const tilt of TILTS) {
      const h = onScreen(head.x, head.y, head.z, tilt, yaw);
      const s = onScreen(handle.x, handle.y, handle.z, tilt, yaw);
      const hl = Math.hypot(h.u, h.v);
      const sl = Math.hypot(s.u, s.v);
      if (hl < SHOWN || sl < SHOWN) continue;
      const angle = Math.acos(Math.min(1, Math.abs(h.u * s.u + h.v * s.v) / (hl * sl)));
      const off = Math.PI / 2 - angle;
      if (off < worst.off) worst = { off, yaw, tilt };
    }
  }
  return worst;
}

const deg = (r: number): number => Math.round((r * 180) / Math.PI);

/** A tool file's handle (head to butt) and head direction, in the file's frame. */
function toolAxes(kind: ToolKind): { handle: ReturnType<typeof handleAxis>; head: Vector3 } {
  const file = FILES[kind];
  const wood = pointsOf(file, 'wood_hewn');
  const flat = Float32Array.from(wood.flat());
  const axis = handleAxis(flat, kind === 'mallet' ? null : Float32Array.from(pointsOf(file, 'iron').flat()));
  const along = axis.butt.clone().sub(axis.head).normalize();
  let headPts: V3[];
  if (kind === 'mallet') {
    // The mallet's head is of the handle's wood: the points that stand well off the handle's line near its head end.
    headPts = wood.filter((p) => {
      const d = new Vector3(...p).sub(axis.head);
      const t = d.dot(along);
      return t < 0.15 && d.addScaledVector(along, -t).length() > 0.035;
    });
  } else headPts = pointsOf(file, 'iron');
  return { handle: axis, head: mainAxis(headPts).axis };
}

/** The ark's laid tools as render/objects.ts places them: (head, handle) directions in the world. */
function laidTools(): { label: string; head: Vector3; handle: Vector3 }[] {
  const out: { label: string; head: Vector3; handle: Vector3 }[] = [];
  for (const fixture of FIXTURES) {
    for (const tool of siteWork(map, playerView(fixtureState(fixture))).tools) {
      const { handle, head } = toolAxes(tool.kind);
      const rim = tool.kind === 'axe' ? Math.max(...pointsOf(FILES.axe, 'bark_conifer').map((p) => p[2])) : null;
      const m = new Matrix4().makeRotationY(-tool.rotation).multiply(new Matrix4().makeScale(1.6, 1.6, 1.6)).multiply(posing(handle, tool.kind, rim));
      const a = handle.head.clone().applyMatrix4(m);
      const b = handle.butt.clone().applyMatrix4(m);
      const lin = new Matrix4().extractRotation(m);
      out.push({ label: `${fixture}: ${tool.kind}`, head: head.clone().applyMatrix4(lin).normalize(), handle: b.sub(a).normalize() });
    }
  }
  return out;
}

/** Step 26e's layout of the tools at the work's trestle (art/ark.ts before step 26f): axe, adze, mallet turned 0.4, −0.4, 0.35. */
function oldLaidTools(): { label: string; head: Vector3; handle: Vector3 }[] {
  return (['axe', 'adze', 'mallet'] as const).map((kind, k) => {
    const { handle, head } = toolAxes(kind);
    const rim = kind === 'axe' ? Math.max(...pointsOf(FILES.axe, 'bark_conifer').map((p) => p[2])) : null;
    const m = new Matrix4().makeRotationY(-([0.4, -0.4, 0.35][k] as number)).multiply(posing(handle, kind, rim));
    const a = handle.head.clone().applyMatrix4(m);
    const b = handle.butt.clone().applyMatrix4(m);
    return { label: `26e: ${kind}`, head: head.clone().applyMatrix4(new Matrix4().extractRotation(m)).normalize(), handle: b.sub(a).normalize() };
  });
}

/** Triangles of one material split into pieces that share corners. */
function pieces(file: string, material: string): V3[][] {
  const tris: V3[][] = [];
  for (const t of glbNodes(file).values()) {
    for (let i = 0; i < t.material.length; i++) {
      if (t.material[i] !== material) continue;
      tris.push([0, 1, 2].map((k) => [t.pos[i * 9 + k * 3] as number, t.pos[i * 9 + k * 3 + 1] as number, t.pos[i * 9 + k * 3 + 2] as number]));
    }
  }
  const key = (p: V3): string => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;
  const parent = tris.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
    return i;
  };
  const seen = new Map<string, number>();
  tris.forEach((t, i) => {
    for (const p of t) {
      const k = key(p);
      const j = seen.get(k);
      if (j === undefined) seen.set(k, i);
      else parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, V3[]>();
  tris.forEach((t, i) => {
    const r = find(i);
    const g = groups.get(r) ?? [];
    g.push(...t);
    groups.set(r, g);
  });
  return [...groups.values()];
}

/** The hafted tools of a model file: each thin wooden shaft (at least 0.3 m long, at most 0.05 m off its line) with an iron piece at one of its ends. */
function hafted(file: string): { label: string; head: Vector3; handle: Vector3 }[] {
  const irons = pieces(file, 'iron').map(mainAxis);
  const out: { label: string; head: Vector3; handle: Vector3 }[] = [];
  for (const shaft of pieces(file, 'wood_hewn').map(mainAxis)) {
    if (shaft.length < 0.3 || shaft.off > 0.05) continue;
    for (const end of [-1, 1]) {
      const tip = shaft.centre.clone().addScaledVector(shaft.axis, (end * shaft.length) / 2);
      for (const iron of irons) {
        if (iron.centre.distanceTo(tip) > iron.length / 2 + 0.08) continue;
        out.push({ label: `${file}: iron at (${iron.centre.x.toFixed(2)}, ${iron.centre.y.toFixed(2)}, ${iron.centre.z.toFixed(2)})`, head: iron.axis, handle: shaft.axis });
      }
    }
  }
  return out;
}

describe('no tool with a head across its handle lies by itself (CONTRIBUTING section 3)', () => {
  it('the measure catches step 26e’s three tools at the trestle', () => {
    for (const t of oldLaidTools()) expect(worstView(t.head, t.handle).off, t.label).toBeLessThan(SQUARE_OFF);
  });

  it('the building ground lays no tool that shows a T from any direction round, at the tilts where people show or from above', () => {
    for (const t of laidTools()) {
      const w = worstView(t.head, t.handle);
      expect(w.off, `${t.label}: ${deg(Math.PI / 2 - w.off)} degrees between head and handle at yaw ${deg(w.yaw)}, tilt ${deg(w.tilt)}`).toBeGreaterThanOrEqual(SQUARE_OFF);
    }
  });

  for (const file of ['smithy', 'smith_wares_weapons', 'home_courtyard', 'home_courtyard_lod1']) {
    it(`${file}: no hafted piece shows its head across its shaft from any direction round`, () => {
      for (const t of hafted(file)) {
        const w = worstView(t.head, t.handle);
        expect(w.off, `${t.label}: ${deg(Math.PI / 2 - w.off)} degrees between head and shaft at yaw ${deg(w.yaw)}, tilt ${deg(w.tilt)}`).toBeGreaterThanOrEqual(SQUARE_OFF);
      }
    });
  }

  it('smithy: nothing of iron lies on the low wall at the front right (round 3: loose heads there read as dark wedges, not as tools)', () => {
    // The wall: models_buildings.py `smithy`, x 1.2 to 2.7 m, 1.0 m high, at y0 − 1.3 (glTF z 2.8 to 2.4).
    const onWall = pieces('smithy', 'iron').filter((p) => p.some(([x, y, z]) => x > 1.1 && x < 2.8 && y > 0.95 && z > 2.3 && z < 2.9));
    expect(onWall.length).toBe(0);
  });

  it('the measure finds the spears of the wares (a head along its shaft) and passes them', () => {
    const spears = hafted('smith_wares_weapons');
    expect(spears.length).toBeGreaterThanOrEqual(3);
  });
});

/**
 * The smith's wares (models_buildings.py `smith_wares_weapons`): the weapons stay plain, few and never in
 * use, with no guard (CONTRIBUTING section 2). Every piece of iron (a spearhead, a blade) lies along its
 * bench: from no direction round, at the people's tilts or from above, is it seen near square across the
 * bench's long edges (a bar across a band), and in plan it lies inside the bench's top, never across an
 * edge. Step 26e's blades lay turned 26 to 46 degrees on their bench and fail.
 */
describe('the smith’s wares lie along their benches', () => {
  const irons = pieces('smith_wares_weapons', 'iron').map((p) => ({ shape: mainAxis(p), pts: p }));
  const boards = pieces('smith_wares_weapons', 'wood_hewn')
    .map((p) => ({ shape: mainAxis(p), pts: p }))
    .filter((b) => b.shape.length > 1.5 && b.shape.off > 0.1);

  it('has its two benches and its spearheads and blades', () => {
    expect(boards.length).toBe(2);
    expect(irons.length).toBeGreaterThanOrEqual(7);
  });

  const boardOf = (iron: (typeof irons)[number]): (typeof boards)[number] =>
    boards.reduce((a, b) => (Math.abs(a.shape.centre.z - iron.shape.centre.z) + Math.abs(a.shape.centre.x - iron.shape.centre.x) <= Math.abs(b.shape.centre.z - iron.shape.centre.z) + Math.abs(b.shape.centre.x - iron.shape.centre.x) ? a : b));
  const label = (iron: (typeof irons)[number]): string => `iron at (${iron.shape.centre.x.toFixed(2)}, ${iron.shape.centre.z.toFixed(2)})`;

  it('no spearhead or blade is seen near square across its bench’s edges, from any direction round', () => {
    for (const iron of irons) {
      const w = worstView(iron.shape.axis, boardOf(iron).shape.axis);
      expect(w.off, `${label(iron)}: ${deg(Math.PI / 2 - w.off)} degrees across its bench at yaw ${deg(w.yaw)}, tilt ${deg(w.tilt)}`).toBeGreaterThanOrEqual(SQUARE_OFF);
    }
  });

  it('every spearhead and blade lies inside its bench’s top in plan, over no edge', () => {
    for (const iron of irons) {
      const board = boardOf(iron);
      // glTF z across the bench, x along it.
      const z0 = Math.min(...board.pts.map((p) => p[2]));
      const z1 = Math.max(...board.pts.map((p) => p[2]));
      const x0 = Math.min(...board.pts.map((p) => p[0]));
      const x1 = Math.max(...board.pts.map((p) => p[0]));
      for (const p of iron.pts) {
        expect(p[2], label(iron)).toBeGreaterThan(z0);
        expect(p[2], label(iron)).toBeLessThan(z1);
        expect(p[0], label(iron)).toBeGreaterThan(x0);
        expect(p[0], label(iron)).toBeLessThan(x1);
      }
    }
  });
});
