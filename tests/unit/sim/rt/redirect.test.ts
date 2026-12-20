import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { buildNetwork, wayBetween, wayTicks } from '../../../../src/sim/rt/network.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { targetOf, ticksTo } from '../../../../src/sim/rt/walk.ts';
import { stretchLength, zoneLand } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, fedGame, member, patchRt, run, runUntil, withMembers } from './helpers.ts';

/*
 * Step 21, the lead's cures 3 and 4 of 2026-12-08: a farmer's work belongs to its season (rules
 * section 8), and the player's role or zone takes effect at once (rules section 4), also for a member
 * who is walking.
 */

const map = getMap();
const base = (): RtState => allExplored(fedGame(3, 1e6));

/** The ticks left of a member's walk to `target`, as the engine counts them. */
function ticksLeft(s: RtState, id: MemberId, target: number): number {
  const w = working(s);
  const m = w.members.find((x) => x.id === id) as WorkingMember;
  return ticksTo(w, m, target, m.load !== null) as number;
}

/** The household's fields of the farmer's zone (at home's centre), nearest first by the ticks of the way from home. */
function zoneFields(s: RtState): number[] {
  const net = buildNetwork(s.explored, s.regions);
  const land = zoneLand(s, 'fields', centreOf(map.home), []).land.filter((h) => map.householdFields.includes(h));
  const ticks = (h: number) => wayTicks(wayBetween(net, map.home, h) as number[]);
  return [...land].sort((a, b) => ticks(a) - ticks(b) || a - b);
}

describe('rules section 8 (step 21): a farmer’s work belongs to its season', () => {
  it('decides anew at a season’s first tick: a farmer on the way to sow a far field turns to the tending of a near one', () => {
    const s0 = acting(base(), { type: 'set_role', member: 'noah', role: 'farmer' });
    const fields = zoneFields(s0);
    const near = fields[0] as number;
    const far = fields[fields.length - 1] as number;
    expect(near).not.toBe(far);
    // The first tick of `growing`: the near field is sown and needs tending; Noah is on the way to the far one, which is not sown.
    const way = wayBetween(buildNetwork(s0.explored, s0.regions), map.home, far) as number[];
    expect(way.length).toBeGreaterThan(2);
    const s = patchRt(
      withMembers(s0, { noah: { where: { kind: 'way', from: way[0] as number, to: way[1] as number, mm: 3000 }, route: way.slice(2), doing: 'walk_to_work', why: null } }),
      { tick: SEASON_TICKS, fields: s0.fields.map((f) => (f.hex === near ? { ...f, sown: 20, tended: 0 } : { ...f, sown: 0, tended: 0 })) },
    );
    expect(targetOf(working(s).members[0] as WorkingMember)).toBe(far);
    const next = run(s, 1);
    expect(targetOf(working(next).members[0] as WorkingMember)).toBe(near);
    expect(member(next, 'noah').doing).toBe('walk_to_work');
    const tending = runUntil(next, (x) => member(x, 'noah').doing === 'tend', 600);
    expect(tending.tick).toBeLessThan(2 * SEASON_TICKS);
    // At any other tick a walk goes on to its end: one tick earlier, in `sowing`, he walks on to the far field.
    const earlier = run(patchRt(s, { tick: SEASON_TICKS - 5 }), 1);
    expect(targetOf(working(earlier).members[0] as WorkingMember)).toBe(far);
  });

  it('sets out for no field whose work could not begin before the season ends, and goes to be at the fields when the next season begins', () => {
    const s0 = acting(base(), { type: 'set_role', member: 'noah', role: 'farmer' });
    const fields = zoneFields(s0);
    const near = fields[0] as number;
    const net = buildNetwork(s0.explored, s0.regions);
    const walk = wayTicks(wayBetween(net, map.home, near) as number[]);
    // Noah at home with logs at the site, every field to be sown.
    const at0 = (tick: number) => patchRt(withMembers(s0, { noah: { where: at(map.home), route: [], doing: 'idle', why: null } }), { tick, stock: { ...s0.stock, logs: 50 }, fields: s0.fields.map((f) => ({ ...f, sown: 0, tended: 0 })) });
    // With time enough left in `sowing`, he walks to the nearest field to sow.
    const early = acting(at0(10), { type: 'set_role', member: 'noah', role: 'farmer', zone: centreOf(near) });
    expect(member(early, 'noah')).toMatchObject({ doing: 'walk_to_work', why: null });
    expect(targetOf(working(early).members[0] as WorkingMember)).toBe(near);
    // Fewer ticks left of `sowing` than the walk to the nearest field: the fields need nothing in this
    // season. Step 22 (the lead's decision of 2026-12-08): no walk is begun that could not be back at
    // the fields when the next season begins, so he does not hew at the building ground with the logs
    // there (step 21 sent him there) but walks to the nearest field, to be there for `growing`. Step 22h
    // (the review of step 22g): the sowing he cannot reach is still left on them, so he tells no reason
    // (until then `fields_need_nothing`, which the view showed as untrue).
    const late = run(at0(SEASON_TICKS - walk), 1);
    expect(member(late, 'noah')).toMatchObject({ doing: 'walk_to_work', why: null });
    expect(targetOf(working(late).members[0] as WorkingMember)).toBe(near);
    // At the first tick of `growing` nothing is sown, so the fields need nothing either; nobody walks to sow out of season.
    expect(late.fields.every((f) => f.sown === 0)).toBe(true);
  });
});

