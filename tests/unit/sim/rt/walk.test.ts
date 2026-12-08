import { describe, expect, it } from 'vitest';
import { LOADED_PACE, SEASON_TICKS, SIGHT_MM } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT } from '../../../../src/sim/hex.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import { centreOf, distanceMm } from '../../../../src/sim/rt/geometry.ts';
import { buildNetwork, wayBetween, wayHome, wayTicks } from '../../../../src/sim/rt/network.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { setOff, sightFrom, speedInto, walkTick } from '../../../../src/sim/rt/walk.ts';
import { stretchLength } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, careful, fedGame, hexOf, member, patchRt, run, runUntil, withMembers, withRegions } from './helpers.ts';

const map = getMap();
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;

/** Walks the first member from home to `target` with the walking code alone; the ticks it takes, the arrival tick included. */
function walkTicksTo(state: RtState, target: number, loaded: boolean): number {
  const w = working(state);
  const m = w.members[0];
  if (!m) throw new Error('no member');
  m.where = at(map.home);
  m.load = loaded ? { cargo: 'logs', amount: 30 } : null;
  expect(setOff(w, m, target)).toBe('set');
  let ticks = 1;
  while (walkTick(w, m) !== 'arrived') ticks++;
  expect(m.where).toEqual(at(target));
  return ticks;
}

describe('rules section 3: walking', () => {
  const open = allExplored(newRtGame(1));
  const net = buildNetwork(open.explored, open.regions);
  // Targets in every direction: far woods, across a ford, among hills, a settlement, a tar pit.
  const targets = [0, 23, 140, 187, 213, 309, 370, 383, map.forests[10] as number, map.forests[40] as number];

  it('takes the ticks of the way (wayTicks) within a tick, with and without a load', () => {
    for (const target of targets) {
      const way = wayBetween(net, map.home, target);
      expect(way, `${target}`).not.toBeNull();
      if (!way) continue;
      const free = walkTicksTo(open, target, false);
      const loaded = walkTicksTo(open, target, true);
      expect(Math.abs(free - wayTicks(way)), `${target} free ${free} vs ${wayTicks(way)}`).toBeLessThanOrEqual(1);
      expect(Math.abs(loaded - wayTicks(way, LOADED_PACE)), `${target} loaded`).toBeLessThanOrEqual(1);
      // A load slows the walk by the loaded pace.
      expect(loaded).toBeGreaterThan(free);
      expect(Math.abs(loaded * LOADED_PACE - free), `${target}`).toBeLessThanOrEqual(2);
    }
  });

  it('carries what is left of a tick at a stretch’s end into the next stretch, as time', () => {
    const way = wayHome(net, 0)?.reverse() ?? [];
    // A stretch whose next one is entered at another pace.
    const k = way.findIndex((h, i) => i >= 1 && i + 1 < way.length && speedInto(h, false) !== speedInto(way[i + 1] as number, false));
    expect(k).toBeGreaterThan(0);
    const [a, b, c] = [way[k - 1], way[k], way[k + 1]] as [number, number, number];
    const w = working(open);
    const m = w.members[0];
    if (!m) throw new Error('no member');
    const length = stretchLength(a, b);
    m.where = { kind: 'way', from: a, to: b, mm: length - 100 };
    m.route = way.slice(k + 1);
    expect(walkTick(w, m)).toBe('walking');
    const v1 = speedInto(b, false);
    const v2 = speedInto(c, false);
    expect(m.where).toEqual({ kind: 'way', from: b, to: c, mm: Math.floor(((v1 - 100) * v2) / v1) });
    expect(m.route).toEqual(way.slice(k + 2));
  });

  it('walks whole millimetres at the pace of the hex entered', () => {
    const plain = map.hexes.find((h) => h.terrain === 'plain')?.index as number;
    const forest = map.forests[0] as number;
    const hill = map.hexes.find((h) => h.terrain === 'hill')?.index as number;
    expect([speedInto(plain, false), speedInto(forest, false), speedInto(hill, false)]).toEqual([400, 340, 300]);
    expect([speedInto(plain, true), speedInto(forest, true), speedInto(hill, true)]).toEqual([360, 306, 270]);
  });

  it('turns round at once on the stretch when the land ahead becomes unsafe, and never enters it', () => {
    // A hauler sets off for a pile in the river bend.
    const pileHex = map.forests.find((h) => regionOf(h) === 'river_bend') as number;
    const start = acting(patchRt(allExplored(fedGame(2)), { piles: [{ hex: pileHex, logs: 20, rawTar: 0 }] }), { type: 'set_role', member: 'ham', role: 'hauler' });
    expect(member(start, 'ham').job.claim?.hex).toBe(pileHex);
    // Walk until the stretch ahead leads into the region, the member still outside it and more than
    // a tick's walk from the hex behind.
    const before = runUntil(start, (s) => {
      const w = member(s, 'ham').where;
      return w.kind === 'way' && regionOf(w.to) === 'river_bend' && regionOf(w.from) !== 'river_bend' && w.mm > 1000 && 2 * w.mm < stretchLength(w.from, w.to);
    });
    const w0 = member(before, 'ham').where;
    if (w0.kind !== 'way') throw new Error('not on a way');
    const unsafe = withRegions(before, { river_bend: 'unsafe' });
    const result = tick(unsafe);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const w1 = member(result.state, 'ham').where;
    // Turned round, and walked back a tick's length from where they stood.
    expect(w1).toEqual({ kind: 'way', from: w0.to, to: w0.from, mm: stretchLength(w0.from, w0.to) - w0.mm + speedInto(w0.from, false) });
    // From then on the member never enters the region and ends idle at home: no pile can be reached.
    let s = result.state;
    for (let i = 0; i < 2000; i++) {
      expect(regionOf(hexOf(s, 'ham'))).not.toBe('river_bend');
      const r = tick(s);
      if (!r.ok) throw new Error(JSON.stringify(r.failure));
      s = r.state;
    }
    expect(member(s, 'ham')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'no_pile', job: { claim: null } });
  });

  it('lets a member inside a region that becomes threatened walk out, and keeps everybody else out of it', () => {
    const wood = map.forests.find((h) => regionOf(h) === 'river_bend') as number;
    // Ham's zone lies in the region; it is given while the region is safe.
    const base = acting(allExplored(fedGame(3)), { type: 'set_role', member: 'ham', role: 'feller', zone: centreOf(wood) });
    const inside = withRegions(withMembers(base, { shem: { where: at(wood) }, ham: { where: at(map.home), route: [] } }), { river_bend: 'threatened' });
    // Nobody else can walk into the region; Shem's network opens it.
    expect(buildNetwork(inside.explored, inside.regions).cost[wood]).toBe(-1);
    const out = acting(inside, { type: 'set_role', member: 'shem', role: 'hewer' });
    expect(member(out, 'shem').doing).toBe('walk_to_work');
    const there = runUntil(out, (s) => member(s, 'shem').where.kind === 'place' && hexOf(s, 'shem') === map.ark, 3000);
    expect(member(there, 'shem').doing).toBe('idle');
    // Ham's zone lies in the threatened region and he is not there: he waits at home.
    expect(member(there, 'ham')).toMatchObject({ doing: 'idle', why: 'zone_threatened', where: at(map.home) });
  });

  it('keeps a member who is inside a threatened region at work there', () => {
    const wood = map.forests.find((h) => regionOf(h) === 'river_bend') as number;
    const base = acting(allExplored(fedGame(3)), { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(wood) });
    const placed = withRegions(withMembers(base, { shem: { where: at(wood), route: [] } }), { river_bend: 'threatened' });
    const after = run(placed, 30);
    expect(member(after, 'shem')).toMatchObject({ where: at(wood), doing: 'fell' });
  });
});

