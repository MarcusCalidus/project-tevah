import { describe, expect, it } from 'vitest';
import { HAUL_LOAD, LOADED_PACE, SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { LOG_SLEDGES_FACTOR } from '../../../../src/sim/data/skills.ts';
import type { SkillId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { loadSize } from '../../../../src/sim/rt/labour.ts';
import { cargoOrder } from '../../../../src/sim/rt/loops.ts';
import { buildNetwork, wayBetween, wayTicks } from '../../../../src/sim/rt/network.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { targetOf } from '../../../../src/sim/rt/walk.ts';
import { zoneLand } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, fedGame, member, patchRt, run, runUntil, withMembers } from './helpers.ts';
import { pair, pileOf, SETTINGS, standing, tier1, ZERO } from './tier1.ts';

const map = getMap();

describe('rules section 9: a whole season of work at one place gives what tier 1 gives for a season', () => {
  const wood = map.forests.find((h) => (map.hexes[h]?.fullTimber ?? 0) >= 80) as number;
  const pit = map.tarpits[0] as number;

  it.each(SETTINGS)('a feller, alone and in a team of two on one hex: %o', (setting) => {
    const { rt, game } = pair(setting);
    const one = run(standing(rt, wood, 'feller', ['shem']), SEASON_TICKS);
    expect(pileOf(one, wood).logs).toBeCloseTo(tier1(game, { shem: { task: 'fell', hex: wood } }), 9);
    expect(one.timber[wood]).toBeCloseTo((rt.timber[wood] as number) * 1 - pileOf(one, wood).logs + 0, 9);
    const two = run(standing(rt, wood, 'feller', ['shem', 'ham']), SEASON_TICKS);
    const team = tier1(game, { shem: { task: 'fell', hex: wood }, ham: { task: 'fell', hex: wood } });
    expect(pileOf(two, wood).logs).toBeCloseTo(team, 9);
    expect(team).toBeCloseTo(2 * 1.1 * pileOf(one, wood).logs, 9);
  });

  it.each(SETTINGS)('a hewer: %o', (setting) => {
    const { rt, game } = pair(setting);
    const s = run(standing(rt, map.ark, 'hewer', ['noah'], false), SEASON_TICKS);
    expect(s.stock.beams).toBeCloseTo(tier1(game, { noah: { task: 'hew', hex: map.ark } }), 9);
    expect(s.stock.logs + s.stock.beams).toBeCloseTo(500, 9);
  });

  it.each(SETTINGS)('a tar gatherer: %o', (setting) => {
    const { rt, game } = pair(setting);
    const s = run(standing(rt, pit, 'tar_gatherer', ['japheth_wife']), SEASON_TICKS);
    expect(pileOf(s, pit).rawTar).toBeCloseTo(tier1(game, { japheth_wife: { task: 'gather_tar', hex: pit } }), 9);
  });
});

describe('rules section 5: the feller', () => {
  it('walks to the nearest standing timber of the zone by the ticks of the way, ties to the lower hex', () => {
    const s = allExplored(fedGame(1));
    const point = centreOf(map.forests.find((h) => s.explored[h] === 1) as number);
    const given = acting(s, { type: 'set_role', member: 'noah', role: 'feller', zone: point });
    const net = buildNetwork(given.explored, given.regions);
    const land = zoneLand(s, 'wood', point, []).land;
    expect(land.length).toBeGreaterThan(2);
    const ticks = (h: number) => wayTicks(wayBetween(net, map.home, h) ?? []);
    const nearest = [...land].sort((a, b) => ticks(a) - ticks(b) || a - b)[0] as number;
    expect(targetOf({ ...member(given, 'noah') })).toBe(nearest);
    // There it fells, and when that hex is felled out it walks to the next nearest from where it stands.
    const there = runUntil(given, (x) => member(x, 'noah').doing === 'fell');
    expect(member(there, 'noah').where).toEqual(at(nearest));
    const out = withMembers(patchRt(there, { timber: there.timber.map((t, k) => (k === nearest ? 0 : t)) }), {});
    const next = run(out, 1);
    const rest = land.filter((h) => h !== nearest);
    const from = buildNetwork(next.explored, next.regions);
    const ticksFrom = (h: number) => wayTicks(wayBetween(from, nearest, h) ?? []);
    expect(targetOf({ ...member(next, 'noah') })).toBe([...rest].sort((a, b) => ticksFrom(a) - ticksFrom(b) || a - b)[0]);
  });

  it('hauls from its zone’s piles when no timber is left in it, then idles with the reason', () => {
    const wood = map.forests.find((h) => fedGame(1).explored[h] === 1) as number;
    const bare = patchRt(fedGame(1), { timber: fedGame(1).timber.map(() => 0), piles: [{ hex: wood, logs: 10, rawTar: 0 }] });
    const s = acting(withMembers(bare, { noah: { where: at(wood) } }), { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood) });
    expect(member(s, 'noah')).toMatchObject({ doing: 'carry', why: 'no_timber', load: { cargo: 'logs', amount: 10 } });
    const done = runUntil(s, (x) => x.stock.logs > 0, SEASON_TICKS - 2);
    expect(done.stock.logs).toBe(10);
    expect(done.piles).toEqual([]);
    // Its loop at its last line at the building ground, the feller walks home and waits there (the lead's reading).
    expect(member(done, 'noah')).toMatchObject({ doing: 'walk_home', why: 'no_timber', load: null });
    const home = runUntil(done, (x) => member(x, 'noah').where.kind === 'place', 200);
    expect(member(home, 'noah')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'no_timber' });
  });
});

