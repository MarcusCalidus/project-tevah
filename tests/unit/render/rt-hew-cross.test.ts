import { describe, expect, it } from 'vitest';
import { showPlots } from '../../../src/art/plots.ts';
import { PEOPLE_TILTS, ROUND_CLEAR } from '../../../src/art/rounds.ts';
import { getMap, rtEngine } from '../../../src/sim/index.ts';
import { SEASON_TICKS } from '../../../src/sim/data/rt.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';

/**
 * Step 25b, round 4, and step 29b (CONTRIBUTING section 3, "an upright over a level bar" and "a round
 * thing just behind a head"; section 4, "in 3D a shape is seen from many angles"). Every hewing spot of
 * the careful player on seeds 1 and 3 (a hewer's, and a joiner's who stands in at a trestle and hews) is
 * projected as the map's camera sees it, from eight directions (yaw 0, 45, …, 315 degrees) and at every
 * tilt where people show (art/rounds.ts `PEOPLE_TILTS`, 26 to 50 degrees).
 *
 * The bar: the logs (each its round half 0.32 m across the half, its hewn half 0.54 m square, axis 1.17 m
 * up, 7.2 m long: models_ark_gear.py `hewing`) against the body above the waist (1.0 to 1.55 m up, 0.22 m
 * to either side, stooped forward up to 0.35 m). Every trestle within reach counts, not only the
 * hewer's own: the stations stand end to end, their logs' ends about 3 m apart, so from the side a
 * neighbour's log can lie on the far side of a hewer from the hewer's own. On the screen the logs and the
 * body are spans across at the body's height; spans with a gap of no more than a hand's breadth (0.1 m)
 * read as one bar, the body bridging what it hides. The bar that the body belongs to may reach past one
 * side of the body; past both, by no more than a hand's breadth each.
 *
 * The rounds: the round end of every log in reach (a disc 0.32 m across the half, upright, across the
 * log) and every heap of chips (the trestle's own, 1.28 by 0.96 m across the halves, and the building
 * ground's, 1.6 by 1.2 m) must not lie just behind the hewer's stooped head (0.45 m before the feet,
 * 1.45 m up): seen from where the camera is, the head stays `ROUND_CLEAR` (art/rounds.ts) clear of each
 * outline that lies deeper than it and shows round (its narrow extent on the screen at least a quarter
 * of its wide one: a log's end seen edge on is a short upright line, not a ring; a heap on the ground
 * at the flattest tilt still counts). This holds in the view the player has (yaw 0: turning the view is
 * behind `?turn=1`). From the turned views where the camera stands behind a hewer and looks along the
 * log (yaw 90 and 270), the hewer's head lies on the log's round end or on the trestle's own heap of
 * chips, and no place at the log's end where the adze still reaches the log clears them (step 29b's
 * report: only 1.8 m or more past the end does): those views are measured and held at no worse than
 * they are (`TURNED_LEAST`) until the art moves the heap or the maintainer decides.
 *
 * Round 3's spot (beside the log, 1.2 m from its middle, 0.85 m off it, facing it) fails the bar: the
 * test checks that too, so that the measure is seen to catch the fault.
 */

const map = getMap();
/** Metres per scene unit. */
const W = 20;
const HAND = 0.1;
const LOG_Z = 1.17;
const LOG_HALF = 3.6;
const LOG_ROUND = 0.32;
const BODY = { side: 0.22, back: -0.12, front: 0.35, low: 1.0, high: 1.55 };
const HEAD = { front: 0.45, up: 1.45 };
/** How far a trestle's middle may be from a hewer and its log still count (metres): the log's half and more. */
const REACH = LOG_HALF + 8;
const YAWS = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => (d * Math.PI) / 180);
/** The view the player has: looking north. */
const PLAYER_YAWS = [0];
/** The least clearance the turned views have today (metres; negative: the head lies inside the outline), and the most a round may thin out and still count. */
const TURNED_LEAST = -0.32;
const ROUND_SHAPE = 0.25;
/** The trestle's own heap of chips (models_ark_gear.py `hewing`: chips at (1.2, −0.8) in Blender, scaled 0.8, its outer chips to 1.6 by 1.2). */
const OWN_CHIPS = { x: 1.2, z: 0.8, rx: 1.6 * 0.8, rz: 1.2 * 0.8, up: 0.15 };
/** The building ground's heap (models_ark_gear.py `chips`). */
const GROUND_CHIPS = { rx: 1.6, rz: 1.2, up: 0.18 };

type P3 = [number, number, number];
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
interface Seen {
  readonly spot: Spot;
  readonly doing: string;
  readonly trestles: readonly Trestle[];
  readonly chips: readonly Trestle[];
}

