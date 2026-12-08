import { describe, expect, it } from 'vitest';
import { SOWN_MAX } from '../../../../src/sim/data/food.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { buildNetwork, wayBetween, wayTicks } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { acting, at, fedGame, member, patchRt, withMembers } from './helpers.ts';

/*
 * Step 22, the lead's decision of 2026-12-08 (rules sections 5 and 8): in every season but `harvest`, a
 * farmer whose fields need nothing begins no walk that could not be back at the fields when the next
 * season begins. Until step 22 this held in `fallow` only; the campaign harness measured what it cost
 * in `sowing` and `growing`.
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
    // ticks before `growing` (as the harness measured); the walk home is 150 ticks.
    const start = farmersAt(patchRt(onlyField(far), { tick: 4 * SEASON_TICKS }), far, ['shem', 'ham']);
    let doneAt = -1;
    const atGrowing = runWatching(start, 5 * SEASON_TICKS, (s) => {
      if (doneAt < 0 && field(s, far).sown >= SOWN_MAX - 1e-9) doneAt = s.tick;
      for (const id of ['shem', 'ham'] as const) expect(member(s, id).where, `${id} at tick ${s.tick}`).toEqual(at(far));
    });
    expect(doneAt).toBeGreaterThan(5 * SEASON_TICKS - ticksOf(start, far, map.home));
    expect(field(atGrowing, far).sown).toBeCloseTo(SOWN_MAX, 9);
    // From the first tick of growing both tend.
    const next = runWatching(atGrowing, atGrowing.tick + 1, () => undefined);
    for (const id of ['shem', 'ham'] as const) expect(member(next, id).doing).toBe('tend');
    // At the end of growing the field is tended as two farmers tend it in a whole season: all that was
    // sown (measured: 20 of 20). Before step 22 both walked home and back and tended 1.9 of 20.
    const end = runWatching(next, 6 * SEASON_TICKS - 1, () => undefined);
    expect(field(end, far).tended).toBeGreaterThan(19);
  });

  it('does not leave for logs to hew at a building ground too far away to be back in time, and waits at the field', () => {
    // Field 131 is 200 ticks from the building ground: there and back takes longer than a season.
    const base = onlyField(131);
    expect(ticksOf(base, 131, map.ark) * 2).toBeGreaterThan(SEASON_TICKS);
    const fields = base.fields.map((f) => (f.hex === 131 ? { ...f, sown: SOWN_MAX - 2 } : f));
    const start = farmersAt(patchRt(base, { fields, stock: { ...base.stock, logs: 500 } }), 131, ['noah']);
    let waited = 0;
    const atGrowing = runWatching(start, SEASON_TICKS, (s) => {
      const noah = member(s, 'noah');
      expect(noah.where, `tick ${s.tick}`).toEqual(at(131));
      if (noah.doing === 'idle') {
        expect(noah.why).toBe('fields_need_nothing');
        waited++;
      }
    });
    // The two left to sow take about 60 ticks; then he waits at the field for the rest of the season.
    expect(field(atGrowing, 131).sown).toBeCloseTo(SOWN_MAX, 9);
    expect(waited).toBeGreaterThan(SEASON_TICKS / 2);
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
