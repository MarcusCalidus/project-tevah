import { describe, expect, it } from 'vitest';
import { arkPlan } from '../../../src/art/ark.ts';
import { getMap, playerView, rtEngine } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';
import { ark, arkLayer, finishedView, totalWork, viewAt } from './ark-files.ts';
import type { ArkLayer } from './ark-files.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const { ARK_FADE_S, arkInputOf, steppedBack } = ark;

/**
 * Step 25a: the ark grows by the pieces that changed. Whatever way progress is reached (small steps,
 * jumps, steps back), the ark drawn is the ark a fresh build at that progress draws: the same pieces
 * of the kit, at the same places, shown or hidden alike.
 */

/** Frames until what comes up is up: the first frame after a change moves a piece by one frame's time at most. */
function up(layer: ArkLayer): void {
  layer.step(1 / 60);
  layer.step(1);
}

/**
 * What a layer draws, as sorted lines: each instance's kit geometry, matrix, whether it shows, its
 * alpha, and (with `order`) its place in its batch's draw order, so that where two faces lie at one
 * depth the same one wins as after a rebuild.
 */
function drawn(layer: ArkLayer, order = true): string[] {
  return layer
    .drawn()
    .map((d) => `${d.material}|${d.geometry}|${d.matrix.map((v) => v.toFixed(6)).join(',')}|${d.visible ? 1 : 0}|${d.alpha.toFixed(4)}${order ? `|${d.rank}` : ''}`)
    .sort();
}

const base = finishedView();
const total = totalWork(base);
const map = getMap();
/** The design with no hull size: no ark at all (a fresh layer's start). */
const empty: PlayerView = { ...base, design: { ...base.design, hull_length: null } };
/** Where the camera looks: full detail round bays 3 to 5, low detail beyond (as on the map, close up). */
const focus = (layer: ArkLayer, zoom = 0.2): void => {
  const plan = arkPlan(map, base);
  if (!plan) throw new Error('no ark');
  layer.setFocus(plan.shape.bayX[4] as number, plan.shape.rowY, zoom, 0.9);
};

/** Where each stage begins, in units of work. */
const upTo = (id: string): number => {
  let a = 0;
  for (const s of base.stages) {
    if (s.stage === id) return a;
    a += s.amount ?? 0;
  }
  return a;
};

/** Values to walk through: fine steps where a unit is small (the outer coat's front, the roof), coarser elsewhere. */
function walk(from: number, to: number): number[] {
  const out: number[] = [];
  const fine = (w: number): boolean => (w >= upTo('coating') && w < upTo('coating') + 300) || w >= upTo('window');
  for (let w = from; w <= to + 1e-9; w += fine(w) ? 0.43 : 2.9) out.push(w);
  if (out.at(-1) !== to) out.push(to);
  return out;
}

