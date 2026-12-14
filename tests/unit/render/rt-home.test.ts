import { describe, expect, it } from 'vitest';
import { showPlots } from '../../../src/art/plots.ts';
import { hexIndexAt } from '../../../src/art/family.ts';
import { homeLayout } from '../../../src/art/placement.ts';
import { getMap, MEMBERS, rtEngine } from '../../../src/sim/index.ts';
import type { RtView } from '../../../src/sim/index.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { behindHouse, fittedScale, HOME_MODELS, homeFootprints, homeRounds, homeYard, inFootprint, ringSeat, ROUND_KEEP, storeRoute, WALL_KEEP } from '../../../src/render/rt-home.ts';
import type { MemberTarget } from '../../../src/render/rt-motion.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { readGlb } from '../glb.ts';
import { policyOf } from './rt-harness.ts';

/**
 * Step 25b, round 2: at home every place a member stands or sits is open ground of the yard, off the
 * houses as the map draws them (the model set's courtyard house stands on more ground than the
 * layout's footprint), never behind a house as the usual view sees it, and away from the chopping
 * block (a round thing behind a head reads as a ring round it, CONTRIBUTING section 3). Those at ease
 * sit or stand along the walls facing out, so that only the family come together sit in a ring.
 */

const map = getMap();
const prints = homeFootprints(map);
const rounds = homeRounds(map);
const dwelling = homeLayout(map).buildings.find((b) => b.role === 'dwelling');

/** Whether a point at home is open ground for a figure: off every house as drawn, not behind one. */
function open(x: number, y: number): boolean {
  return prints.every((f) => !inFootprint(f, x, y, WALL_KEEP) && !behindHouse(f, x, y));
}

describe('the eight at home (rt-home.ts)', () => {
  it('knows the model set’s houses as the files have them, and fits them as the map’s objects do', () => {
    for (const [kind, file] of [['dwelling', 'home_courtyard'], ['store', 'store_home']] as const) {
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      for (const part of readGlb(file)) {
        for (let i = 0; i < part.position.length; i += 3) {
          x0 = Math.min(x0, part.position[i] as number);
          x1 = Math.max(x1, part.position[i] as number);
          z0 = Math.min(z0, part.position[i + 2] as number);
          z1 = Math.max(z1, part.position[i + 2] as number);
        }
      }
      const m = HOME_MODELS[kind];
      expect([m.x0, m.x1, m.z0, m.z1].map((v) => v.toFixed(2))).toEqual([x0, x1, z0, z1].map((v) => v.toFixed(2)));
      expect(m.sx).toBeCloseTo(x1 - x0, 2);
      expect(m.sz).toBeCloseTo(z1 - z0, 2);
    }
    // The courtyard house reaches far past the layout's 4.8 m depth: about 8.5 m.
    if (dwelling) {
      const k = fittedScale(dwelling, HOME_MODELS.dwelling.sx, HOME_MODELS.dwelling.sz, 'dwelling');
      expect(HOME_MODELS.dwelling.sz * k).toBeGreaterThan(dwelling.depth * 20 * 1.6);
      const f = prints[homeLayout(map).buildings.findIndex((b) => b.role === 'dwelling')];
      expect(f ? f.z1 - f.z0 : 0).toBeCloseTo((HOME_MODELS.dwelling.sz * k) / 20, 3);
    }
  });

  it('lays out every place at ease, every seat of a ring and every storer’s line on open ground, apart and away from the chopping block; those at ease face out from the wall', () => {
    expect(rounds.length).toBeGreaterThan(0);
    const spots = [...Array(8).keys()].map((k) => homeYard(map, k));
    const seats = [8, 4].flatMap((n) => [...Array(n).keys()].map((k) => ringSeat(map, MEMBERS[k] as 'noah', k, k, n)));
    for (const p of [...spots, ...seats]) {
      expect(hexIndexAt(map, p.x, p.y)).toBe(map.home);
      expect(open(p.x, p.y), `${p.x.toFixed(3)},${p.y.toFixed(3)}`).toBe(true);
      for (const r of rounds) expect(Math.hypot(p.x - r.x, p.y - r.y)).toBeGreaterThanOrEqual(ROUND_KEEP);
    }
    // Eight places at ease, none on another nor on a seat of the evening's ring.
    for (let i = 0; i < spots.length; i++) for (const q of [...spots.slice(i + 1), ...seats.slice(0, 8)]) expect(Math.hypot((spots[i] as { x: number }).x - q.x, (spots[i] as { y: number }).y - q.y)).toBeGreaterThanOrEqual(0.03);
    // Each at ease faces away from the house: no common middle.
    if (dwelling) for (const p of spots) expect(Math.sin(p.rotation) * (p.x - dwelling.x) + Math.cos(p.rotation) * (p.y - dwelling.y)).toBeGreaterThan(0);
    for (let k = 0; k < 3; k++) {
      const r = storeRoute(map, k);
      expect(r.length).toBe(2);
      const [a, b] = r as [{ x: number; y: number }, { x: number; y: number }];
      for (let i = 0; i <= 20; i++) expect(open(a.x + ((b.x - a.x) * i) / 20, a.y + ((b.y - a.y) * i) / 20)).toBe(true);
    }
  });

  for (const seed of [1, 3, 5]) {
    it(`seed ${seed}, 8 seasons of the careful player: every member at home stands, sits or walks to and fro on open ground of the yard`, () => {
      const sync = new RtSync(map);
      const poses = new RtPoses(map);
      let atHome = 0;
      let seated = 0;
      const check = (view: RtView, t: MemberTarget): void => {
        if (t.onWay || hexIndexAt(map, t.x, t.y) !== map.home) return;
        atHome++;
        if (t.move === 'sit_a' || t.move === 'sit_b') seated++;
        expect(open(t.x, t.y), `tick ${view.tick}: ${t.key} ${t.move} at ${t.x.toFixed(3)},${t.y.toFixed(3)}`).toBe(true);
        if (t.move !== 'carry') for (const r of rounds) expect(Math.hypot(t.x - r.x, t.y - r.y), `tick ${view.tick}: ${t.key} by the chopping block`).toBeGreaterThanOrEqual(ROUND_KEEP);
        for (const p of t.route ?? []) expect(open(p.x, p.y), `tick ${view.tick}: ${t.key}'s line`).toBe(true);
      };
      const session = tickRunDriver(policyOf('reference'), () => ({
        tick: (_b, after) => {
          const view = rtEngine.view(after);
          const due = sync.next(view);
          const ground = sync.ground;
          if (due.mist && ground) showPlots(map, (h) => shownHex(map, ground, h));
          if (due.ground && ground) poses.setGround(ground);
          const targets = poses.targets(view);
          for (const t of targets) check(view, t);
          // Nobody at home on another's place.
          const here = targets.filter((t) => !t.onWay && t.route === null && hexIndexAt(map, t.x, t.y) === map.home);
          for (let i = 0; i < here.length; i++) for (const q of here.slice(i + 1)) expect(Math.hypot((here[i] as MemberTarget).x - q.x, (here[i] as MemberTarget).y - q.y), `tick ${view.tick}`).toBeGreaterThanOrEqual(0.03);
        },
      })).open(seed, 8);
      for (let i = 0; i < 8; i++) if (session.advance().status !== 'playing') break;
      expect(atHome).toBeGreaterThan(1000);
      expect(seated).toBeGreaterThan(100);
    }, 120_000);
  }
});
