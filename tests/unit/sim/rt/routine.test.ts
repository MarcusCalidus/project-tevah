import { describe, expect, it } from 'vitest';
import { COMING_HOME_FIRST_SEASON, COMING_HOME_GAP_SEASONS, COMING_HOME_SEASONS, EVENING_TICKS, REST_TICKS, SEASON_TICKS, TALK_TICKS } from '../../../../src/sim/data/rt.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { buildNetwork } from '../../../../src/sim/rt/network.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { nextDue, nextFallow, ticksHome } from '../../../../src/sim/rt/routine.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import { seasonOfTick } from '../../../../src/sim/rt/time.ts';
import type { RtAction, RtEvent, RtMember, RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { ACCOUNT, acting, allExplored, allHome, isHome, lastTickOf, member, patchRt, play, playCareful, PRAYER, runUntil, stillRegions, withMembers, withRegions } from './helpers.ts';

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

/** The first coming home on the calendar: the start of the `fallow` season of year 3 (season 11). */
const DUE = COMING_HOME_FIRST_SEASON * SEASON_TICKS;
/** The one after it: season 23. */
const NEXT = DUE + COMING_HOME_SEASONS * SEASON_TICKS;
const STAY = EVENING_TICKS + REST_TICKS;

describe('rules section 7 (the lead’s reading of 2026-12-08): the start of a campaign', () => {
  it('holds nobody at home with no evening arranged: work begins at the first tick; rest counts as kept, worship as neglected', () => {
    const start = acting(allExplored(newRtGame(SEED)), { type: 'set_role', member: 'noah', role: 'hewer' });
    expect(start.routine).toMatchObject({ stay: 'none', dueSeason: COMING_HOME_FIRST_SEASON, worshipKept: false, rest: true });
    expect(member(start, 'noah').doing).toBe('walk_to_work');
    const { state, events } = play(start, SEASON_TICKS);
    expect(events.filter((e) => e.event.id === 'worship')).toEqual([]);
    // At the building ground by tick 60 (a new game has no logs to hew yet).
    expect(member(play(start, 60).state, 'noah')).toMatchObject({ where: { kind: 'place', hex: map.ark }, why: 'no_logs' });
    expect([state.worshipNeglect, state.restNeglect]).toEqual([1, 0]);
    // Rest days off at the start: neglected from the first season, with no stay either way.
    const off = play(acting(start, { type: 'set_rest', on: false }), SEASON_TICKS).state;
    expect([off.worshipNeglect, off.restNeglect]).toEqual([1, 1]);
  });

  it('holds an evening arranged at tick 0 at once, for EVENING_TICKS, with no rest stay after it, also when the roles were given first', () => {
    const roles = acting(allExplored(newRtGame(SEED)), { type: 'set_role', member: 'noah', role: 'hewer' }, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(nearWood) });
    expect(member(roles, 'noah').where.kind).toBe('way');
    const start = acting(roles, { type: 'set_worship', rotation: [ACCOUNT] });
    // The members who had set off and not moved are at home again, waiting for the evening.
    expect(allHome(start)).toBe(true);
    expect(start.routine).toMatchObject({ stay: 'called', callDue: 0, evening: ACCOUNT, withRest: false, worshipKept: true });
    const stays: [number, string][] = [];
    const { events, state } = play(start, EVENING_TICKS + 40, {}, (before, after) => {
      if (after.routine.stay !== before.routine.stay) stays.push([before.tick, after.routine.stay]);
    });
    expect(events.filter((e) => e.event.id === 'worship').map((e) => [e.tick, e.event.params])).toEqual([[0, { format: 'account', topic: 'creation' }]]);
    expect(stays).toEqual([
      [0, 'evening'],
      [EVENING_TICKS, 'none'],
    ]);
    // Turning rest on during the start's evening makes no stay for rest.
    expect(acting(play(start, 50).state, { type: 'set_rest', on: true }).routine.withRest).toBe(false);
    expect(member(play(start, EVENING_TICKS + 60).state, 'noah').where).toEqual({ kind: 'place', hex: map.ark });
    expect(member(state, 'noah').doing).toBe('walk_to_work');
    expect(state.routine).toMatchObject({ stay: 'none', dueSeason: COMING_HOME_FIRST_SEASON });
  });

  it('puts the coming homes on a fixed calendar: the start of `fallow` every third year', () => {
    expect([nextDue(0, false), nextDue(DUE, false), nextDue(DUE + STAY, false), nextDue(NEXT + STAY, false)]).toEqual([11, 11, 23, 35]);
    for (const due of [11, 23, 35, 47]) expect(seasonOfTick(due * SEASON_TICKS)).toBe('fallow');
    // Off the calendar: the next date is skipped when it falls less than four seasons after the stay's end.
    expect(nextDue(DUE - COMING_HOME_GAP_SEASONS * SEASON_TICKS, true)).toBe(11);
    expect(nextDue(DUE - COMING_HOME_GAP_SEASONS * SEASON_TICKS + 1, true)).toBe(23);
  });
});