describe('rules sections 2 and 3: nobody walks on water, unexplored or closed land', () => {
  it('holds over six years of work across the map, with regions threatened and unsafe', () => {
    const wood = (region: RegionId) => map.forests.find((h) => regionOf(h) === region) as number;
    let s = acting(
      patchRt(allExplored(fedGame(4, 100000)), { violence: 50 }),
      { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood('river_bend')) },
      { type: 'set_role', member: 'noah_wife', role: 'feller', zone: centreOf(wood('lower_river')) },
      { type: 'set_role', member: 'shem', role: 'hauler' },
      { type: 'set_role', member: 'shem_wife', role: 'hauler' },
      { type: 'set_role', member: 'ham', role: 'hewer' },
      { type: 'set_role', member: 'ham_wife', role: 'tar_gatherer', zone: centreOf(map.tarpits[0] as number) },
      { type: 'set_role', member: 'japheth', role: 'feller', zone: centreOf(wood('upper_river')) },
      { type: 'set_role', member: 'japheth_wife', role: 'tar_gatherer', zone: centreOf(map.tarpits[5] as number) },
    );
    const changes = new Set<string>();
    for (let t = 0; t < 24 * SEASON_TICKS; t++) {
      // Step 21: the alerts are answered as a careful player does, so that nobody is in danger.
      s = careful(s);
      const r = tick(s);
      if (!r.ok) throw new Error(JSON.stringify(r.failure));
      const next = r.state;
      for (const m of next.members) {
        const ends = m.where.kind === 'place' ? [m.where.hex] : m.where.kind === 'off_line' ? [m.where.lineFrom, m.where.lineTo] : [m.where.from, m.where.to];
        for (const h of ends) {
          expect(map.hexes[h]?.terrain, m.id).not.toBe('water');
          expect(next.explored[h], m.id).toBe(1);
        }
        const h0 = hexOf(s, m.id);
        const h1 = hexOf(next, m.id);
        if (regionOf(h0) !== regionOf(h1)) {
          // A member crosses into another region only while it is safe (nobody has said yes to a threatened one here).
          const status = s.regions.find((x) => x.id === regionOf(h1))?.status;
          expect(status, `${m.id} into ${regionOf(h1)} at tick ${s.tick}`).toBe('safe');
        }
      }
      for (const e of r.events) if (e.id === 'region_threatened' || e.id === 'region_unsafe') changes.add(e.id);
      s = next;
    }
    expect([...changes].sort()).toEqual(['region_threatened', 'region_unsafe']);
  });
});