describe('the ark grows by what changed, and is the ark a fresh build makes', () => {
  it('walks forward in small steps through every stage, the pieces coming up as the player watches', async () => {
    const layer = await arkLayer('high');
    const fresh = await arkLayer('high');
    focus(layer);
    focus(fresh);
    layer.update(empty);
    let compared = 0;
    let stepped = 0;
    for (const w of walk(0, total)) {
      const v = viewAt(base, w);
      layer.grow(arkInputOf(v));
      if (layer.growing) stepped++;
      // Up once the fade is over (and what the new pieces hide gone).
      up(layer);
      expect(layer.growing).toBe(false);
      // A fresh build: from no ark straight to this progress.
      fresh.grow(arkInputOf(empty));
      fresh.grow(arkInputOf(v));
      expect(drawn(layer)).toEqual(drawn(fresh));
      compared++;
    }
    expect(compared).toBeGreaterThan(800);
    // Most changes came up while watched (the rest were nothing new to show).
    expect(stepped).toBeGreaterThan(100);
  });

  it('walks in jumps and backwards and is the same as a fresh layer each time', async () => {
    const layer = await arkLayer('high');
    focus(layer, 0.3);
    layer.grow(arkInputOf(empty));
    // Jumps forward and back, then a slow walk back from the coat's front to the frame.
    const coat = upTo('coating') + 130;
    const values = [total, 40, 700, 300, coat, upTo('window') + 18, coat - 3, 1200, total, 0, coat, ...walk(upTo('compartments') - 60, coat).reverse()];
    const checkAt = new Set([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, values.length - 1]);
    for (const [i, w] of values.entries()) {
      layer.grow(arkInputOf(viewAt(base, w)));
      // A step back or a jump is never faded: it stands at once.
      if (i < 11) expect(layer.growing).toBe(false);
      up(layer);
      if (checkAt.has(i)) {
        const fresh = await arkLayer('high');
        focus(fresh, 0.3);
        fresh.grow(arkInputOf(viewAt(base, w)));
        expect(drawn(layer)).toEqual(drawn(fresh));
      } else {
        const fresh = await freshAt(w, 0.3);
        expect(drawn(layer)).toEqual(drawn(fresh));
      }
    }
  });

  it('is the same at the far zooms and at the low level', async () => {
    for (const [quality, zoom] of [
      ['high', 0.8],
      ['low', 0.5],
    ] as const) {
      const layer = await arkLayer(quality);
      const fresh = await arkLayer(quality);
      focus(layer, zoom);
      focus(fresh, zoom);
      layer.grow(arkInputOf(empty));
      for (const w of walk(upTo('frame') + 600, upTo('coating') + 60)) {
        layer.grow(arkInputOf(viewAt(base, w)));
        up(layer);
        fresh.grow(arkInputOf(empty));
        fresh.grow(arkInputOf(viewAt(base, w)));
        expect(drawn(layer)).toEqual(drawn(fresh));
      }
    }
  });

  it('builds no geometry and no material for a change of progress, but the coat front’s own cut-back geometry', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    // A kit geometry goes into its batch once, the first time a piece uses it: after one walk, none is new.
    const once = walk(1, upTo('coating') - 1);
    for (const w of once) {
      layer.grow(arkInputOf(viewAt(base, w)));
      up(layer);
    }
    layer.grow(arkInputOf(viewAt(base, 1)));
    const at = layer.made;
    for (const w of once) {
      layer.grow(arkInputOf(viewAt(base, w)));
      up(layer);
    }
    expect(layer.made).toEqual(at);
    // The coat's front: a geometry of its own for each trimmed piece that changed, nothing more.
    let trims = 0;
    let lastDrawn = new Set(drawn(layer).filter((d) => d.includes('|trim:')));
    for (const w of walk(upTo('coating'), upTo('coating') + 120)) {
      layer.grow(arkInputOf(viewAt(base, w)));
      up(layer);
      const now = new Set(drawn(layer).filter((d) => d.includes('|trim:')));
      trims += [...now].filter((d) => !lastDrawn.has(d)).length;
      lastDrawn = now;
    }
    expect(layer.made.materials).toBe(at.materials);
    expect(layer.made.built - at.built).toBe(trims);
    expect(trims).toBeGreaterThan(0);
  });
});

/** A fresh layer at `w` (a cache per value would not save much: each is a few milliseconds once the kit is in). */
let spare: ArkLayer | null = null;
async function freshAt(w: number, zoom: number): Promise<ArkLayer> {
  spare ??= await arkLayer('high');
  focus(spare, zoom);
  spare.grow(arkInputOf(empty));
  spare.grow(arkInputOf(viewAt(base, w)));
  return spare;
}

