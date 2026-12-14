import { describe, expect, it } from 'vitest';
import { glbNodes } from '../art/ark-glb.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { PEOPLE_TILTS, ROUND_CLEAR } from '../../../src/art/rounds.ts';
import { siteWork } from '../../../src/art/ark.ts';
import { FIXTURES, fixtureState, getMap, playerView, rtEngine } from '../../../src/sim/index.ts';
import { SEASON_TICKS } from '../../../src/sim/data/rt.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { hewSpot } from '../../../src/render/rt-spots.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';
import { clipLength, HEAD_POINT, MEMBER_FIGURES, nodeAt } from '../art/figure-pose.ts';

/**
 * Step 25b, round 4, and step 29b (CONTRIBUTING section 3, "an upright over a level bar" and "a round
 * thing just behind a head"; section 4, "in 3D a shape is seen from many angles"). Every hewing spot of
 * the careful player on seeds 1 and 3 (a hewer's, and a joiner's who stands in at a trestle and hews) is
 * projected as the map's camera sees it, from eight directions (yaw 0, 45, …, 315 degrees) and at every
 * tilt where people show (art/rounds.ts `PEOPLE_TILTS`, 26 to 50 degrees).
 *
 * The bar: the logs (each hewn on its top and sides, 0.38 m wide and 0.46 m high, 7.2 m long, since
 * round 3 of step 26f; before, half round: models_ark_gear.py `hewing`, lying low on the ground since step 26f so that its hewn
 * top is where the adze comes down, 0.46 m up) against the upright body, from the feet to the top of the
 * head, 0.22 m to either side, forward as far as a head comes in the hewing clip and a hand before it (the
 * eight members' heads read from the figure files over the clip: tests/unit/art/figure-pose.ts). Until
 * round 3 of step 26f the body was measured from 1.0 to 1.55 m up only, above the log on the ground.
 * Every trestle within reach counts, not only the
 * hewer's own: the stations stand end to end, their logs' ends about 3 m apart, so from the side a
 * neighbour's log can lie on the far side of a hewer from the hewer's own. On the screen the logs and the
 * body are spans across at the body's height; spans with a gap of no more than a hand's breadth (0.1 m)
 * read as one bar, the body bridging what it hides. The bar that the body belongs to may reach past one
 * side of the body; past both, by no more than a hand's breadth each. (The measure is seen to catch the
 * log as it lay before step 26f, at round 3's spot.)
 *
 * The rounds: each end of the round part of every log in reach (a disc 0.27 m across the half, upright,
 * across the log: until round 3 of step 26f its round west end, which the test is seen to catch; since,
 * the log is hewn square along its length and has none) must not lie just behind the hewer's head (each of the eight over the hewing clip, from the files): seen from
 * where the camera is, the head stays `ROUND_CLEAR` (art/rounds.ts) clear of each outline that lies
 * deeper than it and shows round (its narrow extent on the screen at least a quarter of its wide one: a
 * log's end seen edge on is a short upright line, not a ring), from all eight directions. Until step 26f
 * the trestle's own heap of chips and the building ground's were rounds too, and from the turned views
 * (yaw 90 and 270) the head lay on the log's round end, 1.17 m up, or on the trestle's heap (held then at
 * no worse than −0.32 m); since then the chips lie scattered flat, with no heap's outline (the files are
 * read here to hold that), and the log's end lies low.
 *
 * Round 3's spot (beside the log, 1.2 m from its middle, 0.85 m off it, facing it) fails the bar: the
 * test checks that too, so that the measure is seen to catch the fault.
 */

const map = getMap();
/** Metres per scene unit. */
const W = 20;
const HAND = 0.1;
/**
 * The log as models_ark_gear.py `hewing` builds it since step 26f, and as it lay on its trestles before:
 * axis height, the round part's radius, half the hewn square, and where a round part runs along it
 * (from `from` to `to`, metres from the middle; none where they are equal). Since round 3 of step 26f it
 * is hewn square along its whole length; until then its west half was round to its end. (A round middle
 * between hewn ends was tried in round 3: seen along the log from behind a hewer, its shoulder lay round
 * the head at tilt 26, 0.27 m clear with a middle 0.6 m long, inside it with one 2.4 m long.)
 */
