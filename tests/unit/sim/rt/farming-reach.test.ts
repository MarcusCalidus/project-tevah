import { describe, expect, it } from 'vitest';
import { SOWN_MAX } from '../../../../src/sim/data/food.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { buildNetwork, wayBetween, wayTicks } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { seasonOfTick } from '../../../../src/sim/rt/time.ts';
import { ACCOUNT, acting, at, fedGame, lastTickOf, member, patchRt, PRAYER, stillRegions, withMembers } from './helpers.ts';

/*
 * Step 22, the lead's decision of 2026-12-08 (rules sections 5 and 8): in every season but `harvest`, a
 * farmer whose fields need nothing begins no walk that could not be back at the fields when the next
 * season begins. Until step 22 this held in `fallow` only; the campaign harness measured what it cost
 * in `sowing` and `growing`. And a crop that lies bundled is safe, so the field's own work comes first:
 * outside `harvest` it is fetched only when the walk to it, home with it and back to the fields fits
 * before the next season begins.
 */

const map = getMap();
const ticksOf = (s: RtState, a: number, b: number): number => wayTicks(wayBetween(buildNetwork(s.explored, s.regions), a, b) as number[]);
const field = (s: RtState, hex: number) => s.fields.find((f) => f.hex === hex) as RtState['fields'][number];

/** A fed game whose household keeps only one of its fields, so that the zone takes in that field alone (as the harness's bench does). */
function onlyField(hex: number, larder = 1e6): RtState {
  const s = fedGame(1, larder);
  return patchRt(s, { fields: s.fields.filter((f) => !map.householdFields.includes(f.hex) || f.hex === hex) });
}

/** Farmers standing at the field with its centre as their zone. */
function farmersAt(s: RtState, hex: number, ids: readonly MemberId[]): RtState {
  const placed = withMembers(s, Object.fromEntries(ids.map((id) => [id, { where: at(hex), route: [], doing: 'idle', why: null }])));
  return acting(placed, ...ids.map((id) => ({ type: 'set_role', member: id, role: 'farmer', zone: centreOf(hex) }) as const));
}

