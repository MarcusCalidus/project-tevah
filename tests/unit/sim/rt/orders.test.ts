import { describe, expect, it } from 'vitest';
import { FOOD_PER_SEASON } from '../../../../src/sim/data/food.ts';
import { EXPLORE_REACH_MM, SEASON_TICKS, WARN_TICKS } from '../../../../src/sim/data/rt.ts';
import { SMITH_PRICE, TOOL_FULL } from '../../../../src/sim/data/tools.ts';
import { HEX_COUNT, neighbours } from '../../../../src/sim/hex.ts';
import { TOOL_SETS } from '../../../../src/sim/ids.ts';
import type { ToolSet } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { actCampaign, rtCampaignFromState, tickCampaign } from '../../../../src/sim/rt/campaign.ts';
import { checkOrder } from '../../../../src/sim/rt/errands.ts';
import { centreOf, distanceMm } from '../../../../src/sim/rt/geometry.ts';
import { wornBy } from '../../../../src/sim/rt/labour.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import type { RtAction, RtEvent, RtOrder, RtState } from '../../../../src/sim/rt/types.ts';
import { sightFrom } from '../../../../src/sim/rt/walk.ts';
import { withinReach } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, careful, fedGame, hexOf, LONG_PLAY_MS, member, patchRt, play, stillRegions, toSmith, withMembers, withRegions, withoutRoutine } from './helpers.ts';
import { frozenWarn } from './oracle.ts';

const map = getMap();
/** Seed 2968: no disagreement begins, and river_bend draws no threat, in seasons 0 to 55. */
const SEED = 2968;
/** The settlement of river_bend, which has a smith; the one of the eastern plain has none. */
const SMITH = 187;
const NO_SMITH = 140;
const nearWood = map.forests.find((h) => map.hexes[h]?.region === 'home_valley') as number;
const WARN: RtOrder = { kind: 'warn', settlement: SMITH };

/** The map explored, the regions held still but river_bend, food enough, no routine in the way. */
function base(seed = SEED): RtState {
  const s = withoutRoutine(stillRegions(allExplored(newRtGame(seed)), ['river_bend']));
  return patchRt(s, { stock: { ...s.stock, larder: 500 } });
}

/** Plays until an event with `id` is told; the state after it and the event. */
function until(state: RtState, id: string, limit = 3000): { state: RtState; event: RtEvent; tick: number } {
  let found: { event: RtEvent; tick: number } | null = null;
  let s = state;
  const end = state.tick + limit;
  while (!found && s.tick < end) {
    const r = play(s, s.tick + 1);
    const e = r.events.find((x) => x.event.id === id);
    if (e) found = e;
    s = r.state;
  }
  if (!found) throw new Error(`no ${id}`);
  return { state: s, ...found };
}

function refusal(state: RtState, action: RtAction): string | null {
  const before = JSON.stringify(state);
  const result = act(state, action);
  expect(JSON.stringify(state)).toBe(before);
  return result.ok ? null : result.reason;
}

