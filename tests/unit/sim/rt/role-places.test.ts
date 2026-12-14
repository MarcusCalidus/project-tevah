import { describe, expect, it } from 'vitest';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { ROLES } from '../../../../src/sim/ids.ts';
import type { RoleId } from '../../../../src/sim/ids.ts';
import { checkRole } from '../../../../src/sim/rt/act.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { rt } from '../../../../src/sim/rt/index.ts';
import { WORK_DOINGS } from '../../../../src/sim/rt/loops.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { atStage } from '../helpers.ts';
import { acting, allExplored, at, fedGame, member, patchRt, runUntil, withMembers } from './helpers.ts';

/*
 * Step 22c: what land a role's zone takes, whether it needs one, and where a role without one works,
 * asked of the simulation (`rt.zoneRuleOf`, `rt.zoneKindOf`, `rt.workPlaceOf`) rather than copied into
 * the interface. Each answer is held against what the engine does.
 */

const map = getMap();

/** Late in the build, every role possible, every stock full: nothing keeps a role from its work. */
function ready(): RtState {
  const late = atStage(newGame(1), 'coating');
  const s = allExplored(fedGame(1, 1e6));
  return patchRt(s, {
    design: late.design,
    built: late.built,
    passed: late.passed,
    learned: ['carpentry', 'tar_boiling', 'field_care', 'food_drying'],
    stock: { ...s.stock, logs: 500, beams: 500, rawTar: 500, pitch: 500, larder: 1e6 },
  });
}

describe('step 22c: what a role takes, asked of the simulation', () => {
  const s = ready();

  it('is on the frozen rt object as pure functions with an answer for every role', () => {
    expect(Object.isFrozen(rt)).toBe(true);
    for (const role of ROLES as readonly RoleId[]) {
      expect(rt.zoneRuleOf(role)).toBe(rt.zoneRuleOf(role));
      expect(['needed', 'optional', 'fields', 'none']).toContain(rt.zoneRuleOf(role));
    }
    expect(Object.fromEntries((ROLES as readonly RoleId[]).map((r) => [r, [rt.zoneRuleOf(r), rt.zoneKindOf(r), rt.workPlaceOf(r)]]))).toEqual({
      feller: ['needed', 'wood', null],
      hauler: ['optional', 'piles', null],
      hewer: ['none', null, map.ark],
      joiner: ['none', null, map.ark],
      tar_gatherer: ['needed', 'tar', null],
      pitch_worker: ['none', null, map.ark],
      farmer: ['fields', 'fields', null],
      storekeeper: ['none', null, map.home],
    });
  });

  it('the zone rule is the one checkRole holds: a zone refused where none is used, asked for where one is needed', () => {
    const wood = centreOf(map.forests[0] as number);
    for (const role of ROLES as readonly RoleId[]) {
      const rule = rt.zoneRuleOf(role);
      const without = checkRole(s, 'noah', role, null);
      const withZone = checkRole(s, 'noah', role, wood);
      if (rule === 'none') {
        expect(without.ok, role).toBe(true);
        expect(withZone, role).toEqual({ ok: false, reason: 'zone_not_used' });
        expect(rt.zoneKindOf(role), role).toBeNull();
      } else {
        expect(withZone.ok === false && withZone.reason === 'zone_not_used', role).toBe(false);
        expect(rt.zoneKindOf(role), role).not.toBeNull();
        if (rule === 'needed') expect(without, role).toEqual({ ok: false, reason: 'zone_needed' });
        else expect(without.ok, role).toBe(true);
      }
    }
  });

  it.each(['hewer', 'joiner', 'pitch_worker'] as const)('a %s works at the place workPlaceOf names', (role) => {
    const given = acting(s, { type: 'set_role', member: 'noah', role });
    const working = runUntil(given, (x) => WORK_DOINGS.includes(member(x, 'noah').doing), 400);
    expect(member(working, 'noah').where).toEqual(at(rt.workPlaceOf(role) as number));
  });

  it('decision 203: a storekeeper takes each load at the place workPlaceOf names (home), and stores at the ark', () => {
    const given = acting(withMembers(s, { noah: { where: at(map.ark), route: [] } }), { type: 'set_role', member: 'noah', role: 'storekeeper' });
    const loaded = runUntil(given, (x) => member(x, 'noah').load !== null, 400);
    // Taken at home and carried on in the same tick: the walk to the ark starts from there.
    expect(member(loaded, 'noah')).toMatchObject({ doing: 'carry', where: { kind: 'way', from: rt.workPlaceOf('storekeeper') } });
    const working = runUntil(loaded, (x) => WORK_DOINGS.includes(member(x, 'noah').doing), 400);
    expect(member(working, 'noah')).toMatchObject({ where: at(map.ark), doing: 'store' });
  });
});