describe('rules section 7: due, called, held', () => {
  const start = spread();
  const setOff: Partial<Record<MemberId, number>> = {};
  const stays: string[] = [];
  const doings = new Map<number, string[]>();
  const run = play(start, NEXT + STAY + 40, {}, (before, after) => {
    if (before.tick > 1000 && before.tick < DUE) {
      for (const m of after.members) {
        if (setOff[m.id] === undefined && m.why === 'called_home') setOff[m.id] = before.tick;
      }
    }
    stays[after.tick] = after.routine.stay;
    doings.set(after.tick, after.members.map((m) => m.doing));
  });
  const held = run.events.filter((e) => e.event.id === 'worship');

  it('holds the evenings at the start and at seasons 11 and 23, each at its due moment, the members called in time, the farthest first', () => {
    expect(held.map((e) => [e.tick, e.event.params.format])).toEqual([
      [0, 'account'],
      [DUE, 'prayer'],
      [NEXT, 'account'],
    ]);
    const shem = setOff.shem as number;
    const noah = setOff.noah as number;
    const japheth = setOff.japheth as number;
    expect(shem).toBeLessThan(noah);
    expect(noah).toBeLessThan(japheth);
    expect(new Set(Object.values(setOff)).size).toBeGreaterThanOrEqual(3);
    // Each set off when the ticks left were no more than the walk home: the hewer's 50 ticks from the site.
    expect(DUE - japheth).toBeLessThanOrEqual(52);
  });

  it('keeps the evening EVENING_TICKS and the rest REST_TICKS, everybody at home, and ends the stay before `sowing` begins', () => {
    for (const due of [DUE, NEXT]) {
      const count = (stay: string) => stays.filter((x, t) => x === stay && t > due && t <= due + STAY + 5).length;
      expect(count('evening')).toBe(EVENING_TICKS);
      expect(count('rest')).toBe(REST_TICKS);
      for (let t = due + 1; t <= due + EVENING_TICKS; t++) expect(doings.get(t)?.every((d) => d === 'worship'), `tick ${t}`).toBe(true);
      for (let t = due + EVENING_TICKS + 1; t <= due + STAY; t++) expect(doings.get(t)?.every((d) => d === 'rest'), `tick ${t}`).toBe(true);
      // The stay is over before the first tick of `sowing`.
      const sowing = due + SEASON_TICKS;
      expect(seasonOfTick(sowing)).toBe('sowing');
      expect(due + STAY).toBeLessThan(sowing);
      expect(stays[due + STAY + 1]).toBe('none');
    }
  });

  it('sends everybody back to what they did, unasked, and makes the next one the next on the calendar', () => {
    const s = run.state;
    expect(s.routine.stay).toBe('none');
    expect(s.routine.dueSeason).toBe(35);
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
  it('does not call the family while a member is on an errand: everybody works on, and the call comes when that member is home again', () => {
    // Rest off and no evening: nothing is called, so the warning is begun at once. Then an evening
    // is arranged while noah is on his way (the lead's decision of 2026-12-08): the call waits.
    const base = stillRegions(allExplored(newRtGame(SEED)), ['river_bend']);
    const start = acting(patchRt(base, { stock: { ...base.stock, larder: 5000 } }), { type: 'set_rest', on: false }, { type: 'set_role', member: 'japheth', role: 'hewer' });
    expect(start.routine.stay).toBe('none');
    const arrangedAt = 400;
    let called = -1;
    let evening = -1;
    let done = -1;
    let home = -1;
    play(start, 3000, { 10: [{ type: 'order', member: 'noah', order: { kind: 'warn', settlement: SETTLEMENT } }], [arrangedAt]: [{ type: 'set_worship', rotation: [PRAYER] }] }, (before, after) => {
      if (before.tick < arrangedAt) return;
      if (done < 0 && member(after, 'noah').order === null) done = after.tick;
      if (called < 0 && after.routine.stay === 'called') called = before.tick;
      if (evening < 0 && after.routine.stay === 'evening') evening = before.tick;
      if (called >= 0 && home < 0 && allHome(after)) home = after.tick;
      // While noah's errand is under way nobody is called: japheth hews on.
      if (done < 0) {
        expect(after.routine.stay, `tick ${before.tick}`).toBe('none');
        for (const m of after.members) expect(m.why === 'called_home', `${m.id} at ${before.tick}`).toBe(false);
      }
    });
    expect(done).toBeGreaterThan(arrangedAt + 300);
    // Called in the tick noah is home and his errand done; the evening as soon as all eight are there
    // (japheth walks home from the building ground).
    expect(called).toBe(done);
    expect(evening).toBe(home);
    expect(evening - called).toBeLessThan(60);
  });

  it('sends a member whom a talk broke off on an errand to the evening with the others, and lets the errand go on only after the stay', () => {
    // The reviewer's case: a disagreement between shem and ham; rest off; shem sent to warn at tick 0;
    // the talk taken at tick 200; an evening arranged at tick 401.
    const base = allExplored(newRtGame(SEED));
    let s = patchRt(base, { stock: { ...base.stock, larder: 5000 }, disagreement: { a: 'shem', b: 'ham', variant: 0 } });
    s = acting(s, { type: 'set_rest', on: false }, { type: 'order', member: 'shem', order: { kind: 'warn', settlement: SETTLEMENT } });
    let evenings = 0;
    const { state } = play(s, 2000, { 200: [{ type: 'talk' }], 401: [{ type: 'set_worship', rotation: [ACCOUNT] }] }, (before, after) => {
      if (after.routine.stay === 'evening' || after.routine.stay === 'rest') {
        evenings++;
        expect(member(after, 'shem'), `tick ${before.tick}`).toMatchObject({ where: { kind: 'place', hex: map.home }, doing: 'worship' });
        expect(member(after, 'shem').order?.stage, `tick ${before.tick}`).toBe('waiting');
      }
    });
    expect(evenings).toBe(EVENING_TICKS);
    // After the evening the warning is begun again.
    expect(member(state, 'shem').order?.stage).not.toBe('waiting');
  });

  it('keeps everybody at the evening and its rest whatever else waits for them: a talk taken during the evening is held after the stay', () => {
    const start = spread();
    const during = play(start, DUE + 20).state;
    expect(during.routine.stay).toBe('evening');
    const s = acting(patchRt(during, { disagreement: { a: 'shem', b: 'ham', variant: 0 } }), { type: 'talk' });
    let together = -1;
    play(s, DUE + STAY + 400, {}, (before, after) => {
      const r = after.routine.stay;
      if (r === 'evening' || r === 'rest') for (const m of after.members) expect(m.doing, `${m.id} at ${before.tick}`).toBe(r === 'evening' ? 'worship' : 'rest');
      if (together < 0 && after.talk?.stage === 'together') together = before.tick;
    });
    expect(together).toBeGreaterThanOrEqual(DUE + STAY);
  });

  it('keeps an order given during the stay waiting until the stay is over', () => {
    const start = spread();
    const order: RtAction = { type: 'order', member: 'noah', order: { kind: 'warn', settlement: SETTLEMENT } };
    const during = play(start, DUE + 50).state;
    expect(during.routine.stay).toBe('evening');
    const given = acting(during, order);
    expect(member(given, 'noah').order).toMatchObject({ stage: 'waiting', waits: 'family_home' });
    expect(member(given, 'noah').doing).toBe('worship');
    const end = DUE + STAY;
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
    // the walk to the settlement and back with the warning takes about 1,000 ticks. Given 1,100 ticks
    // before it, as Noah stands at his wood (1,000 until decision 193, which changes where he walks: he is
    // on a way then, and an order given on a way waits for the end of the stretch).
    const s = play(start, DUE - 1100).state;
    expect(member(s, 'noah').where.kind).toBe('place');
    expect(s.routine.stay).toBe('none');
    const given = acting(s, { type: 'order', member: 'noah', order: { kind: 'warn', settlement: SETTLEMENT } });
    expect(member(given, 'noah').order).toMatchObject({ stage: 'waiting', waits: 'back_too_late' });
    const later = play(given, DUE - 1000).state;
    expect(['fell', 'walk_to_work', 'carry', 'walk_to_pile']).toContain(member(later, 'noah').doing);
    const { events, state } = play(given, DUE + STAY + 2);
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick)).toEqual([DUE]);
    expect(member(state, 'noah').order?.stage).toBe('going');
  });

  it('puts the evening off while a member has no way home: nobody is held, work goes on, the seasons count as kept; held at the next `fallow` once the way is open', () => {
    const start = spread();
    const s = play(start, DUE - 700).state;
    // japheth_wife is put in river_bend, which becomes unsafe around her before the family is called:
    // she has no way home. The farmer works on.
    const inside = map.hexes.findIndex((h) => h.region === 'river_bend' && h.terrain === 'plain');
    const cut = withRegions(withMembers(s, { japheth_wife: { where: { kind: 'place', hex: inside }, route: [], role: null, zone: null } }), { river_bend: 'unsafe' });
    const stays = new Set<string>();
    const late = play(cut, DUE + SEASON_TICKS, {}, (before, after) => {
      stays.add(after.routine.stay);
      // Nobody is called or held at home for the evening.
      if (before.tick > DUE - 600) for (const m of after.members) expect(m.why === 'called_home', `${m.id} at ${before.tick}`).toBe(false);
    });
    expect(late.events.filter((e) => e.event.id === 'worship')).toEqual([]);
    expect([...stays]).not.toContain('called');
    expect(late.state.routine.stay).toBe('put_off');
    // Step 21: one rule for a member with no way home (rules section 11): she waits, cut off.
    expect(member(late.state, 'japheth_wife')).toMatchObject({ doing: 'idle', why: 'cut_off' });
    // Work goes on: the fellers and the hewer at their work, not at home.
    for (const id of ['noah', 'shem', 'japheth'] as const) expect(isHome(late.state, id), id).toBe(false);
    // The seasons count as kept meanwhile: the evening is called and put off, not neglected.
    expect(late.state.routine.worshipKept).toBe(true);
    expect(late.state.worshipNeglect).toBe(0);
    // The region is open again at the start of season 12 (sowing): the coming home becomes due at the
    // start of the next `fallow`, season 15, with the evening it was put off with; sowing, tending and
    // the harvest before it are worked.
    const open = patchRt(late.state, { regions: late.state.regions.map((r) => (r.id === 'river_bend' ? { ...r, status: 'safe', changeAt: -1 } : r)) });
    expect(seasonOfTick(open.tick)).toBe('sowing');
    const next = play(open, open.tick + 1).state;
    expect(next.routine).toMatchObject({ stay: 'none', dueSeason: 15, offCalendar: true, evening: PRAYER, worshipKept: true });
    const fields: Record<string, number> = {};
    const { events, state } = play(open, 15 * SEASON_TICKS + STAY + 5, {}, (before, after) => {
      const season = seasonOfTick(before.tick);
      fields[season] = Math.max(fields[season] ?? 0, after.fields.reduce((a, f) => a + (season === 'harvest' ? f.reaped : f.sown), 0));
    });
    expect(events.filter((e) => e.event.id === 'worship').map((e) => [e.tick, e.event.params.format])).toEqual([[15 * SEASON_TICKS, 'prayer']]);
    expect(fields.sowing).toBeGreaterThan(10);
    expect(fields.harvest).toBeGreaterThan(10);
    // After it, the gap rule as built: season 23 is more than four seasons after the stay's end.
    expect(state.routine).toMatchObject({ stay: 'none', dueSeason: 23 });
  });

  it('puts a put-off evening at the start of the next `fallow` that begins at or after the way opens', () => {
    expect([nextFallow(0), nextFallow(3 * SEASON_TICKS), nextFallow(3 * SEASON_TICKS + 1), nextFallow(12 * SEASON_TICKS), nextFallow(26 * SEASON_TICKS - 1), nextFallow(26 * SEASON_TICKS)]).toEqual([3, 3, 7, 15, 27, 27]);
  });

  it('takes the call back when a member loses the way home after it: those at home go back to work at once', () => {
    const start = spread();
    const called = play(start, DUE - 60).state;
    expect(called.routine.stay).toBe('called');
    const waiting = called.members.filter((m) => m.why === 'called_home' && isHome(called, m.id)).map((m) => m.id);
    expect(waiting.length).toBeGreaterThan(0);
    const inside = map.hexes.findIndex((h) => h.region === 'river_bend' && h.terrain === 'plain');
    const cut = withRegions(withMembers(called, { ham_wife: { where: { kind: 'place', hex: inside }, route: [], role: 'farmer' } }), { river_bend: 'unsafe' });
    const after = play(cut, cut.tick + 1).state;
    expect(after.routine.stay).toBe('put_off');
    // The members who waited at home take their roles up again in the same tick (the farmers' fields
    // need nothing in fallow, so ham_wife's own loop is the only one that keeps a member at home).
    for (const id of waiting) expect(member(after, id).why === 'called_home', id).toBe(false);
    const later = play(after, DUE + 200).state;
    expect(later.routine.stay).toBe('put_off');
    expect(later.members.filter((m) => m.doing === 'fell' || m.doing === 'hew').length).toBeGreaterThan(0);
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
  /** A household at work from the start with no evening arranged and rest on: a feller in the far woods, or near home. */
  const later = (far: boolean) => {
    const base = stillRegions(allExplored(newRtGame(SEED)), ['river_bend']);
    return acting(patchRt(base, { stock: { ...base.stock, larder: 5000 } }), { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(far ? farWood : nearWood) });
  };

  it('calls the family home at once when an evening is arranged in year 2, holds it with its rest, and keeps the date in year 3 when it is four seasons or more after', () => {
    // Arranged at the start of season 4 (year 2), the feller near home: held as soon as all eight are
    // home, then rest; the stay ends four seasons or more before season 11, which holds.
    const s = play(later(false), 4 * SEASON_TICKS).state;
    expect(s.routine).toMatchObject({ stay: 'none', worshipKept: false, dueSeason: COMING_HOME_FIRST_SEASON });
    const called = acting(s, { type: 'set_worship', rotation: [PRAYER] });
    expect(called.routine).toMatchObject({ stay: 'called', callDue: s.tick, evening: PRAYER, withRest: true, offCalendar: true, worshipKept: true });
    let home = -1;
    const stays: [number, string][] = [];
    const { events, state } = play(called, s.tick + 1500, {}, (before, after) => {
      if (home < 0 && allHome(after)) home = after.tick;
      if (after.routine.stay !== before.routine.stay) stays.push([before.tick, after.routine.stay]);
    });
    const evening = events.find((e) => e.event.id === 'worship');
    expect(evening?.event.params).toEqual({ format: 'prayer' });
    expect(evening?.tick).toBe(home);
    expect(home - s.tick).toBeLessThanOrEqual(300);
    expect(stays).toEqual([
      [home, 'evening'],
      [home + EVENING_TICKS, 'rest'],
      [home + STAY, 'none'],
    ]);
    expect(DUE - (home + STAY)).toBeGreaterThanOrEqual(COMING_HOME_GAP_SEASONS * SEASON_TICKS);
    expect(state.routine.dueSeason).toBe(COMING_HOME_FIRST_SEASON);
  });

  it('skips the date in year 3 when an evening arranged later ends less than four seasons before it', () => {
    // Arranged at the start of season 7 (year 2's fallow): the stay ends less than four seasons before season 11.
    const s = play(later(false), 7 * SEASON_TICKS).state;
    const { events, state } = play(acting(s, { type: 'set_worship', rotation: [PRAYER] }), NEXT + 20);
    const held = events.filter((e) => e.event.id === 'worship').map((e) => e.tick);
    expect(held).toHaveLength(2);
    expect(held[0]).toBeLessThan(8 * SEASON_TICKS);
    // Season 11 is skipped: the next evening is at season 23.
    expect(held[1]).toBe(NEXT);
    expect(events.some((e) => e.tick >= DUE - 600 && e.tick < DUE + SEASON_TICKS && e.event.id === 'worship')).toBe(false);
    expect(state.routine.dueSeason).toBe(23);
  });

  it('holds an evening that has been called when the arrangement is taken back; the next coming home is for rest alone', () => {
    const start = spread();
    const s = play(start, DUE - 100).state;
    expect(s.routine.stay).toBe('called');
    const back = acting(s, { type: 'set_worship', rotation: [] });
    expect(back.routine.evening).toEqual(PRAYER);
    const { events, state } = play(back, NEXT + REST_TICKS + 10);
    expect(events.filter((e) => e.event.id === 'worship').map((e) => [e.tick, e.event.params.format])).toEqual([[DUE, 'prayer']]);
    // The next one is called and held for rest alone, and worship is neglected from its season.
    expect(state.routine).toMatchObject({ stay: 'none', worshipKept: false, rest: true, dueSeason: 35 });
    expect(state.restNeglect).toBe(0);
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
    expect(s.routine).toMatchObject({ worshipKept: false, rest: false, dueSeason: 35 });
    expect(s.worshipNeglect).toBe(2 * COMING_HOME_SEASONS + 1);
    expect(s.restNeglect).toBe(2 * COMING_HOME_SEASONS + 1);
  });

  it('moves a date long past to the first date after the tick in one step, counted and not looped (the review of step 21)', () => {
    const s = acting(spread([]), { type: 'set_rest', on: false });
    // A date 100 cycles behind the tick, with both off: the next on the same cycle after it, at once.
    const t = (COMING_HOME_FIRST_SEASON + 100 * COMING_HOME_SEASONS) * SEASON_TICKS + 7;
    const late = patchRt(s, { tick: t, routine: { ...s.routine, dueSeason: COMING_HOME_FIRST_SEASON } });
    const r = tick(late);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.routine.dueSeason).toBe(COMING_HOME_FIRST_SEASON + 101 * COMING_HOME_SEASONS);
    // On the date itself it moves one cycle on; a date ahead stays.
    const on = tick(patchRt(late, { tick: (COMING_HOME_FIRST_SEASON + 100 * COMING_HOME_SEASONS) * SEASON_TICKS }));
    expect(on.ok && on.state.routine.dueSeason).toBe(COMING_HOME_FIRST_SEASON + 101 * COMING_HOME_SEASONS);
    const ahead = tick(patchRt(late, { tick: COMING_HOME_FIRST_SEASON * SEASON_TICKS - 1 }));
    expect(ahead.ok && ahead.state.routine.dueSeason).toBe(COMING_HOME_FIRST_SEASON);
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

describe('rules section 7: an evening arranged later, with a member far away', () => {
  it('is held when the last one is home, and the date after it skipped when that falls less than four seasons later', () => {
    // Arranged at the start of season 6 with the feller in the far woods: he is home about 680 ticks
    // later, so the stay ends less than four seasons before season 11, which is skipped. (Season 4
    // until decision 192: with a season of 600 ticks a stay begun then ends more than four seasons
    // before season 11.)
    const base = stillRegions(allExplored(newRtGame(SEED)), ['river_bend']);
    const s = play(acting(patchRt(base, { stock: { ...base.stock, larder: 5000 } }), { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(farWood) }), 6 * SEASON_TICKS).state;
    let home = -1;
    const { events, state } = play(acting(s, { type: 'set_worship', rotation: [PRAYER] }), s.tick + 1200, {}, (_, after) => {
      if (home < 0 && allHome(after)) home = after.tick;
    });
    expect(events.find((e) => e.event.id === 'worship')?.tick).toBe(home);
    expect(DUE - (home + STAY)).toBeLessThan(COMING_HOME_GAP_SEASONS * SEASON_TICKS);
    expect(state.routine.dueSeason).toBe(23);
  });
});

/** A careful new game as it starts (the lead's test of 2026-12-08): nothing held up by the test. */
function carefulGame(seed: number): RtState {
  const s = newRtGame(seed);
  const woods = map.forests.filter((h) => s.explored[h] === 1 && map.hexes[h]?.region === 'home_valley');
  return acting(
    s,
    { type: 'set_worship', rotation: [ACCOUNT, PRAYER] },
    { type: 'set_role', member: 'ham', role: 'farmer' },
    { type: 'set_role', member: 'ham_wife', role: 'farmer' },
    { type: 'set_role', member: 'japheth_wife', role: 'farmer' },
    { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(woods[0] as number) },
    { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(woods[woods.length - 1] as number) },
    { type: 'set_role', member: 'noah_wife', role: 'hauler' },
    { type: 'set_role', member: 'shem_wife', role: 'hauler' },
    { type: 'set_role', member: 'japheth', role: 'hewer' },
  );
}

/** What was sown at the end of each sowing season, and the larder's lowest value with its tick. */
function sowingAndLarder(): { sown: number[]; lowest: { larder: number; tick: number }; each: (before: RtState, after: RtState) => void } {
  const sown: number[] = [];
  const lowest = { larder: Infinity, tick: -1 };
  return {
    sown,
    lowest,
    each: (before, after) => {
      if (seasonOfTick(before.tick) === 'sowing' && before.tick % SEASON_TICKS === SEASON_TICKS - 1) sown.push(after.fields.reduce((a, f) => a + f.sown, 0));
      if (after.stock.larder < lowest.larder) {
        lowest.larder = after.stock.larder;
        lowest.tick = after.tick;
      }
    },
  };
}

describe('rules sections 7 and 8 (the lead’s reading of 2026-12-08): a careful new game does not starve', () => {
  it('sows every year and is fed for twelve years from newRtGame, nothing held up by the test', () => {
    // Seed 1, a new game as it starts: before the first tick an evening in two formats is arranged
    // (held at once, with no rest stay), rest days stay on; three farmers in the household's fields
    // from tick 0, two fellers in the home valley's woods, two haulers, a hewer. Nothing else.
    // Measured: no failure; something sown in each of the twelve sowing seasons (15.6 in year 1, the
    // evening of the start taking the first 120 ticks of it; 20 to 38 after); the larder's lowest
    // value 14.88, at the end of season 13 (the growing season of year 4, before its harvest), after
    // the meal and the spoilage. (Step 20 measured 10.95 at the end of year 3; since step 21 a farmer
    // sets out only for work that can begin before the season ends, and decides anew at a season's
    // first tick, so that the tending is no longer missed: 18.42 at the end of season 5.) Step 22 moved
    // the lowest value: the crop left bundled at the fields when the family was called home from the
    // harvest of year 3 is no longer fetched first thing in the next sowing, which sowed about 23 then and
    // sows about 29 now, but carried home in year 4's harvest, so the larder holds less until then; at the
    // end of every year from year 4 on it holds more than before. Decision 192 (a season of 600 ticks,
    // walking as it was) moved it again (14.88 at the end of season 13 before): sown 22.8 in year 1 and
    // 33 to 40 after; the larder's lowest value 28.22, at the end of season 5 (the growing season of
    // year 2, before its harvest). The balance of step 22b (farming 1.5 times as fast) and the lines of
    // decision 193 moved it again: sown 34.1 in year 1 and 44.9 to 56.2 after; the larder's lowest value
    // 34.92, at the end of season 1 (the growing season of year 1, before its first harvest). Balance
    // pass 4 put farming back at tier 1's rate: sown 22.8 in year 1 and 33.0 to 40 after; the larder's
    // lowest value 27.25, at the end of season 5 (the growing season of year 2, before its harvest).
    const m = sowingAndLarder();
    const { state, events } = play(carefulGame(1), 48 * SEASON_TICKS, {}, m.each);
    expect(state.tick).toBe(48 * SEASON_TICKS);
    expect(m.sown).toHaveLength(12);
    for (const [k, n] of m.sown.entries()) expect(n, `year ${k + 1}`).toBeGreaterThan(10);
    expect(m.lowest.larder).toBeCloseTo(27.25, 2);
    expect(m.lowest.tick).toBe(6 * SEASON_TICKS);
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick / SEASON_TICKS)).toEqual([0, 11, 23, 35, 47]);
  });

  it.each([2, 3, 5, 12, 37, 2968])('is fed and sows every year on seed %i too, every alert answered as a careful player does', (seed) => {
    // Every alert answered as a careful player does (until decisions 192 and 194 none was, and none had
    // to be: since then an alert can find shem in the lower river, as on seed 20 below; with a season of
    // 300 ticks, decision 194 moved seed 5's lower river to come under threat at the end of season 25
    // while Shem felled in it, which left unanswered ended in `member_in_danger` at tick 8399).
    const m = sowingAndLarder();
    const { state } = playCareful(carefulGame(seed), 48 * SEASON_TICKS, m.each);
    expect(state.tick).toBe(48 * SEASON_TICKS);
    for (const [k, n] of m.sown.entries()) expect(n, `year ${k + 1}`).toBeGreaterThan(10);
    expect(m.lowest.larder).toBeGreaterThan(10);
  });

  it('seed 20: the alert at the end of season 12 concerns shem, whose wood reaches into the lower river; left there, he is inside when it becomes unsafe, and the season fails', () => {
    // Step 21 replaces step 20's stand-in (which let him stand there, cut off): the safety check. Until
    // decision 192 this was seed 7, whose alert of season 19 concerned shem too; with a season of 600
    // ticks, the balance of step 22b and the lines of decision 193 that run no longer comes about, and
    // seed 20's does (seed 12's at season 5 between decisions 192 and 193).
    let s = carefulGame(20);
    let alert: RtEvent | null = null;
    for (;;) {
      const r = tick(s);
      if (!r.ok) {
        expect(s.tick).toBe(lastTickOf(14));
        expect(r.failure).toEqual({ id: 'member_in_danger', params: { member: 'shem', region: 'lower_river', count: 1 } });
        break;
      }
      alert = r.events.find((e) => e.id === 'region_threatened' && e.params.region === 'lower_river') ?? alert;
      if (s.tick === lastTickOf(12)) expect(r.state.alerts.find((a) => a.region === 'lower_river')?.members).toContain('shem');
      s = r.state;
      expect(s.tick).toBeLessThan(15 * SEASON_TICKS);
    }
    expect(alert).toEqual({ id: 'region_threatened', params: { region: 'lower_river', concerns: true } });
  });

  it('seed 20: recalled at the alert, shem is home before the lower river becomes unsafe; given his zone again, he works its land outside the river and never goes in; the evenings are held on the calendar; fed for twelve years', () => {
    // Seed 7 until decision 193 (its alert of season 19 no longer concerns shem); seed 20 is the run of
    // the test above, answered as a careful player does.
    const m = sowingAndLarder();
    /** The first season in which the lower river is safe again. */
    const SAFE = 17;
    const stays: [number, string, number][] = [];
    const events: { tick: number; id: string; region: unknown }[] = [];
    let home = -1;
    let ended = -1;
    let inside = 0;
    let left = true;
    const { state } = playCareful(carefulGame(20), 48 * SEASON_TICKS, (before, after, told) => {
      m.each(before, after);
      if (after.routine.stay !== before.routine.stay) stays.push([before.tick, after.routine.stay, after.routine.dueSeason]);
      for (const e of told) if (e.id === 'worship' || (e.id.startsWith('region_') && e.params.region === 'lower_river')) events.push({ tick: before.tick, id: e.id, region: e.params.region });
      const shem = after.members.find((x) => x.id === 'shem');
      if (home < 0 && shem?.recall && isHome(after, 'shem')) home = before.tick;
      if (home >= 0 && ended < 0 && !shem?.recall) ended = before.tick;
      const region = map.hexes[hexOfMember(shem as RtMember)]?.region;
      if (region === 'lower_river' && before.tick >= 13 * SEASON_TICKS && before.tick < SAFE * SEASON_TICKS) inside++;
      if (region === 'lower_river' && home >= 0 && before.tick < SAFE * SEASON_TICKS) left = false;
    });
    // Measured: recalled at the first tick of season 13, he is home 172 ticks later (17 seconds), long
    // before the end of season 14 (seed 7: recalled at the first tick of season 20, home 172 ticks
    // later). At the next season's start the careful player gives him his role and zone again: that
    // ends the recall at once, and he works the zone's land in the home valley; the lower river is
    // closed to him until it is safe again at the end of season 16. Nobody is cut off, so the comings
    // home of seasons 11 and 23 are called and held on their dates, and the next is the calendar's 35.
    // He was in the lower river when the alert came, and left it within 52 ticks of the recall.
    expect(home).toBe(13 * SEASON_TICKS + 172);
    expect(inside).toBe(52);
    expect(left).toBe(true);
    expect(ended).toBe(14 * SEASON_TICKS);
    expect(events.filter((e) => e.tick < 30 * SEASON_TICKS)).toEqual([
      { tick: 0, id: 'worship', region: undefined },
      { tick: 11 * SEASON_TICKS, id: 'worship', region: undefined },
      { tick: lastTickOf(12), id: 'region_threatened', region: 'lower_river' },
      { tick: lastTickOf(14), id: 'region_unsafe', region: 'lower_river' },
      { tick: lastTickOf(SAFE - 1), id: 'region_safe', region: 'lower_river' },
      { tick: 23 * SEASON_TICKS, id: 'worship', region: undefined },
    ]);
    // Called 50 ticks before the date (300 before with a season of 300 ticks, when a member stood farther off).
    expect(stays.filter(([t]) => t > 20 * SEASON_TICKS && t < 30 * SEASON_TICKS)).toEqual([
      [23 * SEASON_TICKS - 50, 'called', 23],
      [23 * SEASON_TICKS, 'evening', 23],
      [23 * SEASON_TICKS + EVENING_TICKS, 'rest', 23],
      [23 * SEASON_TICKS + EVENING_TICKS + REST_TICKS, 'none', 35],
    ]);
    expect(state.tick).toBe(48 * SEASON_TICKS);
    expect(m.sown).toHaveLength(12);
    for (const [k, n] of m.sown.entries()) expect(n, `year ${k + 1}`).toBeGreaterThan(10);
    // 18.42 before step 22, 14.88 before decision 192, 28.22 before the balance of step 22b, 34.92
    // before balance pass 4; as on seed 1 (the larder's lowest value comes before the alert).
    expect(m.lowest.larder).toBeCloseTo(27.25, 2);
  });
});

describe('rules section 7 (the lead’s decision of 2026-12-08): rest counted by its switch, season by season', () => {
  it('counts a season as rest kept when rest days are on at its end, and as neglected by the run when they are off', () => {
    let s = acting(spread(), { type: 'set_rest', on: false });
    s = play(s, 2 * SEASON_TICKS).state;
    expect(s.restNeglect).toBe(2);
    // Turned on again: the next season's end counts it kept, long before any coming home.
    s = acting(s, { type: 'set_rest', on: true });
    s = play(s, 3 * SEASON_TICKS).state;
    expect(s.restNeglect).toBe(0);
    expect(s.routine.stay).toBe('none');
    // Off again in the middle of a season: neglected at its end, the run starting anew.
    s = play(acting(play(s, 3 * SEASON_TICKS + 150).state, { type: 'set_rest', on: false }), 4 * SEASON_TICKS).state;
    expect(s.restNeglect).toBe(1);
  });
});

describe('rules section 7 (the lead’s decision of 2026-12-08): rest that is taken counts', () => {
  /**
   * restNeglect after each season's end, restNeglected after each tick, and the stay's changes (an
   * action's own change recorded at its tick). With `hold`, unity is held up at each season's start
   * (for a run without an evening, which is about rest).
   *
   * restNeglected is read from the state each tick, as the view copies it (view.ts `routineView`:
   * `restNeglected: !(r.restKept === null ? r.rest : r.restKept)`, `r` the state's routine): a whole view
   * every tick costs more than the course itself. The view is asked at every season's end and at the
   * course's end, and must show the same.
   */
  function restCourse(start: RtState, until: number, actions: Readonly<Record<number, readonly RtAction[]>> = {}, hold = false) {
    const ends: number[] = [];
    const neglected: boolean[] = [];
    const stays: [number, string][] = [];
    const events: { tick: number; event: RtEvent }[] = [];
    let s = start;
    while (s.tick < until) {
      if (hold && s.tick % SEASON_TICKS === 0) s = patchRt(s, { unity: 100 });
      const was = s.routine.stay;
      if (actions[s.tick]) s = acting(s, ...(actions[s.tick] as RtAction[]));
      if (s.routine.stay !== was) stays.push([s.tick, s.routine.stay]);
      const before = s;
      const r = play(s, s.tick + 1);
      events.push(...r.events);
      s = r.state;
      neglected[s.tick] = !(s.routine.restKept === null ? s.routine.rest : s.routine.restKept);
      if (before.tick % SEASON_TICKS === SEASON_TICKS - 1) {
        ends.push(s.restNeglect);
        expect(view(s).routine.restNeglected, `tick ${s.tick}`).toBe(neglected[s.tick]);
      }
      if (s.routine.stay !== before.routine.stay) stays.push([before.tick, s.routine.stay]);
    }
    // The view shows what the course read from the state.
    expect(view(s).routine.restNeglected).toBe(neglected[s.tick]);
    return { state: s, events, ends, neglected, stays };
  }

  it('closes the toggle: rest switched off during every evening and on again after counts as neglected from the first such stay, and the rest is taken after all', () => {
    // The reviewer's toggle over forty seasons: rest off during each evening on the calendar (seasons
    // 11, 23 and 35), on again at the start of the next season. Each stay ends without its rest:
    // rest is neglected from its season (season 11's end counts neglected), and the view says so.
    // Turned on again while neglected, rest calls the family home at once for the rest alone: rest
    // counts as kept from the end of that rest (the lead's decision of 2026-12-08, third review of step
    // 20: never from its beginning), here in season 13. So no rest is skipped without a loss.
    const actions: Record<number, RtAction[]> = {};
    for (const due of [DUE, NEXT, NEXT + COMING_HOME_SEASONS * SEASON_TICKS]) {
      actions[due + 10] = [{ type: 'set_rest', on: false }];
      actions[due + SEASON_TICKS] = [{ type: 'set_rest', on: true }];
    }
    const { ends, neglected, stays, events } = restCourse(spread(), 40 * SEASON_TICKS, actions);
    // Kept until the first such stay (seasons 0 to 10), neglected at the end of its season.
    expect(ends.slice(0, 11)).toEqual(Array(11).fill(0));
    expect(ends[11]).toBe(1);
    expect(neglected[DUE + EVENING_TICKS + 1]).toBe(true);
    expect(neglected[DUE - 1]).toBe(false);
    // The stay of season 11 ended after its evening; rest on again at season 12's start called the family for the rest alone.
    expect(stays.filter(([t]) => t >= DUE && t < DUE + 3 * SEASON_TICKS).map(([, x]) => x)).toEqual(['evening', 'none', 'called', 'rest', 'none']);
    expect(stays.find(([t, x]) => t > DUE && x === 'called')?.[0]).toBe(DUE + SEASON_TICKS);
    const rested = stays.find(([t, x]) => t > DUE + SEASON_TICKS && x === 'rest')?.[0] as number;
    const restEnd = stays.find(([t, x]) => t > rested && x === 'none')?.[0] as number;
    expect(Math.floor(rested / SEASON_TICKS)).toBe(12);
    expect(restEnd - rested).toBe(REST_TICKS);
    expect(Math.floor(restEnd / SEASON_TICKS)).toBe(13);
    // Still neglected while the rest is under way; kept from its end.
    expect([ends[12], ends[13]]).toEqual([2, 0]);
    expect(neglected[rested + 1]).toBe(true);
    expect(neglected[restEnd + 1]).toBe(false);
    // The rest alone holds no evening.
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick)).toEqual([0, DUE, NEXT, NEXT + COMING_HOME_SEASONS * SEASON_TICKS]);
    // At each of the three stays the same: neglected at the end of its season and the next, kept from the rest's end.
    expect([ends[23], ends[24], ends[25], ends[35], ends[36], ends[37]]).toEqual([1, 2, 0, 1, 2, 0]);
  });

  it('counts the stay without its rest as neglected when rest days are off through a calendar date with an evening arranged', () => {
    // The first stay (season 11) had its whole rest: kept, also through season 22 though the switch is
    // off from 100 ticks before season 23. The stay of season 23 is held without its rest: neglected
    // from season 23, by the run.
    const { ends, neglected, events } = restCourse(spread(), 26 * SEASON_TICKS, { [NEXT - 100]: [{ type: 'set_rest', on: false }] });
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick)).toEqual([0, DUE, NEXT]);
    expect(ends[22]).toBe(0);
    expect([ends[23], ends[24], ends[25]]).toEqual([1, 2, 3]);
    expect(neglected[NEXT - 50]).toBe(false);
    expect(neglected[NEXT + EVENING_TICKS + 1]).toBe(true);
  });

  it('counts rest as neglected from the season a coming home would have been due with both off, and calls the family for a rest when it is turned on again', () => {
    // No evening; rest on: the rest alone in season 11 (kept). Rest off ten ticks before season 23, after
    // the call (until decision 192 a hundred ticks before; with a season of 600 ticks the call came 50
    // ticks before the date, and since decision 193 735 ticks before it): nobody is called at its start,
    // and rest is neglected from season 23. Turned on at the start of season 25: the family is called
    // at once for the rest alone, held when the far feller is home (in season 26), and the season in
    // which it is held counts as kept.
    const { ends, stays, state } = restCourse(spread([]), 28 * SEASON_TICKS, { [NEXT - 10]: [{ type: 'set_rest', on: false }], [25 * SEASON_TICKS]: [{ type: 'set_rest', on: true }] }, true);
    expect(ends[22]).toBe(0);
    expect([ends[23], ends[24]]).toEqual([1, 2]);
    // The rest alone was called for season 23 already; switching rest off ten ticks before took the call back, and no stay was held.
    const around = stays.filter(([t]) => t >= NEXT - 2 * SEASON_TICKS && t < 25 * SEASON_TICKS);
    expect(around.map(([, x]) => x)).toEqual(['called', 'none']);
    expect(around[1]?.[0]).toBe(NEXT - 10);
    const after = stays.filter(([t]) => t >= 25 * SEASON_TICKS);
    expect(after.map(([, x]) => x)).toEqual(['called', 'rest', 'none']);
    expect(after[0]?.[0]).toBe(25 * SEASON_TICKS);
    const held = Math.floor((after[1]?.[0] as number) / SEASON_TICKS);
    for (let k = 23; k < held; k++) expect(ends[k], `season ${k}`).toBeGreaterThan(0);
    expect(ends[held]).toBe(0);
    // The rest alone was off the calendar: the next date, 35, is far enough off and holds.
    expect(state.routine.dueSeason).toBe(35);
  });

  it('counts at the start by the switch, until the first coming home', () => {
    const { ends } = restCourse(spread(), 4 * SEASON_TICKS, { [SEASON_TICKS]: [{ type: 'set_rest', on: false }], [3 * SEASON_TICKS]: [{ type: 'set_rest', on: true }] });
    expect(ends).toEqual([0, 1, 2, 0]);
  });

  it('cannot dodge the evening by taking the arrangement back after the call: it is held, every time', () => {
    // The evening's own toggle: the rotation emptied as each coming home is called, set again after
    // the stay. Each evening is held, and the evening counts as kept throughout.
    const actions: Record<number, RtAction[]> = {};
    for (const due of [DUE, NEXT]) {
      actions[due - 100] = [{ type: 'set_worship', rotation: [] }];
      actions[due + STAY + 10] = [{ type: 'set_worship', rotation: [ACCOUNT, PRAYER] }];
    }
    let neglect = 0;
    const { events } = play(spread(), NEXT + STAY + 100, actions, (_, after) => {
      neglect = Math.max(neglect, after.worshipNeglect);
    });
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick)).toEqual([0, DUE, NEXT]);
    expect(neglect).toBe(0);
  });
});

