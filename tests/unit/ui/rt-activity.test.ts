import { describe, expect, it } from 'vitest';
import { rt } from '../../../src/sim/index.ts';
import type { RtViewMember } from '../../../src/sim/index.ts';
import { ACTIVITY_PICTURES, activityOf, groupOf } from '../../../src/ui/rt/activity.ts';
import { tileModel } from '../../../src/ui/rt/logic.ts';

/*
 * The symbol on a member's tile (src/ui/rt/activity.ts) is chosen from the same doing and role as the tile's words; every doing the
 * words can take has one, and "without work", "waits" and "works" are three groups that never share a symbol.
 */

const member = (over: Partial<RtViewMember>): RtViewMember =>
  ({ id: 'shem', role: null, doing: 'idle', why: null, load: null, cutOff: false, recalled: false, ...over }) as RtViewMember;

describe('the symbol of a tile', () => {
  it('every doing and every role the tile can show has a symbol', () => {
    for (const doing of rt.MEMBER_DOINGS) {
      for (const role of [null, ...rt.ROLES]) {
        const activity = activityOf({ doing, role });
        expect(ACTIVITY_PICTURES[activity], `${doing} / ${String(role)}`).toBeDefined();
      }
    }
  });

  it('no work, waiting and working are three groups, and no symbol is in two of them', () => {
    expect(activityOf({ doing: 'idle', role: null })).toBe('no_work');
    for (const role of rt.ROLES) expect(activityOf({ doing: 'idle', role })).toBe('waits');
    const seen = new Map<string, string>();
    for (const [id, picture] of Object.entries(ACTIVITY_PICTURES)) {
      const group = groupOf(id as keyof typeof ACTIVITY_PICTURES);
      const key = `${picture.set}:${picture.name}`;
      expect(seen.get(key) ?? group, `${id} shares ${key}`).toBe(group);
      seen.set(key, group);
    }
    expect([...new Set(rt.MEMBER_DOINGS.filter((d) => d !== 'idle').map((d) => groupOf(activityOf({ doing: d, role: 'feller' }))))]).toEqual(['works']);
  });

  it('is read from the tile model the words come from, and a doing wins over having no role', () => {
    expect(tileModel(member({}), { alerts: [] }).activity).toBe('no_work');
    expect(tileModel(member({ role: 'hewer' }), { alerts: [] }).activity).toBe('waits');
    expect(tileModel(member({ role: 'hewer', doing: 'hew' }), { alerts: [] }).activity).toBe('hew');
    expect(tileModel(member({ role: null, doing: 'rest' }), { alerts: [] }).activity).toBe('rest');
  });

  it('every kind of work with its own words has its own picture, except the shared ones', () => {
    const shared = new Set(['walk_home', 'hurry_home', 'walk_to_work', 'walk_to_pile', 'walk_to_errand', 'sow', 'tend', 'reap']);
    const own = Object.entries(ACTIVITY_PICTURES).filter(([id]) => !shared.has(id));
    expect(new Set(own.map(([, p]) => `${p.set}:${p.name}`)).size).toBe(own.length);
  });
});
