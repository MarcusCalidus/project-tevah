import { describe, expect, it } from 'vitest';
import { COMING_HOME_SEASONS, EVENING_TICKS, REST_TICKS, SEASON_TICKS, TALK_TICKS } from '../../../../src/sim/data/rt.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { buildNetwork } from '../../../../src/sim/rt/network.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { ticksHome } from '../../../../src/sim/rt/routine.ts';
import type { RtAction, RtState } from '../../../../src/sim/rt/types.ts';
import { ACCOUNT, acting, allExplored, allHome, isHome, member, patchRt, play, PRAYER, runUntil, stillRegions, withMembers, withRegions } from './helpers.ts';

const map = getMap();
/** Seed 2968: no disagreement begins, and river_bend (its settlement has a smith) draws no threat, in seasons 0 to 55. */
const SEED = 2968;
const SETTLEMENT = 187;
const nearWood = map.forests.find((h) => map.hexes[h]?.region === 'home_valley') as number;
/** The wood of the western woods farthest from home by the network of ways, everything explored. */
const network = buildNetwork(allExplored(newRtGame(SEED)).explored, newRtGame(SEED).regions);
const farWood = map.forests.filter((h) => map.hexes[h]?.region === 'western_woods').sort((a, b) => (network.cost[b] as number) - (network.cost[a] as number) || a - b)[0] as number;

/** A household spread from near to far, the map explored, food enough, the regions held still but river_bend; `rotation` arranged before the first tick. */
function spread(rotation = [ACCOUNT, PRAYER]): RtState {
  const base = stillRegions(allExplored(newRtGame(SEED)), ['river_bend']);
  return acting(
    patchRt(base, { stock: { ...base.stock, larder: 5000 } }),
    { type: 'set_worship', rotation },
    { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(nearWood) },
    { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(farWood) },
    { type: 'set_role', member: 'ham', role: 'hauler' },
    { type: 'set_role', member: 'japheth', role: 'hewer' },
    { type: 'set_role', member: 'ham_wife', role: 'farmer' },
  );
}

const DUE = COMING_HOME_SEASONS * SEASON_TICKS;

describe('rules section 7: the first coming home, at the start of a campaign', () => {
  it('rests at home for REST_TICKS before anybody goes to work, with no evening arranged', () => {
    const start = acting(allExplored(newRtGame(SEED)), { type: 'set_role', member: 'noah', role: 'hewer' });
    // A role given before the first tick waits: the family is gathered.
    expect(member(start, 'noah')).toMatchObject({ doing: 'idle', why: 'called_home', role: 'hewer' });
    const { state, events } = play(start, REST_TICKS + 2);
    expect(events.filter((e) => e.event.id === 'worship')).toEqual([]);
    const rested = play(start, REST_TICKS).state;
    expect(rested.routine.stay).toBe('rest');
    expect(rested.members.every((m) => m.doing === 'rest')).toBe(true);
    expect(state.routine.stay).toBe('none');
    expect(member(state, 'noah').doing).toBe('walk_to_work');
    expect(state.routine.dueSeason).toBe(COMING_HOME_SEASONS);
  });

  it('holds the evening first when one is arranged before the first tick, then rests', () => {
    const start = acting(allExplored(newRtGame(SEED)), { type: 'set_worship', rotation: [ACCOUNT] });
    expect(start.routine).toMatchObject({ stay: 'gathered', callDue: 0, evening: ACCOUNT, worshipKept: true });
    const { events } = play(start, 1);
    expect(events.map((e) => e.event)).toContainEqual({ id: 'worship', params: { format: 'account', topic: 'creation' } });
    const after = play(start, EVENING_TICKS + REST_TICKS + 1);
    expect(after.state.routine.stay).toBe('none');
  });
});