describe('rules section 4 (step 21): a role or a zone takes effect at once, also for a member who is walking', () => {
  /**
   * Shem, a feller of a wood that lies off the way to the building ground, 2 m out on the first stretch
   * from home towards it; and a second wood, whose way from home does not lead over that stretch.
   */
  function onTheWay(): { s: RtState; wood: number; other: number; first: number } {
    const s0 = base();
    const net = buildNetwork(s0.explored, s0.regions);
    const firstOf = (h: number) => (wayBetween(net, map.home, h) as number[])[1] as number;
    const toArk = firstOf(map.ark);
    const woods = map.forests.filter((h) => map.hexes[h]?.region === 'home_valley' && h !== map.home && firstOf(h) !== toArk);
    const wood = woods[0] as number;
    const first = firstOf(wood);
    const other = map.forests.find((h) => map.hexes[h]?.region === 'home_valley' && h !== map.home && firstOf(h) !== first) as number;
    const way = wayBetween(net, map.home, wood) as number[];
    const s = withMembers(acting(s0, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(wood) }), {
      shem: { where: { kind: 'way', from: map.home, to: first, mm: 2000 }, route: way.slice(2), doing: 'walk_to_work', why: null },
    });
    return { s, wood, other, first };
  }

  it('walks towards the new work from the next tick after set_role, turning round on the stretch where that is shorter', () => {
    const { s, first } = onTheWay();
    const given = acting(s, { type: 'set_role', member: 'shem', role: 'hewer' });
    const m = member(given, 'shem');
    expect(m).toMatchObject({ role: 'hewer', doing: 'walk_to_work', where: { kind: 'way', from: first, to: map.home } });
    expect(targetOf(working(given).members[2] as WorkingMember)).toBe(map.ark);
    // He turned round where he stood: 2 m back to home, and the way on to the building ground from there.
    expect(m.where).toEqual({ kind: 'way', from: first, to: map.home, mm: stretchLength(map.home, first) - 2000 });
    const next = run(given, 1);
    expect(ticksLeft(next, 'shem', map.ark)).toBeLessThan(ticksLeft(given, 'shem', map.ark));
    const there = runUntil(next, (x) => isAtArk(x), 2000);
    // Without turning round, the stretch to its end and back would have cost two stretches' walk more.
    expect(there.tick - given.tick).toBeLessThanOrEqual(ticksLeft(given, 'shem', map.ark) + 1);
  });

  it('walks towards the new zone from the next tick after set_zone', () => {
    const { s, wood, other, first } = onTheWay();
    const given = acting(s, { type: 'set_zone', member: 'shem', zone: centreOf(other) });
    const target = targetOf(working(given).members[2] as WorkingMember);
    expect(target).not.toBe(wood);
    expect(member(given, 'shem').where).toMatchObject({ kind: 'way', from: first, to: map.home });
    const next = run(given, 1);
    expect(ticksLeft(next, 'shem', target)).toBeLessThan(ticksLeft(given, 'shem', target));
  });

  it('keeps the rule that a load is never lost: logs are laid on a pile where the member stands, a crop is carried home first', () => {
    const s0 = base();
    const net = buildNetwork(s0.explored, s0.regions);
    const wood = map.forests.find((h) => map.hexes[h]?.region === 'home_valley' && (wayBetween(net, h, map.ark)?.length ?? 0) > 3) as number;
    const way = wayBetween(net, wood, map.ark) as number[];
    // A hauler carrying 30 logs to the site, on the way.
    const hauling = withMembers(acting(s0, { type: 'set_role', member: 'ham', role: 'hauler' }), {
      ham: { where: { kind: 'way', from: way[0] as number, to: way[1] as number, mm: 5000 }, route: way.slice(2), doing: 'carry', why: null, load: { cargo: 'logs', amount: 30 } },
    });
    const piles = (x: RtState) => x.piles.reduce((a, p) => a + p.logs, 0);
    const given = acting(hauling, { type: 'set_role', member: 'ham', role: 'farmer' });
    expect(member(given, 'ham').load).toBeNull();
    expect(piles(given)).toBeCloseTo(piles(hauling) + 30, 9);
    // A farmer carrying a crop home, given another role: the crop comes home first.
    const fields = zoneFields(s0);
    const far = fields[fields.length - 1] as number;
    const home = wayBetween(net, far, map.home) as number[];
    const carrying = withMembers(acting(s0, { type: 'set_role', member: 'noah', role: 'farmer' }), {
      noah: { where: { kind: 'way', from: home[0] as number, to: home[1] as number, mm: 2000 }, route: home.slice(2), doing: 'carry', why: null, load: { cargo: 'food', amount: 30 } },
    });
    const larder = carrying.stock.larder;
    const turned = acting(carrying, { type: 'set_role', member: 'noah', role: 'hewer' });
    expect(member(turned, 'noah')).toMatchObject({ load: { cargo: 'food', amount: 30 }, doing: 'carry' });
    expect(targetOf(working(turned).members[0] as WorkingMember)).toBe(map.home);
    const arrived = runUntil(turned, (x) => member(x, 'noah').load === null, 2000);
    expect(arrived.stock.larder).toBeCloseTo(larder + 30, 9);
  });
});

function isAtArk(s: RtState): boolean {
  const w = member(s, 'shem').where;
  return w.kind === 'place' && w.hex === map.ark;
}
