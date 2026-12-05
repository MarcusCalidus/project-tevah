/**
 * Marks laid on the ground: the selected hex and a path preview.
 *
 * - The selection is a hex outline, a band just inside the hex's edge (three edges meet at each
 *   corner of the grid, so no cross can form). It fades in over half a second; nothing flashes.
 * - A path preview is a dotted line through the hexes' middles, rounded at its turns, that ends in
 *   a small hollow diamond. Dots stop short of each hex edge, so no dot sits on a grid line, and no
 *   arrow or cross is drawn.
 *
 * Each mark exists twice: draped on the relief (seen through trees and roofs faintly, so a hex
 * behind a wood can still be seen to be selected) and flat for the planning view.
 */

import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial } from 'three';
import type { Color } from 'three';
import type { GameMap } from '../sim/index.ts';
import { hexAtPoint, hexCentre, hexCorners } from './coords.ts';
import type { HeightGrid } from './heights.ts';
import { tone } from './standins.ts';

/** Height of a draped mark above the land. */
const LIFT = 0.012;

interface Shape {
  /** Triangles in ground x, z. */
  readonly tris: number[];
}

/** A band along a closed or open polyline, from offset `a` to `b` to its left (ground x, z). */
function band(points: { x: number; z: number }[], closed: boolean, width: number, out: number[]): void {
  const n = points.length;
  const normals = points.map((p, i) => {
    const prev = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)] as { x: number; z: number };
    const next = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)] as { x: number; z: number };
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    return { x: -dz / len, z: dx / len };
  });
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = points[i] as { x: number; z: number };
    const b = points[(i + 1) % n] as { x: number; z: number };
    const na = normals[i] as { x: number; z: number };
    const nb = normals[(i + 1) % n] as { x: number; z: number };
    const a0 = { x: a.x - (na.x * width) / 2, z: a.z - (na.z * width) / 2 };
    const a1 = { x: a.x + (na.x * width) / 2, z: a.z + (na.z * width) / 2 };
    const b0 = { x: b.x - (nb.x * width) / 2, z: b.z - (nb.z * width) / 2 };
    const b1 = { x: b.x + (nb.x * width) / 2, z: b.z + (nb.z * width) / 2 };
    out.push(a0.x, a0.z, b0.x, b0.z, b1.x, b1.z, a0.x, a0.z, b1.x, b1.z, a1.x, a1.z);
  }
}

/** The selection: a band inside the hex's edge, split finely so it follows the relief. */
function selectionShape(map: GameMap, hex: number): Shape {
  const corners = hexCorners(map, hex, 0.9);
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const a = corners[i] as { x: number; z: number };
    const b = corners[(i + 1) % 6] as { x: number; z: number };
    for (let k = 0; k < 10; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / 10, z: a.z + ((b.z - a.z) * k) / 10 });
  }
  const tris: number[] = [];
  band(pts, true, 0.055, tris);
  return { tris };
}

/** Rounds a polyline's turns (corner cutting). */
function rounded(points: { x: number; z: number }[], rounds: number): { x: number; z: number }[] {
  let pts = points;
  for (let r = 0; r < rounds; r++) {
    if (pts.length < 3) return pts;
    const out: { x: number; z: number }[] = [pts[0] as { x: number; z: number }];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i] as { x: number; z: number };
      const b = pts[i + 1] as { x: number; z: number };
      out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    out.push(pts[pts.length - 1] as { x: number; z: number });
    pts = out;
  }
  return pts;
}

/** A filled dot (an octagon, big enough never to shrink to a speck that reads as a plus sign). */
function dot(x: number, z: number, r: number, out: number[]): void {
  for (let i = 0; i < 8; i++) {
    const a0 = ((i + 0.5) / 8) * Math.PI * 2;
    const a1 = ((i + 1.5) / 8) * Math.PI * 2;
    out.push(x, z, x + Math.cos(a1) * r, z + Math.sin(a1) * r, x + Math.cos(a0) * r, z + Math.sin(a0) * r);
  }
}

/** The path: dots along the rounded line, none within reach of a hex edge, and a hollow diamond at the end. */
export function pathShape(map: GameMap, hexes: readonly number[], dotRadius: number): Shape {
  const tris: number[] = [];
  if (hexes.length === 0) return { tris };
  const centres = hexes.map((h) => hexCentre(map, h));
  const end = centres[centres.length - 1] as { x: number; z: number };
  if (centres.length > 1) {
    const line = rounded(centres, 3);
    // Walk the line in small steps; a dot every SPACING, skipped near a change of hex (an edge) and near the end.
    const SPACING = 0.1;
    const step = 0.005;
    let since = SPACING / 2;
    let prevHex = hexAtPoint(map, line[0]?.x ?? 0, line[0]?.z ?? 0);
    const samples: { x: number; z: number; hex: number }[] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i] as { x: number; z: number };
      const b = line[i + 1] as { x: number; z: number };
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (let s = 0; s < len; s += step) {
        const x = a.x + ((b.x - a.x) * s) / len;
        const z = a.z + ((b.z - a.z) * s) / len;
        samples.push({ x, z, hex: hexAtPoint(map, x, z) });
      }
    }
    const edges: number[] = [];
    samples.forEach((p, i) => {
      if (p.hex !== prevHex) edges.push(i);
      prevHex = p.hex;
    });
    const clear = (dotRadius + 0.03) / step;
    samples.forEach((p, i) => {
      since += step;
      if (since < SPACING) return;
      if (edges.some((e) => Math.abs(e - i) < clear)) return;
      if (Math.hypot(p.x - end.x, p.z - end.z) < 0.13) return;
      since = 0;
      dot(p.x, p.z, dotRadius, tris);
    });
  }
  // The end: a small hollow diamond.
  const r = 0.085;
  const diamond = [
    { x: end.x, z: end.z - r },
    { x: end.x + r, z: end.z },
    { x: end.x, z: end.z + r },
    { x: end.x - r, z: end.z },
  ];
  band(diamond, true, 0.026, tris);
  return { tris };
}

