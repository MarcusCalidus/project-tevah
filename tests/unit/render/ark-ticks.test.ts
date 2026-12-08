import { PerspectiveCamera } from 'three';
import type { Material } from 'three';
import { describe, expect, it } from 'vitest';
import { arkPlan } from '../../../src/art/ark.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { getMap } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';
import { ark, arkLayer, bareLayer, finishedView, kitFile, totalWork, viewAt } from './ark-files.ts';
import type { ArkLayer, Drawn } from './ark-files.ts';

const { ARK_FADE_S, arkInputOf } = ark;

/**
 * Step 25a, after review: the ark fed as the engine in ticks feeds it (a small step of work every
 * tick, a frame's step of time after each), at 1x, 2x and 4x. Nothing shown ever goes back: no piece
 * that is seen is taken away before it is up, none is set back, and nothing comes up faster than
 * CONTRIBUTING section 4 allows; once it has come to rest, the ark is the one a fresh build makes.
 * And the ark's progress is the newest given, whoever gave it.
 */

const base = finishedView();
const total = totalWork(base);
const map = getMap();
const empty: PlayerView = { ...base, design: { ...base.design, hull_length: null } };
const upTo = (id: string): number => {
  let a = 0;
  for (const s of base.stages) {
    if (s.stage === id) return a;
    a += s.amount ?? 0;
  }
  return a;
};
const focus = (layer: ArkLayer, zoom = 0.2, bay = 4): void => {
  const plan = arkPlan(map, base);
  if (!plan) throw new Error('no ark');
  layer.setFocus(plan.shape.bayX[bay] as number, plan.shape.rowY, zoom, 0.9);
};

const id = (d: Drawn): string => `${d.material}|${d.geometry}|${d.matrix.map((v) => v.toFixed(6)).join(',')}`;
const lines = (layer: ArkLayer): string[] =>
  layer
    .drawn()
    .map((d) => `${id(d)}|${d.visible ? 1 : 0}|${d.alpha.toFixed(4)}|${d.rank}`)
    .sort();

/** What is drawn by identity (several of one kind at one place counted apart), with its alpha and whether it shows. */
function byId(layer: ArkLayer): Map<string, Drawn> {
  const out = new Map<string, Drawn>();
  for (const d of layer.drawn()) {
    let k = id(d);
    for (let n = 1; out.has(k); n++) k = `${id(d)}#${n}`;
    out.set(k, d);
  }
  return out;
}

/** A fresh layer at `w`: from no ark straight to it. */
async function freshAt(w: number, zoom = 0.2, bay = 4): Promise<ArkLayer> {
  const fresh = await arkLayer('high');
  focus(fresh, zoom, bay);
  fresh.grow(arkInputOf(empty));
  fresh.grow(arkInputOf(viewAt(base, w)));
  return fresh;
}

