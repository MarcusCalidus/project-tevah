import { describe, expect, it } from 'vitest';
import { SOWN_MAX, STORES_SPOILAGE } from '../../../../src/sim/data/food.ts';
import { CROP_LOAD, SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import { endsSeason, seasonOfTick } from '../../../../src/sim/rt/time.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { atStage } from '../helpers.ts';
import { acting, at, fedGame, lastTickOf, member, patchRt, run, runUntil } from './helpers.ts';

const map = getMap();
const own = (s: RtState) => s.fields.filter((f) => map.householdFields.includes(f.hex));
const sum = (s: RtState, key: 'sown' | 'tended' | 'reaped' | 'bundled') => own(s).reduce((a, f) => a + f[key], 0);

describe('rules section 8: the farming year in real time', () => {
  it('sows, tends, reaps, carries the crop home and fills the larder only when it arrives, over two years', () => {
    let s = acting(fedGame(3, 300), { type: 'set_role', member: 'noah', role: 'farmer' });
    expect(member(s, 'noah').zone).not.toBeNull();
    const after: Record<number, RtState> = {};
    let arrivals = 0;
    for (let t = 0; t < 8 * SEASON_TICKS; t++) {
      const r = tick(s);
      if (!r.ok) throw new Error(JSON.stringify(r.failure));
      const next = r.state;
      const before = member(s, 'noah');
      const now = member(next, 'noah');
      const arrived = before.load?.cargo === 'food' && now.load === null && now.where.kind === 'place' && now.where.hex === map.home;
      if (arrived) arrivals++;
      if (!endsSeason(s.tick)) {
        // The larder grows only in the tick a crop load arrives home, and by that load.
        if (next.stock.larder > s.stock.larder + 1e-12) expect(arrived, `tick ${s.tick}`).toBe(true);
        if (arrived) expect(next.stock.larder - s.stock.larder).toBeCloseTo(before.load?.amount ?? 0, 9);
      }
      // A crop load is never more than CROP_LOAD, and fields never take more than tier 1 allows.
      expect(now.load === null || now.load.amount <= CROP_LOAD + 1e-9).toBe(true);
      for (const f of own(next)) {
        expect(f.sown).toBeLessThanOrEqual(SOWN_MAX + 1e-9);
        expect(f.tended).toBeLessThanOrEqual(f.sown + 1e-9);
      }
      s = next;
      if (endsSeason(s.tick - 1)) after[s.tick] = s;
    }
    const at300 = after[SEASON_TICKS] as RtState;
    const at600 = after[2 * SEASON_TICKS] as RtState;
    const at900 = after[3 * SEASON_TICKS] as RtState;
    const at1200 = after[4 * SEASON_TICKS] as RtState;
    // Sowing, tending and reaping, each in its season.
    expect(sum(at300, 'sown')).toBeGreaterThan(5);
    expect(sum(at300, 'tended')).toBe(0);
    expect(sum(at600, 'tended')).toBeGreaterThan(5);
    expect(sum(at600, 'sown')).toBe(sum(at300, 'sown'));
    expect(sum(at900, 'reaped')).toBeGreaterThan(10);
    // Everything reaped was carried home by the end of fallow, and the fields are cleared.
    expect(sum(at1200, 'bundled')).toBe(0);
    expect(sum(at1200, 'sown') + sum(at1200, 'tended') + sum(at1200, 'reaped')).toBe(0);
    expect(arrivals).toBeGreaterThanOrEqual(2);
    // The farmer is at the fields when sowing begins.
    const where = member(at1200, 'noah').where;
    expect(where.kind === 'place' && map.householdFields.includes(where.hex), JSON.stringify(where)).toBe(true);
    expect(seasonOfTick(at1200.tick)).toBe('sowing');
  });

  it('keeps what lies bundled when the fields are cleared, and loses a crop nobody reaped', () => {
    const [a, b] = map.householdFields as [number, number];
    const base = fedGame(1);
    const s = patchRt(base, {
      tick: lastTickOf(3),
      fields: base.fields.map((f) => (f.hex === a ? { ...f, sown: 10, tended: 10 } : f.hex === b ? { ...f, sown: 8, tended: 8, reaped: 16, bundled: 7 } : f)),
    });
    const cleared = run(s, 1);
    expect(cleared.fields.find((f) => f.hex === a)).toEqual({ hex: a, sown: 0, tended: 0, reaped: 0, bundled: 0 });
    expect(cleared.fields.find((f) => f.hex === b)).toEqual({ hex: b, sown: 0, tended: 0, reaped: 0, bundled: 7 });
  });

  it('carries a crop load home whenever one lies bundled at harvest', () => {
    const base = fedGame(1);
    const fields = base.fields.map((f) => (f.hex === map.householdFields[0] ? { ...f, sown: 20, tended: 20 } : f));
    const s = acting(patchRt(base, { tick: 2 * SEASON_TICKS, fields }), { type: 'set_role', member: 'noah', role: 'farmer' }, { type: 'set_role', member: 'shem', role: 'farmer' });
    const carrying = runUntil(s, (x) => member(x, 'noah').load !== null || member(x, 'shem').load !== null, SEASON_TICKS - 1);
    const load = member(carrying, 'noah').load ?? member(carrying, 'shem').load;
    expect(load).toEqual({ cargo: 'food', amount: CROP_LOAD });
  });

  it('in fallow stores if that is possible, otherwise hews, and walks back to the fields in time for sowing', () => {
    const fallow = 3 * SEASON_TICKS;
    // The compartments finished and checked, food_drying learned: the farmer stores.
    const late = atStage(newGame(1), 'coating');
    const stored = acting(patchRt(fedGame(1), { design: late.design, built: late.built, passed: late.passed, tick: fallow, learned: ['field_care', 'food_drying'] }), { type: 'set_role', member: 'noah', role: 'farmer' });
    // Decision 203: a load from the larder at home, carried to the ark and stored there; a load sized
    // to what the farmer lays in alone before fallow ends, with the walk back to the fields after it.
    const carrying = runUntil(stored, (x) => member(x, 'noah').load !== null, 200);
    expect(member(carrying, 'noah')).toMatchObject({ doing: 'carry', why: 'fields_need_nothing', load: { cargo: 'food' } });
    const taken = member(carrying, 'noah').load?.amount ?? 0;
    expect(taken).toBeGreaterThan(0);
    expect(taken).toBeLessThan(CROP_LOAD);
    const storing = runUntil(carrying, (x) => member(x, 'noah').doing === 'store', 200);
    expect(member(storing, 'noah')).toMatchObject({ where: at(map.ark), why: 'fields_need_nothing' });
    const atSowing = run(storing, 4 * SEASON_TICKS - storing.tick);
    expect(member(atSowing, 'noah').load).toBeNull();
    const there = member(atSowing, 'noah').where;
    expect(there.kind === 'place' && map.householdFields.includes(there.hex)).toBe(true);
    // All of it was laid in before fallow ended: what the stores hold is the load less a season's spoilage.
    expect(atSowing.stock.stores).toBeCloseTo(taken * (1 - STORES_SPOILAGE), 9);
    const hewing = acting(patchRt(fedGame(1), { tick: fallow, stock: { ...fedGame(1).stock, logs: 500 } }), { type: 'set_role', member: 'noah', role: 'farmer' });
    const atSite = runUntil(hewing, (x) => member(x, 'noah').doing === 'hew', 200);
    expect(member(atSite, 'noah')).toMatchObject({ where: at(map.ark), why: 'fields_need_nothing' });
    // Before fallow ends the farmer leaves the logs and is at a field when sowing begins.
    const sowing = run(atSite, 4 * SEASON_TICKS - atSite.tick);
    expect(sowing.tick).toBe(4 * SEASON_TICKS);
    const where = member(sowing, 'noah').where;
    expect(where.kind === 'place' && map.householdFields.includes(where.hex)).toBe(true);
  });
});
