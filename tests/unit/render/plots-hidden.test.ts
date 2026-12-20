import { describe, expect, it } from 'vitest';
import { features, neighbourList } from '../../../src/art/features.ts';
import { hexAtWorld, worldCentre } from '../../../src/art/hex.ts';
import { fieldEdgeLayout } from '../../../src/art/placement.ts';
import { newPlotPoint, pieceVersion, plotAt, showPlots, shownToPlots } from '../../../src/art/plots.ts';
import type { PlotPoint } from '../../../src/art/plots.ts';
import { FIXTURES, getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap, PlayerView } from '../../../src/sim/index.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { Crops } from '../../../src/render/crops.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { pickHex } from '../../../src/render/pick.ts';
import { Ray, Vector3 } from 'three';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/**
 * Blocker 1 of the review of step 24: a field's piece tells nothing of hidden land. Each hidden
 * neighbour of each shown field is turned into water, a settlement, a field and built ground (home,
 * the ark's ground), and no shown point of any piece, bound, bank, furrow or crop row moves.
 */

const map = getMap();
const AS = ['water', 'settlement', 'field', 'home', 'ark'] as const;

/** A copy of the map with these hexes turned into `terrain`, its lists made again. */
function turned(hexes: ReadonlySet<number>, terrain: string): GameMap {
  const copy = JSON.parse(JSON.stringify(map)) as { hexes: { index: number; terrain: string }[]; fields: number[]; settlements: number[] };
  for (const h of copy.hexes) if (hexes.has(h.index)) h.terrain = terrain;
  copy.fields = copy.hexes.filter((h) => h.terrain === 'field').map((h) => h.index);
  copy.settlements = copy.hexes.filter((h) => h.terrain === 'settlement').map((h) => h.index);
  return copy as unknown as GameMap;
}

/** The fixtures' views, and views with each field at the edge of the explored land (some of its neighbours hidden). */
function views(): { name: string; view: PlayerView }[] {
  const out: { name: string; view: PlayerView }[] = FIXTURES.map((f) => ({ name: f, view: playerView(fixtureState(f)) }));
  const start = playerView(fixtureState('start'));
  for (const f of map.fields) {
    const explored = start.explored.map(() => 0);
    explored[f] = 1;
    // Its neighbours on one side shown, on the other hidden; and one more ring beyond the shown ones.
    const nb = neighbourList(map, f);
    nb.forEach((n, i) => {
      if (i % 2 === 0) explored[n] = 1;
    });
    out.push({ name: `edge ${f}`, view: { ...start, explored } });
  }
  return out;
}

const same = (a: PlotPoint, b: PlotPoint): boolean => a.owner === b.owner && a.shared === b.shared && Math.abs(Math.min(1, a.edge) - Math.min(1, b.edge)) < 1e-12 && Math.abs(a.bound - b.bound) < 1e-12;

