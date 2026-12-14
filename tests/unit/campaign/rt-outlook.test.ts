import { describe, expect, it } from 'vitest';
import { FOOD_PER_SEASON, STORES_SPOILAGE, STORES_TARGET } from '../../../src/sim/data/food.ts';
import { STORE_RESERVE } from '../../../src/sim/data/rt.ts';
import { rt, rtEngine } from '../../../src/sim/index.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { atStage } from '../sim/helpers.ts';
import type { MemberId, RtOutlookAmount, RtState } from '../../../src/sim/index.ts';
import { benchPlaces, benchState, hold } from '../../../tools/campaign/rt-bench.ts';
import type { BenchCase } from '../../../tools/campaign/rt-bench.ts';

/*
 * Step 22c: what a member's role brings in a season at the present pace (`RtViewMember.brings`), held
 * against the engine on the bench (tools/campaign/rt-bench.ts): one member in a role, the world held
 * still at every season's start, the routine off. For each season after the first (the first holds the
 * walk out to the work, which the outlook leaves out), what the view said at the season's start is
 * compared with what the engine then did in it.
 *
 * Tolerances, and why:
 * - At one place (hewer, joiner, pitch worker, tar gatherer): the same arithmetic tick by tick, so within
 *   AT_PLACE (rounding only).
 * - Feller and farmer: an itinerary of the loop's own walks and work, with whole ticks where a piece or
 *   a field is done; within WALKING of the amount (or WALKING_ABS, for the small amounts of a farmer's
 *   hewing at the end of a season).
 * - Hauler: whole loads come in, so a season brings what lies between `low` and `high`; over the run the
 *   loads come to the season's amount times the seasons within one load.
 */
const AT_PLACE = 1e-6;
const WALKING = 0.01;
const WALKING_ABS = 0.1;

