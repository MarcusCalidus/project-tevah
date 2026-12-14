import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { act } from '../../../../src/sim/rt/act.ts';
import { rtEngine } from '../../../../src/sim/rt/index.ts';
import { comfortCost, eveningCost, restCost } from '../../../../src/sim/rt/staycost.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { deepFreeze } from '../../../../src/sim/world.ts';
import { ACCOUNT, acting, LONG_PLAY_MS, patchRt } from './helpers.ts';
import { hiddenMoved } from './hidden-moved.ts';
import { prepared, ticks } from './stay-cases.ts';
import { referenceRestCost, restCases } from './stay-rest-cases.ts';
import type { PinnedRest } from './stay-rest-cases.ts';

/*
 * Step 22i (decision 234): what switching the rest days on would cost, answered as the evening's and
 * comfort's stay is (staycost.ts `restCost`). stay-rest-pinned.json was recorded by the plain reference
 * of stay-rest-cases.ts (`referenceRestCost`: the play with and without the stay run in full, nothing
 * kept), never by `restCost`; record it again only for an intended change of the answer, and name that
 * change in the commit. Recorded again in the review of step 22i: the four states of a coming home
 * under way that told null now tell what the rest adds, and 70 states of a coming home under way or
 * waiting were added; the other 56 answers are as before. The pin of the evening and comfort (stay-pinned.test.ts) is not touched.
 */

const pinned = JSON.parse(readFileSync(new URL('./stay-rest-pinned.json', import.meta.url), 'utf8')) as PinnedRest[];
const fresh = (text: string): RtState => deepFreeze(JSON.parse(text) as RtState);