describe('fed tick by tick, nothing shown goes back and nothing comes up too fast', () => {
  for (const [speed, dt] of [
    ['1x', 0.1],
    ['2x', 0.05],
    ['4x', 0.025],
  ] as const) {
    it(`grows through every stage at ${speed} (a tick every ${dt} s, 0.16 units of work a tick, as eight coaters do)`, async () => {
      const layer = await arkLayer('high');
      // Close on the coat's front's bays: full detail there, low detail beyond.
      focus(layer, 0.2, 5);
      layer.grow(arkInputOf(viewAt(base, 0)));
      let last = byId(layer);
      let faded = 0;
      let swapped = 0;
      const problems: string[] = [];
      let quiet = true;
      for (let w = 0.16, tick = 0; w <= total + 0.16; w += 0.16, tick++) {
        const changed = layer.grow(arkInputOf(viewAt(base, Math.min(total, w))));
        const moving = layer.step(dt);
        if (!changed && quiet && !moving) continue;
        quiet = !moving;
        const now = byId(layer);
        for (const [k, d] of now) {
          const was = last.get(k);
          if (!was) {
            // New: from nothing, by one frame's time at most (or standing at once on a jump: a new stage's many pieces).
            if (d.alpha > 0 && d.alpha < 1) expect(d.alpha).toBeLessThanOrEqual(1 / 60 / ARK_FADE_S + 1e-6);
            if (d.alpha < 1 && d.visible) faded++;
            continue;
          }
          if (d.alpha < was.alpha - 1e-9) problems.push(`set back at ${w.toFixed(2)}: ${k.slice(0, 60)} ${was.alpha} -> ${d.alpha}`);
          if (d.alpha - was.alpha > dt / ARK_FADE_S + 1e-6) problems.push(`too fast at ${w.toFixed(2)}: ${k.slice(0, 60)} ${was.alpha} -> ${d.alpha}`);
        }
        for (const [k, was] of last) {
          if (now.has(k) || !was.visible) continue;
          // A piece that was seen goes only once it is up, and a trimmed coat only when a coat up at once stands where it stood.
          if (was.alpha < 1) problems.push(`dropped while coming up at ${w.toFixed(2)}: ${k.slice(0, 60)} at ${was.alpha}`);
          if (was.geometry.startsWith('trim:')) {
            swapped++;
            const place = was.matrix.map((v) => v.toFixed(6)).join(',');
            const covered = [...now.values()].some((d) => d.visible && d.alpha >= 1 && d.material === was.material && d.matrix.map((v) => v.toFixed(6)).join(',') === place);
            if (!covered) problems.push(`trimmed coat gone uncovered at ${w.toFixed(2)}: ${k.slice(0, 60)}`);
          }
        }
        last = now;
        if (problems.length > 5) break;
      }
      expect(problems).toEqual([]);
      // It did grow while watched, the coat's front included.
      expect(faded).toBeGreaterThan(100);
      expect(swapped).toBeGreaterThan(50);
      // At rest it is the ark a fresh build makes.
      layer.step(1 / 60);
      layer.step(1);
      expect(layer.growing).toBe(false);
      expect(lines(layer)).toEqual(lines(await freshAt(total, 0.2, 5)));
    }, 900_000);
  }

  it('lays the coat’s new strip over what is shown and fades it in, at every level of detail', async () => {
    const layer = await arkLayer('high');
    focus(layer, 0.2, 5);
    let w = upTo('coating') + 100;
    layer.grow(arkInputOf(viewAt(base, w)));
    let seen = false;
    for (let i = 0; i < 200 && !seen; i++) {
      w += 0.16;
      const changed = layer.grow(arkInputOf(viewAt(base, w)));
      const fresh = layer.drawn().filter((d) => d.geometry.startsWith('trim:') && d.alpha === 0);
      // A new cut's piece is there at once, at nothing, and comes up (the trimmed coat's own alpha).
      if (changed && fresh.length > 0) {
        seen = true;
        layer.step(0.1);
        const after = layer.drawn().filter((d) => d.geometry.startsWith('trim:') && d.alpha > 0 && d.alpha < 1);
        expect(after.length).toBeGreaterThan(0);
        // Its shadow comes up with it: a depth material of its own whose fade is the piece's alpha.
        const coming = layer.trimShadows().filter((t) => t.alpha < 1);
        expect(coming.length).toBeGreaterThan(0);
        const disposed = new Set<Material>();
        for (const t of coming) {
          expect(t.depth).toBeDefined();
          expect(t.fade).toBeCloseTo(t.alpha, 6);
          expect(t.fade as number).toBeLessThan(1);
          t.depth?.addEventListener('dispose', () => disposed.add(t.depth as Material));
        }
        // At rest: no trimmed mesh keeps a depth material of its own, and those it had are let go.
        layer.step(1 / 60);
        layer.step(1);
        expect(layer.trimShadows().every((t) => t.depth === undefined)).toBe(true);
        expect(disposed.size).toBe(new Set(coming.map((t) => t.depth)).size);
      }
      layer.step(0.1);
    }
    expect(seen).toBe(true);
  });

  it('draws by a hashed alpha only while something comes up', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    const a = upTo('frame') + 300;
    layer.grow(arkInputOf(viewAt(base, a)));
    expect(layer.hashed).toEqual([]);
    layer.grow(arkInputOf(viewAt(base, a + 15)));
    expect(layer.growing).toBe(true);
    expect(layer.hashed.length).toBeGreaterThan(0);
    layer.step(1 / 60);
    layer.step(1);
    expect(layer.growing).toBe(false);
    expect(layer.hashed).toEqual([]);
  });

  it('draws in the order a fresh build draws, as three.js sorts each batch for a camera', async () => {
    const camera = new PerspectiveCamera(40, 1.6, 0.01, 100);
    const plan = arkPlan(map, base);
    if (!plan) throw new Error('no ark');
    camera.position.set(plan.shape.bayX[4] as number, 1.2, plan.shape.rowY + 2.5);
    camera.lookAt(plan.shape.bayX[4] as number, 0.2, plan.shape.rowY);
    camera.updateMatrixWorld(true);
    const layer = await arkLayer('high');
    focus(layer);
    // Grown in steps, through jumps back, so that its instances' ids are not those of a fresh build.
    for (const w of [upTo('deck_2') + 100, 200, upTo('coating') + 140, upTo('compartments'), upTo('coating') + 150]) {
      layer.grow(arkInputOf(viewAt(base, w)));
      for (let k = 0; k < 40; k++) {
        layer.grow(arkInputOf(viewAt(base, w + k * 0.4)));
        layer.step(0.1);
      }
    }
    layer.step(1);
    const w = upTo('coating') + 150 + 39 * 0.4;
    const fresh = await freshAt(w);
    expect(layer.drawOrder(camera)).toEqual(fresh.drawOrder(camera));
  });
});

