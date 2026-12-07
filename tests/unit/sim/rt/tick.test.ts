import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtEvent, RtState } from '../../../../src/sim/rt/types.ts';
import { map } from '../helpers.ts';
import { fedGame, fnv1a, lastTickOf, patchRt, run } from './helpers.ts';

/** True if a value is plain JSON data: no undefined, functions, classes, Map, Set, Date, NaN or Infinity. */
function isPlainJson(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((v, i) => i in value && isPlainJson(v));
  if (typeof value === 'object') {
    if (Object.getPrototypeOf(value) !== Object.prototype) return false;
    return Object.values(value as object).every(isPlainJson);
  }
  return false;
}

function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return true;
  return Object.isFrozen(value) && Object.values(value as object).every(isDeepFrozen);
}

describe('a new campaign in real time', () => {
  it('starts at tick 0 with the values of newGame, everybody at home, the commission told', () => {
    const rt = newRtGame(5);
    const g = newGame(5);
    expect(rt.tick).toBe(0);
    expect(rt.members.map((m) => m.place)).toEqual(g.members.map(() => map.home));
    expect(rt.members.map((m) => m.id)).toEqual(g.members.map((m) => m.id));
    for (const key of ['seed', 'complete', 'smithOfferTold', 'recentBuilt', 'stock', 'tools', 'piles', 'timber', 'fields', 'explored', 'violence', 'namedEvents', 'unity', 'disagreement', 'skillPoints', 'learned', 'design', 'passed', 'built', 'lastEvents'] as const) {
      expect(rt[key], key).toEqual(g[key]);
    }
    expect(rt.regions).toEqual(g.regions.map((r) => ({ id: r.id, status: r.status, changeAt: -1, named: r.named })));
    expect(rt.lamechDeathSeason).toBe(g.lamechDeathTurn);
    expect(rt.lastWarnSeason).toBe(g.lastWarnTurn);
    expect(rt.lastEvents).toEqual([{ id: 'commission', params: {} }]);
    expect(isPlainJson(rt)).toBe(true);
    expect(isDeepFrozen(rt)).toBe(true);
  });
});

describe('rules section 14: one tick', () => {
  it('ends exactly one season in 300 ticks from a new game', () => {
    const start = newRtGame(3);
    const before = run(start, SEASON_TICKS - 1);
    expect(before.tick).toBe(299);
    expect(before.stock.larder).toBe(60);
    expect(before.violence).toBe(10);
    const result = tick(before);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.tick).toBe(300);
    // The household ate 8 and the larder lost a tenth: (60 − 8) × 0.9.
    expect(result.state.stock.larder).toBeCloseTo(46.8, 10);
    expect(result.state.violence).toBe(10.35);
    expect(result.state.lastEvents).toBe(result.events);
    const after = run(result.state, SEASON_TICKS - 1);
    expect(after.stock.larder).toBe(result.state.stock.larder);
    expect(after.violence).toBe(10.35);
  });

  it('tells nothing on a tick inside a season, and clears the events of the tick before', () => {
    const result = tick(newRtGame(1));
    expect(result.ok && result.events).toEqual([]);
    expect(result.ok && result.state.lastEvents).toEqual([]);
  });

  it('never changes its input, and freezes its result', () => {
    const input: RtState = JSON.parse(JSON.stringify(patchRt(newRtGame(2), { tick: lastTickOf(0) }))) as RtState;
    const before = JSON.stringify(input);
    const result = tick(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(input)).toBe(false);
    expect(Object.isFrozen(input.stock)).toBe(false);
    expect(result.ok).toBe(true);
    expect(isDeepFrozen(result)).toBe(true);
  });

  it('returns a failure and no state when the season’s end fails', () => {
    const base = newRtGame(1);
    const input = patchRt(base, { stock: { ...base.stock, larder: 7 }, tick: lastTickOf(2) });
    const result = tick(input);
    expect(result).toEqual({ ok: false, failure: { id: 'food_out', params: { needed: 8, available: 7 } } });
    // Without farming (step 19) a new game eats its larder in six seasons.
    expect(() => run(newRtGame(1), 6 * SEASON_TICKS)).toThrow(/food_out/);
  });

  it('refuses to advance a complete campaign', () => {
    expect(() => tick(patchRt(newRtGame(1), { complete: true }))).toThrow('campaign_complete');
  });
});