/** Turns a shape into a geometry draped on the land (or flat at `flatY`). */
function geometry(shape: Shape, heights: HeightGrid, flatY: number | null): BufferGeometry {
  const pos = new Float32Array((shape.tris.length / 2) * 3);
  for (let i = 0, k = 0; i < shape.tris.length; i += 2, k += 3) {
    const x = shape.tris[i] as number;
    const z = shape.tris[i + 1] as number;
    pos[k] = x;
    pos[k + 1] = flatY ?? heights.at(x, z) + LIFT;
    pos[k + 2] = z;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  return g;
}

interface MarkMeshes {
  readonly draped: Mesh;
  readonly through: Mesh;
  readonly flat: Mesh;
}

function meshes(colour: Color, order: number): MarkMeshes {
  const mk = (opacity: number, depthTest: boolean, ro: number): Mesh => {
    const m = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: colour, transparent: true, opacity, depthTest, depthWrite: false, toneMapped: false, fog: false, side: DoubleSide }));
    m.renderOrder = ro;
    m.frustumCulled = false;
    m.visible = false;
    return m;
  };
  return { draped: mk(0.95, true, order), through: mk(0.3, false, order + 1), flat: mk(0.95, false, 20 + order) };
}

export class Marks {
  readonly group = new Group();
  private readonly map: GameMap;
  private readonly heights: HeightGrid;
  private readonly selection: MarkMeshes;
  private readonly path: MarkMeshes;
  private readonly flatY: number;
  /** 0 to 1: how far the selection has faded in. */
  fade = 0;
  selected = -1;
  private planning = 0;

  constructor(map: GameMap, heights: HeightGrid, flatY: number) {
    this.map = map;
    this.heights = heights;
    this.flatY = flatY;
    this.selection = meshes(tone('paper', 'pale'), 10);
    this.path = meshes(tone('paper', 'pale'), 12);
    for (const m of [this.selection, this.path]) this.group.add(m.draped, m.through, m.flat);
    this.group.name = 'marks';
  }

  private setShape(m: MarkMeshes, draped: Shape | null, flat: Shape | null): void {
    for (const mesh of [m.draped, m.through, m.flat]) mesh.geometry.dispose();
    if (!draped || !flat) {
      for (const mesh of [m.draped, m.through, m.flat]) {
        mesh.geometry = new BufferGeometry();
        mesh.visible = false;
      }
      return;
    }
    const g = geometry(draped, this.heights, null);
    m.draped.geometry = g;
    m.through.geometry = g;
    m.flat.geometry = geometry(flat, this.heights, this.flatY + 0.002);
  }

  /** Marks a hex as selected (-1 for none); the outline fades in. */
  select(hex: number): void {
    this.selected = hex;
    this.fade = 0;
    const s = hex >= 0 ? selectionShape(this.map, hex) : null;
    this.setShape(this.selection, s, s);
    this.apply();
  }

  /** Shows a path preview through these hexes (null or empty for none). */
  setPath(hexes: readonly number[] | null): void {
    if (!hexes || hexes.length === 0) this.setShape(this.path, null, null);
    else this.setShape(this.path, pathShape(this.map, hexes, 0.022), pathShape(this.map, hexes, 0.03));
    this.apply();
  }

  /** Advances the selection's fade; returns true while it still changes. */
  step(dt: number, instant: boolean): boolean {
    if (this.selected < 0 || this.fade >= 1) return false;
    this.fade = instant ? 1 : Math.min(1, this.fade + dt / 0.45);
    this.apply();
    return this.fade < 1;
  }

  setPlanning(p: number): void {
    this.planning = p;
    this.apply();
  }

  private apply(): void {
    const p = this.planning;
    const show = (m: MarkMeshes, on: boolean, k: number): void => {
      m.draped.visible = on && p < 1;
      m.through.visible = on && p < 1;
      m.flat.visible = on && p > 0;
      (m.draped.material as MeshBasicMaterial).opacity = 0.95 * k * (1 - p);
      (m.through.material as MeshBasicMaterial).opacity = 0.32 * k * (1 - p);
      (m.flat.material as MeshBasicMaterial).opacity = 0.95 * k * p;
    };
    show(this.selection, this.selected >= 0, this.fade);
    show(this.path, this.path.draped.geometry.getAttribute('position') !== undefined, 1);
  }

  dispose(): void {
    for (const m of [this.selection, this.path]) {
      for (const mesh of [m.draped, m.through, m.flat]) {
        mesh.geometry.dispose();
        (mesh.material as MeshBasicMaterial).dispose();
      }
    }
  }
}