describe('rules sections 5 and 9: the hauler', () => {
  const site = map.ark;
  const near = map.forests.find((h) => fedGame(1).explored[h] === 1) as number;

  it('carries a load of HAUL_LOAD (45) times its practice and unity, and 1.4 times more with log sledges', () => {
    // 30 until the lead's balance of step 22b.
    expect(HAUL_LOAD).toBe(45);
    const s = fedGame(1);
    expect(loadSize(s, ZERO)).toBe(HAUL_LOAD);
    expect(loadSize(patchRt(s, { learned: ['felling_craft', 'log_sledges'] }), ZERO)).toBeCloseTo(HAUL_LOAD * LOG_SLEDGES_FACTOR, 12);
    expect(loadSize(patchRt(s, { unity: 70 }), { ...ZERO, haul: 12, fell: 50 })).toBeCloseTo(HAUL_LOAD * 1.3 * 0.9, 12);
    for (const learned of [[], ['felling_craft', 'log_sledges']] as SkillId[][]) {
      const start = acting(patchRt(s, { learned, piles: [{ hex: near, logs: 100, rawTar: 0 }] }), { type: 'set_role', member: 'ham', role: 'hauler' });
      const done = runUntil(start, (x) => x.stock.logs > 0, 2000);
      expect(done.stock.logs).toBeCloseTo(learned.length ? HAUL_LOAD * LOG_SLEDGES_FACTOR : HAUL_LOAD, 9);
    }
  });

  it('leaves raw tar alone before tar_boiling is learned', () => {
    const s = patchRt(fedGame(1), { piles: [{ hex: near, logs: 0, rawTar: HAUL_LOAD + 10 }] });
    expect(member(acting(s, { type: 'set_role', member: 'ham', role: 'hauler' }), 'ham')).toMatchObject({ doing: 'idle', why: 'no_pile' });
    const boiling = acting(patchRt(s, { learned: ['tar_boiling'] }), { type: 'set_role', member: 'ham', role: 'hauler' });
    expect(member(boiling, 'ham').job.claim).toEqual({ hex: near, cargo: 'raw_tar', amount: HAUL_LOAD });
  });

  it('fetches first the material the site lacks most, and logs when nothing is lacking', () => {
    const base = patchRt(fedGame(1), {
      learned: ['tar_boiling'],
      design: { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30, door_position: 'side', deck_count: 3, compartments_layout: 'compartments', coating_sides: 'both', window_gap: 1 },
    });
    const order = (s: RtState) => cargoOrder(working(s));
    // The frame and the entrance need timber, and no tar: logs.
    expect(order(base)).toEqual(['logs', 'raw_tar']);
    expect(order(patchRt(fedGame(1), {}))).toEqual(['logs']);
    // The compartments and the coating: the one covered less comes first.
    const late = patchRt(base, { built: { frame: 720, door: 60, deck_1: 276, deck_2: 276, deck_3: 276, deck_4: 0, compartments: 0, coating: 0, window: 0 } });
    expect(order(patchRt(late, { stock: { ...late.stock, logs: 400, pitch: 100 } }))).toEqual(['raw_tar', 'logs']);
    expect(order(patchRt(late, { stock: { ...late.stock, logs: 100, pitch: 400 } }))).toEqual(['logs', 'raw_tar']);
    // Nothing lacking: logs.
    expect(order(patchRt(late, { stock: { ...late.stock, logs: 500, rawTar: 500 } }))).toEqual(['logs', 'raw_tar']);
  });

  it('takes the pile that gives the most for the walk, not the fullest and not the nearest', () => {
    const s = allExplored(fedGame(1));
    const net = buildNetwork(s.explored, s.regions);
    const time = (h: number) => wayTicks(wayBetween(net, site, h) ?? []) + wayTicks(wayBetween(net, h, site) ?? [], LOADED_PACE);
    const mid = map.forests.find((h) => time(h) > 900 && time(h) < 1300) as number;
    const far = map.forests.find((h) => time(h) > 1600) as number;
    const piles = [
      { hex: near, logs: 5, rawTar: 0 },
      { hex: mid, logs: HAUL_LOAD, rawTar: 0 },
      { hex: far, logs: 100, rawTar: 0 },
    ].sort((a, b) => a.hex - b.hex);
    const value = (p: { hex: number; logs: number }) => Math.min(p.logs, HAUL_LOAD) / time(p.hex);
    const best = [...piles].sort((a, b) => value(b) - value(a))[0];
    expect(best?.hex).toBe(mid);
    expect(mid).not.toBe(near);
    expect(mid).not.toBe(far);
    const given = acting(withMembers(patchRt(s, { piles }), { ham: { where: at(site) } }), { type: 'set_role', member: 'ham', role: 'hauler' });
    expect(member(given, 'ham').job.claim).toEqual({ hex: mid, cargo: 'logs', amount: HAUL_LOAD });
  });

  it('speaks for its load on setting out, so that two never walk for the same logs, and both work while there are two loads', () => {
    const one = acting(patchRt(fedGame(1), { piles: [{ hex: near, logs: HAUL_LOAD, rawTar: 0 }] }), { type: 'set_role', member: 'ham', role: 'hauler' }, { type: 'set_role', member: 'shem', role: 'hauler' });
    expect(member(one, 'ham').job.claim).toEqual({ hex: near, cargo: 'logs', amount: HAUL_LOAD });
    expect(member(one, 'shem')).toMatchObject({ doing: 'idle', why: 'no_pile', job: { claim: null } });
    const two = acting(patchRt(fedGame(1), { piles: [{ hex: near, logs: 2 * HAUL_LOAD, rawTar: 0 }] }), { type: 'set_role', member: 'ham', role: 'hauler' }, { type: 'set_role', member: 'shem', role: 'hauler' });
    expect(member(two, 'ham').job.claim?.amount).toBe(HAUL_LOAD);
    expect(member(two, 'shem').job.claim).toEqual({ hex: near, cargo: 'logs', amount: HAUL_LOAD });
    const done = runUntil(two, (x) => x.stock.logs >= 2 * HAUL_LOAD - 1e-9, 2000);
    expect(done.piles).toEqual([]);
  });

  it('picks up, on arrival, up to one load of what nobody else has spoken for: logs felled meanwhile come along, another’s claim stays', () => {
    // Nobody adds to the pile: Ham sets out for its last part, 12 logs. Then a feller begins there.
    const fed = patchRt(fedGame(1), { piles: [{ hex: near, logs: 12, rawTar: 0 }] });
    const s = acting(withMembers(fed, { ham: { where: at(site) } }), { type: 'set_role', member: 'ham', role: 'hauler' });
    expect(member(s, 'ham').job.claim).toEqual({ hex: near, cargo: 'logs', amount: 12 });
    const felling = standing(s, near, 'feller', ['noah']);
    const loaded = runUntil(felling, (x) => member(x, 'ham').load !== null, 1000);
    expect(member(loaded, 'ham').load?.amount).toBeGreaterThan(12);
    expect(member(loaded, 'ham').load?.amount).toBeLessThanOrEqual(HAUL_LOAD);
    // Two claims on one pile: Ham's load and Japheth's last part. A feller then adds to it; Ham, there
    // first, takes his load and leaves Japheth's part.
    const two = acting(
      withMembers(patchRt(fedGame(1), { piles: [{ hex: near, logs: HAUL_LOAD + 15, rawTar: 0 }] }), { ham: { where: at(site) }, japheth: { where: at(site) } }),
      { type: 'set_role', member: 'ham', role: 'hauler' },
      { type: 'set_role', member: 'japheth', role: 'hauler' },
    );
    expect([member(two, 'ham').job.claim?.amount, member(two, 'japheth').job.claim?.amount]).toEqual([HAUL_LOAD, 15]);
    const bothLoaded = runUntil(standing(two, near, 'feller', ['noah']), (x) => member(x, 'ham').load !== null && member(x, 'japheth').load !== null, 1000);
    expect(member(bothLoaded, 'ham').load?.amount).toBe(HAUL_LOAD);
    expect(member(bothLoaded, 'japheth').load?.amount).toBeGreaterThan(15);
  });

  it('fetches a last part of a load, idles at home with no pile, and adds a load to the site’s stock only when it arrives', () => {
    const start = acting(withMembers(patchRt(fedGame(1), { piles: [{ hex: near, logs: 10, rawTar: 0 }] }), { ham: { where: at(site) } }), { type: 'set_role', member: 'ham', role: 'hauler' });
    expect(member(start, 'ham').job.claim).toEqual({ hex: near, cargo: 'logs', amount: 10 });
    const carrying = runUntil(start, (x) => member(x, 'ham').load !== null, 1000);
    expect(carrying.piles).toEqual([]);
    expect(carrying.stock.logs).toBe(0);
    const before = runUntil(carrying, (x) => {
      const w = member(x, 'ham').where;
      return w.kind === 'way' && w.to === site;
    }, 1000);
    expect(before.stock.logs).toBe(0);
    const arrived = runUntil(before, (x) => member(x, 'ham').load === null, 1000);
    expect(arrived.stock.logs).toBe(10);
    // Nothing more to fetch: home, idle.
    const home = runUntil(arrived, (x) => member(x, 'ham').where.kind === 'place' && member(x, 'ham').doing === 'idle', 1000);
    expect(member(home, 'ham')).toMatchObject({ where: at(map.home), why: 'no_pile' });
  });
});