const S = rt.SEASON_TICKS;
const WORK: readonly string[] = ['fell', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store'];
const p = benchPlaces(1);

/** What a season did, in the outlook's resources. */
type Done = Partial<Record<RtOutlookAmount['resource'], number>>;

function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

/** What the engine did in one season from `start`, for the resources the outlook names, and the state at its end; `worked`: every one of `crew` worked in it. */
function season(start: RtState, crew: readonly MemberId[]): { done: Done; end: RtState; worked: boolean } {
  let s = start;
  const worked = new Set<MemberId>();
  const arrived = { logs: 0, raw_tar: 0, food: 0 };
  for (let i = 0; i < S; i++) {
    const r = rtEngine.tick(s);
    if (!r.ok) throw new Error(`failed at ${s.tick}: ${r.failure.id}`);
    for (const member of crew) {
      const k = s.members.findIndex((m) => m.id === member);
      const was = s.members[k]?.load;
      if (was && !r.state.members[k]?.load) arrived[was.cargo] += was.amount;
      const doing = r.state.members[k]?.doing;
      if (doing !== undefined && (WORK.includes(doing) || doing === 'carry')) worked.add(member);
    }
    s = r.state;
  }
  const field = (key: 'sown' | 'tended') => sum(s.fields.map((f) => Math.max(0, f[key] - (start.fields.find((g) => g.hex === f.hex)?.[key] ?? 0))));
  const done: Done = {
    pile_logs: sum(s.piles.map((x) => x.logs)) - sum(start.piles.map((x) => x.logs)),
    pile_raw_tar: sum(s.piles.map((x) => x.rawTar)) - sum(start.piles.map((x) => x.rawTar)),
    logs: arrived.logs,
    raw_tar: arrived.raw_tar,
    larder: arrived.food,
    beams: s.stock.beams - start.stock.beams,
    pitch: s.stock.pitch - start.stock.pitch,
    stage: sum(Object.values(s.built)) - sum(Object.values(start.built)),
    sown: field('sown'),
    tended: field('tended'),
  };
  return { done, end: s, worked: worked.size === crew.length };
}

/**
 * Plays a case for its seasons; for each season that begins after the member first worked (the walk out
 * to the work, which the outlook leaves out, can take more than a season to a far wood), the member's
 * outlook at its start and what the season did.
 */
function measure(c: BenchCase, member: MemberId | readonly MemberId[]): { gives: readonly RtOutlookAmount[]; done: Done; season: string }[] {
  const crew: readonly MemberId[] = typeof member === 'string' ? [member] : member;
  let s = benchState(c);
  const practice = new Map(s.members.map((m) => [m.id, m.practice]));
  const out: { gives: readonly RtOutlookAmount[]; done: Done; season: string }[] = [];
  let worked = false;
  for (let k = 0; k < c.seasons; k++) {
    s = hold(s, c, practice);
    const view = rtEngine.view(s);
    // A crew's outlooks added up, amount by amount (the same resource and stage).
    const gives: RtOutlookAmount[] = [];
    for (const id of crew) {
      const brings = view.members.find((m) => m.id === id)?.brings;
      if (!brings) throw new Error(`${c.name}: no outlook`);
      for (const a of brings.gives) {
        const i = gives.findIndex((g) => g.resource === a.resource && g.stage === a.stage);
        const was = gives[i];
        if (was) gives[i] = { ...was, amount: was.amount + a.amount, low: was.low + a.low, high: was.high + a.high, hex: was.hex === a.hex ? a.hex : null };
        else gives.push(a);
      }
    }
    const r = season(s, crew);
    if (worked) out.push({ gives, done: r.done, season: rt.seasonOfTick(s.tick) });
    worked ||= r.worked;
    s = r.end;
  }
  return out;
}

/** The checked amounts: every amount the outlook gives that the season's measure has (the crop a farmer's work adds is not measured here). */
function compare(rows: ReturnType<typeof measure>, rel: number, abs = 0): number {
  let worst = 0;
  for (const row of rows) {
    for (const a of row.gives) {
      const got = row.done[a.resource];
      if (got === undefined || a.resource === 'crop') continue;
      const off = Math.abs(got - a.amount);
      worst = Math.max(worst, a.amount > 0 ? off / a.amount : off);
      expect(off, `${row.season}: ${a.resource} ${a.amount} against ${got}`).toBeLessThanOrEqual(Math.max(rel * a.amount, abs));
    }
  }
  return worst;
}

const one = (name: string, kind: BenchCase['kind'], member: MemberId, extra: Partial<BenchCase>): BenchCase => ({ name, kind, seasons: 8, noRoutine: true, crew: [], ...extra });

describe('step 22c: what a role brings in a season, against the engine on the bench', () => {
  it('at one place: a hewer, a joiner, a pitch worker who boils, a tar gatherer at the nearest pit', () => {
    const cases: [BenchCase, MemberId][] = [
      [one('hewer', 'timber', 'japheth', { seasons: 4, stockAtLeast: { logs: 1000 }, crew: [{ member: 'japheth', role: 'hewer' }] }), 'japheth'],
      [one('joiner', 'joining', 'japheth', { seasons: 4, learned: ['carpentry'], stockAtLeast: { beams: 1000 }, crew: [{ member: 'japheth', role: 'joiner' }] }), 'japheth'],
      [one('pitch', 'tar', 'japheth', { seasons: 4, learned: ['tar_boiling'], stockAtLeast: { rawTar: 1000 }, crew: [{ member: 'japheth', role: 'pitch_worker' }] }), 'japheth'],
      [one('tar', 'tar', 'shem', { seasons: 4, learned: ['tar_boiling'], crew: [{ member: 'shem', role: 'tar_gatherer', zone: rt.centreOf(p.pit.hex) }] }), 'shem'],
    ];
    for (const [c, member] of cases) {
      const rows = measure(c, member);
      expect(rows.length).toBeGreaterThanOrEqual(c.seasons - 2);
      expect(rows.every((r) => r.gives.length > 0)).toBe(true);
      compare(rows, AT_PLACE);
    }
  });

  it.each(['near', 'middle', 'far'] as const)('a feller in the %s wood', (wood) => {
    const hex = p.woods[wood].hex;
    const rows = measure(one(`feller ${wood}`, 'timber', 'shem', { crew: [{ member: 'shem', role: 'feller', zone: rt.centreOf(hex) }] }), 'shem');
    expect(rows.length).toBeGreaterThanOrEqual(6);
    compare(rows, WALKING);
  });

  it.each([
    ['near', false],
    ['middle', false],
    ['far', false],
    ['near', true],
    ['far', true],
  ] as const)('a hauler from a pile in the %s wood, log sledges %s', (wood, sledges) => {
    const hex = p.woods[wood].hex;
    const c = one(`hauler ${wood}`, 'timber', 'ham', {
      seasons: 9,
      ...(sledges ? { learned: ['felling_craft', 'log_sledges'] } : {}),
      pile: { hex, logs: 1000, rawTar: 0 },
      crew: [{ member: 'ham', role: 'hauler' }],
    });
    const rows = measure(c, 'ham');
    let said = 0;
    let got = 0;
    let load = 0;
    for (const row of rows) {
      const a = row.gives.find((x) => x.resource === 'logs');
      expect(a, row.season).toBeDefined();
      if (!a) continue;
      const done = row.done.logs ?? 0;
      expect(done, `${row.season}: ${a.low} to ${a.high}`).toBeGreaterThanOrEqual(a.low - 1e-6);
      expect(done, `${row.season}: ${a.low} to ${a.high}`).toBeLessThanOrEqual(a.high + 1e-6);
      said += a.amount;
      got += done;
      load = Math.max(load, a.high - a.low);
    }
    expect(Math.abs(said - got), `${said} against ${got}`).toBeLessThanOrEqual(load + 1e-6);
  });

  it('a hauler of raw tar from a pile at the nearest pit', () => {
    const c = one('tar hauler', 'tar', 'ham', { seasons: 9, learned: ['tar_boiling'], pile: { hex: p.pit.hex, logs: 0, rawTar: 1000 }, crew: [{ member: 'ham', role: 'hauler' }] });
    const rows = measure(c, 'ham');
    for (const row of rows) {
      const a = row.gives.find((x) => x.resource === 'raw_tar');
      expect(a).toBeDefined();
      if (a) expect(row.done.raw_tar ?? 0).toBeGreaterThanOrEqual(a.low - 1e-6);
      if (a) expect(row.done.raw_tar ?? 0).toBeLessThanOrEqual(a.high + 1e-6);
    }
  });

  it.each(['near', 'far'] as const)('a farmer on the %s field, two years', (which) => {
    const field = which === 'near' ? p.nearField : p.farField;
    const c = one(`farmer ${which}`, 'farming', 'shem', { seasons: 9, onlyFields: [field], stockAtLeast: { logs: 1000 }, crew: [{ member: 'shem', role: 'farmer', zone: rt.centreOf(field) }] });
    const rows = measure(c, 'shem');
    expect(rows.some((r) => r.gives.some((a) => a.resource === 'larder' && a.amount > 0))).toBe(true);
    compare(rows, WALKING, WALKING_ABS);
  });

  /*
   * Step 22c, the review: a team of two for every role that forms one (the members of a team work side
   * by side and share what they draw on), against the engine's work of the two together, with the
   * tolerances above.
   */
  it('a team of two at one place: hewers, joiners, pitch workers who boil, tar gatherers at the nearest pit', () => {
    const two = (role: 'hewer' | 'joiner' | 'pitch_worker' | 'tar_gatherer', extra: Partial<BenchCase>) =>
      one(`two ${role}s`, 'timber', 'shem', { seasons: 4, ...extra, crew: [{ member: 'shem', role, ...(role === 'tar_gatherer' ? { zone: rt.centreOf(p.pit.hex) } : {}) }, { member: 'ham', role, ...(role === 'tar_gatherer' ? { zone: rt.centreOf(p.pit.hex) } : {}) }] });
    for (const c of [
      two('hewer', { stockAtLeast: { logs: 1000 } }),
      two('joiner', { learned: ['carpentry'], stockAtLeast: { beams: 1000 } }),
      two('pitch_worker', { learned: ['tar_boiling'], stockAtLeast: { rawTar: 1000 } }),
      two('tar_gatherer', { learned: ['tar_boiling'] }),
    ]) {
      const rows = measure(c, ['shem', 'ham']);
      expect(rows.length, c.name).toBeGreaterThanOrEqual(c.seasons - 2);
      compare(rows, AT_PLACE);
    }
  });

  it.each(['near', 'far'] as const)('a team of two fellers in the %s wood', (wood) => {
    const zone = rt.centreOf(p.woods[wood].hex);
    const rows = measure(one(`two fellers ${wood}`, 'timber', 'shem', { crew: [{ member: 'shem', role: 'feller', zone }, { member: 'ham', role: 'feller', zone }] }), ['shem', 'ham']);
    expect(rows.length).toBeGreaterThanOrEqual(6);
    compare(rows, WALKING);
  });

  it('a team of two haulers from a pile in the near wood: between their loads, and over the run within a load each', () => {
    const c = one('two haulers', 'timber', 'ham', { seasons: 9, pile: { hex: p.woods.near.hex, logs: 1000, rawTar: 0 }, crew: [{ member: 'ham', role: 'hauler' }, { member: 'japheth', role: 'hauler' }] });
    const rows = measure(c, ['ham', 'japheth']);
    let said = 0;
    let got = 0;
    let load = 0;
    for (const row of rows) {
      const a = row.gives.find((x) => x.resource === 'logs');
      expect(a, row.season).toBeDefined();
      if (!a) continue;
      const done = row.done.logs ?? 0;
      expect(done, `${row.season}: ${a.low} to ${a.high}`).toBeGreaterThanOrEqual(a.low - 1e-6);
      expect(done, `${row.season}: ${a.low} to ${a.high}`).toBeLessThanOrEqual(a.high + 1e-6);
      said += a.amount;
      got += done;
      load = Math.max(load, a.high - a.low);
    }
    expect(Math.abs(said - got), `${said} against ${got}`).toBeLessThanOrEqual(load + 1e-6);
  });

  it('a team of two farmers on the near field, two years', () => {
    const zone = rt.centreOf(p.nearField);
    const c = one('two farmers', 'farming', 'shem', { seasons: 9, onlyFields: [p.nearField], stockAtLeast: { logs: 1000 }, crew: [{ member: 'shem', role: 'farmer', zone }, { member: 'ham', role: 'farmer', zone }] });
    const rows = measure(c, ['shem', 'ham']);
    expect(rows.some((r) => r.gives.some((a) => a.resource === 'larder' && a.amount > 0))).toBe(true);
    compare(rows, WALKING, WALKING_ABS);
  });

  /*
   * A storekeeper over a whole season, alone and with a second one: the compartments finished, at home,
   * the season measured from its start. Decision 203 (step 22g): the storekeeper carries each load from
   * the larder to the ark and lays it in there, and takes the first load from the larder as the role is
   * given; so the larder and the stores are set before the role, and what is there to store is the
   * larder as set, the load in hand included. What was stored is what reached the stores; the season's
   * end eats from the larder (which keeps its reserve) and spoils, so the work of its last tick is read
   * from the stores before their spoilage.
   */
  it.each([
    ['at the larder’s reserve', STORE_RESERVE + 7, 0, 1],
    ['with room left in the stores', 1e5, 0, 1],
    ['two, the stores 9 short of their target', 1e5, STORES_TARGET - 9, 2],
  ] as const)('a storekeeper, %s', (_, larder, stores, n) => {
    const g = atStage(newGame(1), 'coating');
    const crew = (['noah', 'noah_wife'] as const).slice(0, n);
    let s = rtEngine.newRtGame(1);
    s = { ...s, explored: s.explored.map(() => 1), design: g.design, built: g.built, passed: g.passed, learned: ['carpentry', 'tar_boiling', 'hull_coating', 'food_drying'], routine: { ...s.routine, dueSeason: 1_000_000, worshipKept: true } };
    s = { ...s, tick: S, stock: { ...s.stock, larder, stores } };
    for (const member of crew) {
      const r = rtEngine.act(s, { type: 'set_role', member, role: 'storekeeper' });
      if (!r.ok) throw new Error(r.reason);
      s = r.state;
    }
    // The food that left the larder with the role is in hand, on its way to the stores, and nowhere else.
    const inHand = sum(s.members.map((m) => (m.load?.cargo === 'food' ? m.load.amount : 0)));
    expect(s.stock.larder + inHand).toBeCloseTo(larder, 9);
    expect(s.stock.stores).toBe(stores);
    const told = sum(crew.map((id) => rtEngine.view(s).members.find((m) => m.id === id)?.brings?.gives.find((a) => a.resource === 'stores')?.amount ?? 0));
    let at = s;
    for (let i = 0; i < S - 1; i++) {
      const r = rtEngine.tick(at);
      if (!r.ok) throw new Error(r.failure.id);
      at = r.state;
    }
    const last = rtEngine.tick(at);
    if (!last.ok) throw new Error(last.failure.id);
    // The meal came from the larder, which never goes below its reserve; the stores only spoiled.
    expect(at.stock.larder).toBeGreaterThanOrEqual(FOOD_PER_SEASON);
    // The last tick's work: what went into the stores in it, before the stores spoiled.
    const lastWork = last.state.stock.stores / (1 - STORES_SPOILAGE) - at.stock.stores;
    const done = at.stock.stores - s.stock.stores + lastWork;
    const there = Math.min(larder - STORE_RESERVE, STORES_TARGET - stores);
    expect(told).toBeGreaterThan(0);
    expect(told).toBeLessThanOrEqual(there + 1e-9);
    // Storing has walks, so the outlook is an itinerary in whole ticks; with the load taken up as the
    // role is given counted from where the member is (step 22g), it tells what the engine stores, to
    // rounding (AT_PLACE) both ways.
    expect(Math.abs(told - done), `told ${told}, stored ${done}`).toBeLessThanOrEqual(AT_PLACE);
  });

  /*
   * The review of step 22g: the outlook of a storekeeper with a load in hand later in the loop, from the
   * state as it is, held against what the engine stores in the season's worth of ticks after it (the
   * unity held as it was, so that the present pace is the one measured; the season's end spoils the
   * stores, so the work of the tick that ends it is read before the spoilage). In the middle of the walk
   * to the ark it is exact, to rounding. In the middle of storing it tells at most one tick of storing
   * alone less (measured: 0.0375, a tick's work at this pace, at 400 and 700 ticks into the load), and on
   * the walk home 0.54 less (measured at 900 ticks); never more than the engine stores, to rounding.
   */
  it.each([
    ['in the middle of the walk to the ark', 20, 0, 'carry'],
    ['in the middle of storing', 400, 0.0375, 'store'],
    ['on the walk home for the next load', 900, 0.54, 'walk_to_work'],
  ] as const)('a storekeeper %s', (_, pre, under, doing) => {
    const g = atStage(newGame(1), 'coating');
    let s = rtEngine.newRtGame(1);
    s = { ...s, explored: s.explored.map(() => 1), design: g.design, built: g.built, passed: g.passed, learned: ['carpentry', 'tar_boiling', 'hull_coating', 'food_drying'], routine: { ...s.routine, dueSeason: 1_000_000, worshipKept: true } };
    s = { ...s, tick: S, stock: { ...s.stock, larder: 1e5, stores: 0 } };
    const r = rtEngine.act(s, { type: 'set_role', member: 'noah', role: 'storekeeper' });
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
    for (let i = 0; i < pre; i++) {
      const t = rtEngine.tick(s);
      if (!t.ok) throw new Error(t.failure.id);
      s = t.state;
    }
    const noah = s.members.find((m) => m.id === 'noah');
    expect(noah?.doing).toBe(doing);
    expect(noah?.load !== null).toBe(doing !== 'walk_to_work');
    const told = rtEngine.view(s).members.find((m) => m.id === 'noah')?.brings?.gives.find((a) => a.resource === 'stores')?.amount ?? 0;
    let done = 0;
    let at = s;
    for (let i = 0; i < S; i++) {
      const t = rtEngine.tick(at);
      if (!t.ok) throw new Error(t.failure.id);
      const next = { ...t.state, unity: s.unity };
      done += (at.tick + 1) % S === 0 ? next.stock.stores / (1 - STORES_SPOILAGE) - at.stock.stores : next.stock.stores - at.stock.stores;
      at = next;
    }
    expect(told).toBeGreaterThan(0);
    expect(told - done, `told ${told}, stored ${done}`).toBeLessThanOrEqual(AT_PLACE);
    expect(done - told, `told ${told}, stored ${done}`).toBeLessThanOrEqual(under + AT_PLACE);
  });

  it('the outlook is the same whatever the hidden values: the bench case of a feller with unity and the tools at other values of the same words', () => {
    const c = one('feller', 'timber', 'shem', { crew: [{ member: 'shem', role: 'feller', zone: rt.centreOf(p.woods.near.hex) }] });
    const s = benchState(c);
    const other = { ...s, seed: s.seed + 1, violence: 33, unity: 99 };
    expect(rtEngine.view(other).members.map((m) => m.brings)).toEqual(rtEngine.view(s).members.map((m) => m.brings));
  });
});
