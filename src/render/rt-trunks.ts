/**
 * Where the map draws tree trunks (step 25c, round 2): for what is dragged on a rope to keep clear of
 * (rt-loads.ts). The trunks are those render/objects.ts draws for a view at the quality level in use:
 * each shown forest hex's stand at its timber level (art/placement.ts `standAt`, with only shown hexes
 * known, as objects.ts asks), thinned as the map thins it (`keptTree` by the level's `treeShare`, round
 * 3), and the lone conifers of the shown open land (`scatterAt`). A stand is read again only for a hex
 * whose timber level or shown neighbours changed, and every stand when the quality level changes.
 * Nothing of a hidden hex is read but whether it is shown.
 */

import { keptTree, scatterAt, standAt, timberLevel, TIMBER_LEVELS } from '../art/placement.ts';
import type { GroundView } from '../art/ground-view.ts';
import { neighbourAt } from '../art/features.ts';
import type { GameMap } from '../sim/index.ts';
import { shownHex } from './explored.ts';

/** How far round a trunk's middle nothing dragged may lie: its foot as the models draw it, world units (35 cm). */
export const TRUNK_REACH = 0.35 / 20;

/** The size of a cell of the look-up grid, world units. */
const CELL = 0.1;

/** The trunks of a view, by cells of a grid for a quick look-up. */
export class Trunks {
  private readonly cells = new Map<number, number[]>();
  private readonly byHex = new Map<number, { key: string; pts: readonly number[] }>();
  private readonly map: GameMap;
  /** The share of a stand's trees the quality level draws (quality.ts `treeShare`). */
  private share: number;
  private view: GroundView | null = null;
  /** For the tests and the numbers: stands read. */
  readonly counts = { stands: 0 };

  constructor(map: GameMap, share = 1) {
    this.map = map;
    this.share = share;
  }

  /** Another quality level: its share of the trees (`treeShare`); every stand is read again. */
  setShare(share: number): void {
    if (share === this.share) return;
    this.share = share;
    this.byHex.clear();
    if (this.view) this.setView(this.view);
  }

  /** The trunks the map draws for `view` (read again only where a hex's stand changed). */
  setView(view: GroundView): void {
    this.view = view;
    const map = this.map;
    const timber = new Map(view.timber.map((t) => [t.hex, t.logs]));
    const shown = (h: number): boolean => shownHex(map, view, h);
    let changed = false;
    const seen = new Set<number>();
    for (const hex of map.hexes) {
      if (!shown(hex.index)) continue;
      const forest = hex.terrain === 'forest';
      const level = forest ? Math.min(TIMBER_LEVELS - 1, timberLevel((timber.get(hex.index) ?? hex.fullTimber) / (hex.fullTimber || 1))) : -1;
      let key = String(level);
      if (forest) for (let d = 0; d < 6; d++) key += shown(neighbourAt(map, hex.index, d)) ? '1' : '0';
      seen.add(hex.index);
      if (this.byHex.get(hex.index)?.key === key) continue;
      changed = true;
      const pts: number[] = [];
      if (forest) {
        this.counts.stands++;
        const { trees } = standAt(map, hex.index, level, shown);
        for (const t of trees) if (keptTree(trees, t, level, this.share)) pts.push(t.x, t.y);
      }
      for (const p of scatterAt(map, hex.index)) if (p.kind === 'conifer') pts.push(p.x, p.y);
      this.byHex.set(hex.index, { key, pts });
    }
    for (const h of [...this.byHex.keys()]) {
      if (seen.has(h)) continue;
      this.byHex.delete(h);
      changed = true;
    }
    if (changed) this.index();
  }

  private index(): void {
    this.cells.clear();
    for (const { pts } of this.byHex.values()) {
      for (let i = 0; i < pts.length; i += 2) {
        const x = pts[i] as number;
        const y = pts[i + 1] as number;
        const k = cellKey(Math.floor(x / CELL), Math.floor(y / CELL));
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(x, y);
      }
    }
  }

  /** Whether a trunk's foot reaches within `r` of the segment from (x0, y0) to (x1, y1), world units. */
  nearSegment(x0: number, y0: number, x1: number, y1: number, r: number): boolean {
    const reach = r + TRUNK_REACH;
    const i0 = Math.floor((Math.min(x0, x1) - reach) / CELL);
    const i1 = Math.floor((Math.max(x0, x1) + reach) / CELL);
    const j0 = Math.floor((Math.min(y0, y1) - reach) / CELL);
    const j1 = Math.floor((Math.max(y0, y1) + reach) / CELL);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l2 = dx * dx + dy * dy;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const list = this.cells.get(cellKey(i, j));
        if (!list) continue;
        for (let k = 0; k < list.length; k += 2) {
          const px = list[k] as number;
          const py = list[k + 1] as number;
          const u = l2 > 0 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2)) : 0;
          if (Math.hypot(px - (x0 + dx * u), py - (y0 + dy * u)) < reach) return true;
        }
      }
    }
    return false;
  }
}

function cellKey(i: number, j: number): number {
  return (i + 4096) * 8192 + (j + 4096);
}
