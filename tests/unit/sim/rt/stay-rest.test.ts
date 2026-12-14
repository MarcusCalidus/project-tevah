import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { act } from '../../../../src/sim/rt/act.ts';
import { rtEngine } from '../../../../src/sim/rt/index.ts';
import { comfortCost, eveningCost, restCost } from '../../../../src/sim/rt/staycost.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { deepFreeze } from '../../../../src/sim/world.ts';
import { ACCOUNT, LONG_PLAY_MS, patchRt } from './helpers.ts';
import { prepared, ticks } from './stay-cases.ts';
import { referenceRestCost, restCases } from './stay-rest-cases.ts';
import type { PinnedRest } from './stay-rest-cases.ts';

/*
 * Step 22i (decision 234): what switching the rest days on would cost, answered as the evening's and
 * comfort's stay is (staycost.ts `restCost`). stay-rest-pinned.json was recorded by the plain reference
 * of stay-rest-cases.ts (`referenceRestCost`: the play with and without the stay run in full, nothing
 * kept), never by `restCost`; record it again only for an intended change of the answer, and name that
 * change in the commit. The pin of the evening and comfort (stay-pinned.test.ts) is not touched.
 */

const pinned = JSON.parse(readFileSync(new URL('./stay-rest-pinned.json', import.meta.url), 'utf8')) as PinnedRest[];
const fresh = (text: string): RtState => deepFreeze(JSON.parse(text) as RtState);

describe('decision 234: what switching the rest days on would cost', () => {
  const cases = restCases();

  it('the pinned states are those of the record: rest neglected in sowing, growing, harvest and fallow, with an evening arranged and without, a coming home and an errand under way', () => {
    expect(cases.map((c) => c.name)).toEqual(pinned.map((p) => p.name));
    expect(cases).toHaveLength(60);
    const kinds = new Set(cases.map((c) => c.name.replace(/^rest \d+ /, '').replace(/ @\d+$/, '')));
    expect([...kinds].sort()).toEqual(['coming home', 'errand', 'evening', 'no evening']);
    const seasons = new Set(cases.map((c) => Math.floor(c.state.tick / 600) % 4));
    expect([...seasons].sort()).toEqual([0, 1, 2, 3]);
    for (const c of cases) {
      expect(c.state.routine.rest, c.name).toBe(false);
      expect(c.state.routine.restKept, c.name).toBe(false);
    }
    // Answers of each kind are pinned: a sowing under way and to come, tending and a harvest to come.
    const told = pinned.filter((p) => p.rest !== null);
    expect(told.length).toBeGreaterThanOrEqual(16);
    expect(told.some((p) => p.rest?.sowing?.when === 'this')).toBe(true);
    expect(told.some((p) => p.rest?.sowing?.when === 'next')).toBe(true);
    expect(told.some((p) => p.rest?.tending !== null)).toBe(true);
    expect(told.some((p) => p.rest?.harvest !== null)).toBe(true);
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

  it('it answers only where the switch calls the family home for a rest alone (rules section 7): never for a coming home already under way', () => {
    for (const c of cases) {
      const r = act(c.state, { type: 'set_rest', on: true });
      if (!r.ok) throw new Error(c.name);
      const calls = r.state.routine.restAlone;
      if (c.name.includes('coming home')) {
        expect(calls, c.name).toBe(false);
        expect(restCost(c.state), c.name).toBeNull();
      } else {
        // With rest neglected and no stay under way the switch always calls: at once, or (an errand under way) when it is over.
        expect(calls, c.name).toBe(true);
        expect(r.state.routine.stay === 'called' || r.state.routine.atOnce, c.name).toBe(true);
        if (c.name.includes('errand')) expect(r.state.routine.atOnce, c.name).toBe(true);
      }
    }
  });

  it('null where switching on calls nobody home: the rest days on already, rest not neglected, or before the first date (rest counted by the switch)', () => {
    const neglected = cases.filter((c) => restCost(c.state) !== null);
    expect(neglected.length).toBeGreaterThan(0);
    for (const c of neglected) {
      expect(restCost(patchRt(c.state, { routine: { ...c.state.routine, rest: true } })), `${c.name}: on already`).toBeNull();
      expect(restCost(patchRt(c.state, { routine: { ...c.state.routine, restKept: true } })), `${c.name}: kept`).toBeNull();
      expect(restCost(patchRt(c.state, { routine: { ...c.state.routine, restKept: null } })), `${c.name}: before the first date`).toBeNull();
    }
    // A prepared start with rest days switched off before any date: switching them on again calls nobody.
    const off = act(ticks(prepared(1, true, false), 450) as RtState, { type: 'set_rest', on: false });
    if (!off.ok) throw new Error('set_rest');
    expect(off.state.routine.restKept).toBeNull();
    expect(restCost(off.state)).toBeNull();
  });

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
