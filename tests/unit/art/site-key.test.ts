/**
 * The building ground's layout is cached by what it reads of the view (`siteKey`), not by the view
 * object: in the engine in ticks every tick brings a new view with the stocks and the progress moved
 * a little. Walking the build with stocks, work and woods changing continuously, the cached layout is
 * at every step the layout worked out afresh for that view, with and without stations in use; and
 * the key changes far less often than the view.
 */
import { describe, expect, it } from 'vitest';
import { siteKey, siteWork, siteWorkFresh } from '../../../src/art/ark.ts';
import type { SiteBusy } from '../../../src/art/ark.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView, StageInfo } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();
const base = playerView(fixtureState('complete'));
const total = base.stages.reduce((a, s) => a + (s.amount ?? 0), 0);
/** Each wood's place in the order of felling: by its distance from the ark's hex. */
const ark = map.hexes[map.ark];
const nearest = new Map(
  [...base.timber]
    .map((t) => {
      const h = map.hexes[t.hex];
      return { hex: t.hex, d: h && ark ? Math.hypot(h.col - ark.col, h.row - ark.row) : Infinity };
    })
    .sort((a, b) => a.d - b.d || a.hex - b.hex)
    .map((t, i) => [t.hex, i]),
);

/** The view with `work` built stage after stage, the stocks and the nearest woods at the given amounts. */
function viewAt(work: number, stock: { logs: number; beams: number; rawTar: number; pitch: number }, felled: number): PlayerView {
  let left = Math.max(0, work);
  let current: StageInfo['stage'] | null = null;
  const stages = base.stages.map((s): StageInfo => {
    const amount = s.amount ?? 0;
    const built = Math.min(amount, left);
    left -= built;
    const finished = s.amount !== null && built >= amount - 1e-6;
    const isCurrent = !finished && current === null;
    if (isCurrent) current = s.stage;
    return { ...s, built, finished, current: isCurrent };
  });
  // The woods are felled one after another, the nearest to the building ground first, each down to
  // nothing (its trees stop hiding anything, and the layout may then use a place they hid).
  const timber = base.timber.map((t) => ({ hex: t.hex, logs: Math.max(0, t.logs - Math.max(0, felled - (nearest.get(t.hex) ?? 0) * 40)) }));
  const explored = map.hexes.map(() => 1);
  return { ...base, stages, currentStage: current, stock: { ...base.stock, ...stock }, timber, explored };
}

/** The walk: progress, stocks and woods moving every step by amounts no step of the layout matches. */
function* walk(steps: number): Generator<PlayerView> {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    yield viewAt(t * total * 1.02, {
      logs: 70 * Math.abs(Math.sin(t * 9.1)) + 0.013 * i,
      beams: 55 * Math.abs(Math.sin(t * 7.3 + 1)),
      rawTar: 25 * Math.abs(Math.sin(t * 5.7 + 2)),
      pitch: Math.max(0, 3 * Math.sin(t * 4.1)),
    }, t * 160);
  }
}

const BUSY: SiteBusy[] = [
  { hew: [], boil: [] },
  { hew: [true, false, true], boil: [true] },
];

describe('the building ground cached by what its layout reads', () => {
  it('gives at every step of a walk the layout worked out afresh for that view', () => {
    const layouts = new Set<string>();
    let woods = 0;
    let last = '';
    for (const view of walk(250)) {
      for (const busy of BUSY) expect(siteWork(map, view, busy)).toEqual(siteWorkFresh(map, view, busy));
      // Count the steps where only the woods changed and the layout with them (the cover is read).
      const standing = view.timber.filter((t) => t.logs > 0).length;
      const now = JSON.stringify(siteWorkFresh(map, { ...view, timber: view.timber.map((t) => ({ ...t, logs: 1e6 })) }));
      if (JSON.stringify(siteWorkFresh(map, view)) !== now) layouts.add(`${standing}`);
      if (`${standing}` !== last) woods++;
      last = `${standing}`;
    }
    // Woods were felled on the walk, and some of them changed the layout.
    expect(woods).toBeGreaterThan(2);
    expect(layouts.size).toBeGreaterThan(0);
  }, 600_000);

  it('keeps its key over most ticks of the engine in ticks, and its layout stays the fresh one', () => {
    // A minute at 40 ticks a second, as a household works: about 0.15 units of work a tick, the
    // stocks moving by small amounts each tick. The key moves only where the layout can.
    let keys = 0;
    let last = '';
    const from = total * 0.45;
    for (let i = 0; i < 2400; i++) {
      const view = viewAt(from + i * 0.15, { logs: 25 + i * 0.004, beams: 38 + i * 0.002, rawTar: 9 + i * 0.001, pitch: i * 0.00005 }, 0);
      const key = siteKey(map, view);
      if (key !== last) {
        keys++;
        expect(siteWork(map, view)).toEqual(siteWorkFresh(map, view));
      }
      last = key;
    }
    expect(keys).toBeLessThan(2400 / 10);
  }, 600_000);

  it('lays the ground out again when only a wood near it is felled', () => {
    // Everything else the same: a wood beside the building ground felled hides nothing any more.
    let changed = 0;
    for (const w of [100, 1000, 2000]) {
      const stock = { logs: 20.01, beams: 20.01, rawTar: 5.01, pitch: 0 };
      const standing = viewAt(total * (w / 2556), stock, 0);
      expect(siteWork(map, standing)).toEqual(siteWorkFresh(map, standing));
      for (const t of standing.timber) {
        const felled: PlayerView = { ...standing, timber: standing.timber.map((u) => (u.hex === t.hex ? { hex: u.hex, logs: 0 } : u)) };
        const fresh = siteWorkFresh(map, felled);
        expect(siteWork(map, felled)).toEqual(fresh);
        if (JSON.stringify(fresh) !== JSON.stringify(siteWorkFresh(map, standing))) changed++;
      }
    }
    expect(changed).toBeGreaterThan(0);
  }, 600_000);

  it('hands a new view with the same key the layout it already has', () => {
    const a = viewAt(total * 0.3, { logs: 20.01, beams: 20.01, rawTar: 5.01, pitch: 0 }, 0);
    const b = viewAt(total * 0.3 + 0.004, { logs: 20.02, beams: 20.02, rawTar: 5.02, pitch: 0 }, 0);
    expect(siteKey(map, b)).toBe(siteKey(map, a));
    expect(siteWork(map, b)).toBe(siteWork(map, a));
    expect(siteWork(map, b)).toEqual(siteWorkFresh(map, b));
  });

  it('changes the key when a stock crosses a step the layout shows, and a wood is felled', () => {
    const at = (logs: number, beams: number, rawTar: number, pitch: number, felled = 0): string => siteKey(map, viewAt(total * 0.3, { logs, beams, rawTar, pitch }, felled));
    const k = at(20, 20, 5, 0);
    expect(at(31, 20, 5, 0)).not.toBe(k);
    expect(at(20, 41, 5, 0)).not.toBe(k);
    expect(at(20, 20, 11, 0)).not.toBe(k);
    expect(at(20, 20, 5, 0.06)).not.toBe(k);
    expect(at(20, 20, 5, 0.04)).toBe(k);
    expect(at(0.04, 20, 5, 0)).not.toBe(at(0.06, 20, 5, 0));
    expect(at(20, 20, 5, 0, 1e6)).not.toBe(k);
  });
});
