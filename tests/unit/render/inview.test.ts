import { describe, expect, it } from 'vitest';
import { familyLayout } from '../../../src/art/family.ts';
import { CameraRig } from '../../../src/render/camera.ts';
import { hexCentre, mapRect } from '../../../src/render/coords.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { nearnessOf, sceneReport, sightsOf, WORK_KINDS } from '../../../src/render/inview.ts';
import type { Drawn, SceneReport, WorkKind } from '../../../src/render/inview.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';
import type { Scene, Work } from '../../../src/audio/engine/scene.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/**
 * The report and the sound engine's scene must stay alike (the controller passes one on as the other):
 * checked by the type check, which fails here if they part.
 */
const asScene = (r: SceneReport): Scene => r;
const sameKinds: [Work] extends [WorkKind] ? ([WorkKind] extends [Work] ? true : false) : false = true;

const map = getMap();
const rect = mapRect(map);
const ground = { x0: rect.x0 - 2, z0: rect.z0 - 2, x1: rect.x1 + 2, z1: rect.z1 + 2 };
const ALL: Drawn = { figures: true, herds: true, smithy: true, stalls: true };
const views = {
  start: playerView(fixtureState('start')),
  midgame: playerView(fixtureState('midgame')),
};
/** The same view with every hex explored: to tell the mist's part from the land's. */
const explored = (view: PlayerView): PlayerView => ({ ...view, explored: view.explored.map(() => 1) });

/** The report as the map makes it, at 1440 × 900, looking at hex `at` (or a ground point) from zoom `zoom`. */
function reportAt(view: PlayerView, at: number | { readonly x: number; readonly z: number }, zoom: number, drawn: Drawn = ALL, size: readonly [number, number] = [1440, 900]): SceneReport {
  const heights = HeightGrid.forMap(map, ground, 0.1);
  heights.reveal(map, (h) => shownHex(map, view, h));
  const level = heights.smoothed();
  const rig = new CameraRig(rect, (x, z) => level.at(x, z));
  rig.resize(size[0], size[1]);
  const c = typeof at === 'number' ? hexCentre(map, at) : at;
  const cam = rig.clamp({ x: c.x, z: c.z, dist: rig.distOf(zoom) });
  return sceneReport({ map, view, rig, cam, heightAt: (x, z) => heights.at(x, z), sights: sightsOf(map, view, 'auto'), drawn });
}

const largest = (land: SceneReport['land']): string => Object.entries(land).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
const shares = (r: SceneReport): number[] => [...Object.values(r.land), r.nearness, ...Object.values(r.work), r.smith, r.herd, r.market];

