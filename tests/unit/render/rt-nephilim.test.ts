import { describe, expect, it } from 'vitest';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import { FADE_S } from '../../../src/render/rt-motion.ts';
import { NephilimMotion, NEVER, SAFE } from '../../../src/render/rt-nephilim.ts';
import { nephilimRegion } from '../../../src/art/people.ts';
import { playMap } from './rt-harness.ts';

/**
 * Step 25b: the Nephilim keep more than two hexes (40 m) from every member of the family where the member
 * is drawn, at every frame (CONTRIBUTING section 4, decision 132). Runs of the careless policy that answers
 * no alert (`ignore_threat`: members stay in threatened land, as a player who gives consent sends them)
 * are played tick by tick from the engine, with the family's motion and the Nephilim's beside them.
 */
const M = 1 / 20;

describe('the Nephilim and the family (rt-nephilim.ts), tick by tick from the engine', () => {
  for (const [seed, units, speed, frames] of [
    [1, 40, 4, 1],
    [3, 24, 1, 1],
  ] as const) {
    it(`seed ${seed}, ignore_threat, ${units} seasons at ${speed}×: never within two hexes of a member, nothing appears or goes at once, nothing turns to the family`, () => {
      let nearest = Infinity;
      let shown = 0;
      const jumps: string[] = [];
      const turned: string[] = [];
      const moves = new Set<string>();
      const last = new Map<string, { x: number; y: number; alpha: number }>();
      const nearSince = new Map<string, number>();
      const parts = playMap({ seed, units, policy: 'ignore_threat', speed, frames }, (f) => {
        if (f.nephilim.length > 0) shown++;
        for (const n of f.nephilim) {
          moves.add(n.move);
          let near = Infinity;
          let toward = { x: 0, y: 0 };
          for (const m of f.family) {
            const d = Math.hypot(n.x - m.x, n.y - m.y);
            if (d < near) {
              near = d;
              toward = { x: (m.x - n.x) / d, y: (m.y - n.y) / d };
            }
          }
          nearest = Math.min(nearest, near);
          const p = last.get(n.key);
          // A figure that comes or goes fades over FADE_S (one frame's share at most).
          if (p && Math.abs(n.alpha - p.alpha) > f.dt / FADE_S + 1e-9) jumps.push(`${f.tick} ${n.key} alpha`);
          if (!p && n.alpha > f.dt / FADE_S + 1e-9) jumps.push(`${f.tick} ${n.key} appeared`);
          // With a member within SAFE it never walks towards them, and once turned it does not face them.
          const fx = Math.sin(n.rotation);
          const fy = Math.cos(n.rotation);
          const facing = fx * toward.x + fy * toward.y;
          const moved = p ? Math.hypot(n.x - p.x, n.y - p.y) > 1e-6 : false;
          if (near < SAFE && moved && facing > 0.5) turned.push(`${f.tick} ${n.key} walks towards`);
          const since = (nearSince.get(n.key) ?? f.tick) ;
          if (near < SAFE) nearSince.set(n.key, since);
          else nearSince.delete(n.key);
          if (near < SAFE && f.tick - since > 40 * speed && facing > 0.5) turned.push(`${f.tick} ${n.key} faces`);
        }
        for (const k of [...last.keys()]) if (!f.nephilim.some((n) => n.key === k)) last.delete(k);
        for (const n of f.nephilim) last.set(n.key, { x: n.x, y: n.y, alpha: n.alpha });
      });
      expect(shown, 'frames with the Nephilim drawn').toBeGreaterThan(0);
      expect(nearest).toBeGreaterThan(NEVER + 2 * M);
      expect(parts.nephilim.counts.cut).toBe(0);
      expect(jumps).toEqual([]);
      expect(turned).toEqual([]);
      for (const m of moves) expect(['stand_heavy', 'walk_heavy']).toContain(m);
    }, 120_000);
  }

  it('takes places of a region more than two hexes from every member, and draws none where the region has no such place', () => {
    const map = getMap();
    const region = rtEngine.view(rtEngine.newRtGame(1)).regions.find((r) => nephilimRegion(map, r.id).spots.length > 0);
    expect(region).toBeDefined();
    if (!region) return;
    const spots = nephilimRegion(map, region.id).spots;
    const motion = new NephilimMotion(map);
    motion.setTime({ running: true, speed: 1 });
    motion.setRegions({ regions: [{ id: region.id, status: 'threatened' }], shown: () => true });
    // A member on every place of the region: no place is clear, so nobody is drawn.
    const everywhere = spots.map((p) => ({ x: p.x, y: p.y }));
    for (let f = 0; f < 60; f++) motion.advance(0.016, everywhere);
    expect(motion.drawn()).toEqual([]);
    // Nobody near: the figures fade in at their places.
    for (let f = 0; f < 60; f++) motion.advance(0.016, []);
    const drawn = motion.drawn();
    expect(drawn.length).toBe(nephilimRegion(map, region.id).count);
    for (const d of drawn) expect(d.alpha).toBe(1);
  });
});
