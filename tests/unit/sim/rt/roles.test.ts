import { describe, expect, it } from 'vitest';
import { commandedDesign, stageAmount } from '../../../../src/sim/design.ts';
import { WOOD_ZONE_REACH_MM } from '../../../../src/sim/data/rt.ts';
import { HEX_COUNT } from '../../../../src/sim/hex.ts';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtState } from '../../../../src/sim/rt/types.ts';
import { fittingLand, stretchLength, withinReach, zoneLand } from '../../../../src/sim/rt/zones.ts';
import type { Point } from '../../../../src/sim/rt/geometry.ts';
import { acting, allExplored, at, fedGame, hexOf, member, patchRt, run, runUntil, withMembers, withRegions } from './helpers.ts';

const map = getMap();
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;
/** The land of a wood zone at a point, everything explored and safe. */
const zoneLandOf = (s: RtState, point: Point): readonly number[] => zoneLand(s, 'wood', point, []).land;
const nearWood = (s: RtState) => map.forests.find((h) => s.explored[h] === 1) as number;

function refusal(state: RtState, action: RtAction): string | null {
  const before = JSON.stringify(state);
  const result = act(state, action);
  // A refused action changes nothing.
  expect(JSON.stringify(state)).toBe(before);
  return result.ok ? null : result.reason;
}

describe('rules section 4: roles and zones are given at once, or refused with a reason', () => {
  const s = fedGame(1);

  it('refuses what does not exist', () => {
    expect(refusal(s, { type: 'set_role', member: 'lamech' as never, role: 'hewer' })).toBe('invalid_value');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'warrior' as never })).toBe('invalid_value');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'feller', zone: { x: 1.5, y: 20000 } })).toBe('invalid_value');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'feller', zone: { x: -50000, y: -50000 } })).toBe('invalid_value');
    expect(refusal(s, { type: 'set_zone', member: 'lamech' as never, zone: null })).toBe('invalid_value');
  });

  it('refuses a role whose skill is missing, and the storekeeper before the compartments are finished and checked', () => {
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'joiner' })).toBe('skill_missing');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'pitch_worker' })).toBe('skill_missing');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'storekeeper' })).toBe('skill_missing');
    const skilled = patchRt(s, { learned: ['carpentry', 'tar_boiling', 'field_care', 'food_drying'] });
    expect(refusal(skilled, { type: 'set_role', member: 'noah', role: 'joiner' })).toBeNull();
    expect(refusal(skilled, { type: 'set_role', member: 'noah', role: 'pitch_worker' })).toBeNull();
    expect(refusal(skilled, { type: 'set_role', member: 'noah', role: 'storekeeper' })).toBe('compartments_not_built');
    const design = commandedDesign();
    const finished = { ...skilled.built, compartments: stageAmount(design, 'compartments') ?? 0 };
    expect(refusal(patchRt(skilled, { design, built: finished }), { type: 'set_role', member: 'noah', role: 'storekeeper' })).toBe('compartments_not_built');
    expect(refusal(patchRt(skilled, { design, built: finished, passed: ['compartments'] }), { type: 'set_role', member: 'noah', role: 'storekeeper' })).toBeNull();
  });

  it('refuses a zone where the role has none, and no zone where it needs one', () => {
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'feller' })).toBe('zone_needed');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'tar_gatherer', zone: null })).toBe('zone_needed');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'hewer', zone: centreOf(map.ark) })).toBe('zone_not_used');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: null, zone: centreOf(map.ark) })).toBe('zone_not_used');
    expect(refusal(s, { type: 'set_zone', member: 'noah', zone: centreOf(nearWood(s)) })).toBe('no_role');
    const feller = acting(s, { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(nearWood(s)) });
    expect(refusal(feller, { type: 'set_zone', member: 'noah', zone: null })).toBe('zone_needed');
    // A hauler may have a zone or none.
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'hauler' })).toBeNull();
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'hauler', zone: centreOf(nearWood(s)) })).toBeNull();
  });

  it('refuses a zone that takes in no land of its kind, explored, and in no unsafe or threatened region', () => {
    // Step 22c (F1): `zone_empty` only where all the land in reach is explored; with land in reach that is not, `unexplored`, whatever lies there.
    const hexes = Array.from({ length: HEX_COUNT }, (_, h) => h);
    const allSeen = (h: number) => hexes.every((k) => s.explored[k] === 1 || !withinReach(k, centreOf(h), WOOD_ZONE_REACH_MM));
    const noWood = hexes.find((h) => fittingLand(s, 'wood', centreOf(h)).length === 0 && map.hexes[h]?.terrain !== 'water' && allSeen(h)) as number;
    expect(noWood).toBeDefined();
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(noWood) })).toBe('zone_empty');
    const noWoodAtEdge = hexes.find((h) => fittingLand(s, 'wood', centreOf(h)).length === 0 && s.explored[h] === 1 && !allSeen(h)) as number;
    expect(noWoodAtEdge).toBeDefined();
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(noWoodAtEdge) })).toBe('unexplored');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'tar_gatherer', zone: centreOf(map.home) })).toBe('zone_empty');
    // Woods and tar pits far away are unexplored in a new game.
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(0) })).toBe('unexplored');
    expect(refusal(s, { type: 'set_role', member: 'noah', role: 'tar_gatherer', zone: centreOf(map.tarpits[0] as number) })).toBe('unexplored');
    // With all explored: a wood whose land all lies in an unsafe, or a threatened, region.
    const open = allExplored(s);
    const wood = map.forests.find((h) => regionOf(h) === 'river_bend' && fittingLand(open, 'wood', centreOf(h)).every((k) => regionOf(k) === 'river_bend')) as number;
    expect(wood).toBeDefined();
    const action: RtAction = { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood) };
    expect(refusal(open, action)).toBeNull();
    expect(refusal(withRegions(open, { river_bend: 'unsafe' }), action)).toBe('region_unsafe');
    expect(refusal(withRegions(open, { river_bend: 'threatened' }), action)).toBe('region_threatened');
    // A member who is in the threatened region is given it.
    expect(refusal(withMembers(withRegions(open, { river_bend: 'threatened' }), { noah: { where: at(wood) } }), action)).toBeNull();
  });

  it('gives a farmer without a zone the household’s fields: a zone at home’s centre', () => {
    const farmer = acting(s, { type: 'set_role', member: 'noah', role: 'farmer' });
    expect(member(farmer, 'noah').zone).toEqual(centreOf(map.home));
    expect(fittingLand(farmer, 'fields', centreOf(map.home)).length).toBeGreaterThanOrEqual(6);
  });
});