describe('what is in view (render/inview.ts)', () => {
  it('names the same kinds of work as the sound engine, and every number is a share from 0 to 1', () => {
    expect(sameKinds).toBe(true);
    const r = reportAt(views.midgame, map.ark, 0.3);
    expect(asScene(r).land).toBe(r.land);
    for (const v of shares(r)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(Object.keys(r.work).sort()).toEqual([...WORK_KINDS].sort());
  });

  it('over a forest, forest is the largest share of the land', () => {
    const view = views.midgame;
    const timber = new Map(view.timber.map((t) => [t.hex, t.logs]));
    // The shown forest hex with the most of its trees still standing, among shown forest.
    const forest = map.hexes
      .filter((h) => h.terrain === 'forest' && shownHex(map, view, h.index))
      .sort((a, b) => (timber.get(b.index) ?? 0) / (b.fullTimber || 1) - (timber.get(a.index) ?? 0) / (a.fullTimber || 1))[0];
    expect(forest).toBeDefined();
    const r = reportAt(view, forest?.index ?? -1, 0.1);
    expect(largest(r.land)).toBe('forest');
    expect(r.land.forest).toBeGreaterThan(0.3);
  });

  it('over the river, water is the largest share; over a tar pit, the tar pit counts', () => {
    const water = map.hexes.filter((h) => h.terrain === 'water' && shownHex(map, views.midgame, h.index));
    expect(water.length).toBeGreaterThan(0);
    const r = reportAt(views.midgame, water[Math.floor(water.length / 2)]?.index ?? -1, 0.05);
    expect(largest(r.land)).toBe('water');
    const tar = map.hexes.find((h) => h.terrain === 'tarpit' && shownHex(map, views.midgame, h.index));
    expect(reportAt(views.midgame, tar?.index ?? -1, 0.05).land.tarpit).toBeGreaterThan(0.2);
  });

  it('at the building ground in mid-game, the work shown there is heard and no other', () => {
    const view = views.midgame;
    const footprint = new Set([map.ark, ...(map.arkFootprint ?? [])]);
    const family = familyLayout(map, view);
    // In mid-game one of the family joins at the bay under work; the others work far from it.
    const joiner = family.find((p) => footprint.has(p.hex) && p.doing === 'join');
    expect(joiner).toBeDefined();
    const bay = { x: joiner?.x ?? 0, z: joiner?.y ?? 0 };
    const r = reportAt(view, bay, 0.05);
    expect(r.work.join).toBeGreaterThan(0.3);
    for (const kind of WORK_KINDS) if (kind !== 'join') expect(r.work[kind], kind).toBe(0);
    // From a little further out the bay is still in view, the joiner nearer the edge or as near.
    const wider = reportAt(view, bay, 0.3);
    expect(wider.work.join).toBeGreaterThan(0);
    expect(wider.work.join).toBeLessThanOrEqual(r.work.join);
    // What nobody does in this season is never heard, from anywhere.
    const done = new Set<string>(family.map((p) => p.doing));
    for (const kind of WORK_KINDS) if (!done.has(kind)) expect(reportAt(view, map.ark, 0.6).work[kind], kind).toBe(0);
    // Without the family's figures drawn, no work is in view.
    expect(Object.values(reportAt(view, bay, 0.05, { ...ALL, figures: false }).work).every((v) => v === 0)).toBe(true);
    // The tar gatherers are heard where they work, and not from the building ground.
    const gatherers = familyLayout(map, view).filter((p) => p.doing === 'gather_tar');
    expect(gatherers.length).toBeGreaterThan(0);
    const atPit = reportAt(view, gatherers[0]?.hex ?? -1, 0.1);
    expect(atPit.work.gather_tar).toBeGreaterThan(0);
    expect(r.work.gather_tar).toBe(0);
  });

  it('a settlement with a pen gives a herd, one with a smithy the smith, one with stalls the market; none of it from afar', () => {
    const view = explored(views.midgame);
    const penOnly = map.settlements.find((s) => map.tents.includes(s) && !map.smiths.includes(s)) ?? -1;
    const smithOnly = map.settlements.find((s) => map.smiths.includes(s) && !map.tents.includes(s)) ?? -1;
    // Close in: the settlements lie only a few hexes apart.
    const atPen = reportAt(view, penOnly, 0.05);
    expect(atPen.herd).toBeGreaterThan(0.5);
    expect(atPen.smith).toBe(0);
    const atSmith = reportAt(view, smithOnly, 0.05);
    expect(atSmith.smith).toBeGreaterThan(0.5);
    // The pen's settlement lies two rows north: its herd shows near the top of the tilted view, less than in the middle.
    expect(atSmith.herd).toBeLessThan(atPen.herd);
    expect(atSmith.market).toBeGreaterThan(0);
    // The herd and the smith only where they are drawn.
    expect(reportAt(view, penOnly, 0.05, { ...ALL, herds: false }).herd).toBe(0);
    expect(reportAt(view, smithOnly, 0.05, { ...ALL, smithy: false }).smith).toBe(0);
    expect(reportAt(view, smithOnly, 0.05, { ...ALL, stalls: false }).market).toBe(0);
    // Far from every settlement (home, at a near zoom), none of them.
    const home = reportAt(view, map.home, 0.1);
    expect([home.herd, home.smith, home.market]).toEqual([0, 0, 0]);
  });

  it('nearness is 0 in the planning view and 1 at the closest zoom, and follows the zoom without a step', () => {
    expect(reportAt(views.midgame, map.home, 1).nearness).toBe(0);
    expect(reportAt(views.midgame, map.home, 0).nearness).toBeCloseTo(1, 6);
    let before = 1;
    for (let z = 0; z <= 1.0001; z += 0.01) {
      const n = nearnessOf(z);
      expect(n).toBeLessThanOrEqual(before);
      expect(before - n).toBeLessThan(0.02);
      before = n;
    }
    // In the planning view nothing that stands on the ground is drawn, so none of it is in view.
    const plan = reportAt(explored(views.midgame), map.settlements[0] ?? -1, 1);
    expect([plan.herd, plan.smith, plan.market, ...Object.values(plan.work)].every((v) => v === 0)).toBe(true);
    expect(plan.land.open).toBeGreaterThan(0);
  });

  it('unexplored land counts for nothing, and its things are not in view', () => {
    const view = views.start;
    // A settlement under the mist at the start: its herd, smith and market are not heard, its land is none.
    const hidden = map.settlements.find((s) => !shownHex(map, view, s)) ?? -1;
    expect(hidden).toBeGreaterThanOrEqual(0);
    const r = reportAt(view, hidden, 0.1);
    expect([r.herd, r.smith, r.market]).toEqual([0, 0, 0]);
    expect(Object.values(r.land).reduce((a, b) => a + b, 0)).toBeLessThan(0.05);
    // The same place explored has land and life.
    const seen = reportAt(explored(view), hidden, 0.1);
    expect(Object.values(seen.land).reduce((a, b) => a + b, 0)).toBeGreaterThan(0.9);
    expect(seen.herd + seen.smith + seen.market).toBeGreaterThan(0);
  });

  it('is the same for the same camera and view, and leaves the view and its things as they were', () => {
    const view = views.midgame;
    const before = JSON.stringify(view);
    const a = reportAt(view, map.ark, 0.2);
    expect(reportAt(view, map.ark, 0.2)).toEqual(a);
    expect(JSON.stringify(view)).toBe(before);
    // On a phone held sideways too: the joiner in the middle is in view.
    const joiner = familyLayout(map, view).find((p) => p.doing === 'join');
    const phone = reportAt(view, { x: joiner?.x ?? 0, z: joiner?.y ?? 0 }, 0.1, ALL, [844, 390]);
    expect(phone.work.join).toBeGreaterThan(0);
  });

  it('costs little: a report takes well under a millisecond or two once the view’s things are known', () => {
    const view = views.midgame;
    const heights = HeightGrid.forMap(map, ground, 0.1);
    const rig = new CameraRig(rect);
    rig.resize(1440, 900);
    const sights = sightsOf(map, view, 'auto');
    const c = hexCentre(map, map.ark);
    const input = { map, view, rig, heightAt: (x: number, z: number) => heights.at(x, z), sights, drawn: ALL };
    const n = 50;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) sceneReport({ ...input, cam: rig.clamp({ x: c.x + i * 0.02, z: c.z, dist: rig.distOf(0.3) }) });
    expect((performance.now() - t0) / n).toBeLessThan(5);
  });
});