describe('a field’s piece tells nothing of hidden land', () => {
  it('no shown point of a piece, its bound, banks or furrows moves when hidden neighbours of shown fields become water, a settlement, a field or built ground', () => {
    let points = 0;
    let cases = 0;
    let banks = 0;
    let pathMoved = 0;
    for (const { name, view } of views()) {
      const shown = (h: number): boolean => shownHex(map, view, h);
      const fields = map.fields.filter(shown);
      const hidden = new Set(fields.flatMap((f) => neighbourList(map, f)).filter((n) => !shown(n)));
      if (hidden.size === 0) continue;
      showPlots(map, shown);
      const p = newPlotPoint();
      const q = newPlotPoint();
      for (const terrain of AS) {
        const other = turned(hidden, terrain);
        showPlots(other, shown);
        cases++;
        for (const f of fields) {
          const c = worldCentre(f % map.cols, Math.floor(f / map.cols));
          for (let x = c.x - 0.9; x <= c.x + 0.9; x += 0.03) {
            for (let z = c.y - 0.9; z <= c.y + 0.9; z += 0.03) {
              const at = hexOf(x, z);
              if (at < 0 || !shown(at)) continue;
              plotAt(map, x, z, p);
              plotAt(other, x, z, q);
              points++;
              if (!same(p, q)) expect(q, `${name}, hidden land as ${terrain}: the piece at ${x.toFixed(2)},${z.toFixed(2)} moved`).toEqual(p);
            }
          }
          expect(features(other).plots[f], `${name}, ${terrain}: furrows of ${f}`).toEqual(features(map).plots[f]);
          // The berms keep off the worn paths. Until step 26i the paths' routes were worked out from the
          // whole map (U26, a known leak of their own), and where they moved near the field its berms
          // were left out here (86 cases of 165); since then the paths are routed over told land only
          // (art/features.ts), so none moves and every field's berms are compared.
          if (pathsNear(other, f) !== pathsNear(map, f)) pathMoved++;
          expect(fieldEdgeLayout(other, f), `${name}, ${terrain}: banks of ${f}`).toEqual(fieldEdgeLayout(map, f));
          banks++;
        }
      }
    }
    expect(cases).toBeGreaterThan(40);
    expect(points).toBeGreaterThan(100_000);
    expect(banks).toBeGreaterThan(150);
    expect(pathMoved).toBe(0);
  }, 600_000);

  it('and the crop rows of every shown field lie where they lay', () => {
    const rect = mapRect(map);
    for (const fixture of ['early', 'midgame', 'late'] as const) {
      const view = playerView(fixtureState(fixture));
      const shown = (h: number): boolean => shownHex(map, view, h);
      const hidden = new Set(map.fields.filter(shown).flatMap((f) => neighbourList(map, f)).filter((n) => !shown(n)));
      const looks = new Map(map.fields.map((f) => [f, 'growing' as const]));
      const rows = (m: GameMap): number[] => {
        const heights = new HeightGrid(rect, 0.25, new Float32Array(Math.ceil((rect.x1 - rect.x0) / 0.25 + 1) * Math.ceil((rect.z1 - rect.z0) / 0.25 + 1)));
        showPlots(m, shown);
        const crops = new Crops(m, heights);
        crops.set(looks, shown, 64);
        const pos = crops.mesh.geometry.getAttribute('position');
        const out: number[] = [];
        for (let i = 0; i < (pos?.count ?? 0); i++) out.push(Math.round((pos?.getX(i) ?? 0) * 1e6), Math.round((pos?.getZ(i) ?? 0) * 1e6));
        return out;
      };
      const base = rows(map);
      expect(base.length).toBeGreaterThan(100);
      for (const terrain of AS) expect(rows(turned(hidden, terrain)), `${fixture}, hidden land as ${terrain}`).toEqual(base);
    }
  }, 300_000);

  it('a hidden field has no piece, and changing what is shown changes only the pieces near it', () => {
    const view = playerView(fixtureState('early'));
    const shown = (h: number): boolean => shownHex(map, view, h);
    showPlots(map, () => true);
    const before = map.fields.map((f) => pieceVersion(map, f));
    const changed = showPlots(map, shown);
    expect(showPlots(map, shown)).toEqual([]);
    for (const f of map.fields) expect(pieceVersion(map, f) !== before[map.fields.indexOf(f)]).toBe(changed.includes(f));
    // A newly shown hex of open land changes no piece: the plots keep what they had and only learn
    // that it is shown (exploring costs nothing here).
    const open = map.hexes.find((h) => !shown(h.index) && h.terrain === 'plain');
    expect(open).toBeDefined();
    if (open) {
      const versions = map.fields.map((f) => pieceVersion(map, f));
      expect(showPlots(map, (h) => shown(h) || h === open.index)).toEqual([]);
      expect(map.fields.map((f) => pieceVersion(map, f))).toEqual(versions);
      expect(shownToPlots(map, open.index)).toBe(true);
      showPlots(map, shown);
      expect(shownToPlots(map, open.index)).toBe(false);
    }
    const p = newPlotPoint();
    for (const f of map.fields.filter((h) => !shown(h))) {
      const c = worldCentre(f % map.cols, Math.floor(f / map.cols));
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        for (const r of [0, 0.2, 0.4]) if (plotAt(map, c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, p)) expect(p.owner).not.toBe(f);
      }
    }
  });
});

describe('picking (fault 2 of the review)', () => {
  it('no tap on shown land gives a hex that is not shown, in any fixture', () => {
    let taps = 0;
    for (const f of FIXTURES) {
      const view = playerView(fixtureState(f));
      const shown = (h: number): boolean => shownHex(map, view, h);
      showPlots(map, shown);
      for (const h of map.hexes.filter((x) => shown(x.index) && neighbourList(map, x.index).some((n) => !shown(n)))) {
        const c = worldCentre(h.col, h.row);
        for (let dx = -0.5; dx <= 0.5; dx += 0.05) {
          for (let dz = -0.5; dz <= 0.5; dz += 0.05) {
            const x = c.x + dx;
            const z = c.y + dz;
            if (hexOf(x, z) !== h.index) continue;
            const ray = new Ray(new Vector3(x, 5, z), new Vector3(0, -1, 0));
            const hex = pickHex(map, ray, () => 0, 0, map);
            taps++;
            expect(shown(hex), `${f}: a tap at ${x.toFixed(2)},${z.toFixed(2)} gave hidden hex ${hex}`).toBe(true);
          }
        }
      }
    }
    expect(taps).toBeGreaterThan(1000);
  });
});

/** The worn paths near a field's piece, as text (the points of every path that comes within a hex of it). */
function pathsNear(m: GameMap, f: number): string {
  const c = worldCentre(f % m.cols, Math.floor(f / m.cols));
  return JSON.stringify(
    features(m)
      .paths.map((p) => [...p.xs].flatMap((x, i) => (Math.hypot(x - c.x, (p.ys[i] as number) - c.y) < 1.2 ? [Math.round(x * 1e6), Math.round((p.ys[i] as number) * 1e6)] : [])))
      .filter((p) => p.length > 0)
      .sort(),
  );
}

function hexOf(x: number, z: number): number {
  const { col, row } = hexAtWorld(x, z);
  return col < 0 || row < 0 || col >= map.cols || row >= map.rows ? -1 : row * map.cols + col;
}
