import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { PRACTICE_GROUPS, UNITY_WORDS } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { centreOf, distanceMm } from '../../../../src/sim/rt/geometry.ts';
import { rtEngine } from '../../../../src/sim/rt/index.ts';
import { pointOf, view } from '../../../../src/sim/rt/view.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { acting, allExplored, fedGame, patchRt, withRegions } from './helpers.ts';

const map = getMap();

/** Every key of a value, all the way down. */
function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (!Array.isArray(value)) out.add(k);
      keysOf(v, out);
    }
  }
  return out;
}

function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return true;
  return Object.isFrozen(value) && Object.values(value as object).every(isDeepFrozen);
}

/** A run with members on the ways and at work, a region threatened, a disagreement possible. */
function busy(): RtState {
  const s = acting(
    withRegions(patchRt(allExplored(fedGame(3)), { violence: 40, unity: 71, lastWarnSeason: 2, piles: [{ hex: map.forests[3] as number, logs: 50, rawTar: 0 }] }), { far_uplands: 'threatened' }),
    { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(map.forests.find((h) => map.hexes[h]?.region === 'home_valley') as number) },
    { type: 'set_role', member: 'shem', role: 'hauler' },
    { type: 'set_role', member: 'ham', role: 'hewer' },
  );
  let x = s;
  for (let i = 0; i < 137; i++) {
    const r = rtEngine.tick(x);
    if (!r.ok) throw new Error(JSON.stringify(r.failure));
    x = r.state;
  }
  return x;
}

