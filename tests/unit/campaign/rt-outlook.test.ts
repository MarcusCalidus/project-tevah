import { describe, expect, it } from 'vitest';
import { rt, rtEngine } from '../../../src/sim/index.ts';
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

/** What the engine did in one season from `start`, for the resources the outlook names, and the state at its end. */
function season(start: RtState, member: MemberId): { done: Done; end: RtState; worked: boolean } {
  let s = start;
  let worked = false;
  const arrived = { logs: 0, raw_tar: 0, food: 0 };
  for (let i = 0; i < S; i++) {
    const r = rtEngine.tick(s);
    if (!r.ok) throw new Error(`failed at ${s.tick}: ${r.failure.id}`);
    const k = s.members.findIndex((m) => m.id === member);
    const was = s.members[k]?.load;
    if (was && !r.state.members[k]?.load) arrived[was.cargo] += was.amount;
    const doing = r.state.members[k]?.doing;
    if (doing !== undefined && (WORK.includes(doing) || doing === 'carry')) worked = true;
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
  return { done, end: s, worked };
}

/**
 * Plays a case for its seasons; for each season that begins after the member first worked (the walk out
 * to the work, which the outlook leaves out, can take more than a season to a far wood), the member's
 * outlook at its start and what the season did.
 */
function measure(c: BenchCase, member: MemberId): { gives: readonly RtOutlookAmount[]; done: Done; season: string }[] {
  let s = benchState(c);
  const practice = new Map(s.members.map((m) => [m.id, m.practice]));
  const out: { gives: readonly RtOutlookAmount[]; done: Done; season: string }[] = [];
  let worked = false;
  for (let k = 0; k < c.seasons; k++) {
    s = hold(s, c, practice);
    const brings = rtEngine.view(s).members.find((m) => m.id === member)?.brings;
    if (!brings) throw new Error(`${c.name}: no outlook`);
    const r = season(s, member);
    if (worked) out.push({ gives: brings.gives, done: r.done, season: rt.seasonOfTick(s.tick) });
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

  it('the outlook is the same whatever the hidden values: the bench case of a feller with unity and the tools at other values of the same words', () => {
    const c = one('feller', 'timber', 'shem', { crew: [{ member: 'shem', role: 'feller', zone: rt.centreOf(p.woods.near.hex) }] });
    const s = benchState(c);
    const other = { ...s, seed: s.seed + 1, violence: 33, unity: 99 };
    expect(rtEngine.view(other).members.map((m) => m.brings)).toEqual(rtEngine.view(s).members.map((m) => m.brings));
  });
});
