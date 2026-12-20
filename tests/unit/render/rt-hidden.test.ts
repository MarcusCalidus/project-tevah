import { describe, expect, it } from 'vitest';
import { showPlots } from '../../../src/art/plots.ts';
import { getMap, neighbours, rt, rtEngine } from '../../../src/sim/index.ts';
import { centreOf } from '../../../src/sim/rt/geometry.ts';
import { lineAhead } from '../../../src/sim/rt/line.ts';
import { tick } from '../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../src/sim/rt/types.ts';
import { fedGame, patchRt, withMembers } from '../sim/rt/helpers.ts';
import { hexIndexAt } from '../../../src/art/family.ts';
import { hexCentre, sceneOfMm } from '../../../src/render/coords.ts';
import type { GameMap, RtView } from '../../../src/sim/index.ts';
import { shownAtFor, shownHex } from '../../../src/render/explored.ts';
import type { MemberTarget } from '../../../src/render/rt-motion.ts';
import { RtPoses } from '../../../src/render/rt-poses.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf, walkHomeUnexploredState } from './rt-harness.ts';

/**
 * Step 25b, in the manner of plots-hidden.test.ts (blocker 1 of the review of step 24): where the eight
 * stand, which way they face, what they play and the lines they walk tell nothing of hidden land. A
 * campaign of the careful player is played; beside the map's poses on the game's map, the same views
 * go to poses on a copy of the map in which every hex still hidden at the end of the run (so hidden all
 * through it) is turned into water, a settlement, a field, a forest or a tar pit. Every member's target
 * and every line of a way must be the same, tick by tick.
 */

const map = getMap();
const SEASONS = 4;
const AS = ['water', 'settlement', 'field', 'forest', 'tarpit'] as const;

function play(onView: (view: RtView) => void): void {
  const session = tickRunDriver(policyOf('reference'), () => ({ tick: (_b, after) => onView(rtEngine.view(after)) })).open(1, SEASONS);
  for (let i = 0; i < SEASONS; i++) if (session.advance().status !== 'playing') break;
}

/** A copy of the map with these hexes turned into `terrain`, its lists made again. */
function turned(hexes: ReadonlySet<number>, terrain: string): GameMap {
  const copy = JSON.parse(JSON.stringify(map)) as { hexes: { index: number; terrain: string }[]; fields: number[]; settlements: number[] };
  for (const h of copy.hexes) if (hexes.has(h.index)) h.terrain = terrain;
  copy.fields = copy.hexes.filter((h) => h.terrain === 'field').map((h) => h.index);
  copy.settlements = copy.hexes.filter((h) => h.terrain === 'settlement').map((h) => h.index);
  return copy as unknown as GameMap;
}

/** A map's layers for the figures: the keys, the plots told what is shown, the poses. */
function layers(m: GameMap): ((view: RtView) => MemberTarget[]) & { poses: RtPoses } {
  const sync = new RtSync(m);
  const poses = new RtPoses(m);
  const at = (view: RtView): MemberTarget[] => {
    const due = sync.next(view);
    const ground = sync.ground;
    if (due.mist && ground) showPlots(m, (h) => shownHex(m, ground, h));
    if (due.ground && ground) poses.setGround(ground);
    return poses.targets(view);
  };
  return Object.assign(at, { poses });
}

const r = (v: number): number => Math.round(v * 1e9) / 1e9;
const shape = (t: MemberTarget): unknown => ({
  key: t.key,
  x: r(t.x),
  y: r(t.y),
  rotation: r(t.rotation),
  move: t.move,
  held: t.held,
  route: t.route?.map((p) => [r(p.x), r(p.y)]) ?? null,
  way: t.way ? { s0: r(t.way.s0), s1: r(t.way.s1), xs: [...t.way.path.xs].map(r), ys: [...t.way.path.ys].map(r), room: [...t.way.room].map(r), side: [...(t.way.side ?? [])].map(r) } : null,
  along: r(t.along),
});

describe('the eight tell nothing of hidden land (rt-poses.ts)', () => {
  it(`seed 1, ${SEASONS} seasons of the careful player: with the land hidden all through turned into ${AS.join(', ')}, no place, facing, movement or line of a way changes`, () => {
    let last: RtView | null = null;
    play((v) => {
      last = v;
    });
    const end = last as RtView | null;
    expect(end).not.toBeNull();
    if (!end) return;
    const hidden = new Set(map.hexes.filter((h) => !shownHex(map, end, h.index)).map((h) => h.index));
    // Hidden land borders the land walked on: the case is not empty.
    expect(hidden.size).toBeGreaterThan(50);
    const others = AS.map((terrain) => ({ terrain, at: layers(turned(hidden, terrain)) }));
    const own = layers(map);
    let compared = 0;
    let onWays = 0;
    play((view) => {
      const want = own(view).map(shape);
      for (const o of others) {
        const got = o.at(view).map(shape);
        if (JSON.stringify(got) !== JSON.stringify(want)) expect(got, `tick ${view.tick}, hidden land as ${o.terrain}`).toEqual(want);
        compared++;
      }
      onWays += want.filter((t) => (t as { way: unknown }).way !== null).length;
    });
    expect(compared).toBeGreaterThan(SEASONS * 300 * AS.length * 0.9);
    // What a step costs (what every line and every lane is sought on), over every shown hex beside hidden
    // land and over the hidden hexes beside shown land, every 40 cm: the same on every copy.
    const border = map.hexes.filter((h) => hidden.has(h.index) !== true && neighbours(h.index).some((n) => hidden.has(n))).map((h) => h.index);
    const rim = new Set([...border, ...border.flatMap((h) => neighbours(h)).filter((n) => n >= 0)]);
    let points = 0;
    for (const h of rim) {
      const c = hexCentre(map, h);
      for (let x = c.x - 0.6; x <= c.x + 0.6; x += 0.02) {
        for (let z = c.z - 0.6; z <= c.z + 0.6; z += 0.02) {
          if (hexIndexAt(map, x, z) !== h) continue;
          const want = own.poses.cost(x, z);
          points++;
          for (const o of others) if (o.at.poses.cost(x, z) !== want) expect(o.at.poses.cost(x, z), `cost at ${x.toFixed(2)},${z.toFixed(2)} (hex ${h}), hidden land as ${o.terrain}`).toBe(want);
        }
      }
    }
    expect(points).toBeGreaterThan(10_000);
    expect(onWays).toBeGreaterThan(500);
  }, 300_000);
});