describe('rules section 16: the same seed and the same actions give the same game, on every machine', () => {
  const after = (seed: number) => run(fedGame(seed), 8 * SEASON_TICKS);

  it('keeps a state of 2,400 ticks plain data that survives a JSON round trip', () => {
    const state = after(7);
    expect(state.tick).toBe(2400);
    expect(isPlainJson(state)).toBe(true);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    // A state read back from text goes on exactly as the one it was written from.
    const parsed = JSON.parse(JSON.stringify(state)) as RtState;
    expect(JSON.stringify(run(parsed, 600))).toBe(JSON.stringify(run(state, 600)));
  });

  it('gives the same text for the same seed twice, and another for another seed', () => {
    const a = JSON.stringify(after(7));
    expect(JSON.stringify(after(7))).toBe(a);
    const b = after(8);
    // The two differ in more than the seed: in the regions and in unity.
    expect(JSON.stringify({ ...b, seed: 7 })).not.toBe(a);
  });

  it('holds a fixed fingerprint for a pinned run that covers a whole season’s end and the actions', () => {
    // Seed 1 from a prepared start, 3,600 ticks (three years), three design changes through `act`.
    // The run covers, and the test asserts each: a named event (the level starts at 18), a region
    // threatened by its seeded chance, made unsafe after its window and safe again, a disagreement,
    // the fields cleared at the end of fallow (they start sown and tended), felled woods growing
    // back, the spoilage with store_keeping, and the design changes at their ticks.
    const base = newRtGame(1);
    const felled = (k: number) => map.forests.includes(k) && k % 3 === 0;
    const start = patchRt(base, {
      violence: 18,
      learned: ['field_care', 'food_drying', 'store_keeping'],
      stock: { ...base.stock, larder: 400, stores: 40 },
      timber: base.timber.map((t, k) => (felled(k) ? Math.round(t * 0.2) : t)),
      fields: base.fields.map((f, k) => ({ hex: f.hex, sown: 10 + (k % 5), tended: 5 + (k % 4) })),
    });
    const actions: Readonly<Record<number, RtAction>> = {
      150: { type: 'set_design', section: 'hull', values: { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } },
      1000: { type: 'set_design', section: 'door', values: { door_position: 'side' } },
      2500: { type: 'set_design', section: 'decks', values: { deck_count: 3 } },
    };
    let s: RtState = start;
    const events: RtEvent[] = [];
    while (s.tick < 3600) {
      const action = actions[s.tick];
      if (action) {
        const done = act(s, action);
        if (!done.ok) throw new Error(done.reason);
        expect(done.state.tick).toBe(s.tick);
        s = done.state;
      }
      const result = tick(s);
      if (!result.ok) throw new Error(JSON.stringify(result.failure));
      events.push(...result.events);
      s = result.state;
    }
    const ids = new Set(events.map((e) => e.id));
    for (const id of ['nephilim_event_1', 'region_threatened', 'region_unsafe', 'region_safe', 'disagreement']) expect(ids, id).toContain(id);
    expect(start.fields.some((f) => f.sown > 0)).toBe(true);
    expect(s.fields.every((f) => f.sown === 0 && f.tended === 0)).toBe(true);
    expect(map.forests.filter(felled).some((k) => (s.timber[k] as number) > (start.timber[k] as number))).toBe(true);
    expect(s.learned).toContain('store_keeping');
    expect([s.design.hull_length, s.design.door_position, s.design.deck_count]).toEqual([300, 'side', 3]);
    // This guards the engine across machines (CI runs it on another processor). Change the constant
    // only together with a rule or a rule value, and say so in the commit.
    expect(fnv1a(JSON.stringify(s))).toBe('f4534514');
  });
});