describe('rules section 7: due, called, held', () => {
  const start = spread();
  const setOff: Partial<Record<MemberId, number>> = {};
  const stays: string[] = [];
  const doings = new Map<number, string[]>();
  const run = play(start, DUE + EVENING_TICKS + REST_TICKS + 40, {}, (before, after) => {
    if (before.tick > 1000) {
      for (const m of after.members) {
        if (setOff[m.id] === undefined && m.why === 'called_home') setOff[m.id] = before.tick;
      }
    }
    stays[after.tick] = after.routine.stay;
    doings.set(after.tick, after.members.map((m) => m.doing));
  });
  const held = run.events.filter((e) => e.event.id === 'worship');

  it('calls the members home in time to be home at the due moment, the farthest first, and holds the evening then', () => {
    expect(held.map((e) => [e.tick, e.event.params.format])).toEqual([
      [0, 'account'],
      [DUE, 'prayer'],
    ]);
    // Everybody was home at the due moment: the evening began at it, not a tick later.
    // The members set off at different times: the far feller first, the hewer at the site last.
    const shem = setOff.shem as number;
    const noah = setOff.noah as number;
    const japheth = setOff.japheth as number;
    expect(shem).toBeLessThan(noah);
    expect(noah).toBeLessThan(japheth);
    expect(new Set(Object.values(setOff)).size).toBeGreaterThanOrEqual(3);
    // Each set off when the ticks left were no more than the walk home: the hewer's 50 ticks from the site.
    expect(DUE - japheth).toBeLessThanOrEqual(52);
  });

  it('keeps the evening EVENING_TICKS and the rest REST_TICKS, everybody at home', () => {
    const count = (stay: string) => stays.filter((x, t) => x === stay && t > DUE).length;
    expect(count('evening')).toBe(EVENING_TICKS);
    expect(count('rest')).toBe(REST_TICKS);
    for (let t = DUE + 1; t <= DUE + EVENING_TICKS; t++) expect(doings.get(t)?.every((d) => d === 'worship'), `tick ${t}`).toBe(true);
    for (let t = DUE + EVENING_TICKS + 1; t <= DUE + EVENING_TICKS + REST_TICKS; t++) expect(doings.get(t)?.every((d) => d === 'rest'), `tick ${t}`).toBe(true);
  });

  it('sends everybody back to what they did, unasked, and makes the next one due 12 seasons later', () => {
    const s = run.state;
    expect(s.routine.stay).toBe('none');
    expect(s.routine.dueSeason).toBe(2 * COMING_HOME_SEASONS);
    expect(s.members.map((m) => m.role)).toEqual(start.members.map((m) => m.role));
    for (const id of ['noah', 'shem', 'japheth'] as const) expect(['walk_to_work', 'fell', 'hew'], id).toContain(member(s, id).doing);
    expect(member(s, 'shem_wife')).toMatchObject({ doing: 'idle', why: 'no_role' });
  });

  it('counts the walk home exactly: a member who sets off at tick T stands at home in the state of tick T + ticksHome', () => {
    // Shem fells in the far woods; he is sent home with no role (he lays down what he carries).
    const s = runUntil(play(start, 1500).state, (x) => member(x, 'shem').where.kind === 'place', 400);
    const w = working(s);
    const shem = w.members.find((m) => m.id === 'shem');
    if (!shem) throw new Error('no shem');
    shem.load = null;
    const ticks = ticksHome(w, shem) as number;
    expect(ticks).toBeGreaterThan(200);
    let home = -1;
    play(acting(s, { type: 'set_role', member: 'shem', role: null }), s.tick + ticks + 5, {}, (_, after) => {
      if (home < 0 && isHome(after, 'shem')) home = after.tick;
    });
    expect(home).toBe(s.tick + ticks);
  });
});