describe('rules section 5: the hewer', () => {
  it('idles at the site with the reason when the logs are out', () => {
    const s = withMembers(patchRt(fedGame(1), { stock: { ...fedGame(1).stock, logs: 0.5 } }), { noah: { where: at(map.ark), role: 'hewer' } });
    const after = run(s, 40);
    expect(after.stock.beams).toBeCloseTo(0.5, 12);
    expect(member(after, 'noah')).toMatchObject({ where: at(map.ark), doing: 'idle', why: 'no_logs' });
  });
});

describe('rules section 9: practice counts time at work', () => {
  it('gives one point in the task’s group for 300 ticks of productive work, exactly', () => {
    const wood = map.forests[0] as number;
    const base = allExplored(fedGame(2));
    // A wood that does not run out in twelve seasons.
    const s = run(standing(patchRt(base, { timber: base.timber.map((t, k) => (k === wood ? 1000 : t)) }), wood, 'feller', ['noah']), SEASON_TICKS);
    expect(member(s, 'noah').practice).toEqual({ ...ZERO, fell: 1 });
    // A level's threshold is reached exactly (4 and 12 points), and the level's multiplier with it.
    const four = run(s, 3 * SEASON_TICKS);
    expect(member(four, 'noah').practice.fell).toBe(4);
    const twelve = run(four, 8 * SEASON_TICKS);
    expect(member(twelve, 'noah').practice.fell).toBe(12);
    expect(member(twelve, 'noah').doing).toBe('fell');
  });

  it('gives none for walking or idling', () => {
    const idle = run(withMembers(fedGame(2), { noah: { where: at(map.ark), role: 'hewer' } }), SEASON_TICKS);
    expect(member(idle, 'noah').practice).toEqual(ZERO);
    expect(member(idle, 'noah').doing).toBe('idle');
    const walker = acting(allExplored(fedGame(2)), { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(0) });
    const walking = run(walker, 400);
    expect(member(walking, 'shem').where.kind).toBe('way');
    expect(member(walking, 'shem').practice).toEqual(ZERO);
  });

  it('counts a hauler’s walks for a load when the load arrives', () => {
    const near = map.forests.find((h) => fedGame(1).explored[h] === 1) as number;
    const start = acting(withMembers(patchRt(fedGame(1), { piles: [{ hex: near, logs: 10, rawTar: 0 }] }), { ham: { where: at(map.ark) } }), { type: 'set_role', member: 'ham', role: 'hauler' });
    const carrying = runUntil(start, (x) => member(x, 'ham').load !== null, 1000);
    expect(member(carrying, 'ham').practice.haul).toBe(0);
    const arrived = runUntil(carrying, (x) => x.stock.logs > 0, 1000);
    const walked = arrived.tick - start.tick;
    expect(member(arrived, 'ham').practice.haul).toBe(walked / SEASON_TICKS);
    expect(walked).toBeGreaterThan(100);
  });
});

