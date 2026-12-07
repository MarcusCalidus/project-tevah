import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtState } from '../../../../src/sim/rt/types.ts';
import { ACCOUNT, allExplored, patchRt, PRAYER, toSmith } from './helpers.ts';

const map = getMap();
const YEAR = 4 * SEASON_TICKS;

/**
 * A whole household from a new game, the map explored, with food enough (farming is not the subject
 * here). The script: the worship evening arranged in two formats with rest days on (as at the start),
 * the hull and the entrance set as commanded, carpentry in focus; three fellers in the home valley's
 * woods, two haulers, three hewers. Once carpentry is learned the three hewers become joiners and
 * joinery is the focus. Each season a feller whose zone is felled out is given the protected wood with
 * the most standing timber; a disagreement is talked through when it begins; a set of tools that is
 * worn is taken to the nearest smith that can be reached by a hauler. Unity is left to the rules.
 */
function household(): { state: RtState; years: { logs: number; beams: number; frame: number; piles: number }[]; carpentryAt: number; words: string[] } {
  const near = map.forests.filter((h) => map.hexes[h]?.region === 'home_valley');
  const protectedWoods = map.forests.filter((h) => map.hexes[h]?.region === 'home_valley' || map.hexes[h]?.region === 'western_woods');
  let s = patchRt(allExplored(newRtGame(5)), {});
  const doAct = (a: RtAction) => {
    const r = act(s, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.reason}`);
    s = r.state;
  };
  const words: string[] = [];
  doAct({ type: 'set_worship', rotation: [ACCOUNT, PRAYER] });
  doAct({ type: 'set_design', section: 'hull', values: { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } });
  doAct({ type: 'set_design', section: 'door', values: { door_position: 'side' } });
  doAct({ type: 'set_focus', skill: 'carpentry' });
  const roles: [MemberId, RtAction][] = [
    ['noah', { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(near[0] as number) }],
    ['noah_wife', { type: 'set_role', member: 'noah_wife', role: 'feller', zone: centreOf(near[3] as number) }],
    ['shem', { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf((near[6] ?? near[1]) as number) }],
    ['shem_wife', { type: 'set_role', member: 'shem_wife', role: 'hauler' }],
    ['ham', { type: 'set_role', member: 'ham', role: 'hauler' }],
    ['ham_wife', { type: 'set_role', member: 'ham_wife', role: 'hewer' }],
    ['japheth', { type: 'set_role', member: 'japheth', role: 'hewer' }],
    ['japheth_wife', { type: 'set_role', member: 'japheth_wife', role: 'hewer' }],
  ];
  for (const [, a] of roles) doAct(a);
  const years: { logs: number; beams: number; frame: number; piles: number }[] = [];
  let carpentryAt = -1;
  while (!s.passed.includes('hull') && s.tick < 30 * YEAR) {
    if (s.tick % SEASON_TICKS === 0) {
      s = patchRt(s, { stock: { ...s.stock, larder: 1000 } });
      for (const m of s.members) {
        if (m.role !== 'feller' || m.why !== 'no_timber' || m.doing !== 'idle') continue;
        const best = [...protectedWoods].sort((a, b) => (s.timber[b] as number) - (s.timber[a] as number) || a - b)[0] as number;
        doAct({ type: 'set_zone', member: m.id, zone: centreOf(best) });
      }
      if (s.tick % YEAR === 0) years.push({ logs: s.stock.logs, beams: s.stock.beams, frame: s.built.frame, piles: s.piles.reduce((a, p) => a + p.logs, 0) });
      if (s.disagreement && s.talk === null) doAct({ type: 'talk' });
      const visit = toSmith(s);
      if (visit) doAct(visit);
    }
    if (carpentryAt < 0 && s.learned.includes('carpentry')) {
      carpentryAt = s.tick;
      for (const id of ['ham_wife', 'japheth', 'japheth_wife'] as const) doAct({ type: 'set_role', member: id, role: 'joiner' });
      doAct({ type: 'set_focus', skill: 'joinery' });
    }
    const r = tick(s);
    if (!r.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(r.failure)}`);
    for (const e of r.events) if (e.id === 'unity_word') words.push(String(e.params.word));
    s = r.state;
  }
  return { state: s, years, carpentryAt, words };
}

describe('rules sections 5, 7, 9 and 10: a whole household builds the hull’s frame as commanded', () => {
  it('learns carpentry, joins the frame and passes the hull’s check, with its evenings, rest and visits to the smith', () => {
    const { state, years, carpentryAt, words } = household();
    // Unity left to the rules: with the evening kept in changing formats it stays close.
    expect(state.unity).toBeGreaterThanOrEqual(95);
    expect(words.every((w) => w === 'close' || w === 'steady')).toBe(true);
    expect(state.passed).toContain('hull');
    expect(state.built.frame).toBe(720);
    // Carpentry (6 member-seasons) by three hewers in the second year.
    expect(Math.floor(carpentryAt / YEAR) + 1).toBe(2);
    // The frame grows every year once carpentry is learned, and is passed. The bound is a guard against
    // a collapse, not a balance target (the balance is step 22's): it is set from what this run gives,
    // the hull passed in year 15 (measured 2026-12-08, with step 20's routine and its calendar), with a
    // margin of about a sixth above it.
    for (let y = 3; y < years.length; y++) expect((years[y]?.frame ?? 0) > (years[y - 1]?.frame ?? 0), `year ${y + 1}`).toBe(true);
    const year = Math.floor((state.tick - 1) / YEAR) + 1;
    expect(year).toBeLessThanOrEqual(18);
    expect(state.learned).toEqual(expect.arrayContaining(['carpentry', 'joinery']));
  });
});