describe('rules section 6: warn', () => {
  const start = acting(base(), { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(nearWood) });
  // Noah stands in the wood with a load of logs when he is sent.
  const loaded = withMembers(play(start, 200).state, { noah: { where: at(nearWood), route: [], load: { cargo: 'logs', amount: 25 } } });
  const pileBefore = loaded.piles.find((p) => p.hex === nearWood)?.logs ?? 0;
  const sent = acting(loaded, { type: 'order', member: 'noah', order: WARN });
  const arrived = until(sent, 'warn_response');
  const season = Math.floor(arrived.tick / SEASON_TICKS);

  it('lays the load on a pile where the member stands, sets the role aside and walks to the settlement', () => {
    expect(member(sent, 'noah')).toMatchObject({ load: null, role: 'feller', doing: 'walk_to_errand', order: { stage: 'going', target: SMITH, waits: null } });
    expect(sent.piles.find((p) => p.hex === nearWood)?.logs).toBeCloseTo(pileBefore + 25, 9);
  });

  it('tells the response on arrival, drawn as tier 1 draws it for the same seed, season and member', () => {
    const g = newGame(SEED);
    const game = { ...g, turn: season, explored: g.explored.map(() => 1) };
    // Tier 1's events, from the record of oracle.ts (held there to resolveSeason until step 32d).
    const tier1 = frozenWarn(game, { worship: 'none', prepareTopic: null, rest: true, talk: false, comfort: false, focusSkill: null, orders: { noah: { task: 'warn', hex: SMITH } } });
    if (!tier1.ok) throw new Error('tier 1 failed');
    const expected = tier1.events.find((e) => e.id === 'warn_response');
    expect(arrived.event).toEqual({ id: 'warn_response', params: { ...expected?.params, hex: SMITH } });
    expect(arrived.state.lastWarnSeason).toBe(season);
    expect(member(arrived.state, 'noah').lastWarnSeason).toBe(season);
    expect(arrived.state.ridiculed).toBe(arrived.event.params.kind === 'ridicule');
  });

  it('warns for WARN_TICKS at the settlement, walks home, and takes the role up again', () => {
    expect(member(arrived.state, 'noah')).toMatchObject({ doing: 'warn', order: { stage: 'there', until: arrived.tick + WARN_TICKS } });
    const there = play(arrived.state, arrived.tick + WARN_TICKS).state;
    expect(member(there, 'noah').doing).toBe('warn');
    const leaving = play(there, arrived.tick + WARN_TICKS + 1).state;
    expect(member(leaving, 'noah')).toMatchObject({ doing: 'walk_home', order: { stage: 'returning' } });
    // Home again the errand is done, and he sets off for his role in the same tick.
    let done = -1;
    const back = play(leaving, leaving.tick + 1500, {}, (before, after) => {
      if (done < 0 && member(after, 'noah').order === null) {
        done = after.tick;
        expect(member(before, 'noah').order?.stage).toBe('returning');
        expect(hexOf(after, 'noah')).toBe(map.home);
      }
    }).state;
    expect(done).toBeGreaterThan(0);
    expect(member(back, 'noah').order).toBeNull();
    expect(member(back, 'noah').role).toBe('feller');
    expect(['walk_to_work', 'fell']).toContain(member(back, 'noah').doing);
  });

  it('is refused for what is not a settlement, unexplored, unsafe, threatened, or out of reach of every way', () => {
    const s = base();
    expect(refusal(s, { type: 'order', member: 'noah', order: { kind: 'warn', settlement: map.home } })).toBe('not_a_settlement');
    expect(refusal(s, { type: 'order', member: 'lamech' as never, order: WARN })).toBe('invalid_value');
    expect(refusal(s, { type: 'order', member: 'noah', order: { kind: 'warn', settlement: 1.5 } as never })).toBe('invalid_value');
    expect(refusal(s, { type: 'order', member: 'noah', order: { kind: 'fight' } as never })).toBe('invalid_value');
    expect(refusal(withRegions(s, { river_bend: 'unsafe' }), { type: 'order', member: 'noah', order: WARN })).toBe('region_unsafe');
    expect(refusal(withRegions(s, { river_bend: 'threatened' }), { type: 'order', member: 'noah', order: WARN })).toBe('region_threatened');
    const fresh = withoutRoutine(newRtGame(SEED));
    expect(refusal(fresh, { type: 'order', member: 'noah', order: WARN })).toBe('unexplored');
    // The settlement alone explored: no way leads there.
    expect(refusal(patchRt(fresh, { explored: fresh.explored.map((e, h) => (h === SMITH ? 1 : e)) }), { type: 'order', member: 'noah', order: WARN })).toBe('no_way');
    // The eastern plain's settlement lies in a region held unsafe here.
    expect(refusal(s, { type: 'order', member: 'noah', order: { kind: 'warn', settlement: NO_SMITH } })).toBe('region_unsafe');
  });

  it('ends with a role, another order or none, which also ends a warning under way', () => {
    const going = play(sent, sent.tick + 20).state;
    expect(member(acting(going, { type: 'set_role', member: 'noah', role: 'hewer' }), 'noah').order).toBeNull();
    expect(member(acting(going, { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(nearWood) }), 'noah').order).toBeNull();
    expect(member(acting(going, { type: 'order', member: 'noah', order: null }), 'noah').order).toBeNull();
    const other = acting(going, { type: 'order', member: 'noah', order: { kind: 'explore', ...centreOf(map.home) } });
    expect(member(other, 'noah').order).toMatchObject({ order: { kind: 'explore' } });
  });
});