describe('rules section 4: an action takes effect at once, also while the game is paused', () => {
  it('gives a role without a tick passing, never changes its input, and shows the next step at once', () => {
    const input = JSON.parse(JSON.stringify(patchRt(fedGame(1), { tick: 777 }))) as RtState;
    const before = JSON.stringify(input);
    const result = act(input, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(nearWood(input)) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.stringify(input)).toBe(before);
    expect(result.state.tick).toBe(777);
    const shem = member(result.state, 'shem');
    expect(shem).toMatchObject({ role: 'feller', zone: centreOf(nearWood(input)), doing: 'walk_to_work', why: null });
    // Set off, at 0 mm: no time has passed.
    expect(shem.where).toMatchObject({ kind: 'way', from: map.home, mm: 0 });
    expect(Object.isFrozen(result.state) && Object.isFrozen(shem)).toBe(true);
    // Everybody else and everything else is as it was.
    expect({ ...result.state, members: input.members }).toEqual(input);
    // The same role and zone again changes nothing.
    const again = act(result.state, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(nearWood(input)) });
    expect(again.ok && again.state).toBe(result.state);
  });

  it('sends a member with no role home, where they stay', () => {
    const working = runUntil(acting(fedGame(1), { type: 'set_role', member: 'ham', role: 'hewer' }), (x) => member(x, 'ham').where.kind === 'place' && member(x, 'ham').where.kind === 'place' && x.tick > 10);
    const home = acting(working, { type: 'set_role', member: 'ham', role: null });
    expect(member(home, 'ham')).toMatchObject({ role: null, zone: null, doing: 'walk_home', why: 'no_role' });
    const there = runUntil(home, (x) => member(x, 'ham').where.kind === 'place' && member(x, 'ham').doing === 'idle', 400);
    expect(member(there, 'ham')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'no_role' });
  });
});