describe('a new piece comes up in place, and never at once while the player watches', () => {
  /** Two units of the frame apart: a step forward that adds one bay's piece (full and low detail, and far). */
  const a = upTo('frame') + 300;
  const b = a + 15;

  it('comes up over at least 0.4 s, by its alpha only: no piece moves, and nothing else changes', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    layer.grow(arkInputOf(viewAt(base, a)));
    const before = drawn(layer, false);
    layer.grow(arkInputOf(viewAt(base, b)));
    expect(layer.growing).toBe(true);
    const start = layer.drawn().filter((d) => d.alpha < 1);
    expect(start.length).toBeGreaterThan(0);
    expect(start.every((d) => d.alpha === 0)).toBe(true);
    // What stood before still stands, unchanged.
    const now = drawn(layer, false);
    for (const line of before) expect(now).toContain(line);
    // Brightening never faster than CONTRIBUTING section 4 allows: at 0.39 s it is not yet up.
    // The first frame after the change may come long after the last one: the piece moves by one frame's time.
    layer.step(0.1);
    expect(Math.max(...layer.drawn().filter((d) => d.alpha < 1).map((d) => d.alpha))).toBeLessThanOrEqual(1 / 60 / ARK_FADE_S + 1e-6);
    let t = 1 / 60;
    const alphas: number[] = [];
    while (layer.growing && t < 2) {
      layer.step(1 / 60);
      t += 1 / 60;
      const coming = layer.drawn().filter((d) => d.geometry === start[0]?.geometry && d.matrix.join() === start[0]?.matrix.join());
      alphas.push(coming[0]?.alpha ?? 1);
    }
    expect(t).toBeGreaterThanOrEqual(0.4);
    for (let i = 1; i < alphas.length; i++) expect((alphas[i] as number) - (alphas[i - 1] as number)).toBeLessThanOrEqual(1 / 60 / 0.4 + 1e-6);
    // The pieces never move while they come up: the same matrices as at the start.
    const fresh = await freshAt(b, 0.2);
    focus(layer);
    expect(drawn(layer)).toEqual(drawn(fresh));
  });

  it('stands at once under reduced motion or a still map, and after a jump or a load', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    // The first ark after the kit came in (a load): at once.
    layer.grow(arkInputOf(viewAt(base, a)));
    expect(layer.growing).toBe(false);
    expect(layer.drawn().every((d) => d.alpha === 1)).toBe(true);
    // Reduced motion.
    layer.setStill(true);
    layer.grow(arkInputOf(viewAt(base, b)));
    expect(layer.growing).toBe(false);
    layer.setStill(false);
    // A jump: many units at once.
    layer.grow(arkInputOf(viewAt(base, b + 400)));
    expect(layer.growing).toBe(false);
    // A step back: what goes is gone at once.
    layer.grow(arkInputOf(viewAt(base, b)));
    expect(layer.growing).toBe(false);
    expect(drawn(layer)).toEqual(drawn(await freshAt(b, 0.2)));
    // Reduced motion asked for while a piece comes up: it stands at once.
    focus(layer);
    layer.grow(arkInputOf(viewAt(base, b + 15)));
    expect(layer.growing).toBe(true);
    layer.setStill(true);
    expect(layer.growing).toBe(false);
    expect(layer.drawn().every((d) => d.alpha === 1)).toBe(true);
  });

  it('keeps what a new piece hides until the piece is up, so nothing is seen through for a moment', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    // The roof's last half over a bay hides the rooms and decks inside it.
    const roof = upTo('window') + 12 + 1;
    layer.grow(arkInputOf(viewAt(base, roof)));
    const inside = layer.drawn().length;
    layer.grow(arkInputOf(viewAt(base, roof + 2)));
    expect(layer.growing).toBe(true);
    // Nothing taken away yet.
    expect(layer.drawn().length).toBeGreaterThan(inside);
    layer.step(ARK_FADE_S / 2);
    expect(layer.growing).toBe(true);
    layer.step(ARK_FADE_S);
    expect(layer.growing).toBe(false);
    expect(drawn(layer)).toEqual(drawn(await freshAt(roof + 2, 0.2)));
  });
});

describe('one input for both engines', () => {
  it('takes the design and the stages, which the engine in ticks’ view holds as the season engine’s does', async () => {
    const done = fixtureState('complete');
    const layer = await arkLayer('high');
    const other = await arkLayer('high');
    focus(layer);
    focus(other);
    for (const share of [0, 0.1, 0.33, 0.5, 0.71, 0.9, 1]) {
      const v = viewAt(base, share * total);
      const built = Object.fromEntries(v.stages.map((s) => [s.stage, s.built])) as typeof done.built;
      // The same progress in the season engine's state and in the engine in ticks' state.
      const season = playerView({ ...done, built: { ...done.built, ...built } });
      const rt = rtEngine.view({ ...rtEngine.newRtGame(1), design: done.design, built: { ...done.built, ...built }, passed: [] });
      expect(arkInputOf(rt)).toEqual(arkInputOf(season));
      expect(arkPlan(map, arkInputOf(rt))).toEqual(arkPlan(map, season));
      layer.grow(arkInputOf(rt));
      other.grow(arkInputOf(season));
      up(layer);
      up(other);
      expect(drawn(layer)).toEqual(drawn(other));
    }
  });

  it('tells a step back from a step forward', () => {
    const a = arkInputOf(viewAt(base, 500));
    const b = arkInputOf(viewAt(base, 501));
    expect(steppedBack(a, b)).toBe(false);
    expect(steppedBack(b, a)).toBe(true);
    expect(steppedBack(a, arkInputOf({ ...viewAt(base, 501), design: { ...base.design, deck_count: 2 } }))).toBe(true);
  });
});

