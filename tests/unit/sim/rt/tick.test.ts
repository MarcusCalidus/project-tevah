import { describe, expect, it } from 'vitest';
import { lineHexes } from '../../../../src/sim/rt/line.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { STORES_SPOILAGE, STORES_SPOILAGE_KEPT } from '../../../../src/sim/data/food.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { commandedDesign } from '../../../../src/sim/design.ts';
import { neighbours, rowOf } from '../../../../src/sim/hex.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { endsSeason, seasonOfTick } from '../../../../src/sim/rt/time.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtEvent, RtState } from '../../../../src/sim/rt/types.ts';
import { unityWordOf } from '../../../../src/sim/work.ts';
import { map } from '../helpers.ts';
import { allExplored, careful, fedGame, fnv1a, lastTickOf, patchRt, run, runUntil, toSmith } from './helpers.ts';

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
        order: null,
        repairs: [],
        lastWarnSeason: -1,
        consent: [],
        recall: null,
      });
    }
    // Step 21: no region is threatened in tier 1's new game, so no alert is open.
    expect(rt.alerts).toEqual([]);
    for (const key of ['seed', 'complete', 'smithOfferTold', 'recentBuilt', 'stock', 'tools', 'piles', 'timber', 'explored', 'violence', 'namedEvents', 'unity', 'disagreement', 'skillPoints', 'learned', 'design', 'passed', 'built', 'lastEvents', 'worshipNeglect', 'restNeglect', 'preparedUntil'] as const) {
      expect(rt[key], key).toEqual(g[key]);
    }
    // Step 20 (decision 172, the lead's reading of 2026-12-08): rest on, no evening arranged, nobody
    // held at home; the first coming home on the calendar at the start of season 11 (year 3's fallow).
    expect(rt.routine).toEqual({
      rotation: [],
      next: 0,
      topic: g.nextTopic,
      rest: true,
      dueSeason: 11,
      stay: 'none',
      callDue: -1,
      offCalendar: false,
      ends: -1,
      evening: null,
      withRest: false,
      last: null,
      lastSeason: -1,
      different: false,
      worshipKept: false,
      restKept: null,
      restAlone: false,
      atOnce: false,
    });
    expect([rt.ridiculed, rt.nearSettlement, rt.talked, rt.talk, rt.comfort]).toEqual([false, false, false, null, null]);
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
  it('ends exactly one season in 600 ticks from a new game', () => {
    const start = newRtGame(3);
    const before = run(start, SEASON_TICKS - 1);
    expect(before.tick).toBe(599);
    expect(before.stock.larder).toBe(60);
    expect(before.violence).toBe(10);
    const result = tick(before);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.tick).toBe(600);
    // The household ate 8 and the larder lost a tenth: (60 − 8) × 0.9.
    expect(result.state.stock.larder).toBeCloseTo(46.8, 10);
    expect(result.state.violence).toBe(10.35);
    expect(result.state.lastEvents).toBe(result.events);
    const after = run(result.state, SEASON_TICKS - 1);
    expect(after.stock.larder).toBe(result.state.stock.larder);
    expect(after.violence).toBe(10.35);
  });

  it('tells nothing on a tick inside a season, and clears the events of the tick before', () => {
    // The first tick tells that the frame waits for the hull (rules section 10); the next tells nothing.
    const first = tick(newRtGame(1));
    expect(first.ok && first.events).toEqual([{ id: 'design_needed', params: { stage: 'frame', section: 'hull' } }]);
    if (!first.ok) return;
    const result = tick(first.state);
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

/** Roles for the household at set ticks over eight seasons: two fellers, two haulers, two hewers, a tar gatherer. */
const ROLES_AT: Readonly<Record<number, readonly RtAction[]>> = {
  0: [
    { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(homeWood) },
    { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(homeWood) },
    { type: 'set_role', member: 'ham', role: 'hauler' },
  ],
  [SEASON_TICKS / 2]: [{ type: 'set_role', member: 'japheth', role: 'hewer' }],
  [(4 * SEASON_TICKS) / 3]: [{ type: 'set_role', member: 'ham_wife', role: 'tar_gatherer', zone: centreOf(southernPit) }],
  [(10 * SEASON_TICKS) / 3]: [{ type: 'set_role', member: 'shem_wife', role: 'hauler' }],
  [6 * SEASON_TICKS]: [{ type: 'set_role', member: 'shem', role: 'hewer' }],
};

describe('rules section 16: the same seed and the same actions give the same game, on every machine', () => {
  const played = (seed: number) => replay(allExplored(fedGame(seed, 2000)), ROLES_AT, 8 * SEASON_TICKS).state;

  it('keeps a state of eight seasons with the household at work plain data that survives a JSON round trip', () => {
    const state = played(7);
    expect(state.tick).toBe(8 * SEASON_TICKS);
    expect(state.stock.beams).toBeGreaterThan(0);
    expect(isPlainJson(state)).toBe(true);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    // A state read back from text goes on exactly as the one it was written from, with its walks and loads.
    const walking = runUntil(state, (s) => s.members.some((m) => m.where.kind === 'way' && m.load !== null), 3000);
    const parsed = JSON.parse(JSON.stringify(walking)) as RtState;
    expect(JSON.parse(JSON.stringify(walking))).toEqual(walking);
    expect(JSON.stringify(run(parsed, 600))).toBe(JSON.stringify(run(walking, 600)));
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

  it('plays twenty years of a household in the four roles without a throw, unity left to the routine', () => {
    // A careful spread over the whole map, explored, with food enough (farming is not the subject
    // here). The worship evening arranged in two formats from the start, rest days on (step 20); a
    // disagreement is talked through when it begins, and a worn set of tools is taken to a smith. Each
    // season a feller whose zone is felled out is given the wood with the most standing timber in the
    // two protected regions. Unity is never set by the test.
    const base = newRtGame(12);
    const start = patchRt(allExplored(base), { learned: ['tar_boiling'], design: commandedDesign(), stock: { ...base.stock, larder: 1000000 } });
    const actions: Record<number, readonly RtAction[]> = {
      ...ROLES_AT,
      0: [{ type: 'set_worship', rotation: [{ format: 'account', topic: null }, { format: 'prayer', topic: null }] }, ...(ROLES_AT[0] ?? []), { type: 'set_role', member: 'noah_wife', role: 'feller', zone: centreOf(map.forests[0] as number) }],
      [2 * SEASON_TICKS]: [{ type: 'set_role', member: 'japheth_wife', role: 'hewer' }],
    };
    let s = start;
    const words: string[] = [];
    const protectedWoods = map.forests.filter((h) => map.hexes[h]?.region === 'home_valley' || map.hexes[h]?.region === 'western_woods');
    for (let season = 0; season < 80; season++) {
      const moves: RtAction[] = [];
      for (const m of s.members) {
        if (m.role !== 'feller' || m.why !== 'no_timber' || m.doing !== 'idle') continue;
        const best = [...protectedWoods].sort((a, b) => (s.timber[b] as number) - (s.timber[a] as number) || a - b)[0] as number;
        moves.push({ type: 'set_zone', member: m.id, zone: centreOf(best) });
      }
      if (s.disagreement && s.talk === null) moves.push({ type: 'talk' });
      // Step 21: the alerts answered as a careful player does, at the season's start after them.
      s = careful(s);
      const at = { ...actions, [s.tick]: [...(actions[s.tick] ?? []), ...moves] };
      const visit = toSmith(s);
      if (visit) at[s.tick] = [...(at[s.tick] ?? []), visit];
      const played = replay(s, at, s.tick + SEASON_TICKS, (_, after) => {
        for (const m of after.members) {
          // Decision 193: on a line, every hex it touches.
          for (const h of m.where.kind === 'place' ? [m.where.hex] : m.where.kind === 'line' ? lineHexes(m.where.from, m.where.to) : m.where.kind === 'off_line' ? [hexOfMember(m)] : [m.where.from, m.where.to]) {
            expect(after.explored[h]).toBe(1);
            expect(map.hexes[h]?.terrain).not.toBe('water');
          }
        }
      });
      s = played.state;
      for (const e of played.events) if (e.event.id === 'unity_word') words.push(String(e.event.params.word));
    }
    expect(s.tick).toBe(80 * SEASON_TICKS);
    // The thresholds are set from what this run gives (measured 2026-12-08, with the routine of step 20,
    // its calendar, and step 21's alerts answered by a recall, the recalled given their role again at
    // the next season's start where it needs no yes: beams 752; practice in fell 34.8 for noah, haul
    // 54.9 for ham, hew 18.9 for japheth, tar 38.0 for ham_wife, whose pit lies in a region that is
    // threatened and then unsafe for a while: she waits recalled at home, where step 20 had her work
    // on to the end of the window), each with a margin of about a sixth below it. The three hewers
    // share the logs the haulers bring, which is why the hewer's practice is the lowest.
    // Re-set after decision 192 (a season of 600 ticks), the balance of step 22b (work 1.5 times, the tar
    // 3 times; a load of 45) and decision 193 (straight across the zone), with the same margin of a sixth
    // below what the run gives: beams 1108.8 (752 before); noah's fell 23.9 (34.8: his wood is felled
    // bare sooner, and he hauls from its piles, haul 17.4), ham's haul 61.1 (54.9), japheth's hew 18.8
    // (18.9), ham_wife's tar 51.7 (38.0).
    expect(s.stock.beams).toBeGreaterThan(924);
    for (const [id, group, least] of [['noah', 'fell', 19], ['ham', 'haul', 50], ['japheth', 'hew', 15], ['ham_wife', 'tar', 43]] as const) {
      expect(s.members.find((m) => m.id === id)?.practice[group], id).toBeGreaterThan(least);
    }
    // Unity left to the routine: the word at the end, and every word on the way, close or steady.
    expect(unityWordOf(s.unity)).toBe('close');
    expect(words.every((w) => w === 'close' || w === 'steady')).toBe(true);
    expect(isPlainJson(s)).toBe(true);
  });

  it('holds a fixed fingerprint for a pinned run of the whole household at work, its routine, its errands and its seasons’ ends', () => {
    // Seed 1 from a prepared start: the level at 18; every skill learned but felling_craft (the focus,
    // two member-seasons from its cost) and the two after it; the ark built to within 7 beams of the
    // compartments' end, with the hull, the entrance and the decks passed and the coating and window
    // not yet set; larder and stores filled; some woods felled; the fields sown and tended; the land
    // south of the ark explored; the shaping tools just above `worn` and the felling tools just above
    // `blunt`. Fourteen seasons and a third (three years and a half). Before the first tick the worship
    // evening is arranged (prepare for violence, then account) and every role given: two joiners, a
    // feller, a hauler, two farmers (one becomes the storekeeper at the start of the fourth season), a
    // pitch worker and a tar gatherer; the coating is set at the start of the third season. At the start
    // of the seventh season a hauler is sent to the smith with both sets, a joiner to explore north of
    // home, the pitch worker to warn at the smith's settlement; a disagreement is talked through and
    // comfort is taken at the first season's start that offers them; 50 ticks into the second evening
    // (season 11) the tar gatherer is sent to explore, and waits. Since decision 192 a season is 600
    // ticks: the times of the actions are the same seasons as before, but the errands moved from the
    // sixth season's start to the seventh's, so that the smith's visit falls in a season whose draw
    // brings ridicule near a settlement.
    // What the run tells, and the test asserts each (step 20, with the calendar of 2026-12-08): the
    // evening of the start at tick 0, in `prepare` for violence, with no rest stay, and work from tick
    // 120; the compartments finished and passed, the coating told as needed and current, Lamech's
    // death at that season's end, comfort taken and two seasons together; the explore orders arriving
    // and exploring; the smith repairing both sets (the offer told once); the warning's response;
    // ridicule near a settlement (the smith's visit counts); the yearly reminder, before any warning
    // and after; the disagreement at the end of the tenth season, talked through when all four are
    // home; the family called before the coming home due at the start of `fallow` in year 3 (tick
    // 6600), the talk ended before it (at tick 6550; until decision 192 it put the evening off), the
    // evening (account) on time, then the rest; the
    // next coming home the next on the calendar (season 23); the order given during the evening
    // waiting until the stay is over and then begun; the unity word told as it changes. Step 18 and 19's: the named
    // event (the level is 18) threatens the eastern plain at the end of the first season, unsafe at the
    // end of the third, safe again at the end of the twelfth and threatened anew at the end of the
    // thirteenth; the shaping tools worn and the felling tools blunt; felling_craft learned; every task
    // done (felling, hauling, hewing, joining, gathering, boiling, coating, sowing, tending, reaping,
    // carrying the crop home, storing); the fields cleared at the end of fallow, felled woods grown back,
    // land explored as members walk.
    const base = newRtGame(1);
    const felled = (k: number) => map.forests.includes(k) && k % 3 === 0;
    const design = { ...commandedDesign(), coating_sides: null, window_gap: null };
    const built = { ...base.built, frame: 720, door: 60, deck_1: 276, deck_2: 276, deck_3: 276, compartments: 425 };
    const start = patchRt(base, {
      violence: 18,
      design,
      built,
      passed: ['hull', 'door', 'decks'],
      learned: ['carpentry', 'joinery', 'scaffolding', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying', 'store_keeping'],
      focus: 'felling_craft',
      skillPoints: { ...base.skillPoints, felling_craft: 6 },
      tools: { felling: 30.3, shaping: 60.5 },
      stock: { ...base.stock, larder: 800, stores: 40, beams: 30, logs: 20, rawTar: 30 },
      timber: base.timber.map((t, k) => (felled(k) ? Math.round(t * 0.2) : t)),
      fields: base.fields.map((f, k) => ({ ...f, sown: 4 + (k % 5), tended: 2 + (k % 3) })),
      explored: base.explored.map((e, k) => (rowOf(k) >= 9 ? 1 : e)),
    });
    // North of home: an unexplored hex of the home valley next to explored land.
    const north = map.hexes.findIndex((h, k) => start.explored[k] !== 1 && h.terrain !== 'water' && h.region === 'home_valley' && neighbours(k).some((n) => start.explored[n] === 1));
    const west = map.hexes.findIndex((h, k) => k !== north && start.explored[k] !== 1 && h.terrain !== 'water' && h.region === 'western_woods' && neighbours(k).some((n) => start.explored[n] === 1));
    const smithy = map.smiths.find((h) => start.explored[h] === 1) as number;
    const actions: Record<number, readonly RtAction[]> = {
      0: [
        { type: 'set_worship', rotation: [{ format: 'prepare', topic: 'violence' }, { format: 'account', topic: null }] },
        { type: 'set_role', member: 'noah', role: 'joiner' },
        { type: 'set_role', member: 'noah_wife', role: 'joiner' },
        { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(homeWood) },
        { type: 'set_role', member: 'shem_wife', role: 'hauler' },
        { type: 'set_role', member: 'ham', role: 'farmer' },
        { type: 'set_role', member: 'ham_wife', role: 'farmer' },
        { type: 'set_role', member: 'japheth', role: 'pitch_worker' },
        { type: 'set_role', member: 'japheth_wife', role: 'tar_gatherer', zone: centreOf(southernPit) },
      ],
      [2 * SEASON_TICKS]: [{ type: 'set_design', section: 'coating', values: { coating_sides: 'both' } }],
      [3 * SEASON_TICKS]: [{ type: 'set_role', member: 'ham_wife', role: 'storekeeper' }],
      [6 * SEASON_TICKS]: [
        { type: 'order', member: 'shem_wife', order: { kind: 'visit_smith', settlement: smithy, sets: ['felling', 'shaping'] } },
        { type: 'order', member: 'noah_wife', order: { kind: 'explore', ...centreOf(north) } },
        { type: 'order', member: 'japheth', order: { kind: 'warn', settlement: smithy } },
      ],
      [11 * SEASON_TICKS + 50]: [{ type: 'order', member: 'japheth_wife', order: { kind: 'explore', ...centreOf(west) } }],
    };
    const doings = new Set<string>();
    const seasonEnds: { before: number; after: number; fromStores: number }[] = [];
    const cropsHome: { tick: number; amount: number; grew: number }[] = [];
    const stays: [number, string][] = [];
    const waits: [number, string | null, string][] = [];
    let together = -1;
    let cleared = 0;
    let s = start;
    const events: { tick: number; event: RtEvent }[] = [];
    while (s.tick < (43 * SEASON_TICKS) / 3) {
      // Talking and comfort taken at the first season's start that offers them.
      const offered: RtAction[] = [];
      if (s.tick % SEASON_TICKS === 0 && s.disagreement && s.talk === null) offered.push({ type: 'talk' });
      if (s.tick % SEASON_TICKS === 0 && s.lamechDeathSeason >= 0 && s.comfort === null) offered.push({ type: 'comfort' });
      const played = replay(s, { [s.tick]: [...(actions[s.tick] ?? []), ...offered] }, s.tick + 1, (before, after) => {
        for (const m of after.members) doings.add(m.doing);
        if (endsSeason(before.tick)) seasonEnds.push({ before: before.stock.stores, after: after.stock.stores, fromStores: Math.max(0, 8 - before.stock.larder) });
        if (endsSeason(before.tick) && seasonOfTick(before.tick) === 'fallow') {
          expect(after.fields.every((f) => f.sown === 0 && f.tended === 0 && f.reaped === 0)).toBe(true);
          cleared++;
        }
        if (after.routine.stay !== before.routine.stay) stays.push([before.tick, after.routine.stay]);
        if (together < 0 && before.comfort?.stage === 'called' && after.comfort?.stage === 'together') {
          together = before.tick;
          expect(before.members.every((m) => m.where.kind === 'place' && m.where.hex === map.home)).toBe(true);
        }
        const order = after.members.find((m) => m.id === 'japheth_wife')?.order;
        if (order && (waits.length === 0 || waits[waits.length - 1]?.[2] !== order.stage)) waits.push([before.tick, order.waits, order.stage]);
        // A farmer arrives home with a crop load (outside a season's end, when the household eats).
        for (const m of before.members) {
          const now = after.members.find((x) => x.id === m.id);
          if (endsSeason(before.tick) || m.role !== 'farmer' || m.load?.cargo !== 'food' || now?.load !== null || now.where.kind !== 'place' || now.where.hex !== map.home) continue;
          cropsHome.push({ tick: before.tick, amount: m.load.amount, grew: after.stock.larder - before.stock.larder });
        }
      });
      events.push(...played.events);
      s = played.state;
    }
    const told = (id: string) => events.filter((e) => e.event.id === id).map((e) => [e.tick, ...Object.values(e.event.params)]);
    // Step 20: the routine. The evening of the start at tick 0 with no rest stay, work from 120; the
    // coming home due at tick 6600 called before it, its evening on time after the talk.
    expect(told('worship')).toEqual([
      [0, 'prepare', 'violence'],
      [6600, 'account', 'creation'],
    ]);
    expect(stays.filter(([t]) => t < 400)).toEqual([
      [0, 'evening'],
      [120, 'none'],
    ]);
    const called = stays.find(([t, x]) => t > 4000 && x === 'called')?.[0] as number;
    expect(called).toBeLessThan(6600);
    expect(told('disagreement_resolved').map((e) => e[0])).toEqual([6550]);
    expect(stays.filter(([t]) => t >= 6600)).toEqual([
      [6600, 'evening'],
      [6720, 'rest'],
      [6890, 'none'],
    ]);
    expect(s.routine.dueSeason).toBe(23);
    // The order given during the evening waited until the stay was over, then began.
    expect(waits.map(([, w, stage]) => [w, stage])).toEqual([
      ['family_home', 'waiting'],
      [null, 'going'],
      [null, 'returning'],
    ]);
    expect(waits[1]?.[0]).toBe(6890);
    // The ark, Lamech's death at the end of the season the coating became current, comfort taken.
    expect(told('stage_finished').map((e) => e[1])).toEqual(['compartments']);
    expect(told('section_passed').map((e) => e[1])).toEqual(['compartments']);
    expect(told('design_needed').map((e) => e.slice(1))).toEqual([['coating', 'coating']]);
    expect(told('stage_finished')[0]?.[0]).toBe(told('design_needed')[0]?.[0]);
    const death = told('lamech_death')[0]?.[0] as number;
    expect(Math.floor(death / SEASON_TICKS)).toBe(Math.floor((told('stage_finished')[0]?.[0] as number) / SEASON_TICKS));
    // Taken at the next season's start; the two seasons together counted from when the last one was home.
    expect(together).toBeGreaterThan(death + 1);
    expect(s.comfort).toEqual({ stage: 'done', ends: together + 2 * SEASON_TICKS });
    expect(s.built.coating).toBeGreaterThan(0);
    // The errands: explored, the smith (both sets paid, the offer once), the warning's response.
    expect(told('explored').map((e) => e[1])).toEqual(['noah_wife', 'japheth_wife']);
    expect(told('tools_repaired').map((e) => e[2])).toEqual(['felling', 'shaping']);
    expect(told('smith_offer')).toHaveLength(1);
    expect(told('warn_response').map((e) => [e[3], e[4]])).toEqual([[smithy, 'japheth']]);
    expect(told('settlement_ridicule').length).toBeGreaterThanOrEqual(1);
    expect(told('warn_reminder').map((e) => e[1])).toEqual([false, true]);
    // The disagreement at the end of the tenth season, talked through before the evening.
    expect(told('disagreement').map((e) => e[0])).toEqual([5999]);
    expect(told('unity_word').length).toBeGreaterThanOrEqual(2);
    // Step 18 and 19: the named event, and one region's whole course.
    expect(told('nephilim_event_1')).toEqual([[599, 'eastern_plain']]);
    const course = events.filter((e) => e.event.id.startsWith('region_')).map((e) => [e.tick, e.event.id, e.event.params.region]);
    expect(course).toEqual([
      [599, 'region_threatened', 'eastern_plain'],
      [1799, 'region_unsafe', 'eastern_plain'],
      [7199, 'region_safe', 'eastern_plain'],
      [7799, 'region_threatened', 'eastern_plain'],
    ]);
    // The tools worn to new words, once each (then repaired); the skill in focus learned, the focus empty after.
    expect(told('tools_worn').map((e) => e.slice(1)).sort()).toEqual([['felling', 'blunt'], ['shaping', 'worn']]);
    expect(told('skill_learned').map((e) => e[1])).toEqual(['felling_craft']);
    expect(s.focus).toBeNull();
    // Every task done, and every doing of the routine and the errands.
    for (const d of ['fell', 'walk_to_pile', 'carry', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store', 'worship', 'rest', 'talk', 'comfort', 'warn', 'walk_to_errand']) expect(doings, d).toContain(d);
    // The crop carried home: the larder grows by the load in the tick a farmer arrives with it (the
    // storekeeper takes from the larder in the same tick only after the arrival, so at most that much).
    expect(cropsHome.length).toBeGreaterThan(0);
    for (const c of cropsHome) {
      expect(c.amount, `tick ${c.tick}`).toBeGreaterThan(0);
      expect(c.grew, `tick ${c.tick}`).toBeLessThanOrEqual(c.amount + 1e-9);
      expect(c.grew, `tick ${c.tick}`).toBeGreaterThan(c.amount - 0.2);
    }
    // The stores lose the smaller share of store_keeping at every season's end (with the larder full,
    // the meal comes from it): the loss is more than a tick's storing, no more than that share of the
    // stores and the tick's storing together, and far below the share without store_keeping.
    expect(seasonEnds).toHaveLength(14);
    for (const e of seasonEnds) {
      expect(e.fromStores).toBe(0);
      expect(e.after).toBeLessThan(e.before);
      expect(e.after).toBeGreaterThanOrEqual(e.before * (1 - STORES_SPOILAGE_KEPT) - 1e-9);
      expect(e.after).toBeGreaterThan(e.before * (1 - STORES_SPOILAGE));
    }
    expect(s.stock.stores).toBeGreaterThan(40);
    // The fields cleared at the end of fallow, felled woods grown back, land explored.
    expect(cleared).toBe(3);
    expect(map.forests.filter(felled).some((k) => (s.timber[k] as number) > (start.timber[k] as number))).toBe(true);
    expect(s.explored.filter((e) => e === 1).length).toBeGreaterThan(start.explored.filter((e) => e === 1).length);
    expect(s.design.coating_sides).toBe('both');
    expect(isPlainJson(s)).toBe(true);
    // This guards the engine across machines (CI runs it on another processor). Change the constant
    // only together with a rule or a rule value, and say so in the commit. Step 21 added the open
    // alerts, each member's yes and recall, and whether an alert concerns anybody to the state; the
    // run itself did not change (with those left out, the text still gives step 20's 55b63406). The
    // lead's cure of 2026-12-08 changed the run (7c8e3ba7 before): a farmer decides anew at a season's
    // first tick and sets out only for field work that can begin before the season ends. The yes of an
    // order is the order's since the review of step 21 (each order has a `consent`); with it left out,
    // the text still gives e31419ca. Step 22 changed the run (81fa9f44 before): a farmer whose fields
    // need nothing begins no walk in `sowing` or `growing` that could not be back at the fields when
    // the next season begins (until then this held in `fallow` only). Decision 192 changed the run
    // (14a6407a before): a season of 600 ticks, and the actions at the same seasons' ticks. The balance
    // of step 22b (work by task, a load of 45) and decision 193 (straight across the zone) changed it
    // again (ef7ae5e6 before). Decision 194 (the regions' course) leaves it as it is: no region of this
    // run is held back. Balance pass 4 (farming at tier 1's rate, 1.5 for the tar's tasks and storing)
    // changed it (3672472c before). Decision 203 (the storekeeper carries each load from the larder to
    // the ark and stores it there; a farmer who stores does the same) changed it (acd52088 before).
    expect(fnv1a(JSON.stringify(s))).toBe('66c9c35f');
  });
});
