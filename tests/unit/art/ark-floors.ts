/**
 * The laid floor of a deck as a plan places it, read from the built kit files (step 26d): which
 * stretches of the hull's length a deck's pieces cover. Shared by the ladder walk (ark-shapes) and the
 * bay-by-bay test (ark.test), which checks that the drawn share matches the stage's number.
 */
import { BAY_M, halfAt, nodeHalf } from '../../../src/art/ark.ts';
import type { ArkPiece } from '../../../src/art/ark.ts';
import { glbNodes } from './ark-glb.ts';

const floors = new Map<string, [number, number][]>();

/** The floor of a node (or of one half of it) in its own frame: the x spans of its top faces. */
export function floorOf(file: string, placed: string): [number, number][] {
  const key = `${file}|${placed}`;
  const hit = floors.get(key);
  if (hit) return hit;
  const { node, half } = nodeHalf(placed);
  const t = glbNodes(file).get(node);
  if (!t) throw new Error(`${file}: no node ${node}`);
  const p = t.pos;
  let top = -Infinity;
  for (let i = 0; i < p.length; i += 9) {
    const ys = [p[i + 1]!, p[i + 4]!, p[i + 7]!];
    if (Math.max(...ys) - Math.min(...ys) < 1e-4) top = Math.max(top, ys[0]!);
  }
  const out: [number, number][] = [];
  for (let i = 0; i < p.length; i += 9) {
    const xs = [p[i]!, p[i + 3]!, p[i + 6]!];
    const ys = [p[i + 1]!, p[i + 4]!, p[i + 7]!];
    if (Math.max(...ys) - Math.min(...ys) > 1e-4 || Math.abs(ys[0]! - top) > 1e-3) continue;
    if (half && halfAt((xs[0]! + xs[1]! + xs[2]!) / 3) !== half) continue;
    out.push([Math.min(...xs), Math.max(...xs)]);
  }
  floors.set(key, out);
  return out;
}

/** The stretches deck k's pieces cover (metres from the ark's west end), merged where they meet (5 cm). */
export function deckSpans(pieces: readonly ArkPiece[], k: number, low: boolean): [number, number][] {
  const spans: [number, number][] = [];
  for (const p of pieces) {
    if (p.bay < 0 || !new RegExp(`^deck${k}_`).test(p.node)) continue;
    const file = `ark_bay_${p.file}${low ? '_lod1' : ''}`;
    const mid = (p.bay + 0.5) * BAY_M;
    for (const [a, b] of floorOf(file, p.node)) spans.push(p.mirror ? [mid - b, mid - a] : [mid + a, mid + b]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1] + 0.05) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

/** The edges of deck k's laid floor across the hull (metres from the west end), the hull's own ends left out. */
export function deckEdges(pieces: readonly ArkPiece[], k: number, bays: number, low: boolean): number[] {
  // The end walls' inner faces stand 0.12 m in from the hull's ends.
  return deckSpans(pieces, k, low)
    .flat()
    .filter((x) => x > 0.2 && x < bays * BAY_M - 0.2);
}
