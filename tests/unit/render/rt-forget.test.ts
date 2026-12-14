import { describe, expect, it } from 'vitest';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import type { RtView } from '../../../src/sim/index.ts';
import { tick } from '../../../src/sim/rt/tick.ts';
import { sceneOfMm } from '../../../src/render/coords.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { leaveLineState } from './rt-harness.ts';

/**
 * Step 25b, round 4 (D.5): what the figures keep of a world goes when the world is replaced. Shem
 * leaves a line (seed 7, step 22e: the walk off the line keeps the point it began at). A game loaded
 * in the middle of that walk begins it where Shem is then; a return to an earlier tick of the same
 * walk must not keep that point, or the figure is drawn where the engine has not yet got to.
 */
const M = 1 / 20;

function offLineViews(): RtView[] {
  let s = leaveLineState();
  const views: RtView[] = [];
  for (let i = 0; i < 40; i++) {
    const n = tick(s);
    if (!n.ok) throw new Error(JSON.stringify(n.failure));
    s = n.state;
    const v = rtEngine.view(s);
    const shem = v.members.find((m) => m.id === 'shem');
    if (shem?.heading && shem.heading.from === shem.heading.to) views.push(v);
  }
  return views;
}

describe('a return to an earlier tick forgets where a walk off a line began (rt-poses.ts forget)', () => {
  it('seed 7: loaded half way off the line, then back to its start, Shem is drawn at the engine\'s point, not where the loaded game had him', () => {
    const views = offLineViews();
    expect(views.length).toBeGreaterThan(15);
    const late = views[15] as RtView;
    const early = views[1] as RtView;
    const map = getMap();
    const sync = new RtSync(map);
    const poses = new RtPoses(map);
    const shemAt = (view: RtView): { x: number; y: number } => {
      sync.next(view);
      if (sync.ground) poses.setGround(sync.ground);
      const t = poses.targets(view).find((x) => x.key === 'shem');
      if (!t?.way) throw new Error('shem not on a way');
      // Where the figure is drawn on the walk's line: the way's point at `along`.
      const way = t.way;
      const x0 = way.path.xs[0] ?? 0;
      const y0 = way.path.ys[0] ?? 0;
      return { x: x0 + t.dx * t.along, y: y0 + t.dy * t.along };
    };
    const engine = (view: RtView): { x: number; y: number } => {
      const p = sceneOfMm((view.members.find((m) => m.id === 'shem') as { point: { x: number; y: number } }).point);
      return { x: p.x, y: p.z };
    };
    // The loaded game: the walk begins where Shem is half way.
    const a = shemAt(late);
    expect(Math.hypot(a.x - engine(late).x, a.y - engine(late).y) / M).toBeLessThan(0.01);
    // The return: the map forgets the world it had (index.ts does this on every reset).
    sync.forget();
    poses.forget();
    const b = shemAt(early);
    const off = Math.hypot(b.x - engine(early).x, b.y - engine(early).y) / M;
    expect(off).toBeLessThan(0.01);
    // Without forgetting, the kept start (half way) would hold him metres ahead of the engine's point.
    const kept = new RtPoses(map);
    const sync2 = new RtSync(map);
    sync2.next(late);
    if (sync2.ground) kept.setGround(sync2.ground);
    kept.targets(late);
    sync2.forget();
    sync2.next(early);
    if (sync2.ground) kept.setGround(sync2.ground);
    const t = kept.targets(early).find((x) => x.key === 'shem');
    const x0 = t?.way?.path.xs[0] ?? 0;
    const y0 = t?.way?.path.ys[0] ?? 0;
    const c = { x: x0 + (t?.dx ?? 0) * (t?.along ?? 0), y: y0 + (t?.dy ?? 0) * (t?.along ?? 0) };
    expect(Math.hypot(c.x - engine(early).x, c.y - engine(early).y) / M).toBeGreaterThan(3);
  });
});