describe('decision 234: what switching the rest days on would cost', () => {
  const cases = restCases();

  it('the pinned states are those of the record: rest neglected in sowing, growing, harvest and fallow, with an evening arranged and without, an errand under way, and a coming home under way or waiting', () => {
    expect(cases.map((c) => c.name)).toEqual(pinned.map((p) => p.name));
    expect(cases).toHaveLength(130);
    const kindOf = (name: string): string => name.replace(/^rest \d+ /, '').replace(/ @\d+$/, '');
    expect([...new Set(cases.map((c) => kindOf(c.name)))].sort()).toEqual(['at the evening', 'call waiting', 'coming home', 'errand', 'evening', 'evening put off', 'no evening']);
    const seasons = new Set(cases.map((c) => Math.floor(c.state.tick / 600) % 4));
    expect([...seasons].sort()).toEqual([0, 1, 2, 3]);
    // At least ten states of a coming home under way or waiting in each season.
    for (const season of [0, 1, 2, 3]) {
      const held = cases.filter((c) => Math.floor(c.state.tick / 600) % 4 === season && ['at the evening', 'call waiting', 'coming home', 'evening put off'].includes(kindOf(c.name)));
      expect(held.length, `season ${season}`).toBeGreaterThanOrEqual(10);
    }
    for (const c of cases) expect(c.state.routine.rest, c.name).toBe(false);
    // Answers of each kind are pinned: a sowing under way and to come, tending and a harvest, and for a coming home under way.
    const told = pinned.filter((p) => p.rest !== null);
    expect(told.length).toBeGreaterThanOrEqual(30);
    expect(told.some((p) => p.rest?.sowing?.when === 'this')).toBe(true);
    expect(told.some((p) => p.rest?.sowing?.when === 'next')).toBe(true);
    expect(told.some((p) => p.rest?.tending !== null)).toBe(true);
    expect(told.some((p) => p.rest?.harvest !== null)).toBe(true);
    expect(told.filter((p) => /(coming home|at the evening) @/.test(p.name)).length).toBeGreaterThanOrEqual(10);
  });

  it('the plain reference still gives the pinned answers', { timeout: LONG_PLAY_MS }, () => {
    cases.forEach((c, i) => expect(referenceRestCost(c.state), c.name).toEqual((pinned[i] as PinnedRest).rest));
  });

  it('restCost gives the pinned answers on sealed copies, asked before and after the evening and comfort, and on plain copies; the state is not changed', { timeout: LONG_PLAY_MS }, () => {
    cases.forEach((c, i) => {
      const want = (pinned[i] as PinnedRest).rest;
      const text = JSON.stringify(c.state);
      // Rest first, then the evening and comfort, which share its play without the stay.
      const a = fresh(text);
      expect(restCost(a), `${c.name}: rest first`).toEqual(want);
      const evening = eveningCost(a, [ACCOUNT]);
      const comfort = comfortCost(a);
      // The evening and comfort first, then rest.
      const b = fresh(text);
      expect(eveningCost(b, [ACCOUNT]), `${c.name}: evening, both orders`).toEqual(evening);
      expect(comfortCost(b), `${c.name}: comfort, both orders`).toEqual(comfort);
      expect(restCost(b), `${c.name}: rest after the evening and comfort`).toEqual(want);
      expect(restCost(b), `${c.name}: rest asked again`).toEqual(want);
      // The evening and comfort as they are asked alone, on a plain copy (nothing kept).
      if (i % 4 === 0) {
        expect(restCost(JSON.parse(text) as RtState), `${c.name}: rest, plain`).toEqual(want);
        expect(eveningCost(JSON.parse(text) as RtState, [ACCOUNT]), `${c.name}: evening, plain`).toEqual(evening);
        expect(comfortCost(JSON.parse(text) as RtState), `${c.name}: comfort, plain`).toEqual(comfort);
      }
      expect(JSON.stringify(c.state)).toBe(text);
    });
  });

  it('it answers only where the switch changes the stay: a rest alone called, or rest added to a coming home under way or waiting', () => {
    for (const c of cases) {
      const r = act(c.state, { type: 'set_rest', on: true });
      if (!r.ok) throw new Error(c.name);
      const before = c.state.routine;
      const after = r.state.routine;
      const calls = after.restAlone;
      const adds = !calls && (((before.stay === 'called' || before.stay === 'gathered' || before.stay === 'put_off' || before.stay === 'evening') && after.withRest && !before.withRest) || (before.stay === 'none' && (before.evening !== null || before.atOnce)));
      // A coming home called for tick 0 (the date made due in the first season) is the first evening, which keeps no rest whatever the switch.
      if (/(coming home|at the evening|call waiting|evening put off) @/.test(c.name)) expect([calls, adds], c.name).toEqual([false, before.callDue !== 0]);
      else {
        // With rest neglected and no stay under way or waiting the switch always calls: at once, or (an errand under way) when it is over.
        expect(calls, c.name).toBe(true);
        expect(after.stay === 'called' || after.atOnce, c.name).toBe(true);
        if (c.name.includes('errand')) expect(after.atOnce, c.name).toBe(true);
      }
      if (!calls && !adds) expect(restCost(c.state), c.name).toBeNull();
    }
  });

  it('a coming home under way: the rest told only where the same stay without it does not cost that kind of work in that season', () => {
    // At the evening in a growing season: the stay without its rest costs no tending, with it the tending of this season.
    const growing = cases.find((c) => c.name === 'rest 1 at the evening @706');
    if (!growing) throw new Error('case');
    expect(restCost(growing.state)?.tending).toMatchObject({ when: 'this', season: 'growing' });
    // Late in fallow the stay without its rest already keeps the family from the next sowing: nothing is told beyond it.
    const fallow = cases.find((c) => c.name === 'rest 1 coming home @2391');
    if (!fallow) throw new Error('case');
    expect(restCost(fallow.state)).toBeNull();
  });

  it('null where switching on changes nothing: the rest days on already, rest not neglected with no coming home, before the first date, or the first evening of a campaign', () => {
    const neglected = cases.filter((c) => restCost(c.state) !== null);
    expect(neglected.length).toBeGreaterThan(0);
    for (const c of neglected) expect(restCost(patchRt(c.state, { routine: { ...c.state.routine, rest: true } })), `${c.name}: on already`).toBeNull();
    for (const c of neglected.filter((x) => x.state.routine.stay === 'none' && x.state.routine.evening === null && !x.state.routine.atOnce)) {
      expect(restCost(patchRt(c.state, { routine: { ...c.state.routine, restKept: true } })), `${c.name}: kept`).toBeNull();
      expect(restCost(patchRt(c.state, { routine: { ...c.state.routine, restKept: null } })), `${c.name}: before the first date`).toBeNull();
    }
    // A prepared start with rest days switched off before any date: switching them on again calls nobody.
    const off = act(ticks(prepared(1, true, false), 450) as RtState, { type: 'set_rest', on: false });
    if (!off.ok) throw new Error('set_rest');
    expect(off.state.routine.restKept).toBeNull();
    expect(restCost(off.state)).toBeNull();
    // The first evening of a campaign keeps no rest whatever the switch.
    const start = acting(prepared(1, true, true), { type: 'set_rest', on: false }, { type: 'set_worship', rotation: [ACCOUNT] });
    expect([start.routine.stay, start.routine.callDue]).toEqual(['called', 0]);
    expect(restCost(start)).toBeNull();
  });

  for (const [part, from, to] of [
    ['the first 60 cases', 0, 60],
    ['the cases of a coming home under way or waiting', 60, 130],
  ] as const) {
    it(`tells nothing hidden (rules section 17): the same answer with every hidden value moved inside its word, ${part}`, { timeout: 4 * LONG_PLAY_MS }, () => {
      let compared = 0;
      cases.slice(from, to).forEach((c, i) => {
        const want = (pinned[from + i] as PinnedRest).rest;
        for (const [name, moved] of hiddenMoved(c.state)) {
          compared++;
          expect(restCost(moved), `${c.name}: ${name}`).toEqual(want);
        }
      });
      expect(compared).toBe((to - from) * 11);
    });
  }

  it('is exported through rtEngine, and its answer is frozen plain data that survives a JSON round trip', () => {
    expect(rtEngine.restCost).toBe(restCost);
    const c = cases.find((x) => (pinned.find((p) => p.name === x.name) as PinnedRest).rest !== null);
    if (!c) throw new Error('no answer');
    const answer = rtEngine.restCost(fresh(JSON.stringify(c.state)));
    expect(answer).not.toBeNull();
    expect(Object.isFrozen(answer)).toBe(true);
    expect(JSON.parse(JSON.stringify(answer))).toEqual(answer);
  });
});
