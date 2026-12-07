import { describe, expect, it } from 'vitest';
import { STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../../../../src/sim/data/food.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { commandedDesign } from '../../../../src/sim/design.ts';
import { rowOf } from '../../../../src/sim/hex.ts';
import type { MemberId, PracticeGroup } from '../../../../src/sim/ids.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtEvent, RtState } from '../../../../src/sim/rt/types.ts';
import { map } from '../helpers.ts';
import { allExplored, fedGame, fnv1a, lastTickOf, patchRt, run } from './helpers.ts';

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
  it('starts at tick 0 with the values of newGame, everybody at home in no role, the commission told', () => {
    const rt = newRtGame(5);
    const g = newGame(5);
    expect(rt.tick).toBe(0);
    expect(rt.members.map((m) => m.id)).toEqual(g.members.map((m) => m.id));
    for (const m of rt.members) {
      expect(m).toEqual({
        id: m.id,
        practice: g.members.find((x) => x.id === m.id)?.practice,
        where: { kind: 'place', hex: map.home },
        route: [],
        role: null,
        zone: null,
        doing: 'idle',
        why: 'no_role',
        load: null,
        job: { claim: null, walkTicks: 0, field: -1 },
      });
    }
    for (const key of ['seed', 'complete', 'smithOfferTold', 'recentBuilt', 'stock', 'tools', 'piles', 'timber', 'explored', 'violence', 'namedEvents', 'unity', 'disagreement', 'skillPoints', 'learned', 'design', 'passed', 'built', 'lastEvents'] as const) {
      expect(rt[key], key).toEqual(g[key]);
    }
    // The fields of tier 1, with nothing reaped or bundled (rules section 8).
    expect(rt.fields).toEqual(g.fields.map((f) => ({ ...f, reaped: 0, bundled: 0 })));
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
    // Without farming (round 2 of step 19) a new game eats its larder in six seasons.
    expect(() => run(newRtGame(1), 6 * SEASON_TICKS)).toThrow(/food_out/);
  });

  it('refuses to advance a complete campaign', () => {
    expect(() => tick(patchRt(newRtGame(1), { complete: true }))).toThrow('campaign_complete');
  });
});