describe('rules section 7: never without all eight', () => {
  it('lets a member on an errand finish it first while the others wait at home', () => {
    // Rest off and no evening: nothing is called, so the warning is begun at once. Then an evening
    // is arranged: a coming home was due without one, so the family is called at once.
    const base = stillRegions(allExplored(newRtGame(SEED)), ['river_bend']);
    const start = acting(patchRt(base, { stock: { ...base.stock, larder: 5000 } }), { type: 'set_rest', on: false }, { type: 'set_role', member: 'japheth', role: 'hewer' });
    expect(start.routine.stay).toBe('none');
    const calledAt = 400;
    let evening = -1;
    let noahHome = -1;
    play(start, 3000, { 10: [{ type: 'order', member: 'noah', order: { kind: 'warn', settlement: SETTLEMENT } }], [calledAt]: [{ type: 'set_worship', rotation: [PRAYER] }] }, (before, after) => {
      if (before.tick < calledAt) return;
      if (evening < 0 && after.routine.stay === 'evening') evening = before.tick;
      if (noahHome < 0 && isHome(after, 'noah')) noahHome = after.tick;
      // Until noah is home the family waits: the others at home once they are there, noah on the errand.
      if (evening < 0 && before.tick > calledAt + 60) {
        expect(after.members.filter((m) => m.id !== 'noah').every((m) => isHome(after, m.id)), `tick ${before.tick}`).toBe(true);
        if (!isHome(after, 'noah')) expect(member(after, 'noah').order, `tick ${before.tick}`).not.toBeNull();
      }
    });
    expect(noahHome).toBeGreaterThan(calledAt + 300);
    expect(evening).toBe(noahHome);
  });

  it('keeps an order given during the stay waiting until the stay is over', () => {
    const start = spread();
    const order: RtAction = { type: 'order', member: 'noah', order: { kind: 'warn', settlement: SETTLEMENT } };
    const during = play(start, DUE + 50).state;
    expect(during.routine.stay).toBe('evening');
    const given = acting(during, order);
    expect(member(given, 'noah').order).toMatchObject({ stage: 'waiting', waits: 'family_home' });
    expect(member(given, 'noah').doing).toBe('worship');
    const end = DUE + EVENING_TICKS + REST_TICKS;
    const before = play(given, end).state;
    expect(member(before, 'noah').order?.stage).toBe('waiting');
    expect(member(before, 'noah').doing).toBe('rest');
    const after = play(before, end + 2).state;
    expect(member(after, 'noah').order?.stage).toBe('going');
    expect(member(after, 'noah').doing).toBe('walk_to_errand');
  });

  it('keeps an order that could not be back before the next coming home is due waiting until after it; the member works on meanwhile', () => {
    const start = spread();
    // The family is not called yet (the far feller sets off about 600 ticks before the due moment);
    // the walk to the settlement and back with the warning takes about 1,100 ticks.
    const s = play(start, DUE - 1000).state;
    expect(s.routine.stay).toBe('none');
    const given = acting(s, { type: 'order', member: 'noah', order: { kind: 'warn', settlement: SETTLEMENT } });
    expect(member(given, 'noah').order).toMatchObject({ stage: 'waiting', waits: 'back_too_late' });
    const later = play(given, DUE - 900).state;
    expect(['fell', 'walk_to_work', 'carry', 'walk_to_pile']).toContain(member(later, 'noah').doing);
    const { events, state } = play(given, DUE + EVENING_TICKS + REST_TICKS + 2);
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick)).toEqual([DUE]);
    expect(member(state, 'noah').order?.stage).toBe('going');
  });

  it('puts the evening off while a member has no way home, and holds it as soon as one is open', () => {
    const start = spread();
    const s = play(start, DUE - 700).state;
    // ham_wife is put in river_bend, which becomes unsafe around her: she has no way home.
    const inside = map.hexes.findIndex((h) => h.region === 'river_bend' && h.terrain === 'plain');
    const cut = withRegions(withMembers(s, { ham_wife: { where: { kind: 'place', hex: inside }, route: [], role: null, zone: null } }), { river_bend: 'unsafe' });
    const late = play(cut, DUE + 300);
    expect(late.events.filter((e) => e.event.id === 'worship')).toEqual([]);
    expect(late.state.routine.stay).toBe('called');
    expect(member(late.state, 'ham_wife')).toMatchObject({ doing: 'idle', why: 'no_way' });
    expect(late.state.routine.worshipKept).toBe(true);
    // The region is open again: she comes home, and the evening is held when she is there.
    const open = patchRt(late.state, { regions: late.state.regions.map((r) => (r.id === 'river_bend' ? { ...r, status: 'safe', changeAt: -1 } : r)) });
    let home = -1;
    const { events } = play(open, DUE + 1500, {}, (_, after) => {
      if (home < 0 && allHome(after)) home = after.tick;
    });
    const evening = events.find((e) => e.event.id === 'worship');
    expect(evening?.tick).toBe(home);
    // Put off: the next is due 12 seasons after the season in which it was held.
    expect(play(open, (evening?.tick ?? 0) + 1).state.routine.dueSeason).toBe(Math.floor(home / SEASON_TICKS) + COMING_HOME_SEASONS);
  });
});

describe('rules section 7 (decision 173): talking a disagreement through', () => {
  it('calls the two couples home, sits them together for TALK_TICKS, and ends it; the others work on', () => {
    const s = patchRt(play(spread(), 1000).state, { disagreement: { a: 'shem', b: 'ham', variant: 1 } });
    const taken = acting(s, { type: 'talk' });
    expect(act(taken, { type: 'talk' })).toEqual({ ok: false, reason: 'talk_under_way' });
    const four = ['shem', 'shem_wife', 'ham', 'ham_wife'] as const;
    let together = -1;
    const { events, state } = play(taken, 2500, {}, (before, after) => {
      if (together < 0 && after.talk?.stage === 'together') {
        together = before.tick;
        for (const id of four) expect(isHome(before, id), id).toBe(true);
      }
      if (after.talk?.stage === 'together') {
        for (const id of four) expect(member(after, id).doing, id).toBe('talk');
        expect(member(after, 'noah').doing === 'talk').toBe(false);
      }
    });
    const resolved = events.filter((e) => e.event.id === 'disagreement_resolved');
    expect(resolved.map((e) => [e.tick, e.event.params])).toEqual([[together + TALK_TICKS, { couple_a: 'shem', couple_b: 'ham' }]]);
    expect(state.disagreement).toBeNull();
    expect(state.talk).toBeNull();
    // The season's yes or no: the end of that season gives +2 and no loss.
    expect(play(taken, together + TALK_TICKS + 1).state.talked).toBe(true);
    // Everybody is back at work afterwards.
    expect(member(state, 'shem').doing).not.toBe('talk');
  });
});