interface LogShape {
  readonly z: number;
  readonly round: number;
  readonly half: number;
  readonly from: number;
  readonly to: number;
  /** The hewn part's underside. */
  readonly foot: number;
}
const LOG: LogShape = { z: 0.27, round: 0.27, half: 0.19, from: 0, to: 0, foot: 0 };
const ROUND3_LOG: LogShape = { ...LOG, from: -3.6, to: 0, foot: 0.08 };
const OLD_LOG: LogShape = { z: 1.17, round: 0.32, half: 0.27, from: -3.6, to: 0, foot: 0.9 };
const LOG_HALF = 3.6;
/** The eight members' heads over the hewing clip, in the figure's frame (x to its left, y up, z forward), metres. */
const HEADS: [number, number, number][] = MEMBER_FIGURES.flatMap((m) => Array.from({ length: 12 }, (_, i) => nodeAt(`figure_${m}`, 'hew', (i / 12) * clipLength('hew'), 'head', HEAD_POINT)));
/** The upright body: from the feet to the top of the highest head, as far forward as a head comes and a hand before it. */
const BODY = { side: 0.22, back: -0.12, front: Math.max(...HEADS.map((h) => h[2])) + HAND, low: 0, high: Math.max(...HEADS.map((h) => h[1])) };
/** How far a trestle's middle may be from a hewer and its log still count (metres): the log's half and more. */
const REACH = LOG_HALF + 8;
const YAWS = [0, 45, 90, 135, 180, 225, 270, 315].map((d) => (d * Math.PI) / 180);
/** The most a round may thin out and still count. */
const ROUND_SHAPE = 0.25;
/**
 * The highest a chip may lie in the hewing's and the chips' files (metres): flat on the ground, no heap.
 * The map sets every piece of gear 0.04 m into the ground (render/ark.ts `buildGear`), so a chip lies
 * between 0.046 and 0.058 m in the file, a few centimetres above the ground as drawn (round 2 of step 26f:
 * at 0.006 to 0.018 m, as round 1 had them under a limit of 0.05, they lay under the ground and did not
 * show). The heap of step 26e reached 0.21 m (ark_hewing) and 0.30 m (ark_chips).
 */
const CHIPS_FLAT = 0.08;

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
}

/** A point of a trestle's frame (metres along its log, across it to the south, up) in the world (metres, x east, y up, z south). */
function world(t: Trestle, lx: number, lz: number, up: number): P3 {
  const c = Math.cos(t.rotation);
  const s = Math.sin(t.rotation);
  return [t.x * W + lx * c - lz * s, up, t.y * W + lx * s + lz * c];
}