describe('the ark is the newest given, whoever gave it', () => {
  const at = (w: number): PlayerView => viewAt(base, w);

  it('a new plan re-lays the gear and leaves the ark at a later setArk’s progress', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    layer.update(at(900));
    layer.grow(arkInputOf(at(1000)));
    layer.step(1 / 60);
    layer.step(1);
    layer.updateGear(at(900), {});
    layer.step(1);
    expect(lines(layer)).toEqual(lines(await freshAt(1000)));
  });

  it('the kit arriving after a setArk builds that, not the last view’s', async () => {
    const layer = bareLayer('high');
    focus(layer);
    layer.update(at(900));
    layer.grow(arkInputOf(at(1000)));
    await layer.loadKit(kitFile, async () => undefined);
    expect(layer.growing).toBe(false);
    expect(lines(layer)).toEqual(lines(await freshAt(1000)));
  });

  it('a later view wins over an earlier setArk, also with older stages (standing at once: a step back)', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    layer.grow(arkInputOf(at(1000)));
    layer.update(at(900));
    expect(layer.growing).toBe(false);
    expect(lines(layer)).toEqual(lines(await freshAt(900)));
  });

  it('standNext is not used up by a view that changes nothing drawn', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    const a = upTo('frame') + 300;
    layer.grow(arkInputOf(at(a)));
    layer.standNext();
    // The same ark again (a view equal to what is drawn): nothing placed.
    expect(layer.grow(arkInputOf(at(a + 0.01)))).toBe(false);
    layer.grow(arkInputOf(at(a + 15)));
    expect(layer.growing).toBe(false);
    expect(layer.drawn().every((d) => d.alpha === 1)).toBe(true);
  });

  it('standNext in the middle of a fade leaves nothing coming up after the next change', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    const a = upTo('frame') + 300;
    layer.grow(arkInputOf(at(a)));
    layer.grow(arkInputOf(at(a + 15)));
    layer.step(0.1);
    expect(layer.growing).toBe(true);
    layer.standNext();
    layer.grow(arkInputOf(at(a + 30)));
    expect(layer.growing).toBe(false);
    expect(layer.drawn().every((d) => d.alpha === 1)).toBe(true);
    expect(lines(layer)).toEqual(lines(await freshAt(a + 30)));
  });

  it('after standNext the next change stands at once, however small', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    const a = upTo('frame') + 300;
    layer.grow(arkInputOf(at(a)));
    layer.standNext();
    layer.grow(arkInputOf(at(a + 15)));
    expect(layer.growing).toBe(false);
    expect(layer.drawn().every((d) => d.alpha === 1)).toBe(true);
    // And the one after that comes up again.
    layer.grow(arkInputOf(at(a + 30)));
    expect(layer.growing).toBe(true);
  });
});

describe('a change of the design with the ark grown stands at once and is a fresh build', () => {
  const designs: Partial<PlayerView['design']>[] = [{ hull_height: 40 }, { door_position: 'end' }, { deck_count: 2 }, { hull_length: 250 }, { hull_width: 60 }];
  /**
   * Land that is not level: it falls to the east and to the south, so the ark's base (the lowest
   * ground under the hull) moves with its length and width while the pieces of the west bays stay.
   */
  const slope = (x: number, z: number): number => -0.04 * x - 0.02 * z;

  for (const [name, land] of [
    ['on level land', undefined],
    ['on sloping land', slope],
  ] as const) {
    it(name, async () => {
      for (const w of [300, 900, 1700, 2100]) {
        for (const d of designs) {
          const layer = await arkLayer('high', land);
          focus(layer);
          layer.grow(arkInputOf(viewAt(base, w)));
          layer.step(1);
          const v: PlayerView = { ...viewAt(base, w), design: { ...base.design, ...d } as PlayerView['design'] };
          layer.grow(arkInputOf(v));
          expect(layer.growing).toBe(false);
          const fresh = await arkLayer('high', land);
          focus(fresh);
          fresh.grow(arkInputOf(v));
          expect(lines(layer)).toEqual(lines(fresh));
        }
      }
    }, 900_000);
  }
});

describe('the land under the ark changes (a hex beside it explored): the ark moves with its base', () => {
  it('stands on the new lowest ground at once, as a fresh build on that land', async () => {
    const rect = { x0: -50, z0: -50, x1: 50, z1: 50 };
    const sample = (x: number, z: number): number => 0.03 * Math.sin(x * 0.7) + 0.02 * z;
    const grid = new HeightGrid(rect, 0.25, undefined, sample);
    const layer = new ark.ArkLayer(map, grid, QUALITIES.high);
    await layer.loadKit(kitFile, async () => undefined);
    focus(layer);
    const v = viewAt(base, 1700);
    layer.grow(arkInputOf(v));
    // The land under the east end sinks (as when the mist lifts from a hex): the same progress, a lower base.
    const plan = arkPlan(map, base);
    if (!plan) throw new Error('no ark');
    for (let j = 0; j < grid.nz; j++) for (let i = 0; i < grid.nx; i++) if (grid.xAt(i) > plan.shape.east - 0.5) grid.data[j * grid.nx + i] = (grid.data[j * grid.nx + i] as number) - 0.1;
    layer.grow(arkInputOf(v));
    layer.step(1 / 60);
    layer.step(1);
    const freshGrid = new HeightGrid(rect, 0.25, Float32Array.from(grid.data));
    const fresh = new ark.ArkLayer(map, freshGrid, QUALITIES.high);
    await fresh.loadKit(kitFile, async () => undefined);
    focus(fresh);
    fresh.grow(arkInputOf(v));
    expect(lines(layer)).toEqual(lines(fresh));
  });
});