describe('rules section 7 (the lead’s decision of 2026-12-08, third review of step 20): a coming home and an errand that overran its date', () => {
  it('is called on its date: the others come home and wait, the stay is held when the last of the eight is home, and the next date stays the calendar’s', () => {
    // shem_wife (no role) is sent to warn at settlement 309 1368 ticks before the due moment, so that
    // she would be home exactly at it. While she warns there, the lower river is closed: her way home
    // takes 49 ticks more. The date does not move: the family is called for it (the farthest sets off
    // 259 ticks before; 259 with a season of 300 ticks too, 250 between decisions 192 and 193, as the
    // household stood elsewhere), waits at home for her, and the evening is held when she is home, 49
    // ticks late.
    // Step 20 moved such a coming home to the next `fallow`, a year on; that was the dodge.
    const base = stillRegions(allExplored(newRtGame(SEED)), ['river_bend', 'lower_river', 'far_uplands']);
    let s = acting(
      patchRt(base, { stock: { ...base.stock, larder: 5000 } }),
      { type: 'set_worship', rotation: [ACCOUNT, PRAYER] },
      { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(nearWood) },
      { type: 'set_role', member: 'ham_wife', role: 'farmer' },
    );
    s = acting(play(s, DUE - 1368).state, { type: 'order', member: 'shem_wife', order: { kind: 'warn', settlement: 309 } });
    expect(member(s, 'shem_wife').order?.stage).toBe('going');
    s = runUntil(s, (x) => member(x, 'shem_wife').order?.stage === 'there');
    s = withRegions(s, { lower_river: 'unsafe' });
    let home = -1;
    const stays: [number, string, number][] = [];
    const ends: number[] = [];
    /** The ticks after the due moment at which everybody but her was at home, and those at which somebody else was not. */
    const waited: number[] = [];
    const { events, state } = play(s, NEXT + STAY + 5, {}, (before, after) => {
      if (home < 0 && member(after, 'shem_wife').order === null) home = after.tick;
      if (after.routine.stay !== before.routine.stay) stays.push([before.tick, after.routine.stay, after.routine.dueSeason]);
      if (before.tick % SEASON_TICKS === SEASON_TICKS - 1) ends[Math.floor(before.tick / SEASON_TICKS)] = after.restNeglect;
      if (home < 0 && after.tick > DUE) waited.push(after.members.every((x) => x.id === 'shem_wife' || isHome(after, x.id)) ? after.tick : -after.tick);
    });
    expect(home).toBe(DUE + 49);
    // Everybody but her is home and waits from the due moment until she is.
    expect(waited).toEqual(Array.from({ length: 48 }, (_, k) => DUE + 1 + k));
    expect(stays.slice(0, 4)).toEqual([
      [DUE - 259, 'called', 11],
      [home, 'evening', 11],
      [home + EVENING_TICKS, 'rest', 11],
      [home + STAY, 'none', 23],
    ]);
    expect(events.filter((e) => e.event.id === 'worship').map((e) => e.tick)).toEqual([home, NEXT]);
    // The evening counts as kept from its call. The stay waited for her and its rest ended in season
    // 12: season 11 counts rest as it did before the date (by the switch, on: kept), season 12 as kept
    // from the whole rest (rule G, alike at every date: the lead's decision of 2026-12-08).
    expect(state.worshipNeglect).toBe(0);
    expect([ends[10], ends[11], ends[12]]).toEqual([0, 0, 0]);
  });
});