/** The log's outline points. */
function logPoints(t: Trestle, log: LogShape = LOG): P3[] {
  const out: P3[] = [];
  for (let lx = -LOG_HALF; lx <= LOG_HALF + 1e-9; lx += 0.1) {
    // Across the log (local z) and up: a round where it is still round, a square where it is hewn.
    const ring: [number, number][] = [];
    if (lx >= log.from && lx < log.to) for (let k = 0; k < 16; k++) ring.push([Math.cos((k / 16) * 2 * Math.PI) * log.round, Math.sin((k / 16) * 2 * Math.PI) * log.round]);
    else for (const a of [-log.half, 0, log.half]) for (const b of [log.foot - log.z, 0, log.half]) ring.push([a, b]);
    for (const [lz, up] of ring) out.push(world(t, lx, lz, log.z + up));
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
function bothSides(spot: Spot, trestles: readonly Trestle[], log: LogShape = LOG): { most: number; yaw: number; tilt: number } {
  const logs = trestles.map((t) => logPoints(t, log));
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

/** The round outlines in reach: each end of every log's round part, if it has one. */
function rounds(seen: Seen, log: LogShape = LOG): P3[][] {
  const out: P3[][] = [];
  if (log.to <= log.from) return out;
  for (const t of seen.trestles) {
    for (const at of [log.from, log.to]) {
      const disc: P3[] = [];
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * 2 * Math.PI;
        disc.push(world(t, at, Math.cos(a) * log.round, log.z + Math.sin(a) * log.round));
      }
      out.push(disc);
    }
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
function roundsBehind(seen: Seen, yaws: readonly number[], log: LogShape = LOG): { least: number; yaw: number; tilt: number } {
  const p = seen.spot;
  const fx = Math.sin(p.rotation);
  const fz = Math.cos(p.rotation);
  // Each head in the world: forward along the facing, to the figure's left (x of its own frame).
  const heads: P3[] = HEADS.map(([l, up, f]) => [p.x * W + f * fx + l * fz, up, p.y * W + f * fz - l * fx]);
  const outlines = rounds(seen, log);
  let least = Infinity;
  let at = { yaw: 0, tilt: 0 };
  for (const yaw of yaws) {
    for (const tilt of PEOPLE_TILTS) for (const head of heads) {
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
          for (const t of targets) {
            // A hewer, and a joiner who stands in at a trestle (whose movement is hewing too).
            if (t.onWay || t.move !== 'hew') continue;
            const doing = t.key.startsWith('join:') ? 'join' : t.key.startsWith('crowd:') ? 'hew, all eight' : (view.members.find((m) => m.id === t.key)?.doing ?? '');
            const near = (g: Trestle): boolean => Math.hypot(g.x - t.x, g.y - t.y) * W <= REACH;
            seen.set(`${doing},${t.x.toFixed(5)},${t.y.toFixed(5)},${t.rotation.toFixed(4)}`, { spot: { x: t.x, y: t.y, rotation: t.rotation }, doing, trestles: trestles.filter(near) });
          }
        },
      })).open(seed, 8);
      for (let i = 0; i < 8; i++) if (session.advance().status !== 'playing') break;
      expect(seen.size).toBeGreaterThan(0);
      let worst = -Infinity;
      let worstOld = Infinity;
      let roundEnd = Infinity;
      let nearest = Infinity;
      let crowded = 0;
      const doings = new Set<string>();
      for (const s of seen.values()) {
        doings.add(s.doing);
        if (s.trestles.length > 1) crowded++;
        const now = bothSides(s.spot, s.trestles);
        worst = Math.max(worst, now.most);
        expect(now.most, `a hewer (${s.doing}) at ${s.spot.x.toFixed(3)},${s.spot.y.toFixed(3)}: logs past both sides at yaw ${deg(now.yaw)}, tilt ${deg(now.tilt)}`).toBeLessThanOrEqual(HAND);
        const turned = roundsBehind(s, YAWS);
        nearest = Math.min(nearest, turned.least);
        // The measure catches the log as rounds 1 and 2 had it, round to its west end.
        roundEnd = Math.min(roundEnd, roundsBehind(s, YAWS, ROUND3_LOG).least);
        expect(turned.least, `a hewer (${s.doing}) at ${s.spot.x.toFixed(3)},${s.spot.y.toFixed(3)}: a round behind the head at yaw ${deg(turned.yaw)}, tilt ${deg(turned.tilt)}`).toBeGreaterThanOrEqual(ROUND_CLEAR);
        // The measure catches round 3's spot at the hewer's own trestle, with the log as it lay before step 26f.
        const own = s.trestles.reduce((a, b) => (Math.hypot(a.x - s.spot.x, a.y - s.spot.y) <= Math.hypot(b.x - s.spot.x, b.y - s.spot.y) ? a : b));
        const side = (s.spot.x - own.x) * Math.cos(own.rotation) + (s.spot.y - own.y) * Math.sin(own.rotation) >= 0 ? 1 : -1;
        const old = bothSides(roundThreeSpot(own, side), [own], OLD_LOG);
        worstOld = Math.min(worstOld, old.most);
        expect(old.most).toBeGreaterThan(HAND);
      }
      expect(roundEnd).toBeLessThan(ROUND_CLEAR);
      // A joiner standing in at a trestle is among the measured.
      expect([...doings]).toContain('join');
      // The four stations end to end were measured, each hewer with a neighbour's log in reach.
      expect(crowded).toBeGreaterThanOrEqual(8);
      console.log(`seed ${seed}: ${seen.size} hewing spots (${[...doings].join(', ')}), ${crowded} with more than one log in reach; logs past both sides by at most ${worst.toFixed(3)} m (round 3's spots: at least ${worstOld.toFixed(3)} m); rounds behind a head no nearer than ${nearest.toFixed(3)} m from all eight directions (the log round to its west end: ${roundEnd.toFixed(3)} m)`);
    }, 240_000);
  }
});

