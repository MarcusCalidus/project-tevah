import { describe, expect, it, vi } from 'vitest';
import type * as Plots from '../../../src/art/plots.ts';
import type { RtView } from '../../../src/sim/index.ts';

/**
 * Step 25b, round 4 (D.1): what keeps answers of `plotAt` (art/plots.ts) is keyed on what `plotAt`
 * reads: a field's weight exactly, not only its version (a weight may move by less than WEIGHT_STILL
 * while the version stays). The building ground's kept ground (art/ark.ts `siteGround`, read by the
 * layout of the published map and of the game in real time) and the places at a hex (render/rt-poses.ts
 * `tableKey`) are each given a weight that moved by 1e-7 and nothing else: both must be worked out
 * again. Keyed on the version alone (as before this round), neither was.
 */
const bump = vi.hoisted(() => ({ hexes: new Set<number>(), by: 0 }));
vi.mock('../../../src/art/plots.ts', async (original) => {
  const real = await original<typeof Plots>();
  return { ...real, pieceWeight: (map: Parameters<typeof real.pieceWeight>[0], i: number) => real.pieceWeight(map, i) + (bump.hexes.has(i) ? bump.by : 0) };
});

const { siteCounts, siteWorkFresh } = await import('../../../src/art/ark.ts');
const { pieceVersion, showPlots } = await import('../../../src/art/plots.ts');
const { getMap, neighbours, rtEngine } = await import('../../../src/sim/index.ts');
const { shownHex } = await import('../../../src/render/explored.ts');
const { RtPoses } = await import('../../../src/render/rt-poses.ts');
const { RtSync } = await import('../../../src/render/rt-view.ts');
const { tickRunDriver } = await import('../../../tools/campaign/tick-driver.ts');
const { policyOf } = await import('./rt-harness.ts');

const map = getMap();

/** Seed 1 of the careful player, played to tick `until`: its last view. */
function viewAt(until: number): RtView {
  let last: RtView | null = null;
  const session = tickRunDriver(policyOf('reference'), () => ({
    tick: (_b, after) => {
      if (last && last.tick >= until) return;
      last = rtEngine.view(after);
    },
  })).open(1, Math.ceil(until / 600) + 1);
  while (!last || (last as RtView).tick < until) if (session.advance().status !== 'playing') break;
  if (!last) throw new Error('no view');
  return last;
}

describe('kept answers of plotAt are keyed on the weight it reads (round 4, D.1)', () => {
  const view = viewAt(1300);
  showPlots(map, (h) => shownHex(map, view, h));
  const fields = map.hexes.filter((h) => h.terrain === 'field').map((h) => h.index);

  it("the building ground's kept ground: a field's weight moved by 1e-7, the version the same, and the rooms are sampled again", () => {
    bump.hexes.clear();
    siteWorkFresh(map, view);
    const before = siteCounts.rooms;
    siteWorkFresh(map, view);
    // Kept: nothing sampled afresh.
    expect(siteCounts.rooms).toBe(before);
    const versions = fields.map((i) => pieceVersion(map, i));
    for (const i of fields) bump.hexes.add(i);
    bump.by = 1e-7;
    siteWorkFresh(map, view);
    expect(fields.map((i) => pieceVersion(map, i))).toEqual(versions);
    expect(siteCounts.rooms).toBeGreaterThan(before);
    bump.hexes.clear();
  });

  it('the places at a hex beside a field: worked out again when the field\'s weight alone moved', () => {
    bump.hexes.clear();
    const sync = new RtSync(map);
    const poses = new RtPoses(map);
    sync.next(view);
    if (sync.ground) poses.setGround(sync.ground);
    poses.targets(view);
    // A hex with a field round it whose places were asked for (the farmers at work).
    const asked = [...new Set(view.members.map((m) => m.place).filter((p): p is number => p !== null))].filter((h) => [h, ...neighbours(h)].some((n) => map.hexes[n]?.terrain === 'field'));
    expect(asked.length).toBeGreaterThan(0);
    const tables = poses.counts.tables;
    // The same view on a new ground object (as the next tick's): kept by its key.
    sync.forget();
    sync.next(view);
    if (sync.ground) poses.setGround(sync.ground);
    poses.targets(view);
    expect(poses.counts.tables).toBe(tables);
    for (const h of asked) for (const n of [h, ...neighbours(h)]) if (map.hexes[n]?.terrain === 'field') bump.hexes.add(n);
    bump.by = 1e-7;
    sync.forget();
    sync.next(view);
    if (sync.ground) poses.setGround(sync.ground);
    poses.targets(view);
    expect(poses.counts.tables).toBeGreaterThan(tables);
    bump.hexes.clear();
  });
});
