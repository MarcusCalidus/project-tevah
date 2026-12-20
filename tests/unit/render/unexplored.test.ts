import { describe, expect, it } from 'vitest';
import { hexSteps } from '../../../src/art/people.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { HeightGrid, MIST_LEVEL } from '../../../src/render/heights.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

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

  it('paints the same planning picture and the same marks when every hidden wood, hill, plain, water and ford changes, also next to shown land (step 26h)', async () => {
    const painterPath = '../../../src/art/painter.ts';
    type Req = { map: GameMap; scale: number; x: number; y: number; width: number; height: number; shown: (i: number) => boolean };
    const painter = (await import(/* @vite-ignore */ painterPath)) as {
      paintPlanning: (ctx: unknown, req: Req) => void;
      planningMarks: (m: GameMap, shown?: (i: number) => boolean) => readonly { id: number; kind: string; x: number; y: number }[];
      terrainSize: (m: GameMap, s: number) => { width: number; height: number };
    };
    // Every hidden wood, hill and plain turned into another; then every hidden water and ford into
    // plain land, and every hidden water into a ford (the river on told land is drawn from told hexes
    // only, ground.ts shownRiver).
    const turns: readonly Readonly<Partial<Record<string, string>>>[] = [{ plain: 'forest', forest: 'hill', hill: 'plain' }, { water: 'plain', ford: 'plain' }, { water: 'ford', ford: 'water' }];
    let riverBorders = 0;
    for (const [fixture, turn] of [['start', turns[0]], ['midgame', turns[0]], ['start', turns[1]], ['midgame', turns[1]], ['late', turns[1]], ['midgame', turns[2]]] as const) {
      const v = playerView(fixtureState(fixture));
      const told = (hex: number): boolean => shownHex(map, v, hex);
      const changed = map.hexes.filter((h) => !told(h.index) && turn?.[h.terrain] !== undefined);
      // Some of them border shown land, where a mass or the river of a hidden hex would reach in.
      const bordering = changed.filter((h) => map.hexes.some((o) => told(o.index) && hexSteps(map, o.index, h.index) === 1)).length;
      if (turn === turns[0]) expect(bordering).toBeGreaterThan(5);
      else riverBorders += bordering;
      const set = new Set(changed.map((h) => h.index));
      const other: GameMap = { ...map, hexes: map.hexes.map((h) => (set.has(h.index) ? { ...h, terrain: turn?.[h.terrain] as typeof h.terrain } : h)) };
      // The fields' pieces follow what is shown, as the map's layers tell them (art/plots.ts).
      showPlots(map, told);
      showPlots(other, told);
      const scale = 24;
      const size = painter.terrainSize(map, scale);
      const pictures = [map, other].map((m) => {
        const { ctx, log } = recorder();
        painter.paintPlanning(ctx, { map: m, scale, x: 0, y: 0, width: size.width, height: size.height, shown: told });
        return log;
      });
      expect(pictures[1], `${fixture} ${JSON.stringify(turn)}`).toEqual(pictures[0]);
      const marks = [map, other].map((m) => painter.planningMarks(m, told).map((k) => [k.id, k.kind, k.x, k.y]));
      expect(marks[1], fixture).toEqual(marks[0]);
    }
    // Hidden water and fords next to told river hexes were among them.
    expect(riverBorders).toBeGreaterThan(3);
  });
});