/** A point of a trestle's frame (metres along its log, across it to the south, up) in the world (metres, x east, y up, z south). */
function world(t: Trestle, lx: number, lz: number, up: number): P3 {
  const c = Math.cos(t.rotation);
  const s = Math.sin(t.rotation);
  return [t.x * W + lx * c - lz * s, up, t.y * W + lx * s + lz * c];
}

/** The log's outline points. */
function logPoints(t: Trestle): P3[] {
  const out: P3[] = [];
  for (let lx = -LOG_HALF; lx <= LOG_HALF + 1e-9; lx += 0.1) {
    // Across the log (local z) and up: a round of 0.32 m on the west half, a square of 0.54 m on the east.
    const ring: [number, number][] = [];
    if (lx < 0) for (let k = 0; k < 16; k++) ring.push([Math.cos((k / 16) * 2 * Math.PI) * LOG_ROUND, Math.sin((k / 16) * 2 * Math.PI) * LOG_ROUND]);
    else for (const a of [-0.27, 0, 0.27]) for (const b of [-0.27, 0, 0.27]) ring.push([a, b]);
    for (const [lz, up] of ring) out.push(world(t, lx, lz, LOG_Z + up));
  }
  return out;
}

/** The corners of the body above the waist, metres, for a figure at a scene point facing `rotation`. */
function bodyPoints(p: Spot): P3[] {
  const fx = Math.sin(p.rotation);
  const fz = Math.cos(p.rotation);
  const out: P3[] = [];
  for (const a of [-BODY.side, BODY.side]) for (const f of [BODY.back, BODY.front]) for (const h of [BODY.low, BODY.high]) out.push([p.x * W + f * fx - a * fz, h, p.y * W + f * fz + a * fx]);
  return out;
}

/** The camera turned by `yaw` about the upright and tilted down by `tilt`: across, up and how far back on the screen (as art/rounds.ts `onScreen`). */
function screen(q: P3, yaw: number, tilt: number): { u: number; v: number; depth: number } {
  const x = q[0] * Math.cos(yaw) - q[2] * Math.sin(yaw);
  const z = q[0] * Math.sin(yaw) + q[2] * Math.cos(yaw);
  return { u: x, v: q[1] * Math.cos(tilt) - z * Math.sin(tilt), depth: -q[1] * Math.sin(tilt) - z * Math.cos(tilt) };
}

/**
 * The most the bar that a body belongs to reaches past both of its sides at once, over every view: the
 * smaller of the two reaches, metres (negative: it stops short of a side).
 */
function bothSides(spot: Spot, trestles: readonly Trestle[]): { most: number; yaw: number; tilt: number } {
  const logs = trestles.map(logPoints);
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
      // Each log's span across, at the body's height.
      const spans: [number, number][] = [];
      for (const log of logs) {
        let lo = Infinity;
        let hi = -Infinity;
        for (const q of log) {
          const s = screen(q, yaw, tilt);
          if (s.v < v0 || s.v > v1) continue;
          lo = Math.min(lo, s.u);
          hi = Math.max(hi, s.u);
        }
        if (lo <= hi) spans.push([lo, hi]);
      }
      // The bar the body belongs to: the body's span, grown by every span within a hand of it, again and again.
      let lo = u0;
      let hi = u1;
      for (let grown = true; grown; ) {
        grown = false;
        for (const [a, z] of spans) {
          if (z < lo - HAND || a > hi + HAND) continue;
          if (a < lo || z > hi) {
            lo = Math.min(lo, a);
            hi = Math.max(hi, z);
            grown = true;
          }
        }
      }
      const both = Math.min(u0 - lo, hi - u1);
      if (both > most) {
        most = both;
        at = { yaw, tilt };
      }
    }
  }
  return { most, ...at };
}

/** The round outlines in reach: each log's round end, and each heap of chips. */
function rounds(seen: Seen): P3[][] {
  const out: P3[][] = [];
  for (const t of seen.trestles) {
    const disc: P3[] = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      disc.push(world(t, -LOG_HALF, Math.cos(a) * LOG_ROUND, LOG_Z + Math.sin(a) * LOG_ROUND));
    }
    out.push(disc);
    const own: P3[] = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      own.push(world(t, OWN_CHIPS.x + Math.cos(a) * OWN_CHIPS.rx, OWN_CHIPS.z + Math.sin(a) * OWN_CHIPS.rz, OWN_CHIPS.up));
    }
    out.push(own);
  }
  for (const c of seen.chips) {
    const heap: P3[] = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      heap.push(world(c, Math.cos(a) * GROUND_CHIPS.rx, Math.sin(a) * GROUND_CHIPS.rz, GROUND_CHIPS.up));
    }
    out.push(heap);
  }
  return out;
}

