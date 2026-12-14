import { describe, expect, it } from 'vitest';
import { showPlots } from '../../../src/art/plots.ts';
import { PEOPLE_TILTS } from '../../../src/art/rounds.ts';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';

/**
 * Step 25b, round 4 (CONTRIBUTING section 3, "an upright over a level bar"; section 4, "in 3D a shape
 * is seen from many angles"): a hewer at a trestle never stands so that its log, on the screen, lies
 * behind or before the body above the waist and reaches out past both sides of it. Every hewing spot
 * (and the joiners' stand-in, who hews) of the careful player on seeds 1 and 3 is projected as the map's
 * camera sees it, from eight directions (yaw 0, 45, …, 315 degrees) and at every tilt where people show
 * (art/rounds.ts `PEOPLE_TILTS`, 26 to 50 degrees): the log (its round half 0.32 m across the half, its
 * hewn half 0.54 m square, axis 1.17 m up, 7.2 m long: models_ark_gear.py `hewing`) against the body
 * above the waist (1.0 to 1.55 m up, 0.22 m to either side, stooped forward up to 0.35 m). The log may
 * reach past one side of the body; past both, by no more than a hand's breadth (0.1 m) each.
 *
 * Round 3's spot (beside the log, 1.2 m from its middle, 0.85 m off it, facing it) fails the same
 * measure: the test checks that too, so that the measure is seen to catch the fault.
 */

const map = getMap();
/** Metres per scene unit. */
const W = 20;
const HAND = 0.1;
const LOG_Z = 1.17;
const LOG_HALF = 3.6;
const BODY = { side: 0.22, back: -0.12, front: 0.35, low: 1.0, high: 1.55 };
const YAWS = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => (d * Math.PI) / 180);

interface Trestle {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
}
interface Spot {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
}

/** The log's outline points in metres (x east, y up, z south) for a trestle at scene point (x, y). */
function logPoints(t: Trestle): [number, number, number][] {
  const out: [number, number, number][] = [];
  const c = Math.cos(t.rotation);
  const s = Math.sin(t.rotation);
  for (let lx = -LOG_HALF; lx <= LOG_HALF + 1e-9; lx += 0.1) {
    // Across the log (local z) and up: a round of 0.32 m on the west half, a square of 0.54 m on the east.
    const ring: [number, number][] = [];
    if (lx < 0) for (let k = 0; k < 16; k++) ring.push([Math.cos((k / 16) * 2 * Math.PI) * 0.32, Math.sin((k / 16) * 2 * Math.PI) * 0.32]);
    else for (const a of [-0.27, 0, 0.27]) for (const b of [-0.27, 0, 0.27]) ring.push([a, b]);
    for (const [lz, up] of ring) out.push([t.x * W + lx * c - lz * s, LOG_Z + up, t.y * W + lx * s + lz * c]);
  }
  return out;
}

/** The corners of the body above the waist, metres, for a figure at a scene point facing `rotation`. */
function bodyPoints(p: Spot): [number, number, number][] {
  const fx = Math.sin(p.rotation);
  const fz = Math.cos(p.rotation);
  const out: [number, number, number][] = [];
  for (const a of [-BODY.side, BODY.side]) for (const f of [BODY.back, BODY.front]) for (const h of [BODY.low, BODY.high]) out.push([p.x * W + f * fx - a * fz, h, p.y * W + f * fz + a * fx]);
  return out;
}

/** The camera turned by `yaw` about the upright and tilted down by `tilt`: across and up on the screen (as art/rounds.ts `onScreen`). */
function screen(q: [number, number, number], yaw: number, tilt: number): { u: number; v: number } {
  const x = q[0] * Math.cos(yaw) - q[2] * Math.sin(yaw);
  const z = q[0] * Math.sin(yaw) + q[2] * Math.cos(yaw);
  return { u: x, v: q[1] * Math.cos(tilt) - z * Math.sin(tilt) };
}