/** Plays from `start` until tick `until`, carrying out the actions given for a tick before it. Every event is collected. */
function replay(start: RtState, actions: Readonly<Record<number, readonly RtAction[]>>, until: number, each?: (before: RtState, after: RtState) => void): { state: RtState; events: { tick: number; event: RtEvent }[] } {
  let s = start;
  const events: { tick: number; event: RtEvent }[] = [];
  while (s.tick < until) {
    for (const action of actions[s.tick] ?? []) {
      const done = act(s, action);
      if (!done.ok) throw new Error(`${action.type} at ${s.tick}: ${done.reason}`);
      expect(done.state.tick).toBe(s.tick);
      s = done.state;
    }
    const result = tick(s);
    if (!result.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(result.failure)}`);
    for (const event of result.events) events.push({ tick: s.tick, event });
    each?.(s, result.state);
    s = result.state;
  }
  return { state: s, events };
}

const homeWood = map.forests.find((h) => newRtGame(1).explored[h] === 1 && map.hexes[h]?.region === 'home_valley') as number;
const southernPit = map.tarpits.find((h) => map.hexes[h]?.region === 'southern_hills') as number;

/** Roles for the household at set ticks: two fellers, two haulers, two hewers, a tar gatherer. */
const ROLES_AT: Readonly<Record<number, readonly RtAction[]>> = {
  0: [
    { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(homeWood) },
    { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(homeWood) },
    { type: 'set_role', member: 'ham', role: 'hauler' },
  ],
  150: [{ type: 'set_role', member: 'japheth', role: 'hewer' }],
  400: [{ type: 'set_role', member: 'ham_wife', role: 'tar_gatherer', zone: centreOf(southernPit) }],
  1000: [{ type: 'set_role', member: 'shem_wife', role: 'hauler' }],
  1800: [{ type: 'set_role', member: 'shem', role: 'hewer' }],
};

describe('rules section 16: the same seed and the same actions give the same game, on every machine', () => {
  const played = (seed: number) => replay(allExplored(fedGame(seed, 2000)), ROLES_AT, 8 * SEASON_TICKS).state;

  it('keeps a state of 2,400 ticks with the household at work plain data that survives a JSON round trip', () => {
    const state = played(7);
    expect(state.tick).toBe(2400);
    expect(state.stock.beams).toBeGreaterThan(0);
    expect(isPlainJson(state)).toBe(true);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    // A state read back from text goes on exactly as the one it was written from, with its walks and loads.
    const parsed = JSON.parse(JSON.stringify(state)) as RtState;
    expect(state.members.some((m) => m.where.kind === 'way')).toBe(true);
    expect(JSON.stringify(run(parsed, 600))).toBe(JSON.stringify(run(state, 600)));
  });

  it('gives the same text for the same seed and the same actions at the same ticks twice, and another for another seed', () => {
    const a = JSON.stringify(played(7));
    expect(JSON.stringify(played(7))).toBe(a);
    const b = played(8);
    // The two differ in more than the seed: in the regions and in unity.
    expect(JSON.stringify({ ...b, seed: 7 })).not.toBe(a);
    // The same actions a tick later give another game.
    const later = { ...ROLES_AT, 0: [], 1: ROLES_AT[0] ?? [] };
    expect(JSON.stringify(replay(allExplored(fedGame(7, 2000)), later, 8 * SEASON_TICKS).state)).not.toBe(a);
  });

  it('plays twenty years of a household in the four roles without a throw', () => {
    // A careful spread over the whole map, explored, with food enough (farming is round 2). Each
    // season a feller whose zone is felled out is given the wood with the most standing timber in
    // the two protected regions. Until step 20 brings the worship evening and talking a disagreement
    // through, the test stands in for them at each season's start: unity back at its start, no
    // disagreement open.
    const start = patchRt(allExplored(fedGame(12, 1000000)), { learned: ['tar_boiling'], design: commandedDesign() });
    const actions: Record<number, readonly RtAction[]> = {
      ...ROLES_AT,
      0: [...(ROLES_AT[0] ?? []), { type: 'set_role', member: 'noah_wife', role: 'feller', zone: centreOf(map.forests[0] as number) }],
      600: [{ type: 'set_role', member: 'japheth_wife', role: 'hewer' }],
    };
    let s = start;
    const protectedWoods = map.forests.filter((h) => map.hexes[h]?.region === 'home_valley' || map.hexes[h]?.region === 'western_woods');
    for (let season = 0; season < 80; season++) {
      const moves: RtAction[] = [];
      for (const m of s.members) {
        if (m.role !== 'feller' || m.why !== 'no_timber' || m.doing !== 'idle') continue;
        const best = [...protectedWoods].sort((a, b) => (s.timber[b] as number) - (s.timber[a] as number) || a - b)[0] as number;
        moves.push({ type: 'set_zone', member: m.id, zone: centreOf(best) });
      }
      const at = { ...actions, [s.tick]: [...(actions[s.tick] ?? []), ...moves] };
      s = patchRt(s, { unity: 95, disagreement: null });
      s = replay(s, at, s.tick + SEASON_TICKS, (_, after) => {
        for (const m of after.members) {
          for (const h of m.where.kind === 'place' ? [m.where.hex] : [m.where.from, m.where.to]) {
            expect(after.explored[h]).toBe(1);
            expect(map.hexes[h]?.terrain).not.toBe('water');
          }
        }
      }).state;
    }
    expect(s.tick).toBe(24000);
    expect(s.stock.beams).toBeGreaterThan(500);
    for (const [id, group] of [['noah', 'fell'], ['ham', 'haul'], ['japheth', 'hew'], ['ham_wife', 'tar']] as const) {
      expect(s.members.find((m) => m.id === id)?.practice[group], id).toBeGreaterThan(20);
    }
    expect(isPlainJson(s)).toBe(true);
  });

  it('holds a fixed fingerprint for a pinned run of the household at work over a whole season’s end and the actions', () => {
    // Seed 1 from a prepared start: the level at 18, the food skills and store_keeping learned, larder
    // and stores filled, some woods felled, the fields sown and tended, tar_boiling learned, and the
    // land south of the ark explored. 3,600 ticks (three years). The household takes up its roles at
    // set ticks (ROLES_AT), and three design changes are made through `act`.
    // What the run tells, event by event, and the test asserts each: at the end of the first season the
    // named event (the level is 18) threatens the eastern plain; at the end of the third season, its
    // window over, the eastern plain becomes unsafe; at the end of the tenth a disagreement begins; at
    // the end of the twelfth the eastern plain is safe again. Besides: the fields are cleared at the end
    // of fallow, felled woods grow back, the stores lose the smaller spoilage of store_keeping, the
    // fellers fell, the haulers bring logs in, the hewers hew, the tar gatherer gathers, and land is
    // explored as the members walk.
    const base = newRtGame(1);
    const felled = (k: number) => map.forests.includes(k) && k % 3 === 0;
    const start = patchRt(base, {
      violence: 18,
      learned: ['field_care', 'food_drying', 'store_keeping', 'tar_boiling'],
      stock: { ...base.stock, larder: 400, stores: 40 },
      timber: base.timber.map((t, k) => (felled(k) ? Math.round(t * 0.2) : t)),
      fields: base.fields.map((f, k) => ({ hex: f.hex, sown: 10 + (k % 5), tended: 5 + (k % 4), reaped: 0, bundled: 0 })),
      explored: base.explored.map((e, k) => (rowOf(k) >= 9 ? 1 : e)),
    });
    const actions: Record<number, readonly RtAction[]> = {
      ...ROLES_AT,
      150: [...(ROLES_AT[150] ?? []), { type: 'set_design', section: 'hull', values: { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } }],
      1000: [...(ROLES_AT[1000] ?? []), { type: 'set_design', section: 'door', values: { door_position: 'side' } }],
      2500: [{ type: 'set_design', section: 'decks', values: { deck_count: 3 } }],
    };
    const { state: s, events } = replay(start, actions, 3600);
    const told = (id: string) => events.filter((e) => e.event.id === id);
    // The named event, and one region's whole course: threatened, unsafe after its window, safe again.
    expect(told('nephilim_event_1').map((e) => [e.tick, e.event.params.region])).toEqual([[299, 'eastern_plain']]);
    const course = events.filter((e) => e.event.id.startsWith('region_')).map((e) => [e.tick, e.event.id, e.event.params.region]);
    expect(course).toEqual([
      [299, 'region_threatened', 'eastern_plain'],
      [899, 'region_unsafe', 'eastern_plain'],
      [3599, 'region_safe', 'eastern_plain'],
    ]);
    expect(told('disagreement').map((e) => e.tick)).toEqual([2999]);
    // The fields cleared at the end of fallow, felled woods grown back.
    expect(start.fields.some((f) => f.sown > 0)).toBe(true);
    expect(s.fields.every((f) => f.sown === 0 && f.tended === 0)).toBe(true);
    expect(map.forests.filter(felled).some((k) => (s.timber[k] as number) > (start.timber[k] as number))).toBe(true);
    // The stores spoiled over twelve seasons, by the smaller share of store_keeping (the larder fed the household throughout).
    let kept = 40;
    for (let k = 0; k < 12; k++) kept -= kept * STORES_SPOILAGE_KEPT;
    expect(s.stock.stores).toBeLessThan(40);
    expect(s.stock.stores).toBeCloseTo(kept, 9);
    expect(s.stock.stores).toBeGreaterThan(40 * (1 - STORES_SPOILAGE) ** 12);
    // The household at work: practice in each of the four kinds of work, logs brought in and hewn, raw tar on a pile, land explored.
    const practice = (id: MemberId, group: PracticeGroup) => s.members.find((m) => m.id === id)?.practice[group] ?? 0;
    for (const [id, group] of [['noah', 'fell'], ['ham', 'haul'], ['shem_wife', 'haul'], ['japheth', 'hew'], ['shem', 'hew'], ['ham_wife', 'tar']] as const) expect(practice(id, group), id).toBeGreaterThan(1);
    expect(s.stock.beams).toBeGreaterThan(100);
    expect(s.piles.some((p) => p.hex === southernPit && p.rawTar > 0)).toBe(true);
    expect(s.explored.filter((e) => e === 1).length).toBeGreaterThan(start.explored.filter((e) => e === 1).length);
    expect([s.design.hull_length, s.design.door_position, s.design.deck_count]).toEqual([300, 'side', 3]);
    // This guards the engine across machines (CI runs it on another processor). Change the constant
    // only together with a rule or a rule value, and say so in the commit.
    expect(fnv1a(JSON.stringify(s))).toBe('01c0a83d');
  });
});