describe('rules section 6: visit_smith', () => {
  // Shem stands next to the settlement, so that the visit arrives before a season's end (the meal and spoilage would change the larder).
  const next = neighbours(SMITH).find((h) => map.hexes[h]?.terrain === 'plain' && map.hexes[h]?.region === 'river_bend') as number;
  const worn = (felling: number, shaping: number, larder: number) =>
    withMembers(patchRt(base(), { tools: { felling, shaping }, stock: { ...base().stock, larder } }), { shem: { where: at(next), route: [] } });
  const visit = (s: RtState, sets: ('felling' | 'shaping')[] = ['felling', 'shaping']) => until(acting(s, { type: 'order', member: 'shem', order: { kind: 'visit_smith', settlement: SMITH, sets } }), 'smith_offer');

  it('pays for the worse set first, and only from what the larder holds beyond the season’s meal', () => {
    // One price beyond the meal and a little: the shaping tools, the worse, are repaired; the felling
    // tools not, and nothing is paid for them. (The larder does not spoil between season ends.)
    const larder = FOOD_PER_SEASON + SMITH_PRICE + 5;
    const r = visit(worn(40, 30, larder));
    const events = playEvents(acting(worn(40, 30, larder), { type: 'order', member: 'shem', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling', 'shaping'] } }), 'smith_offer');
    expect(events.filter((e) => e.id.startsWith('tools_') || e.id === 'smith_offer').map((e) => [e.id, e.params.set ?? null])).toEqual([
      ['tools_repaired', 'shaping'],
      ['tools_unpaid', 'felling'],
      ['smith_offer', null],
    ]);
    expect(events.find((e) => e.id === 'tools_repaired')?.params).toEqual({ member: 'shem', set: 'shaping', food: SMITH_PRICE });
    expect(events.find((e) => e.id === 'tools_unpaid')?.params).toEqual({ member: 'shem', set: 'felling', price: SMITH_PRICE });
    expect(r.state.stock.larder).toBeCloseTo(larder - SMITH_PRICE, 9);
    expect(member(r.state, 'shem').repairs).toEqual(['shaping']);
    expect(r.state.nearSettlement).toBe(true);
  });

  it('pays for both when the larder holds both prices beyond the meal', () => {
    const larder = FOOD_PER_SEASON + 2 * SMITH_PRICE;
    const events = playEvents(acting(worn(40, 30, larder), { type: 'order', member: 'shem', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling', 'shaping'] } }), 'smith_offer');
    expect(events.filter((e) => e.id.startsWith('tools_')).map((e) => [e.id, e.params.set])).toEqual([
      ['tools_repaired', 'shaping'],
      ['tools_repaired', 'felling'],
    ]);
  });

  it('takes the felling tools first when both are in the same condition', () => {
    const events = playEvents(acting(worn(50, 50, FOOD_PER_SEASON + SMITH_PRICE + 1), { type: 'order', member: 'shem', order: { kind: 'visit_smith', settlement: SMITH, sets: ['shaping', 'felling'] } }), 'smith_offer');
    expect(events.filter((e) => e.id.startsWith('tools_')).map((e) => [e.id, e.params.set])).toEqual([
      ['tools_repaired', 'felling'],
      ['tools_unpaid', 'shaping'],
    ]);
  });

  it('brings a paid set back to full condition only when the member is home, and tells the offer once', () => {
    const r = visit(worn(40, 30, 500));
    expect(r.state.tools).toEqual({ felling: 40, shaping: 30 });
    // Full again in the tick shem comes home, and not before.
    let full = -1;
    const back = play(r.state, r.state.tick + 1500, {}, (b, after) => {
      if (full < 0 && after.tools.felling === 100) {
        full = after.tick;
        expect(b.tools).toEqual({ felling: 40, shaping: 30 });
        expect(after.tools.shaping).toBe(100);
        expect(hexOf(after, 'shem')).toBe(map.home);
        expect(member(b, 'shem').where.kind).toBe('way');
      }
    }).state;
    expect(full).toBeGreaterThan(r.state.tick + 100);
    expect(back.tools).toEqual({ felling: 100, shaping: 100 });
    expect(member(back, 'shem')).toMatchObject({ order: null, repairs: [] });
    // A second visit tells no offer.
    const again = acting(patchRt(back, { tools: { felling: 20, shaping: 100 } }), { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] } });
    const { events } = play(again, again.tick + 1500);
    expect(events.map((e) => e.event.id)).toContain('tools_repaired');
    expect(events.map((e) => e.event.id)).not.toContain('smith_offer');
  });

  it('refuses a set already on its way with another member, nothing to repair, and a settlement without a smith', () => {
    const s = acting(worn(40, 30, 500), { type: 'order', member: 'shem', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] } });
    expect(refusal(s, { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling', 'shaping'] } })).toBe('set_on_its_way');
    expect(refusal(s, { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: SMITH, sets: ['shaping'] } })).toBeNull();
    // The same member may be sent again: it replaces the order.
    expect(refusal(s, { type: 'order', member: 'shem', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] } })).toBeNull();
    expect(refusal(base(), { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] } })).toBe('nothing_to_repair');
    expect(refusal(worn(40, 30, 500), { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: NO_SMITH, sets: ['felling'] } })).toBe('no_smith');
    expect(refusal(worn(40, 30, 500), { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: SMITH, sets: [] } })).toBe('invalid_value');
    expect(refusal(worn(40, 30, 500), { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: SMITH, sets: ['spears'] as never } })).toBe('invalid_value');
    // Paid for and on its way home with shem: still on its way.
    const paid = visit(worn(40, 30, 500)).state;
    expect(refusal(paid, { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: SMITH, sets: ['shaping'] } })).toBe('set_on_its_way');
  });
});