describe('rules section 17: what the player may see', () => {
  const state = busy();
  const v = rtEngine.view(state);

  it('holds none of the hidden values', () => {
    // `prepared.violence` is a yes or no the player may see (as in tier 1's view); every other key is walked.
    const keys = keysOf({ ...v, prepared: null });
    expect(Object.values(v.prepared).every((x) => typeof x === 'boolean')).toBe(true);
    for (const hidden of [
      'seed',
      'violence',
      'changeAt',
      'named',
      'lastWarnSeason',
      'lastWarnTurn',
      'preparedUntil',
      'safeAfter',
      'job',
      'claim',
      'walkTicks',
      'route',
      'namedEvents',
      'lamechDeathSeason',
      'smithOfferTold',
      'worshipNeglect',
      'restNeglect',
      'nearSettlement',
      'worshipKept',
      'lastSeason',
    ]) {
      expect(keys.has(hidden), hidden).toBe(false);
    }
    // Unity is a word, never the number.
    expect(UNITY_WORDS).toContain(v.unity);
    expect(JSON.stringify(v)).not.toContain('"unity":71');
    expect(v.regions.find((r) => r.id === 'far_uplands')).toEqual({ id: 'far_uplands', status: 'threatened', protected: false });
  });

  it('tells the tick, the season and how far it has run, and each member’s place or point, direction, role, zone, doing, reason, load and practice level', () => {
    expect(v.tick).toBe(137);
    expect([v.season, v.year, v.seasonTicks, v.seasonLength]).toEqual(['sowing', 1, 137, SEASON_TICKS]);
    expect(v.members.map((m) => m.id)).toEqual(state.members.map((m) => m.id));
    for (const [k, m] of v.members.entries()) {
      const s = state.members[k];
      if (!s) throw new Error('no member');
      expect([m.role, m.zone, m.doing, m.why, m.load]).toEqual([s.role, s.zone, s.doing, s.why, s.load]);
      expect(Object.keys(m.practice)).toEqual([...PRACTICE_GROUPS]);
      if (s.where.kind === 'place') {
        expect([m.place, m.heading, m.point]).toEqual([s.where.hex, null, centreOf(s.where.hex)]);
      } else {
        expect([m.place, m.heading]).toEqual([null, { from: s.where.from, to: s.where.to }]);
      }
    }
    expect(v.members.some((m) => m.heading !== null)).toBe(true);
    expect(v.members.some((m) => m.doing === 'fell' || m.doing === 'walk_to_work')).toBe(true);
    expect(v.stock).toEqual(state.stock);
    expect(v.tools).toEqual({ felling: 'sharp', shaping: 'sharp' });
    expect(v.designMissing).toEqual(['hull', 'door']);
    expect(v.designNeeded).toBe('hull');
    expect(v.currentStage).toBe('frame');
  });

  it('puts a member on a way at a point between the two centres of the stretch, in whole millimetres', () => {
    let s = busy();
    let checked = 0;
    for (let i = 0; i < 600; i++) {
      for (const m of s.members) {
        if (m.where.kind !== 'way') continue;
        const p = pointOf(m);
        const a = centreOf(m.where.from);
        const b = centreOf(m.where.to);
        expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(Math.min(a.x, b.x));
        expect(p.x).toBeLessThanOrEqual(Math.max(a.x, b.x));
        expect(p.y).toBeGreaterThanOrEqual(Math.min(a.y, b.y));
        expect(p.y).toBeLessThanOrEqual(Math.max(a.y, b.y));
        // On the stretch, `mm` from its start, within the rounding of a millimetre.
        expect(Math.abs(distanceMm(a, p) - m.where.mm)).toBeLessThanOrEqual(1);
        expect(Math.abs(distanceMm(a, p) + distanceMm(p, b) - distanceMm(a, b))).toBeLessThanOrEqual(2);
        checked++;
      }
      const r = rtEngine.tick(s);
      if (!r.ok) throw new Error(JSON.stringify(r.failure));
      s = r.state;
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('tells each member’s order and how far it has come, the routine, talking and comfort, being prepared, and the sets on their way to a smith', () => {
    const smith = map.smiths.find((h) => map.hexes[h]?.region === 'river_bend') as number;
    const s = acting(
      patchRt(allExplored(fedGame(3)), { tools: { felling: 40, shaping: 100 }, disagreement: { a: 'shem', b: 'ham', variant: 1 }, preparedUntil: { ridicule: 0, violence: -1 } }),
      { type: 'set_worship', rotation: [{ format: 'prepare', topic: 'violence' }, { format: 'prayer', topic: null }] },
      { type: 'order', member: 'japheth', order: { kind: 'visit_smith', settlement: smith, sets: ['felling'] } },
      { type: 'order', member: 'noah', order: { kind: 'explore', ...centreOf(map.home) } },
    );
    const w = rtEngine.view(s);
    const japheth = w.members.find((m) => m.id === 'japheth');
    // Arranging an evening with the routine set aside (kept) does not call the family at once.
    expect(w.routine).toEqual({ rotation: [{ format: 'prepare', topic: 'violence' }, { format: 'prayer', topic: null }], next: { format: 'prepare', topic: 'violence' }, arranged: true, rest: true, dueSeason: 1_000_000, stay: 'none', restNeglected: false });
    expect(japheth?.order).toEqual({ kind: 'visit_smith', settlement: smith, point: null, sets: ['felling'], stage: 'going', waits: null });
    expect(w.members.find((m) => m.id === 'noah')?.order).toMatchObject({ kind: 'explore', settlement: null, point: centreOf(map.home), sets: [] });
    expect(w.toolsAway).toEqual(['felling']);
    expect([w.talkPossible, w.talk, w.comfortPossible, w.comfort]).toEqual([true, null, false, null]);
    expect(w.prepared).toEqual({ ridicule: true, violence: false });
    const talking = rtEngine.view(acting(s, { type: 'talk' }));
    expect([talking.talkPossible, talking.talk]).toEqual([false, 'called']);
    expect(talking.members.find((m) => m.id === 'shem')?.why).toBe('talk_called');
    // A new game: nobody held at home, no evening arranged, the first coming home due at season 11.
    expect(rtEngine.view(rtEngine.newRtGame(3)).routine).toEqual({ rotation: [], next: null, arranged: false, rest: true, dueSeason: 11, stay: 'none', restNeglected: false });
  });

  it('is frozen, plain data, and leaves the state as it was', () => {
    const before = JSON.stringify(state);
    const again = view(state);
    expect(isDeepFrozen(again)).toBe(true);
    expect(JSON.parse(JSON.stringify(again))).toEqual(again);
    expect(JSON.stringify(state)).toBe(before);
  });
});