describe('the building ground is re-laid only when what its layout reads changes', () => {
  /**
   * The gear drawn, in order: its place in the list and in the draw order, counted from the first
   * piece of gear (the gear is drawn after the ark's pieces; pieces still fading out stand between
   * them in a layer that grew, and none in a fresh one).
   */
  const gear = (layer: ArkLayer): string[] => {
    const list = layer.gearDrawn();
    const first = Math.min(...list.map((d) => d.rank));
    return list.map((d) => `${d.material}|${d.geometry}|${d.matrix.map((v) => v.toFixed(6)).join(',')}|${d.visible ? 1 : 0}|${d.rank - first}`);
  };

  it('draws at every tick of a walk with work and stocks moving the gear a fresh layer draws', async () => {
    const layer = await arkLayer('high');
    focus(layer);
    let w = 0;
    for (let i = 0; i < 260; i++) {
      // Work by ticks and by jumps, the stocks crossing their steps now and then.
      w += i % 13 === 0 ? total / 30 : 0.15;
      const t = i / 260;
      const v = viewAt(base, Math.min(total, w));
      const view: PlayerView = { ...v, stock: { ...v.stock, logs: 70 * Math.abs(Math.sin(t * 17)), beams: 50 * Math.abs(Math.sin(t * 11 + 1)), rawTar: 25 * Math.abs(Math.sin(t * 7 + 2)), pitch: Math.max(0, Math.sin(t * 5)) } };
      layer.update(view);
      if (i % 5 !== 0 && i % 13 !== 0) continue;
      const fresh = await arkLayer('high');
      focus(fresh);
      fresh.update(view);
      expect(gear(layer)).toEqual(gear(fresh));
    }
  }, 900_000);
});

describe('a deck at its front draws the half of its second step (step 26d)', () => {
  it('draws the front bay with the floor toward the laid bays (as it is: its first step and the west half of the second; mirrored: the half of the second alone), near and far', async () => {
    const layer = await arkLayer();
    const deck = base.stages.find((s) => s.stage === 'deck_1');
    const plan0 = arkPlan(map, base);
    if (!deck?.amount || !plan0) throw new Error('no deck');
    const n = plan0.shape.bays;
    const unit = deck.amount / (2 * n);
    // The second step's pieces shown, by file (full or low detail alike) and node.
    const named = (re: RegExp): string[] => [...new Set(layer.drawn().filter((d) => d.visible && re.test(d.geometry)).map((d) => d.geometry.replace(/\|\d+$/, '').replace('_lod1', '')))].sort();
    const names = (): string[] => named(/\|deck1_2/);
    // The first step's pieces shown, by file and node.
    const firsts = (): string[] => named(/\|deck1_1/);
    layer.setStill(true);
    for (const zoom of [0.2, 0.7]) {
      // Bay 0 at the front (the west end bay, as it is): only the half of its second step.
      layer.setFocus(plan0.shape.bayX[0] as number, plan0.shape.rowY, zoom, 0.9);
      layer.grow(arkInputOf(viewAt(base, upTo('deck_1') + 1.5 * unit)));
      expect(names(), `zoom ${zoom}`).toEqual(['end|deck1_2_lo']);
      expect(firsts(), `zoom ${zoom}`).toEqual(['end|deck1_1']);
      // The east end bay at the front (mirrored): every other bay whole, the end bay with its half.
      layer.grow(arkInputOf(viewAt(base, upTo('deck_1') + (2 * n - 0.5) * unit)));
      expect(names(), `zoom ${zoom}`).toEqual(['end|deck1_2', 'end~|deck1_2_hi', 'mid|deck1_2', 'mid~|deck1_2']);
      // ...and not its first step, which lies east of its middle (round 2 of step 26d: no more than is built).
      expect(firsts(), `zoom ${zoom}`).toEqual(['end|deck1_1', 'mid|deck1_1', 'mid~|deck1_1']);
    }
  });
});