/*
 * Step 32d's review: two tests of section 22 at the smith's (tools.test.ts at cf51d0b8) went with the season engine; here they are asked
 * of the engine in real time, where a repair is paid at the smith's and the set is whole again when its member is home.
 */
describe('section 22 in real time: tools rise only at the smith\'s, and a failed season leaves no flag', () => {
  it('the household cannot repair its tools itself: a set rises only at the smith\'s', { timeout: LONG_PLAY_MS }, () => {
    // Sixty seasons of seed 12 with fellers, haulers and hewers at work, the map explored, the larder kept full (food is not the subject);
    // a disagreement is talked through and a set that is not sharp is taken to a smith by a hauler (helpers.ts `toSmith`) at each season's
    // start. Tools wear slowly, so the test lowers them (never raises them) at four season starts, so that the smith is needed.
    const homeWood = map.forests.find((h) => map.hexes[h]?.region === 'home_valley') as number;
    let s = acting(
      allExplored(fedGame(12, 1e6)),
      { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(homeWood) },
      { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(homeWood) },
      { type: 'set_role', member: 'ham', role: 'hauler' },
      { type: 'set_role', member: 'japheth', role: 'hewer' },
      { type: 'set_role', member: 'shem_wife', role: 'hauler' },
      { type: 'set_role', member: 'japheth_wife', role: 'hewer' },
    );
    /** Sets paid for at the smith's and not yet home, by member. */
    const paid = new Map<string, Set<ToolSet>>();
    let rises = 0;
    const risen = new Set<ToolSet>();
    for (let season = 0; season < 60; season++) {
      const lowered = season % 15 === 0 ? { felling: Math.min(s.tools.felling, 45), shaping: Math.min(s.tools.shaping, 25) } : s.tools;
      s = careful(patchRt(s, { tools: lowered, stock: { ...s.stock, larder: 1e6 } }));
      const visit = toSmith(s);
      const now: RtAction[] = [...(visit ? [visit] : []), ...(s.disagreement && s.talk === null ? [{ type: 'talk' as const }] : [])];
      s = play(s, s.tick + SEASON_TICKS, { [s.tick]: now }, (before, after, events) => {
        for (const e of events) {
          if (e.id !== 'tools_repaired') continue;
          const who = String(e.params.member);
          paid.set(who, new Set([...(paid.get(who) ?? []), e.params.set as ToolSet]));
        }
        for (const set of TOOL_SETS) {
          if (after.tools[set] <= before.tools[set]) continue;
          // A rise: to full, brought home by a member who paid for it at the smith's. The set is whole when they arrive, and the work of
          // that same tick wears it as every tick does: full less k ticks' wear for the k members who used it in that tick.
          rises++;
          risen.add(set);
          const wear = Array.from({ length: 9 }, (_, k) => wornBy(TOOL_FULL, set, k));
          expect(wear, `${set} at tick ${before.tick}`).toContain(after.tools[set]);
          const bringer = before.members.find((m) => m.repairs.includes(set) && !member(after, m.id).repairs.includes(set));
          expect(bringer, `who brought ${set} home at tick ${before.tick}`).toBeDefined();
          if (!bringer) continue;
          // At home in that tick: the member arrives there and may set off for their role in the same tick.
          const atHome = [map.home, ...neighbours(map.home)];
          expect([hexOf(before, bringer.id), hexOf(after, bringer.id)].every((h) => atHome.includes(h)), `${bringer.id} home at tick ${before.tick}`).toBe(true);
          expect(paid.get(bringer.id)?.has(set), `${bringer.id} paid for ${set}`).toBe(true);
          paid.get(bringer.id)?.delete(set);
        }
      }).state;
    }
    expect(rises).toBeGreaterThanOrEqual(6);
    expect([...risen].sort()).toEqual(['felling', 'shaping']);
  });

  it('a failed season leaves no flag: after the return the offer is told again', () => {
    // Seed 2968, the map explored, river_bend and the far uplands open (Shem's way home is then short enough to leave river_bend in time
    // once he is called), river_bend threatened and unsafe at the end of season 0 (its alert open), tools worn. Shem is sent
    // to river_bend's smith with the player's yes: the offer is told at tick 466 and he is still in the region at the season's end.
    const open = withoutRoutine(stillRegions(allExplored(newRtGame(SEED)), ['river_bend', 'far_uplands']));
    const start = patchRt(open, {
      tools: { felling: 50, shaping: 50 },
      stock: { ...open.stock, larder: 500 },
      regions: open.regions.map((r) => (r.id === 'river_bend' ? { ...r, status: 'threatened' as const, changeAt: 0, named: false } : r)),
      alerts: [{ region: 'river_bend', members: [] }],
    });
    const send: RtAction = { type: 'order', member: 'shem', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] }, confirmed: true };
    const sent = actCampaign(rtCampaignFromState(start), send);
    if (!sent.ok) throw new Error(sent.reason);
    let c = sent.campaign;
    const offers: number[] = [];
    let failed: Extract<ReturnType<typeof tickCampaign>, { failure: unknown }> | null = null;
    while (!failed && c.current.tick < SEASON_TICKS) {
      const r = tickCampaign(c);
      if (!r.ok) {
        if (!('failure' in r)) throw new Error('refused');
        failed = r;
        break;
      }
      if (r.events.some((e) => e.id === 'smith_offer')) offers.push(c.current.tick);
      c = r.campaign;
    }
    expect(offers).toEqual([466]);
    expect(c.current.smithOfferTold).toBe(true);
    expect(failed?.failure).toEqual({ id: 'member_in_danger', params: { member: 'shem', region: 'river_bend', count: 1 } });
    // Back at the season's start: the flag as it was there.
    const back = failed?.campaign;
    if (!back) throw new Error('no campaign');
    expect(back.current.tick).toBe(0);
    expect(back.current.smithOfferTold).toBe(false);
    // The player sends him again and calls him home once he has paid: the offer is told again, once, and the season ends well.
    const again = actCampaign(back, send);
    if (!again.ok) throw new Error(again.reason);
    c = again.campaign;
    const told: number[] = [];
    let recalled = false;
    while (c.current.tick < 2 * SEASON_TICKS) {
      if (told.length > 0 && !recalled) {
        const r = actCampaign(c, { type: 'recall', region: 'river_bend' });
        if (!r.ok) throw new Error(r.reason);
        c = r.campaign;
        recalled = true;
      }
      const r = tickCampaign(c);
      if (!r.ok) throw new Error(`failed at ${c.current.tick}: ${JSON.stringify('failure' in r ? r.failure : r.refusal)}`);
      if (r.events.some((e) => e.id === 'smith_offer')) told.push(c.current.tick);
      c = r.campaign;
    }
    expect(told).toEqual([466]);
    expect(c.current.smithOfferTold).toBe(true);
  });
});

