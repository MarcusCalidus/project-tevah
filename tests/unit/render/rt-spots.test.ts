import { describe, expect, it } from 'vitest';
import { showPlots } from '../../../src/art/plots.ts';
import { groundModel, MAT, newSample, sampleGround } from '../../../src/art/ground.ts';
import { hexIndexAt } from '../../../src/art/family.ts';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import { shownHex } from '../../../src/render/explored.ts';
import type { MemberTarget } from '../../../src/render/rt-motion.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { HEW_ALONG, HEW_OFF } from '../../../src/render/rt-spots.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';

/**
 * Step 25b, round 2 (CONTRIBUTING section 4: a movement says something, and what it says is true):
 * a hewer stands beside a trestle's log, facing it, within the reach of the adze, never in another
 * hewer's swing; a tar gatherer stands at the tar's edge as the ground paints it, facing it, the tar
 * within the stooping hand's reach and never under the feet.
 */

const map = getMap();
const M = 1 / 20;
const model = groundModel(map);
const s = newSample();
const isTar = (x: number, y: number): boolean => {
  sampleGround(model, x, y, 64, s);
  return s.mat === MAT.tar;
};

describe('where the work is done (rt-spots.ts)', () => {
  for (const seed of [1, 3]) {
    it(`seed ${seed}, 8 seasons of the careful player: hewers beside the log facing it, gatherers at the tar’s edge facing it`, () => {
      const sync = new RtSync(map);
      const poses = new RtPoses(map);
      const busy = { hew: [] as boolean[], boil: [] as boolean[] };
      let hewers = 0;
      let gatherers = 0;
      const session = tickRunDriver(policyOf('reference'), () => ({
        tick: (_b, after) => {
          const view = rtEngine.view(after);
          const due = sync.next(view);
          const ground = sync.ground;
          if (due.mist && ground) showPlots(map, (h) => shownHex(map, ground, h));
          if (due.ground && ground) poses.setGround(ground);
          const targets = poses.targets(view);
          poses.busy(view, busy);
          const site = poses.siteWork;
          const hewing: MemberTarget[] = [];
          for (const t of targets) {
            if (t.onWay) continue;
            const m = view.members[t.index];
            const fx = Math.sin(t.rotation);
            const fy = Math.cos(t.rotation);
            if (t.move === 'hew' && site && (m?.place === map.ark || (map.arkFootprint ?? []).includes(m?.place ?? -1))) {
              hewers++;
              hewing.push(t);
              // Beside a trestle's log (a station's or the gear's), off its south side, facing it.
              const trestles = [...site.gear.filter((g) => g.kind === 'hewing'), ...site.stations.filter((q) => q.kind === 'hewing')];
              const at = trestles.find((g) => Math.abs(t.x - g.x) <= HEW_ALONG * M + 1e-9 && Math.abs(t.y - g.y - HEW_OFF * M) < 1e-6);
              expect(at, `tick ${view.tick}: ${t.key} hews at ${t.x.toFixed(3)},${t.y.toFixed(3)}`).toBeDefined();
              expect(fy, `tick ${view.tick}: ${t.key} faces the log`).toBeLessThan(-0.99);
            }
            if (t.move === 'stoop' && m?.doing === 'gather_tar') {
              gatherers++;
              expect(map.hexes[hexIndexAt(map, t.x, t.y)]?.terrain).toBe('tarpit');
              expect(isTar(t.x, t.y), `tick ${view.tick}: ${t.key} stands in the tar`).toBe(false);
              // The tar lies before the gatherer, within the stooping hand's reach (half a metre).
              expect(isTar(t.x + fx * 0.025, t.y + fy * 0.025), `tick ${view.tick}: ${t.key} reaches the tar`).toBe(true);
            }
          }
          // Two hewers never stand in each other's swing: 2 m apart at least.
          for (let i = 0; i < hewing.length; i++) for (const q of hewing.slice(i + 1)) expect(Math.hypot((hewing[i] as MemberTarget).x - q.x, (hewing[i] as MemberTarget).y - q.y)).toBeGreaterThan(2 * M);
        },
      })).open(seed, 8);
      for (let i = 0; i < 8; i++) if (session.advance().status !== 'playing') break;
      expect(hewers).toBeGreaterThan(200);
      expect(gatherers).toBeGreaterThan(50);
    }, 120_000);
  }
});