/** The most the log reaches past both sides of the body at once, over every view: the smaller of the two reaches, metres. */
function bothSides(spot: Spot, t: Trestle): { most: number; yaw: number; tilt: number } {
  const log = logPoints(t);
  const body = bodyPoints(spot);
  let most = -Infinity;
  let at = { yaw: 0, tilt: 0 };
  for (const yaw of YAWS) {
    for (const tilt of PEOPLE_TILTS) {
      const b = body.map((q) => screen(q, yaw, tilt));
      const u0 = Math.min(...b.map((q) => q.u));
      const u1 = Math.max(...b.map((q) => q.u));
      const v0 = Math.min(...b.map((q) => q.v));
      const v1 = Math.max(...b.map((q) => q.v));
      let left = -Infinity;
      let right = -Infinity;
      for (const q of log) {
        const s = screen(q, yaw, tilt);
        if (s.v < v0 || s.v > v1) continue;
        left = Math.max(left, u0 - s.u);
        right = Math.max(right, s.u - u1);
      }
      const both = Math.min(left, right);
      if (both > most) {
        most = both;
        at = { yaw, tilt };
      }
    }
  }
  return { most, ...at };
}

/** Round 3's spot (rt-spots.ts before round 4): beside the log, 1.2 m from its middle at the end's half, 0.85 m off its south side, facing it. */
function roundThreeSpot(t: Trestle, side: number): Spot {
  const c = Math.cos(t.rotation);
  const s = Math.sin(t.rotation);
  const lx = (side * 1.2) / W;
  const lz = 0.85 / W;
  return { x: t.x + lx * c - lz * s, y: t.y + lx * s + lz * c, rotation: Math.PI - t.rotation };
}

describe('a hewer and the log (rt-spots.ts `hewSpot`)', () => {
  for (const seed of [1, 3]) {
    it(`seed ${seed}, 8 seasons: from eight directions and every tilt, the log never reaches past both sides of a hewer by more than a hand's breadth`, () => {
      const sync = new RtSync(map);
      const poses = new RtPoses(map);
      const seen = new Map<string, { spot: Spot; trestle: Trestle; side: number }>();
      const session = tickRunDriver(policyOf('reference'), () => ({
        tick: (_b, after) => {
          const view = rtEngine.view(after);
          const due = sync.next(view);
          const ground = sync.ground;
          if (due.mist && ground) showPlots(map, (h) => shownHex(map, ground, h));
          if (due.ground && ground) poses.setGround(ground);
          const targets = poses.targets(view);
          const site = poses.siteWork;
          if (!site) return;
          const trestles = [...site.gear.filter((g) => g.kind === 'hewing'), ...site.stations.filter((q) => q.kind === 'hewing').map((q) => ({ x: q.x, y: q.y, rotation: 0 }))];
          for (const t of targets) {
            if (t.onWay || t.move !== 'hew') continue;
            // The trestle whose log's end the hewer stands at.
            let best: { trestle: Trestle; side: number; d: number } | null = null;
            for (const g of trestles) {
              for (const side of [1, -1]) {
                const ex = g.x + side * Math.cos(g.rotation) * (LOG_HALF / W);
                const ey = g.y + side * Math.sin(g.rotation) * (LOG_HALF / W);
                const d = Math.hypot(t.x - ex, t.y - ey);
                if (!best || d < best.d) best = { trestle: g, side, d };
              }
            }
            if (!best) continue;
            seen.set(`${t.x.toFixed(5)},${t.y.toFixed(5)},${t.rotation.toFixed(4)}`, { spot: { x: t.x, y: t.y, rotation: t.rotation }, trestle: best.trestle, side: best.side });
          }
        },
      })).open(seed, 8);
      for (let i = 0; i < 8; i++) if (session.advance().status !== 'playing') break;
      expect(seen.size).toBeGreaterThan(0);
      let worst = -Infinity;
      let worstOld = Infinity;
      for (const { spot, trestle, side } of seen.values()) {
        const now = bothSides(spot, trestle);
        worst = Math.max(worst, now.most);
        expect(now.most, `a hewer at ${spot.x.toFixed(3)},${spot.y.toFixed(3)}: past both sides at yaw ${Math.round((now.yaw * 180) / Math.PI)}, tilt ${Math.round((now.tilt * 180) / Math.PI)}`).toBeLessThanOrEqual(HAND);
        // The measure catches round 3's spot at the same trestle.
        const old = bothSides(roundThreeSpot(trestle, side), trestle);
        worstOld = Math.min(worstOld, old.most);
        expect(old.most).toBeGreaterThan(HAND);
      }
      console.log(`seed ${seed}: ${seen.size} hewing spots; the log reaches past both sides by at most ${worst.toFixed(3)} m (round 3's spots: at least ${worstOld.toFixed(3)} m)`);
    }, 180_000);
  }
});