describe('rules section 6: the smith is paid once for a repair', () => {
  it('refuses to send a member again for a set they have paid for and bring home, and pays nothing twice', () => {
    // The reviewer's case: seed 3, the felling tools at 40, a larder of 500, rest off; japheth visits
    // the smith for the felling tools, pays, and is sent again on his way home.
    const base = allExplored(newRtGame(3));
    let s = acting(patchRt(base, { tools: { felling: 40, shaping: 100 }, stock: { ...base.stock, larder: 500 } }), { type: 'set_rest', on: false });
    s = acting(s, { type: 'order', member: 'japheth', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] } });
    const paid = until(s, 'tools_repaired');
    expect(member(paid.state, 'japheth')).toMatchObject({ repairs: ['felling'], order: { stage: 'returning' } });
    expect(paid.state.tools.felling).toBe(40);
    // Sent again on his way home: the felling tools are repaired already (he brings them home).
    expect(checkOrder(paid.state, 'japheth', { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] })).toEqual({ ok: false, reason: 'nothing_to_repair' });
    expect(refusal(paid.state, { type: 'order', member: 'japheth', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] } })).toBe('nothing_to_repair');
    const worn = patchRt(paid.state, { tools: { felling: 40, shaping: 50 } });
    expect(refusal(worn, { type: 'order', member: 'japheth', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling', 'shaping'] } })).toBe('set_on_its_way');
    // Another member cannot be sent for it either.
    expect(refusal(paid.state, { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling'] } })).toBe('set_on_its_way');
    // Home: full again, paid once.
    const { state, events } = play(paid.state, paid.state.tick + 1500);
    expect(state.tools.felling).toBe(100);
    expect(events.filter((e) => e.event.id === 'tools_repaired')).toEqual([]);
    expect(paid.event.params).toEqual({ member: 'japheth', set: 'felling', food: SMITH_PRICE });
  });

  it('pays nothing at the smith for a set already paid for and on its way home with another member', () => {
    const base = allExplored(newRtGame(3));
    const s = patchRt(withMembers(base, { ham: { repairs: ['felling'] } }), { tools: { felling: 40, shaping: 30 }, stock: { ...base.stock, larder: 500 } });
    // The order is given as it would have been before the cure (the check refuses it now): ham's set is skipped at the smith's.
    const given = withMembers(s, { japheth: { order: { order: { kind: 'visit_smith', settlement: SMITH, sets: ['felling', 'shaping'] }, stage: 'waiting', waits: null, target: -1, until: -1, consent: [] } } });
    const events = playEvents(given, 'smith_offer');
    expect(events.filter((e) => e.id.startsWith('tools_')).map((e) => [e.id, e.params.set])).toEqual([['tools_repaired', 'shaping']]);
  });
});

/** The events told up to and including the first with `id`. */
function playEvents(state: RtState, id: string): RtEvent[] {
  const out: RtEvent[] = [];
  let s = state;
  for (let i = 0; i < 3000; i++) {
    const r = play(s, s.tick + 1);
    out.push(...r.events.map((e) => e.event));
    s = r.state;
    if (r.events.some((e) => e.event.id === id)) return out;
  }
  throw new Error(`no ${id}`);
}

describe('rules section 6: explore', () => {
  // A new game: the land within three steps of home explored. A point at the edge: an unexplored hex next to explored land, not water.
  const fresh = withoutRoutine(newRtGame(SEED));
  const edge = Array.from({ length: HEX_COUNT }, (_, h) => h).find(
    (h) => fresh.explored[h] !== 1 && map.hexes[h]?.terrain !== 'water' && map.hexes[h]?.region === 'home_valley' && neighbours(h).some((n) => fresh.explored[n] === 1),
  ) as number;
  const point = { x: centreOf(edge).x + 3001, y: centreOf(edge).y - 1999 };

  it('walks to the explored land nearest the point and explores exactly what lies within EXPLORE_REACH_MM of it', () => {
    const sent = acting(fresh, { type: 'order', member: 'japheth', order: { kind: 'explore', ...point } });
    const target = member(sent, 'japheth').order?.target as number;
    expect(fresh.explored[target]).toBe(1);
    // No explored land is nearer the point.
    for (let h = 0; h < HEX_COUNT; h++) if (fresh.explored[h] === 1) expect(distanceMm(centreOf(h), point)).toBeGreaterThanOrEqual(distanceMm(centreOf(target), point));
    let before: RtState = sent;
    let s = sent;
    let told: RtEvent | undefined;
    for (let i = 0; i < 2000 && !told; i++) {
      before = s;
      const r = play(s, s.tick + 1);
      told = r.events.find((e) => e.event.id === 'explored')?.event;
      s = r.state;
    }
    // In the tick of arrival the member first sees what lies within SIGHT_MM of the target (rules
    // section 2); the order explores the rest of the reach, and nothing beyond reach and sight.
    const all = Array.from({ length: HEX_COUNT }, (_, h) => h);
    const within = all.filter((h) => withinReach(h, point, EXPLORE_REACH_MM));
    const sight = sightFrom(target);
    expect(told).toEqual({ id: 'explored', params: { member: 'japheth', hexes: within.filter((h) => before.explored[h] !== 1 && !sight.includes(h)).length } });
    for (const h of within) expect(s.explored[h], `hex ${h}`).toBe(1);
    for (const h of all.filter((k) => !within.includes(k) && !sight.includes(k))) expect(s.explored[h], `hex ${h}`).toBe(before.explored[h]);
    expect(all.some((h) => !within.includes(h) && s.explored[h] !== 1 && distanceMm(centreOf(h), point) < EXPLORE_REACH_MM + 20000)).toBe(true);
    expect(told?.params.hexes).toBeGreaterThan(0);
    expect(member(s, 'japheth')).toMatchObject({ doing: 'walk_home', order: { stage: 'returning' } });
  });

  it('is refused in water, deep in unexplored land, and in an unsafe or threatened region', () => {
    const water = map.hexes.findIndex((h) => h.terrain === 'water');
    expect(refusal(allExplored(fresh), { type: 'order', member: 'noah', order: { kind: 'explore', ...centreOf(water) } })).toBe('water');
    const deep = Array.from({ length: HEX_COUNT }, (_, h) => h).find((h) => map.hexes[h]?.terrain !== 'water' && fresh.explored[h] !== 1 && neighbours(h).every((n) => fresh.explored[n] !== 1)) as number;
    expect(refusal(fresh, { type: 'order', member: 'noah', order: { kind: 'explore', ...centreOf(deep) } })).toBe('deep_unexplored');
    // A point of river_bend at the edge of the explored land: possible while the region is safe, refused while it is unsafe or threatened.
    const river = map.hexes.findIndex((h, k) => h.region === 'river_bend' && h.terrain !== 'water' && neighbours(k).some((n) => fresh.explored[n] === 1));
    expect(river).toBeGreaterThanOrEqual(0);
    expect(refusal(fresh, { type: 'order', member: 'noah', order: { kind: 'explore', ...centreOf(river) } })).toBeNull();
    expect(refusal(withRegions(fresh, { river_bend: 'unsafe' }), { type: 'order', member: 'noah', order: { kind: 'explore', ...centreOf(river) } })).toBe('region_unsafe');
    expect(refusal(withRegions(fresh, { river_bend: 'threatened' }), { type: 'order', member: 'noah', order: { kind: 'explore', ...centreOf(river) } })).toBe('region_threatened');
    expect(refusal(fresh, { type: 'order', member: 'noah', order: { kind: 'explore', x: -5, y: 10 } })).toBe('invalid_value');
  });
});

describe('rules section 6 (decision 64): checkOrder’s note about several warners', () => {
  const s = base();
  const notes = (state: RtState, id: 'noah' | 'shem' = 'noah', order: RtOrder = WARN) => {
    const r = checkOrder(state, id, order);
    return r.ok ? r.notes : r.reason;
  };

  it('says nothing for a first warner, and nothing for another order', () => {
    expect(notes(s)).toEqual([]);
    expect(notes(acting(s, { type: 'order', member: 'shem', order: WARN }), 'noah', { kind: 'explore', ...centreOf(map.home) })).toEqual([]);
  });

  it('notes another member on that errand, and another who has warned in this season, while the household is not prepared for ridicule', () => {
    const shemGoing = acting(s, { type: 'order', member: 'shem', order: WARN });
    expect(notes(shemGoing)).toEqual(['several_warners']);
    const season = Math.floor(s.tick / SEASON_TICKS);
    const warned = withMembers(s, { shem: { lastWarnSeason: season } });
    expect(notes(warned)).toEqual(['several_warners']);
    // A warning in an earlier season is not this season's.
    expect(notes(withMembers(s, { shem: { lastWarnSeason: season - 1 } }))).toEqual([]);
    // The member's own warning in this season is not another's.
    expect(notes(withMembers(s, { noah: { lastWarnSeason: season } }))).toEqual([]);
  });

  it('says nothing while the household is prepared for ridicule, through the season preparedUntil names', () => {
    const season = Math.floor(s.tick / SEASON_TICKS);
    const shemGoing = acting(s, { type: 'order', member: 'shem', order: WARN });
    expect(notes(patchRt(shemGoing, { preparedUntil: { ridicule: season, violence: -1 } }))).toEqual([]);
    expect(notes(patchRt(shemGoing, { preparedUntil: { ridicule: season - 1, violence: season + 9 } }))).toEqual(['several_warners']);
  });

  it('gives the refusal of the order, as `act` does, and never changes its input', () => {
    const before = JSON.stringify(s);
    expect(checkOrder(s, 'noah', { kind: 'warn', settlement: map.home })).toEqual({ ok: false, reason: 'not_a_settlement' });
    expect(JSON.stringify(s)).toBe(before);
  });
});