/**
 * Plays `ticks` ticks of the engine from `state`, and compares every member's target (place, facing,
 * movement, the walk with its sidestep and its room) on the game's map with those on copies in which the
 * land hidden all through the run is another terrain. Returns the views, for the callers' own checks.
 */
function compareFrom(state: RtState, ticks: number): RtView[] {
  const views: RtView[] = [];
  let s = state;
  views.push(rtEngine.view(s));
  for (let i = 0; i < ticks; i++) {
    const next = tick(s);
    if (!next.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(next.failure)}`);
    s = next.state;
    views.push(rtEngine.view(s));
  }
  const end = views[views.length - 1] as RtView;
  const hidden = new Set(map.hexes.filter((h) => !shownHex(map, end, h.index)).map((h) => h.index));
  expect(hidden.size).toBeGreaterThan(50);
  const others = AS.map((terrain) => ({ terrain, at: layers(turned(hidden, terrain)) }));
  const own = layers(map);
  for (const view of views) {
    const want = own(view).map(shape);
    for (const o of others) {
      const got = o.at(view).map(shape);
      if (JSON.stringify(got) !== JSON.stringify(want)) expect(got, `tick ${view.tick}, hidden land as ${o.terrain}`).toEqual(want);
    }
  }
  return views;
}

describe('the eight tell nothing of hidden land on the walks of the engine since step 22b (rt-poses.ts, round 3)', () => {
  it('seed 1: Shem, a feller, walks the straight line across his zone from hex 249 to hex 246 (decision 193) through woods beside hidden land, and on by the ways: nothing he is drawn at or stepped aside by changes with the hidden land', () => {
    const g = fedGame(1, 1e6);
    const from = 249;
    const to = 246;
    // The line's own land explored (the hexes beside it stay hidden), as if he had walked there.
    const explored = g.explored.map((e, h) => (e === 1 || lineAhead(from, to, 0).includes(h) ? 1 : 0));
    const s = patchRt(withMembers(g, { shem: { where: { kind: 'line', from, to, mm: 0 }, route: [], role: 'feller', zone: centreOf(from), doing: 'walk_to_work', why: null } }), { explored });
    const views = compareFrom(s, 450);
    // He was on the line for most of its 60 m, its far end beside hidden land.
    const onLine = views.filter((v) => {
      const m = v.members.find((x) => x.id === 'shem');
      return m?.place === null && m.heading?.from === from && m.heading.to === to;
    }).length;
    expect(onLine).toBeGreaterThan(150);
    // Land near the line stayed hidden all through: three rings out (his sight, 40 m, explores two rings
    // round where he walks, and a sidestep reaches at most 30 m; at the first view of the line the land
    // beside it was hidden too, and is compared there as it was).
    const last = views[views.length - 1] as RtView;
    const ring = (hexes: readonly number[]): number[] => [...new Set([...hexes, ...hexes.flatMap((h) => neighbours(h)).filter((n) => n >= 0)])];
    const near = ring(ring(ring(lineAhead(from, to, 0)))).filter((h) => !shownHex(map, last, h));
    expect(near.length).toBeGreaterThan(0);
  }, 300_000);

  it('seed 7: Japheth, recalled with no explored way home, walks home over land nobody had explored (decision 206): nothing he is drawn at changes with the hidden land, and he is drawn only on land the map shows', () => {
    const s = walkHomeUnexploredState();
    const explored0 = s.explored;
    const views = compareFrom(s, 463);
    let walking = 0;
    let overNew = 0;
    let inMist = 0;
    for (const v of views) {
      const m = v.members.find((x) => x.id === 'japheth');
      if (!m || m.place !== null) continue;
      walking++;
      // A stretch into land that was not explored when the recall came.
      if (m.heading && explored0[m.heading.to] !== 1) overNew++;
      // The land under his point is explored (he explores by walking, 40 m round him), so the map shows
      // him there, clear of the mist's soft edge (`shownAt`): the player sees him walk in full on land
      // that opens round him, and nothing of the land beyond his sight.
      expect(shownHex(map, v, rt.hexAt(m.point)), `tick ${v.tick}`).toBe(true);
      const p = sceneOfMm(m.point);
      if (!shownAtFor(map, v)(p.x, p.z)) inMist++;
    }
    expect(walking).toBeGreaterThan(300);
    expect(overNew).toBeGreaterThan(50);
    expect(inMist).toBe(0);
  }, 300_000);
});