describe('rules section 6: a load is never lost', () => {
  it('is laid on a pile where the member stands when the role changes, and a hauler finds it again', () => {
    const plain = map.hexes.find((h) => h.terrain === 'plain' && fedGame(1).explored[h.index] === 1)?.index as number;
    const loaded = withMembers(fedGame(1), { noah: { role: 'hauler', where: at(plain), load: { cargo: 'logs', amount: 17 }, doing: 'carry' } });
    const changed = acting(loaded, { type: 'set_role', member: 'noah', role: 'hewer' });
    expect(member(changed, 'noah').load).toBeNull();
    expect(changed.piles).toEqual([{ hex: plain, logs: 17, rawTar: 0 }]);
    // Another member, a hauler, fetches it and brings it in.
    const hauler = acting(changed, { type: 'set_role', member: 'shem', role: 'hauler' });
    expect(member(hauler, 'shem').job.claim).toEqual({ hex: plain, cargo: 'logs', amount: 17 });
    const done = runUntil(hauler, (x) => x.stock.logs > 0, 2000);
    expect(done.stock.logs).toBe(17);
    expect(done.piles).toEqual([]);
  });

  it('on a way, is laid at the end of the stretch the member is nearer to', () => {
    const start = acting(fedGame(1), { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(nearWood(fedGame(1))) });
    const walking = runUntil(start, (x) => {
      const w = member(x, 'noah').where;
      return w.kind === 'way' && 4 * w.mm > 3 * stretchLength(w.from, w.to);
    });
    const w = member(walking, 'noah').where;
    if (w.kind !== 'way') throw new Error('not on a way');
    const loaded = withMembers(walking, { noah: { load: { cargo: 'raw_tar', amount: 5 } } });
    const changed = acting(loaded, { type: 'set_role', member: 'noah', role: 'hewer' });
    expect(changed.piles).toEqual([{ hex: w.to, logs: 0, rawTar: 5 }]);
    // They finish the stretch and take the new role up from its end.
    expect(member(changed, 'noah')).toMatchObject({ where: w, route: [], doing: 'walk_to_work', role: 'hewer' });
    const next = tick(changed);
    expect(next.ok).toBe(true);
  });
});

describe('rules section 6: a new zone for the same role is not another task', () => {
  const s0 = allExplored(fedGame(1));
  const woods = map.forests.filter((h) => regionOf(h) === 'home_valley');
  const [a, b] = [woods[0], woods[woods.length - 1]] as [number, number];

  it('lets a hauler keep its load, bring it in, and then fetch from the new zone; a new role lays it down', () => {
    const piles = [
      { hex: a, logs: 30, rawTar: 0 },
      { hex: b, logs: 30, rawTar: 0 },
    ].sort((x, y) => x.hex - y.hex);
    const start = acting(withMembers(patchRt(s0, { piles }), { ham: { where: at(map.ark) } }), { type: 'set_role', member: 'ham', role: 'hauler', zone: centreOf(a) });
    const carrying = runUntil(start, (x) => member(x, 'ham').load !== null, 1000);
    const walking = run(carrying, 3);
    expect(member(walking, 'ham')).toMatchObject({ doing: 'carry', load: { cargo: 'logs', amount: 30 } });
    const moved = acting(walking, { type: 'set_zone', member: 'ham', zone: centreOf(b) });
    expect(member(moved, 'ham')).toMatchObject({ zone: centreOf(b), doing: 'carry', load: { cargo: 'logs', amount: 30 } });
    expect(member(moved, 'ham').where).toEqual(member(walking, 'ham').where);
    expect(moved.piles).toEqual(walking.piles);
    const delivered = runUntil(moved, (x) => x.stock.logs > 0, 1000);
    expect(delivered.stock.logs).toBe(30);
    // Then to the new zone.
    expect(member(delivered, 'ham').job.claim?.hex).toBe(b);
    // Another role lays the load where the member stands.
    const other = acting(walking, { type: 'set_role', member: 'ham', role: 'hewer' });
    expect(member(other, 'ham').load).toBeNull();
    expect(other.piles.reduce((sum, p) => sum + p.logs, 0)).toBe(walking.piles.reduce((sum, p) => sum + p.logs, 0) + 30);
  });

  it('lets a feller who is hauling keep its load, bring it in, and then fell in the new zone', () => {
    const bare = patchRt(s0, { timber: s0.timber.map((t, k) => (k === a ? 0 : t)), piles: [{ hex: a, logs: 12, rawTar: 0 }] });
    const point = { x: centreOf(a).x, y: centreOf(a).y };
    // A zone that takes in the bare wood alone.
    const lone = zoneLandOf(bare, point);
    const start = acting(withMembers(patchRt(bare, { timber: bare.timber.map((t, k) => (lone.includes(k) ? 0 : t)) }), { noah: { where: at(a) } }), { type: 'set_role', member: 'noah', role: 'feller', zone: point });
    expect(member(start, 'noah')).toMatchObject({ doing: 'carry', why: 'no_timber', load: { cargo: 'logs', amount: 12 } });
    const moved = acting(start, { type: 'set_zone', member: 'noah', zone: centreOf(b) });
    expect(member(moved, 'noah').load).toEqual({ cargo: 'logs', amount: 12 });
    const delivered = runUntil(moved, (x) => x.stock.logs > 0, 1000);
    expect(delivered.stock.logs).toBe(12);
    const felling = runUntil(delivered, (x) => member(x, 'noah').doing === 'fell', 2000);
    expect(zoneLandOf(felling, centreOf(b))).toContain(hexOf(felling, 'noah'));
  });
});