describe('the lead’s minimums of 2026-12-07: nobody walks for crumbs', () => {
  const site = map.ark;
  const near = map.forests.find((h) => fedGame(1).explored[h] === 1) as number;

  it('a hauler does not set out for less than a load while a feller adds to the pile, and sets out once a load is there or the feller has gone', () => {
    const fed = patchRt(fedGame(1), { piles: [{ hex: near, logs: 5, rawTar: 0 }] });
    const felling = withMembers(standing(withMembers(fed, { ham: { where: at(site) } }), near, 'feller', ['noah']), { noah: { doing: 'fell' } });
    const waiting = acting(felling, { type: 'set_role', member: 'ham', role: 'hauler' });
    expect(member(waiting, 'ham')).toMatchObject({ why: 'no_pile', job: { claim: null } });
    // A load is there: Ham sets out, though the feller is still at work.
    const loadThere = runUntil(waiting, (x) => member(x, 'ham').job.claim !== null, 3000);
    expect(pileOf(loadThere, near).logs).toBeGreaterThanOrEqual(30 - 1e-9);
    expect(member(loadThere, 'noah').doing).toBe('fell');
    // The feller gone, the last part is fetched.
    const gone = acting(patchRt(waiting, { members: waiting.members.map((m) => (m.id === 'ham' ? { ...m, where: at(site), route: [] } : m)) }), { type: 'set_role', member: 'noah', role: 'hewer' });
    const fetched = run(gone, 1);
    expect(member(fetched, 'ham').job.claim).toEqual({ hex: near, cargo: 'logs', amount: pileOf(gone, near).logs });
  });

  it('a feller on the way to the pile counts as adding to it', () => {
    const fed = patchRt(fedGame(1), { piles: [{ hex: near, logs: 5, rawTar: 0 }] });
    const walking = acting(withMembers(fed, { ham: { where: at(site) } }), { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(near) });
    expect(targetOf({ ...member(walking, 'noah') })).toBe(near);
    expect(member(acting(walking, { type: 'set_role', member: 'ham', role: 'hauler' }), 'ham').job.claim).toBeNull();
  });

  it('a feller goes to the nearest piece holding a season’s work, stays until it is bare, and takes crumbs only when nothing holds that much', () => {
    const s = allExplored(fedGame(1));
    const point = centreOf(near);
    const land = zoneLand(s, 'wood', point, []).land;
    const net = buildNetwork(s.explored, s.regions);
    const byWay = [...land].sort((a, b) => wayTicks(wayBetween(net, map.home, a) ?? []) - wayTicks(wayBetween(net, map.home, b) ?? []) || a - b);
    const [first, second] = byWay as [number, number];
    // The nearest holds a log or two: the feller passes it by.
    const crumbs = patchRt(s, { timber: s.timber.map((t, k) => (k === first ? 2 : t)) });
    const given = acting(crumbs, { type: 'set_role', member: 'noah', role: 'feller', zone: point });
    expect(targetOf({ ...member(given, 'noah') })).toBe(second);
    // Standing on a piece, it fells it bare, below the season's work too.
    const bare = standing(patchRt(crumbs, { timber: crumbs.timber.map((t, k) => (k === second ? 3 : t)) }), second, 'feller', ['noah']);
    const felled = runUntil(bare, (x) => (x.timber[second] ?? 0) <= 1e-9, 200);
    expect(pileOf(felled, second).logs).toBeCloseTo(3, 9);
    // Only crumbs in the whole zone: the nearest of them.
    const poor = patchRt(s, { timber: s.timber.map((t, k) => (land.includes(k) ? 2 : t)) });
    expect(targetOf({ ...member(acting(poor, { type: 'set_role', member: 'noah', role: 'feller', zone: point }), 'noah') })).toBe(first);
  });
});