/** Runs to `until`, calling `each` with every state after a tick. */
function runWatching(start: RtState, until: number, each: (s: RtState) => void): RtState {
  let s = start;
  while (s.tick < until) {
    const r = tick(s);
    if (!r.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(r.failure)}`);
    s = r.state;
    each(s);
  }
  return s;
}


describe('rules sections 5 and 8 (step 22): a farmer stays within reach of the fields until the next season begins', () => {
  it('the harness’s bench case: two farmers who finish sowing the farthest field late in the season are there when growing begins and tend it for the whole season', () => {
    // Hex 131, the harness's bench case: one of the household's fields farthest from home.
    const far = 131;
    const base = fedGame(1);
    for (const h of map.householdFields) expect(ticksOf(base, map.home, h)).toBeLessThanOrEqual(ticksOf(base, map.home, far));
    expect(centreOf(far)).toEqual({ x: 240000, y: 98152 });
    // Year 2's sowing, both at the field. Measured: the sowing of 20 is done at about tick 1474, 26
    // ticks before `growing` (as the harness measured); the walk home is 150 ticks. Since decision 192
    // and the balance of step 22b two farmers sowed 20 in 364 ticks of a season of 600 (they began 200
    // ticks into it, done 36 ticks before `growing`); since balance pass 4 farming is at tier 1's rate
    // and they take 546: they begin 20 ticks into it, so that they finish late again (measured: 34
    // ticks before `growing`).
    const start = farmersAt(patchRt(onlyField(far), { tick: 4 * SEASON_TICKS + 20 }), far, ['shem', 'ham']);
    let doneAt = -1;
    const atGrowing = runWatching(start, 5 * SEASON_TICKS, (s) => {
      if (doneAt < 0 && field(s, far).sown >= SOWN_MAX - 1e-9) doneAt = s.tick;
      for (const id of ['shem', 'ham'] as const) expect(member(s, id).where, `${id} at tick ${s.tick}`).toEqual(at(far));
    });
    expect(doneAt).toBeGreaterThan(5 * SEASON_TICKS - ticksOf(start, far, map.home));
    expect(doneAt).toBe(5 * SEASON_TICKS - 34);
    expect(field(atGrowing, far).sown).toBeCloseTo(SOWN_MAX, 9);
    // From the first tick of growing both tend.
    const next = runWatching(atGrowing, atGrowing.tick + 1, () => undefined);
    for (const id of ['shem', 'ham'] as const) expect(member(next, id).doing).toBe('tend');
    // At the end of growing the field is tended as two farmers tend it in a whole season: all that was
    // sown (measured: 20 of 20). Before step 22 both walked home and back and tended 1.9 of 20.
    const end = runWatching(next, 6 * SEASON_TICKS - 1, () => undefined);
    expect(field(end, far).tended).toBeGreaterThan(19);
  });

  it('gives the same states for the same start, and a state that survives a JSON round trip', () => {
    const start = farmersAt(patchRt(onlyField(131), { tick: 4 * SEASON_TICKS }), 131, ['shem', 'ham']);
    const one = runWatching(start, 5 * SEASON_TICKS + 10, () => undefined);
    const two = runWatching(start, 5 * SEASON_TICKS + 10, () => undefined);
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
    expect(JSON.parse(JSON.stringify(one))).toEqual(one);
  });

  it('does not leave for logs to hew at a building ground too far away to be back in time, and waits at the field', () => {
    // Field 131 is 200 ticks from the building ground: there and back takes longer than the half of
    // sowing that is left when the test begins. (Until decision 192 it began at the season's start, and
    // there and back took longer than a whole season of 300 ticks; a season of 600 ticks leaves time.)
    const base = onlyField(131);
    expect(ticksOf(base, 131, map.ark) * 2).toBeGreaterThan(SEASON_TICKS / 2);
    const fields = base.fields.map((f) => (f.hex === 131 ? { ...f, sown: SOWN_MAX - 2 } : f));
    const start = farmersAt(patchRt(base, { tick: SEASON_TICKS / 2, fields, stock: { ...base.stock, logs: 500 } }), 131, ['noah']);
    let waited = 0;
    const atGrowing = runWatching(start, SEASON_TICKS, (s) => {
      const noah = member(s, 'noah');
      expect(noah.where, `tick ${s.tick}`).toEqual(at(131));
      if (noah.doing === 'idle') {
        expect(noah.why).toBe('fields_need_nothing');
        waited++;
      }
    });
    // The two left to sow take about 120 ticks (60 with a season of 300 ticks: sowing is given per
    // season); then he waits at the field for the rest of the season (measured: 180 ticks).
    expect(field(atGrowing, 131).sown).toBeCloseTo(SOWN_MAX, 9);
    expect(waited).toBeGreaterThan(SEASON_TICKS / 4);
    const next = runWatching(atGrowing, SEASON_TICKS + 1, () => undefined);
    expect(member(next, 'noah').doing).toBe('tend');
  });

  it('hews at a building ground near enough, and is back at the field when growing begins', () => {
    // Field 227 is 100 ticks from the building ground: there and back fits in what is left of sowing.
    const base = onlyField(227);
    const walk = ticksOf(base, 227, map.ark);
    expect(walk * 2).toBeLessThan(SEASON_TICKS - 60);
    const fields = base.fields.map((f) => (f.hex === 227 ? { ...f, sown: SOWN_MAX - 2 } : f));
    const start = farmersAt(patchRt(base, { fields, stock: { ...base.stock, logs: 500 } }), 227, ['noah']);
    let hewed = 0;
    let lastHew = -1;
    const atGrowing = runWatching(start, SEASON_TICKS, (s) => {
      if (member(s, 'noah').doing === 'hew') {
        hewed++;
        lastHew = s.tick;
      }
    });
    expect(hewed).toBeGreaterThan(20);
    // He set off from the building ground in time for the walk back.
    expect(lastHew).toBeLessThanOrEqual(SEASON_TICKS - walk);
    expect(member(atGrowing, 'noah').where).toEqual(at(227));
    const next = runWatching(atGrowing, SEASON_TICKS + 1, () => undefined);
    expect(member(next, 'noah').doing).toBe('tend');
  });
});

/** The crop that lies bundled at the fields or is carried by a member. */
/** What the farmer left bundled at the field when he was called home from the harvest, with a season of 300 ticks. */
const LEFT = 17.25;

const outside = (s: RtState): number => s.fields.reduce((a, f) => a + f.bundled, 0) + s.members.reduce((a, m) => a + (m.load?.cargo === 'food' ? m.load.amount : 0), 0);

describe('rules section 8 (step 22): a crop that lies bundled is safe, so the field’s own work comes first', () => {
  it('in the year after a coming home sows first and carries the crop left at the field home later, and nothing reaped is ever lost, over seven years', () => {
    // Seed 1, the household's routine arranged at tick 0 (the family comes home at the start of
    // `fallow` in seasons 11 and 23, called home from the harvest before it); Shem the only farmer,
    // on the farthest field, hex 131, the household's only field; the larder full, the regions still.
    // Since decision 192 (a season of 600 ticks) and the balance of step 22b (farming 1.5 times as fast)
    // he reaps the crop of his own sowing and carries it home before the call: so the crop left at the
    // field when the family is called home is laid there in the last tick of the harvests of seasons 10
    // and 22 (LEFT, what he left there with a season of 300 ticks).
    const fresh = newRtGame(1);
    const base = stillRegions(patchRt(fresh, { stock: { ...fresh.stock, larder: 1e6 }, fields: fresh.fields.filter((f) => !map.householdFields.includes(f.hex) || f.hex === 131) }));
    let s = acting(base, { type: 'set_worship', rotation: [ACCOUNT, PRAYER] }, { type: 'set_role', member: 'shem', role: 'farmer', zone: centreOf(131) });
    const leftAt: Record<number, number> = {};
    const sownAt: Record<number, number> = {};
    const fetchedIn: Record<number, number> = {};
    const home: { tick: number; amount: number }[] = [];
    while (s.tick < 28 * SEASON_TICKS) {
      if (s.tick === lastTickOf(10) || s.tick === lastTickOf(22)) s = patchRt(s, { fields: s.fields.map((f) => (f.hex === 131 ? { ...f, bundled: f.bundled + LEFT } : f)) });
      const r = tick(s);
      if (!r.ok) throw new Error(`failed at tick ${s.tick}: ${JSON.stringify(r.failure)}`);
      const after = r.state;
      const season = Math.floor(s.tick / SEASON_TICKS);
      // What is reaped joins the crop outside; only what arrives home leaves it, into the larder.
      const reaped = after.fields.reduce((a, f, k) => a + Math.max(0, f.reaped - (s.fields[k]?.reaped ?? 0)), 0);
      const before = member(s, 'shem').load;
      const now = member(after, 'shem');
      const arrived = before?.cargo === 'food' && now.load === null ? before.amount : 0;
      if (arrived > 0) {
        expect(hexOfMember(now)).toBe(map.home);
        home.push({ tick: s.tick, amount: arrived });
      }
      expect(outside(after), `tick ${s.tick}`).toBeCloseTo(outside(s) + reaped - arrived, 9);
      if (now.doing === 'walk_to_pile' || now.doing === 'carry') fetchedIn[season] = (fetchedIn[season] ?? 0) + 1;
      if ((s.tick + 1) % SEASON_TICKS === 0) {
        leftAt[season] = outside(after);
        if (seasonOfTick(s.tick) === 'sowing') sownAt[season] = after.fields.find((f) => f.hex === 131)?.sown ?? 0;
      }
      s = after;
    }
    // Measured: called home from the harvests of seasons 10 and 22, Shem left 17.25 bundled at the field
    // each time with a season of 300 ticks (now laid there by the test, above). Before step 22 he set out
    // for it at the end of the stay, walked through the first half of the next sowing to fetch it and
    // sowed nothing that year (the harness's bench). Now it lies at the field through the next sowing and
    // growing, in which he sows 17.25 and 19.5 (6.13 and 6.69 with a season of 300 ticks, at tier 1's
    // rate), and he carries it home in the next harvest with that year's crop and in the fallow after it
    // (30 and 11.67 at ticks 8714 and 9166; 30 and 14.87 at ticks 15897 and 16366).
    for (const [called, next] of [
      [10, 14],
      [22, 26],
    ] as const) {
      const left = leftAt[called] as number;
      expect(left, `season ${called}`).toBeGreaterThan(10);
      expect(sownAt[called + 2], `sowing of season ${called + 2}`).toBeGreaterThan(5);
      for (let k = called + 1; k < next; k++) {
        expect(leftAt[k], `season ${k}`).toBeCloseTo(left, 9);
        expect(fetchedIn[k], `season ${k}`).toBeUndefined();
      }
      // Carried home at the latest in the next harvest, or (as the last 0.1 of season 26) the fallow after it.
      const there = home.filter((h) => h.tick >= next * SEASON_TICKS && h.tick < (next + 2) * SEASON_TICKS).reduce((a, h) => a + h.amount, 0);
      expect(there).toBeGreaterThanOrEqual(left);
    }
    // Until decision 192 everything was home by the end of season 14; now by the end of season 15.
    expect(leftAt[15]).toBe(0);
    expect(outside(s)).toBe(0);
  });
});