/** How far a point lies outside a closed outline (negative inside: minus its distance to the edge). */
function outside(px: number, py: number, poly: readonly { u: number; v: number }[]): number {
  let inside = false;
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as { u: number; v: number };
    const b = poly[j] as { u: number; v: number };
    if (a.v > py !== b.v > py && px < ((b.u - a.u) * (py - a.v)) / (b.v - a.v) + a.u) inside = !inside;
    const ex = b.u - a.u;
    const ey = b.v - a.v;
    const k = Math.max(0, Math.min(1, ((px - a.u) * ex + (py - a.v) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(px - a.u - k * ex, py - a.v - k * ey));
  }
  return inside ? -d : d;
}

/** The nearest that a round outline deeper than the head comes to it on the screen, over every view (metres; negative: round it). */
function roundsBehind(seen: Seen, yaws: readonly number[]): { least: number; yaw: number; tilt: number } {
  const p = seen.spot;
  const head: P3 = [p.x * W + Math.sin(p.rotation) * HEAD.front, HEAD.up, p.y * W + Math.cos(p.rotation) * HEAD.front];
  const outlines = rounds(seen);
  let least = Infinity;
  let at = { yaw: 0, tilt: 0 };
  for (const yaw of yaws) {
    for (const tilt of PEOPLE_TILTS) {
      const h = screen(head, yaw, tilt);
      for (const o of outlines) {
        const s = o.map((q) => screen(q, yaw, tilt));
        const depth = s.reduce((a, q) => a + q.depth, 0) / s.length;
        if (depth <= h.depth + 0.05) continue;
        const wide = Math.max(...s.map((q) => q.u)) - Math.min(...s.map((q) => q.u));
        const high = Math.max(...s.map((q) => q.v)) - Math.min(...s.map((q) => q.v));
        if (Math.min(wide, high) < ROUND_SHAPE * Math.max(wide, high)) continue;
        const d = outside(h.u, h.v, s);
        if (d < least) {
          least = d;
          at = { yaw, tilt };
        }
      }
    }
  }
  return { least, ...at };
}

/** Round 3's spot (rt-spots.ts before round 4): beside the log, 1.2 m from its middle at the end's half, 0.85 m off its south side, facing it. */
function roundThreeSpot(t: Trestle, side: number): Spot {
  const c = Math.cos(t.rotation);
  const s = Math.sin(t.rotation);
  const lx = (side * 1.2) / W;
  const lz = 0.85 / W;
  return { x: t.x + lx * c - lz * s, y: t.y + lx * s + lz * c, rotation: Math.PI - t.rotation };
}

const deg = (r: number): number => Math.round((r * 180) / Math.PI);

describe('a hewer, the logs and the rounds round them (rt-spots.ts `hewSpot`)', () => {
  for (const seed of [1, 3]) {
    it(`seed ${seed}, 8 seasons: from eight directions and every tilt, no bar of logs reaches past both sides of a hewer, and no round lies just behind a hewer's head`, () => {
      const sync = new RtSync(map);
      const poses = new RtPoses(map);
      // The same map's poses for a view where one hewer joins instead (before the walls have places a joiner hews at a trestle): the
      // seeds' careful player has no joiner standing in within 8 seasons, so one is made from a hewer, every season while there is one.
      const standIn = new RtPoses(map);
      // And one where all eight hew there: every station is used, the trestles stand end to end, their logs' ends about 3 m apart.
      const crowd = new RtPoses(map);
      let lastSeason = -1;
      const seen = new Map<string, Seen>();
      const session = tickRunDriver(policyOf('reference'), () => ({
        tick: (_b, after) => {
          const view = rtEngine.view(after);
          const due = sync.next(view);
          const ground = sync.ground;
          if (due.mist && ground) showPlots(map, (h) => shownHex(map, ground, h));
          if (due.ground && ground) {
            poses.setGround(ground);
            standIn.setGround(ground);
            crowd.setGround(ground);
          }
          const hewer = view.members.find((m) => m.doing === 'hew');
          const season = Math.floor(view.tick / SEASON_TICKS);
          let joiner: { readonly id: string; readonly targets: ReturnType<RtPoses['targets']> } | null = null;
          let all: ReturnType<RtPoses['targets']> = [];
          if (hewer && season !== lastSeason) {
            lastSeason = season;
            const edited = { ...view, members: view.members.map((m) => (m.id === hewer.id ? { ...m, doing: 'join' as const } : m)) };
            joiner = { id: hewer.id, targets: standIn.targets(edited) };
            all = crowd.targets({ ...view, members: view.members.map((m) => ({ ...m, doing: 'hew' as const, place: hewer.place })) }).map((t) => ({ ...t, key: `crowd:${t.key}` }));
          }
          const targets = [...poses.targets(view), ...(joiner?.targets.filter((t) => t.key === joiner.id).map((t) => ({ ...t, key: `join:${t.key}` })) ?? []), ...all];
          const site = poses.siteWork;
          if (!site) return;
          const trestles: Trestle[] = [...site.gear.filter((g) => g.kind === 'hewing'), ...site.stations.filter((q) => q.kind === 'hewing').map((q) => ({ x: q.x, y: q.y, rotation: 0 }))];
          const chips = site.gear.filter((g) => g.kind === 'chips');
          for (const t of targets) {
            // A hewer, and a joiner who stands in at a trestle (whose movement is hewing too).
            if (t.onWay || t.move !== 'hew') continue;
            const doing = t.key.startsWith('join:') ? 'join' : t.key.startsWith('crowd:') ? 'hew, all eight' : (view.members.find((m) => m.id === t.key)?.doing ?? '');
            const near = (g: Trestle): boolean => Math.hypot(g.x - t.x, g.y - t.y) * W <= REACH;
            seen.set(`${doing},${t.x.toFixed(5)},${t.y.toFixed(5)},${t.rotation.toFixed(4)}`, { spot: { x: t.x, y: t.y, rotation: t.rotation }, doing, trestles: trestles.filter(near), chips: chips.filter(near) });
          }
        },
      })).open(seed, 8);
      for (let i = 0; i < 8; i++) if (session.advance().status !== 'playing') break;
      expect(seen.size).toBeGreaterThan(0);
      let worst = -Infinity;
      let worstOld = Infinity;
      let nearest = Infinity;
      let turnedLeast = Infinity;
      let crowded = 0;
      const doings = new Set<string>();
      for (const s of seen.values()) {
        doings.add(s.doing);
        if (s.trestles.length > 1) crowded++;
        const now = bothSides(s.spot, s.trestles);
        worst = Math.max(worst, now.most);
        expect(now.most, `a hewer (${s.doing}) at ${s.spot.x.toFixed(3)},${s.spot.y.toFixed(3)}: logs past both sides at yaw ${deg(now.yaw)}, tilt ${deg(now.tilt)}`).toBeLessThanOrEqual(HAND);
        const round = roundsBehind(s, PLAYER_YAWS);
        nearest = Math.min(nearest, round.least);
        expect(round.least, `a hewer (${s.doing}) at ${s.spot.x.toFixed(3)},${s.spot.y.toFixed(3)}: a round behind the head, tilt ${deg(round.tilt)}`).toBeGreaterThanOrEqual(ROUND_CLEAR);
        const turned = roundsBehind(s, YAWS);
        turnedLeast = Math.min(turnedLeast, turned.least);
        expect(turned.least, `a hewer (${s.doing}) at ${s.spot.x.toFixed(3)},${s.spot.y.toFixed(3)}: a round behind the head at yaw ${deg(turned.yaw)}, tilt ${deg(turned.tilt)}`).toBeGreaterThanOrEqual(TURNED_LEAST);
        // The measure catches round 3's spot at the hewer's own trestle.
        const own = s.trestles.reduce((a, b) => (Math.hypot(a.x - s.spot.x, a.y - s.spot.y) <= Math.hypot(b.x - s.spot.x, b.y - s.spot.y) ? a : b));
        const side = (s.spot.x - own.x) * Math.cos(own.rotation) + (s.spot.y - own.y) * Math.sin(own.rotation) >= 0 ? 1 : -1;
        const old = bothSides(roundThreeSpot(own, side), [own]);
        worstOld = Math.min(worstOld, old.most);
        expect(old.most).toBeGreaterThan(HAND);
      }
      // A joiner standing in at a trestle is among the measured.
      expect([...doings]).toContain('join');
      // The four stations end to end were measured, each hewer with a neighbour's log in reach.
      expect(crowded).toBeGreaterThanOrEqual(8);
      console.log(`seed ${seed}: ${seen.size} hewing spots (${[...doings].join(', ')}), ${crowded} with more than one log in reach; logs past both sides by at most ${worst.toFixed(3)} m (round 3's spots: at least ${worstOld.toFixed(3)} m); rounds behind a head no nearer than ${nearest.toFixed(3)} m looking north, ${turnedLeast.toFixed(3)} m turned`);
    }, 240_000);
  }
});
