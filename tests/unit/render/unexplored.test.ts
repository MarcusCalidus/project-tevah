import { describe, expect, it } from 'vitest';
import { hexSteps } from '../../../src/art/people.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { HeightGrid, MIST_LEVEL } from '../../../src/render/heights.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap } from '../../../src/sim/index.ts';

const map = getMap();
const view = playerView(fixtureState('start'));
const shown = (hex: number): boolean => shownHex(map, view, hex);

/** The same map with every plain hex deep in the unexplored land (three steps or more from anything shown) turned into a hill. */
function otherMap(): { other: GameMap; changed: number[] } {
  const near = map.hexes.filter((h) => shown(h.index)).map((h) => h.index);
  const changed = map.hexes.filter((h) => !shown(h.index) && h.terrain === 'plain' && near.every((s) => hexSteps(map, s, h.index) >= 3)).map((h) => h.index);
  const set = new Set(changed);
  const other: GameMap = { ...map, hexes: map.hexes.map((h) => (set.has(h.index) ? { ...h, terrain: 'hill' as const } : h)) };
  return { other, changed };
}

/** A canvas context that keeps what is painted: the pixels put and every drawing call. */
function recorder(): { ctx: unknown; log: unknown[] } {
  const log: unknown[] = [];
  const target: Record<string, unknown> = {
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img: { data: Uint8ClampedArray }) => log.push(Array.from(img.data)),
    createLinearGradient: () => ({ addColorStop: (...a: unknown[]) => log.push(['stop', ...a]) }),
    createRadialGradient: () => ({ addColorStop: (...a: unknown[]) => log.push(['stop', ...a]) }),
  };
  const ctx = new Proxy(target, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => log.push([k, ...a])),
    set: (_t, k: string, v: unknown) => {
      log.push(['set', k, typeof v === 'object' ? 'gradient' : v]);
      return true;
    },
  });
  return { ctx, log };
}

describe('nothing of an unexplored hex is told', () => {
  it('lays unexplored land level under the mist, so two maps that differ only there give the same land', () => {
    const { other, changed } = otherMap();
    expect(changed.length).toBeGreaterThan(10);
    const r = mapRect(map);
    const a = HeightGrid.forMap(map, r, 0.1);
    const b = HeightGrid.forMap(other, r, 0.1);
    // The maps' own land differs ...
    expect(Array.from(a.data)).not.toEqual(Array.from(b.data));
    a.reveal(map, shown);
    b.reveal(other, shown);
    // ... what is shown does not.
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    // Deep in the mist the land lies at the one level that says nothing.
    const deep = map.hexes[changed[0] as number] as { col: number; row: number };
    const x = deep.col + (deep.row & 1) * 0.5;
    expect(a.at(x, deep.row * 0.866)).toBeCloseTo(MIST_LEVEL, 9);
  });

  it('paints the same ground and planning pictures for them', async () => {
    // The painters' module speaks of canvas contexts (DOM types, which the unit tests' type check
    // leaves out): it is loaded by a path the type check does not follow, and given a recording context.
    const painterPath = '../../../src/art/painter.ts';
    type Paint = (ctx: unknown, req: { map: GameMap; scale: number; x: number; y: number; width: number; height: number; shown: (i: number) => boolean }) => void;
    const painter = (await import(/* @vite-ignore */ painterPath)) as { paintGroundColour: Paint; paintPlanning: Paint; terrainSize: (m: GameMap, s: number) => { width: number; height: number } };
    const { other } = otherMap();
    const scale = 10;
    const size = painter.terrainSize(map, scale);
    for (const paint of [painter.paintGroundColour, painter.paintPlanning]) {
      const pictures = [map, other].map((m) => {
        const { ctx, log } = recorder();
        paint(ctx, { map: m, scale, x: 0, y: 0, width: size.width, height: size.height, shown });
        return log;
      });
      expect(pictures[1]).toEqual(pictures[0]);
    }
  });
});
