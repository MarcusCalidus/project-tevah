import { describe, expect, it } from 'vitest';
import { getMap } from '../../../src/sim/index.ts';
import type { GameMap } from '../../../src/sim/index.ts';

/**
 * No hex line is painted into the ground's colour (the shader's input) or the planning picture
 * (decision 156): fault 6 of the review of step 24. The views ask the painters with no `grid` at all,
 * as here; that must paint exactly what an explicit `grid: false` paints, and a grid must show when
 * one is asked for (so the comparison can see one).
 */

const map = getMap();

/** A canvas context that keeps the pixels put and every drawing call. */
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

describe('no hex line on the ground or in the planning view', () => {
  it('paints the ground’s colour and the planning picture as the views ask for them without any grid', async () => {
    const painterPath = '../../../src/art/painter.ts';
    type Req = { map: GameMap; scale: number; x: number; y: number; width: number; height: number; grid?: boolean };
    type Paint = (ctx: unknown, req: Req) => void;
    const painter = (await import(/* @vite-ignore */ painterPath)) as { paintGroundColour: Paint; paintPlanning: Paint; hexPixelRect: (c: number, r: number, s: number) => { x: number; y: number; width: number; height: number } };
    const scale = 24;
    // Home and the hexes round it: open land, fields, a wood, the building ground.
    const h = map.hexes[map.home] as { col: number; row: number };
    const a = painter.hexPixelRect(h.col - 2, h.row - 2, scale);
    const b = painter.hexPixelRect(h.col + 2, h.row + 2, scale);
    const box = { x: a.x, y: a.y, width: b.x + b.width - a.x, height: b.y + b.height - a.y };
    for (const [name, paint] of [['ground', painter.paintGroundColour], ['planning', painter.paintPlanning]] as const) {
      const paintWith = (grid?: boolean): unknown[] => {
        const { ctx, log } = recorder();
        paint(ctx, { map, scale, ...box, ...(grid === undefined ? {} : { grid }) });
        return log;
      };
      const asked = paintWith();
      expect(asked, `${name}: as the views ask`).toEqual(paintWith(false));
      expect(paintWith(true), `${name}: a grid asked for shows`).not.toEqual(asked);
    }
  });
});