describe('rules section 5: an idle member waits at the building ground if the role’s work is there, otherwise at home', () => {
  it('sends a feller on a bare piece of wood whose only pile a hauler has spoken for home', () => {
    const wood = map.forests.find((h) => fedGame(1).explored[h] === 1) as number;
    const bare = patchRt(fedGame(1), { timber: fedGame(1).timber.map(() => 0), piles: [{ hex: wood, logs: 10, rawTar: 0 }] });
    // A hauler speaks for the pile's 10 logs (nobody adds to it: its last part).
    const spoken = acting(withMembers(bare, { ham: { where: at(map.ark) } }), { type: 'set_role', member: 'ham', role: 'hauler' });
    expect(member(spoken, 'ham').job.claim).toEqual({ hex: wood, cargo: 'logs', amount: 10 });
    // The feller stands on the bare wood with nothing left to fell or haul: home, to wait.
    const feller = acting(withMembers(spoken, { noah: { where: at(wood) } }), { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood) });
    expect(member(feller, 'noah')).toMatchObject({ doing: 'walk_home', why: 'no_timber' });
    const home = runUntil(feller, (x) => member(x, 'noah').where.kind === 'place', 400);
    expect(member(home, 'noah')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'no_timber' });
    // A hewer, whose work is at the building ground, waits there.
    const hewer = run(withMembers(fedGame(1), { shem: { where: at(map.ark), role: 'hewer' } }), 5);
    expect(member(hewer, 'shem')).toMatchObject({ where: at(map.ark), doing: 'idle', why: 'no_logs' });
  });
});