describe('rules section 7: arranging later, taking it back, both off', () => {
  it('calls the family home at once when an evening is arranged after a coming home was due without one; the 12 seasons count from it', () => {
    const base = stillRegions(allExplored(newRtGame(SEED)), ['river_bend']);
    const start = acting(patchRt(base, { stock: { ...base.stock, larder: 5000 } }), { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(farWood) });
    const s = play(start, 1000).state;
    expect(s.routine).toMatchObject({ stay: 'none', worshipKept: false, dueSeason: COMING_HOME_SEASONS });
    const called = acting(s, { type: 'set_worship', rotation: [PRAYER] });
    expect(called.routine).toMatchObject({ stay: 'called', callDue: 1000, evening: PRAYER, worshipKept: true });
    // The far feller turns home at once (at the end of the stretch, or from where he stands).
    let home = -1;
    const { events, state } = play(called, 2000, {}, (_, after) => {
      if (home < 0 && allHome(after)) home = after.tick;
    });
    const evening = events.find((e) => e.event.id === 'worship');
    expect(evening?.event.params).toEqual({ format: 'prayer' });
    expect(evening?.tick).toBe(home);
    expect(home - 1000).toBeLessThan(800);
    expect(state.routine.dueSeason).toBe(Math.floor(home / SEASON_TICKS) + COMING_HOME_SEASONS);
  });

  it('holds an evening that has been called when the arrangement is taken back; the next coming home is for rest alone', () => {
    const start = spread();
    const s = play(start, DUE - 100).state;
    expect(s.routine.stay).toBe('called');
    const back = acting(s, { type: 'set_worship', rotation: [] });
    expect(back.routine.evening).toEqual(PRAYER);
    const { events, state } = play(back, 2 * DUE + REST_TICKS + 10);
    expect(events.filter((e) => e.event.id === 'worship').map((e) => [e.tick, e.event.params.format])).toEqual([[DUE, 'prayer']]);
    // The next one is called and held for rest alone, and worship is neglected from its season.
    expect(state.routine).toMatchObject({ stay: 'none', worshipKept: false, restKept: true, dueSeason: 3 * COMING_HOME_SEASONS });
  });

  it('calls nobody home with no evening arranged and rest days off', () => {
    let s = acting(spread([]), { type: 'set_rest', on: false });
    expect(s.routine.stay).toBe('none');
    // Both neglected cost unity fast; the test holds it up each season (unity.test.ts counts it).
    for (let season = 0; season < 2 * COMING_HOME_SEASONS + 1; season++) {
      s = play(patchRt(s, { unity: 100 }), s.tick + SEASON_TICKS, {}, (_, after) => {
        expect(after.routine.stay).toBe('none');
        for (const m of after.members) expect(m.why === 'called_home', m.id).toBe(false);
      }).state;
    }
    expect(s.routine).toMatchObject({ worshipKept: false, restKept: false, dueSeason: 3 * COMING_HOME_SEASONS });
    expect(s.worshipNeglect).toBe(2 * COMING_HOME_SEASONS + 1);
  });

  it('refuses a rotation that is not one, and a format twice', () => {
    const s = newRtGame(1);
    for (const rotation of [null, [{ format: 'prepare', topic: null }], [{ format: 'account', topic: 'ridicule' }], [ACCOUNT, ACCOUNT], [{ format: 'sing', topic: null }]]) {
      expect(act(s, { type: 'set_worship', rotation: rotation as never })).toEqual({ ok: false, reason: 'invalid_value' });
    }
    expect(act(s, { type: 'set_rest', on: 'yes' as never })).toEqual({ ok: false, reason: 'invalid_value' });
    expect(act(s, { type: 'set_worship', rotation: [ACCOUNT, { format: 'prepare', topic: 'ridicule' }, { format: 'prepare', topic: 'violence' }] }).ok).toBe(true);
  });
});
