import { describe, expect, expectTypeOf, it } from 'vitest';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import type { PlayerView, RtView } from '../../../src/sim/index.ts';
import type { GroundView } from '../../../src/art/ground-view.ts';
import { groundOf, RtSync } from '../../../src/render/rt-view.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { playMap } from './rt-harness.ts';

/**
 * Step 25b: the adapter (the ground the layers read of a view of the engine in ticks) and the keys that
 * say which layer has something to do. The map is fed up to 40 times a second; a call in which no layer's
 * key changed must do no work in that layer.
 */
const GROUND_KEYS = ['currentStage', 'design', 'explored', 'fields', 'piles', 'regions', 'season', 'stages', 'stock', 'timber'];

describe('the ground of a view (rt-view.ts groundOf)', () => {
  it('is the part of a view both engines share: a view of either is one', () => {
    expectTypeOf<RtView>().toMatchTypeOf<GroundView>();
    expectTypeOf<PlayerView>().toMatchTypeOf<GroundView>();
    const view = rtEngine.view(rtEngine.newRtGame(1));
    const ground = groundOf(view);
    expect(Object.keys(ground).sort()).toEqual(GROUND_KEYS);
    for (const key of GROUND_KEYS) expect(ground[key as keyof GroundView], key).toBe(view[key as keyof RtView]);
  });
});

/** The views of a real run, seed and ticks given. */
function runViews(seed: number, units: number): RtView[] {
  const views: RtView[] = [];
  playMap({ seed, units, speed: 1, frames: 0 }, () => undefined, (v) => views.push(v));
  return views;
}

describe('the keys of the layers (rt-view.ts RtSync)', () => {
  const views = runViews(1, 4);

  it('seed 1, ticks 300 to 900: with only the members moving, nothing but the figures is due after the first view', () => {
    const base = views[300] as RtView;
    const sync = new RtSync(getMap());
    const poses = new RtPoses(getMap());
    const first = sync.next(base);
    expect(first.first).toBe(true);
    poses.setGround(sync.ground as GroundView);
    const ground = sync.ground;
    const after = { ...sync.counts };
    const hexes = new Set<number>();
    for (let t = 301; t < 901; t++) {
      // The members of the real run at tick t on the ground of tick 300.
      const v = { ...base, tick: t, members: (views[t] as RtView).members };
      const due = sync.next(v);
      expect(due.ground || due.mist || due.washes || due.fields || due.cover || due.ark || due.site, `tick ${t}`).toBe(false);
      poses.targets(v);
      for (const m of v.members) {
        if (m.place !== null) hexes.add(m.place);
        // A walk not yet begun: its first hex (rt-poses.ts placeOf).
        else if (m.heading) hexes.add(m.heading.from);
      }
    }
    expect(sync.ground).toBe(ground);
    const now = sync.counts;
    for (const key of ['land', 'mist', 'washes', 'fields', 'crops', 'cover', 'herds', 'villagers', 'ark', 'site', 'ground'] as const) expect(now[key], key).toBe(after[key]);
    expect(now.views).toBe(after.views + 600);
    // The places at a hex are worked out once for a ground, only where a member is: a second pass works out none.
    expect(poses.counts.tables).toBeLessThanOrEqual(hexes.size);
    const tables = poses.counts.tables;
    for (let t = 301; t < 901; t++) poses.targets({ ...base, tick: t, members: (views[t] as RtView).members });
    expect(poses.counts.tables).toBe(tables);
  });

  it('seed 1, ticks 0 to 1200: each layer is due exactly where what it reads changed', () => {
    const sync = new RtSync(getMap());
    let mist = 0;
    let washes = 0;
    let ark = 0;
    views.forEach((v, i) => {
      const was = views[i - 1];
      const due = sync.next(v);
      const exploredChanged = !was || v.explored.some((e, h) => (e > 0) !== ((was.explored[h] ?? 0) > 0));
      expect(due.mist, `tick ${v.tick}`).toBe(exploredChanged);
      if (exploredChanged) mist++;
      const regionsChanged = !was || v.regions.some((r, k) => r.status !== was.regions[k]?.status);
      expect(due.washes, `tick ${v.tick}`).toBe(regionsChanged);
      if (regionsChanged) washes++;
      const arkChanged = !was || v.currentStage !== was.currentStage || JSON.stringify(v.stages) !== JSON.stringify(was.stages) || JSON.stringify(v.design) !== JSON.stringify(was.design);
      expect(due.ark, `tick ${v.tick}`).toBe(arkChanged);
      if (arkChanged) ark++;
    });
    expect(sync.counts.mist).toBe(mist);
    expect(sync.counts.washes).toBe(washes);
    expect(sync.counts.ark).toBe(ark);
    // Far fewer than one a view.
    expect(sync.counts.cover).toBeLessThan(views.length / 10);
  });
});