describe('the chips at the hewing and on the building ground lie flat (models_ark_gear.py `hewing`, `chips`)', () => {
  for (const file of ['ark_hewing', 'ark_chips']) {
    it(`${file}: no chip lies higher than ${CHIPS_FLAT} m, so no heap shows an outline round a head, and none under the map's ground`, () => {
      let chips = 0;
      let top = -Infinity;
      let shown = 0;
      for (const t of glbNodes(file).values()) {
        for (let i = 0; i < t.material.length; i++) {
          if (t.material[i] !== 'wood_adzed') continue;
          // A chip is a small face (at most 0.22 m across); the hewn half of the log is of the same wood.
          const xs = [0, 1, 2].map((k) => t.pos[i * 9 + k * 3] as number);
          const zs = [0, 1, 2].map((k) => t.pos[i * 9 + k * 3 + 2] as number);
          if (Math.max(...xs) - Math.min(...xs) > 0.3 || Math.max(...zs) - Math.min(...zs) > 0.3) continue;
          chips++;
          for (let k = 0; k < 3; k++) top = Math.max(top, t.pos[i * 9 + k * 3 + 1] as number);
          if (Math.min(...[0, 1, 2].map((k) => t.pos[i * 9 + k * 3 + 1] as number)) > 0.035) shown++;
        }
      }
      expect(chips).toBeGreaterThan(50);
      expect(top).toBeLessThanOrEqual(CHIPS_FLAT);
      // Above the ground as the map draws it (the gear set 0.04 m into it), so they show: all but the
      // eighth part trodden in (which keeps the file's ground at 0, so the build sets nothing down).
      expect(shown / chips).toBeGreaterThan(0.8);
    });
  }

  it('ark_hewing: the hewn top lies where the hewing clip’s adze comes down (0.46 m), nothing higher, and no bark left round', () => {
    let hewnTop = -Infinity;
    let top = -Infinity;
    for (const t of glbNodes('ark_hewing').values()) {
      for (let i = 0; i < t.material.length; i++) {
        for (let k = 0; k < 3; k++) {
          const y = t.pos[i * 9 + k * 3 + 1] as number;
          top = Math.max(top, y);
          // The hewn log (of the ark's adzed timber), away from its middle.
          if (t.material[i] === 'wood_adzed' && (t.pos[i * 9 + k * 3] as number) > 0.5) hewnTop = Math.max(hewnTop, y);
        }
      }
    }
    expect(hewnTop).toBeCloseTo(LOG.z + LOG.half, 2);
    expect(hewnTop).toBeCloseTo(0.46, 2);
    expect(top).toBeLessThanOrEqual(LOG.z + LOG.half + 0.03);
    // No bark left on it: nothing round to lie behind a hewer's head (round 3).
    expect([...glbNodes('ark_hewing').values()].some((t) => t.material.includes('bark_conifer'))).toBe(false);
  });
});

describe('the turn-based hewers stand where the real-time ones do (art/ark.ts HEW_STAND, HEW_SIDE; rt-spots.ts `hewSpot`)', () => {
  it('every hewer’s spot of the layout, over the fixtures, is its own real-time place: the adze comes down on the log', () => {
    let spots = 0;
    for (const f of FIXTURES) {
      const site = siteWork(map, playerView(fixtureState(f)));
      for (const p of site.spots.filter((q) => q.doing === 'hew')) {
        const rt = hewSpot(site, p.x, p.y);
        if (!rt) continue;
        spots++;
        expect(Math.hypot(rt.x - p.x, rt.y - p.y), `${f}: hewer at ${p.x.toFixed(4)},${p.y.toFixed(4)}`).toBeLessThan(1e-9);
        expect(Math.abs(Math.atan2(Math.sin(rt.rotation - p.rotation), Math.cos(rt.rotation - p.rotation)))).toBeLessThan(1e-9);
      }
    }
    expect(spots).toBeGreaterThan(0);
  });
});