describe('rules section 2: land is explored as the members walk', () => {
  it('grows from a new game only round the hexes the members reach', () => {
    const start = acting(fedGame(5), { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(map.forests.find((h) => newRtGame(5).explored[h] === 1) as number) }, { type: 'set_role', member: 'shem', role: 'hauler' });
    const reached = new Set<number>();
    let s = start;
    for (let t = 0; t < 8 * SEASON_TICKS; t++) {
      for (const m of s.members) reached.add(m.where.kind === 'place' ? m.where.hex : m.where.kind === 'off_line' ? m.where.lineFrom : m.where.from);
      s = run(s, 1);
    }
    const sight = new Set([...reached].flatMap((h) => [...sightFrom(h)]));
    const grown = Array.from({ length: HEX_COUNT }, (_, h) => h).filter((h) => s.explored[h] === 1 && start.explored[h] !== 1);
    expect(grown.length).toBeGreaterThan(0);
    for (const h of grown) expect(sight.has(h), `${h}`).toBe(true);
  });

  it('does not grow while nobody walks', () => {
    const s = run(fedGame(5), 4 * SEASON_TICKS);
    expect(s.explored).toEqual(newRtGame(5).explored);
  });

  it('sees every hex whose centre lies within 40 m of the centre reached, in every direction alike', () => {
    for (const h of [0, 100, map.home, 383]) {
      for (let k = 0; k < HEX_COUNT; k++) {
        // Within two steps of the lattice: the centres 40 m away in a straight line are in sight whatever the rounding.
        const d = distanceMm(centreOf(h), centreOf(k));
        if (d <= SIGHT_MM - 2) expect(sightFrom(h), `${h}-${k}`).toContain(k);
        if (d > SIGHT_MM + 2) expect(sightFrom(h), `${h}-${k}`).not.toContain(k);
      }
    }
    expect(sightFrom(200)).toHaveLength(19);
  });
});

describe('rules section 3: a stretch closed at both ends', () => {
  it('holds the member where they stand, cut off, until a way opens (in play the safety check comes first: only a state built by a test is held so)', () => {
    const open = allExplored(fedGame(6));
    const net = buildNetwork(open.explored, open.regions);
    // Two neighbouring hexes inside the river bend, on the network's way between them.
    const inside = map.hexes.filter((h) => h.region === 'river_bend' && (net.cost[h.index] ?? -1) >= 0).map((h) => h.index);
    const [a, b] = (() => {
      for (const x of inside) for (const y of inside) if (x !== y && wayBetween(net, x, y)?.length === 2) return [x, y];
      throw new Error('no stretch inside the region');
    })();
    const start = withRegions(withMembers(open, { shem: { role: 'hewer', where: { kind: 'way', from: a, to: b, mm: 5000 }, route: [], doing: 'walk_to_work', why: null } }), { river_bend: 'unsafe' });
    let s = start;
    for (let i = 0; i < 5; i++) {
      s = run(s, 1);
      expect(member(s, 'shem')).toMatchObject({ where: { kind: 'way', from: a, to: b, mm: 5000 }, doing: 'walk_to_work', why: 'cut_off' });
    }
    // The region safe again: the walk goes on.
    const safe = run(withRegions(s, { river_bend: 'safe' }), 1);
    expect(member(safe, 'shem').where).toMatchObject({ kind: 'way', from: a, to: b, mm: 5000 + speedInto(b, false) });
    expect(member(safe, 'shem').why).toBeNull();
  });
});
