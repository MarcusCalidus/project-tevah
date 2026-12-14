import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAREFUL } from '../../../../tools/campaign/rt-policy.ts';
import { tickRunDriver } from '../../../../tools/campaign/tick-driver.ts';
import { SOWN_MAX, STORES_SPOILAGE, STORES_TARGET } from '../../../../src/sim/data/food.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { CROP_LOAD, SEASON_TICKS, STORE_RESERVE } from '../../../../src/sim/data/rt.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import type { RtAction, RtState } from '../../../../src/sim/rt/types.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import { invalidRtStateField } from '../../../../src/sim/rt/validate.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { atStage } from '../helpers.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import { fieldsNeed } from '../../../../src/sim/rt/loops.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { FIELD_ZONE_REACH_MM } from '../../../../src/sim/data/rt.ts';
import { neighbours } from '../../../../src/sim/hex.ts';
import type { RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { wayBetween } from '../../../../src/sim/rt/network.ts';
import { networkFor } from '../../../../src/sim/rt/walk.ts';
import { withinReach } from '../../../../src/sim/rt/zones.ts';
import { checkTick, fieldReasonFaults, ledger, viewWhyFaults, whyFaults, workLeftFor } from './food-ledger.ts';
import { playReasons, REASON_SEEDS, reasonPlays } from './reason-cases.ts';
import type { LedgerFault } from './food-ledger.ts';
import { ACCOUNT, acting, allExplored, asInPlay, at, fedGame, LONG_PLAY_MS, member, patchRt, play, run, runUntil, withMembers, withRegions } from './helpers.ts';

/*
 * Decision 203: the storekeeper carries. Each load is taken from the larder at home (never below
 * STORE_RESERVE), carried to the ark at a hauler's loaded pace and laid into the stores there by the
 * work of storing; then the walk home for the next. The food adds up at every tick.
 */

const map = getMap();

/** A household that may store: the compartments finished and passed, food_drying learned, everything explored. */
function storing(larder = 400, stores = 0): RtState {
  const late = atStage(newGame(1), 'coating');
  const s0 = allExplored(fedGame(1, larder));
  return patchRt(s0, {
    design: late.design,
    built: late.built,
    passed: late.passed,
    learned: ['carpentry', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying'],
    stock: { ...s0.stock, larder, stores },
  });
}

describe('decision 203: the food adds up at every tick', () => {
  it('over a whole campaign of the careful player (seed 1), with storekeepers and farmers who store at work', { timeout: LONG_PLAY_MS }, () => {
    const faults: (LedgerFault | { tick: number; what: string })[] = [];
    let carried = 0;
    let storeTicks = 0;
    const session = tickRunDriver(CAREFUL, () => ({
      tick(before, after) {
        const fault = checkTick(before, after);
        if (fault && faults.length < 5) faults.push(fault);
        // The review of step 22g: the reason told is true.
        for (const f of whyFaults(after)) if (faults.length < 5) faults.push({ tick: before.tick, what: f });
        // A food claim is taken up in the step that makes it: never one between ticks.
        if (after.members.some((m) => m.job.claim?.cargo === 'food') && faults.length < 5) faults.push({ tick: before.tick, what: 'food claim left' });
        if (ledger(after).toStores > 0) carried++;
        storeTicks += after.members.filter((m) => m.doing === 'store').length;
      },
      acted(before, after) {
        if (Math.abs(ledger(before).total - ledger(after).total) > 1e-9 && faults.length < 5) faults.push({ tick: before.tick, what: 'action' });
      },
    })).open(1, 70 * 4);
    let status = session.advance().status;
    while (status === 'playing') status = session.advance().status;
    expect(status).toBe('complete');
    expect(faults).toEqual([]);
    // The storekeepers were at work: many ticks with food on its way to the stores, and storing at the ark.
    expect(carried).toBeGreaterThan(1000);
    expect(storeTicks).toBeGreaterThan(1000);
  });

  it('through role changes, recalls, errands and the routine on a prepared start', () => {
    let s = acting(
      storing(400),
      { type: 'set_worship', rotation: [{ format: 'account', topic: null }] },
      { type: 'set_role', member: 'japheth', role: 'storekeeper' },
      { type: 'set_role', member: 'shem', role: 'storekeeper' },
      { type: 'set_role', member: 'ham', role: 'farmer' },
    );
    const actions: Record<number, RtAction[]> = {
      40: [{ type: 'set_role', member: 'shem', role: 'hewer' }],
      300: [{ type: 'recall', members: ['japheth'] }],
      700: [{ type: 'set_role', member: 'shem', role: 'storekeeper' }],
      900: [{ type: 'order', member: 'japheth', order: { kind: 'warn', settlement: map.settlements[0] as number } }],
      // The review of step 22g: a storekeeper who carries made a farmer in growing, in harvest, early and late in fallow.
      1000: [{ type: 'set_role', member: 'shem', role: 'farmer' }],
      1500: [{ type: 'set_role', member: 'shem', role: 'storekeeper' }],
      1850: [{ type: 'set_role', member: 'shem', role: 'farmer' }],
      2200: [{ type: 'set_role', member: 'japheth', role: 'farmer' }],
    };
    const faults: LedgerFault[] = [];
    let carried = 0;
    s = play(s, 4 * SEASON_TICKS, actions, (before, after) => {
      const fault = checkTick(before, after);
      if (fault) faults.push(fault);
      for (const f of whyFaults(after)) faults.push({ tick: before.tick, what: f, expected: 0, got: 1 });
      if (ledger(after).toStores > 0) carried++;
    }).state;
    expect(faults).toEqual([]);
    expect(carried).toBeGreaterThan(100);
    expect(s.stock.stores).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    expect(invalidRtStateField(JSON.parse(JSON.stringify(asInPlay(s))))).toBeNull();
  });
});

describe('decision 203: the storekeeper’s loop', () => {
  it('walks between home and the ark only through the protected home valley', () => {
    const s = acting(storing(), { type: 'set_role', member: 'japheth', role: 'storekeeper' });
    // Every hex the storekeeper stands on or walks between over a season.
    const hexes = new Set<number>();
    play(s, SEASON_TICKS, {}, (_before, after) => {
      const w = member(after, 'japheth').where;
      if (w.kind === 'place') hexes.add(w.hex);
      else if (w.kind === 'way') {
        hexes.add(w.from);
        hexes.add(w.to);
      } else throw new Error(`off the ways: ${w.kind}`);
    });
    expect([...hexes].sort()).toEqual([map.ark, map.home].sort());
    for (const h of hexes) expect(REGION_DEFS[map.hexes[h]?.region as keyof typeof REGION_DEFS].protected, `hex ${h}`).toBe(true);
    // With every other region unsafe the loop goes on as before.
    const unsafe = withRegions(s, Object.fromEntries(Object.entries(REGION_DEFS).filter(([, d]) => !d.protected).map(([id]) => [id, 'unsafe'])));
    expect(run(unsafe, 200).stock.stores).toBeGreaterThan(0);
  });

  it('the view tells the carrying as for a hauler: the load, the way and the doing, the place while storing', () => {
    const s = acting(storing(), { type: 'set_role', member: 'japheth', role: 'storekeeper' });
    const going = view(run(s, 10)).members.find((m) => m.id === 'japheth');
    expect(going).toMatchObject({ doing: 'carry', place: null, heading: { from: map.home, to: map.ark }, load: { cargo: 'food', amount: CROP_LOAD } });
    const storingNow = view(runUntil(s, (x) => member(x, 'japheth').doing === 'store', 200)).members.find((m) => m.id === 'japheth');
    expect(storingNow).toMatchObject({ doing: 'store', place: map.ark, heading: null, load: { cargo: 'food' } });
    const waiting = view(run(acting(storing(STORE_RESERVE), { type: 'set_role', member: 'japheth', role: 'storekeeper' }), 2)).members.find((m) => m.id === 'japheth');
    expect(waiting).toMatchObject({ doing: 'idle', why: 'larder_low', place: map.home, load: null });
  });

  it('a recalled storekeeper hurries home with the load, and it goes back into the larder', () => {
    const s = run(acting(storing(400), { type: 'set_role', member: 'japheth', role: 'storekeeper' }), 20);
    expect(member(s, 'japheth').load?.amount).toBe(CROP_LOAD);
    const recalled = acting(s, { type: 'recall', members: ['japheth'] });
    const home = runUntil(recalled, (x) => member(x, 'japheth').load === null, 200);
    expect(member(home, 'japheth').where).toEqual(at(map.home));
    expect(home.stock.larder + home.stock.stores).toBeCloseTo(400, 9);
  });

  it('near a coming home a storekeeper takes only a load that can be laid in, and is home when it is due', () => {
    // The evening is due at the start of season 1: the routine's calendar as a new game has it, with an evening arranged.
    const routine = { ...newRtGame(1).routine, rotation: [ACCOUNT], dueSeason: 1 };
    const s = acting(patchRt(storing(400), { tick: SEASON_TICKS - 150, routine }), { type: 'set_role', member: 'japheth', role: 'storekeeper' });
    const taken = run(s, 1);
    const load = member(taken, 'japheth').load?.amount ?? 0;
    expect(load).toBeGreaterThan(0);
    expect(load).toBeLessThan(CROP_LOAD / 4);
    const due = run(taken, 149);
    expect(due.tick).toBe(SEASON_TICKS);
    expect(member(due, 'japheth')).toMatchObject({ where: at(map.home), load: null });
    // All of it was laid in (less the season's spoilage of the stores).
    expect(due.stock.stores).toBeCloseTo(load * (1 - STORES_SPOILAGE), 9);
  });

  it('two storekeepers never carry more than the stores lack, and both stop at the target', () => {
    const s = acting(storing(400, STORES_TARGET - 45), { type: 'set_role', member: 'japheth', role: 'storekeeper' }, { type: 'set_role', member: 'shem', role: 'storekeeper' });
    const loads = run(s, 1).members.filter((m) => m.load !== null).map((m) => m.load?.amount);
    expect(loads.reduce((a = 0, b = 0) => a + b, 0)).toBeCloseTo(45, 9);
    const done = run(s, 1200);
    expect(done.stock.stores).toBeLessThanOrEqual(STORES_TARGET + 1e-9);
    expect(done.members.filter((m) => m.role === 'storekeeper').every((m) => m.load === null && m.why === 'stores_full')).toBe(true);
  });

  it('the same seed and the same actions give the same states, and a state with a load on its way survives a JSON round trip', () => {
    const go = () => run(acting(storing(400), { type: 'set_role', member: 'japheth', role: 'storekeeper' }, { type: 'set_role', member: 'ham', role: 'farmer' }), 2 * SEASON_TICKS + 30);
    const a = go();
    const b = go();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const carrying = run(acting(storing(400), { type: 'set_role', member: 'japheth', role: 'storekeeper' }), 10);
    expect(member(carrying, 'japheth').load?.cargo).toBe('food');
    const text = JSON.stringify(carrying);
    expect(JSON.parse(text)).toEqual(carrying);
    expect(invalidRtStateField(JSON.parse(JSON.stringify(asInPlay(carrying))))).toBeNull();
    expect(JSON.stringify(run(JSON.parse(text) as RtState, 300))).toBe(JSON.stringify(run(carrying, 300)));
  });
});

describe('the review of step 22g: a farmer who holds food from the larder (rules section 5, the farmer’s row)', () => {
  const SOWING = 4 * SEASON_TICKS;
  const GROWING = 5 * SEASON_TICKS;
  const HARVEST = 6 * SEASON_TICKS;
  const FALLOW = 7 * SEASON_TICKS;
  const FARMING = ['sow', 'tend', 'reap'];
  /** The fields sown and tended in full: a crop to reap in harvest. */
  const grown = (s: RtState) => patchRt(s, { fields: s.fields.map((f) => ({ ...f, sown: SOWN_MAX, tended: SOWN_MAX })) });
  /** Japheth made the storekeeper `pre` ticks before `t0`, and those ticks played. */
  function keeper(t0: number, pre: number, prepare: (s: RtState) => RtState = (s) => s): RtState {
    return run(acting(prepare(patchRt(storing(400), { tick: t0 - pre })), { type: 'set_role', member: 'japheth', role: 'storekeeper' }), pre);
  }
  const farmer = (s: RtState) => acting(s, { type: 'set_role', member: 'japheth', role: 'farmer' });
  /** The ticks until `until` holds (−1 when it does not within `limit`). */
  function ticksUntil(s: RtState, until: (x: RtState) => boolean, limit = SEASON_TICKS): number {
    let x = s;
    for (let i = 0; i <= limit; i++) {
      if (until(x)) return i;
      x = run(x, 1);
    }
    return -1;
  }
  const farming = (x: RtState) => FARMING.includes(member(x, 'japheth').doing);
  const empty = (x: RtState) => member(x, 'japheth').load === null;

  for (const [season, t0, prepare] of [
    ['sowing', SOWING, (s: RtState) => s],
    ['harvest', HARVEST, grown],
  ] as const) {
    it(`made a farmer at home with a load just taken at the start of ${season}, he gives it back to the larder and farms from the same tick as a farmer given the role at home`, () => {
      const taken = keeper(t0, 0, prepare);
      expect(member(taken, 'japheth').load?.amount).toBe(CROP_LOAD);
      expect(taken.stock.larder).toBe(400 - CROP_LOAD);
      const turned = farmer(taken);
      expect(member(turned, 'japheth').load).toBeNull();
      expect(turned.stock.larder).toBe(400);
      // Nothing is left of the storekeeper: the state is the one of a farmer given the role at home.
      const twin = farmer(prepare(patchRt(storing(400), { tick: t0 })));
      expect(turned).toEqual(twin);
      expect(ticksUntil(turned, farming)).toBe(ticksUntil(twin, farming));
      expect(ticksUntil(turned, farming)).toBeGreaterThan(0);
    });

    it(`made a farmer on the way to the ark in ${season}, he carries the load home first and then farms; he never stores`, () => {
      for (const pre of [5, 60]) {
        const carrying = keeper(t0, pre, prepare);
        const load = member(carrying, 'japheth').load?.amount ?? 0;
        expect(load, `${pre}`).toBeGreaterThan(CROP_LOAD - 1);
        const turned = farmer(carrying);
        expect(member(turned, 'japheth'), `${pre}`).toMatchObject({ doing: 'carry', why: null });
        const home = ticksUntil(turned, empty);
        const back = run(turned, home);
        expect(hexOfMember(member(back, 'japheth')), `${pre}`).toBe(map.home);
        expect(back.stock.larder, `${pre}`).toBeCloseTo(carrying.stock.larder + load, 9);
        expect(back.stock.stores, `${pre}`).toBeLessThanOrEqual(carrying.stock.stores + 1e-9);
        // From home, as a farmer given the role there at that tick.
        const twin = farmer(patchRt(prepare(patchRt(storing(400), { tick: back.tick })), { stock: back.stock }));
        expect(ticksUntil(turned, farming), `${pre}`).toBe(home + ticksUntil(twin, farming));
        let x = turned;
        for (let i = 0; i < SEASON_TICKS / 2; i++, x = run(x, 1)) expect(member(x, 'japheth').doing, `${pre}, tick ${x.tick}`).not.toBe('store');
      }
    });
  }

  it('in fallow or growing, with the fields needing nothing, he lays in a load that fits before the season ends, and is at the fields when sowing begins', () => {
    for (const t0 of [FALLOW, GROWING]) {
      const carrying = keeper(t0, 520);
      const load = member(carrying, 'japheth').load?.amount ?? 0;
      expect(load).toBeGreaterThan(10);
      const turned = farmer(carrying);
      expect(member(turned, 'japheth')).toMatchObject({ doing: 'store', why: 'fields_need_nothing' });
      const done = ticksUntil(turned, empty);
      expect(done).toBeGreaterThan(0);
      let x = turned;
      for (let i = 0; i < done; i++, x = run(x, 1)) expect(member(x, 'japheth'), `${t0}, tick ${x.tick}`).toMatchObject({ doing: 'store', why: 'fields_need_nothing' });
      expect(x.stock.stores).toBeCloseTo(carrying.stock.stores + load, 9);
      expect(x.stock.larder).toBe(carrying.stock.larder);
      if (t0 === FALLOW) {
        const sowing = run(x, t0 + SEASON_TICKS - x.tick);
        expect(member(sowing, 'japheth')).toMatchObject({ load: null, where: { kind: 'place' } });
        expect(ticksUntil(sowing, farming)).toBeLessThanOrEqual(1);
      }
      // The reverse: a farmer who stores, made the storekeeper, goes on with the load.
      const keeping = acting(run(turned, 10), { type: 'set_role', member: 'japheth', role: 'storekeeper' });
      expect(member(keeping, 'japheth')).toMatchObject({ doing: 'store', why: null, load: member(run(turned, 10), 'japheth').load });
    }
  });

  it('in fallow, a load more than he can lay in before sowing goes home into the larder, and he takes only what fits', () => {
    const carrying = keeper(FALLOW, 20);
    const turned = farmer(carrying);
    expect(member(turned, 'japheth')).toMatchObject({ doing: 'carry', why: null, load: { amount: CROP_LOAD } });
    // At home the load goes into the larder, and he takes again what he can lay in by the sizing rule.
    const home = ticksUntil(turned, (x) => x.stock.larder > carrying.stock.larder);
    const back = run(turned, home);
    const again = member(back, 'japheth').load?.amount ?? 0;
    expect(hexOfMember(member(back, 'japheth'))).toBe(map.home);
    expect(back.stock.larder).toBeCloseTo(carrying.stock.larder + CROP_LOAD - again, 9);
    expect(again).toBeGreaterThan(0);
    expect(again).toBeLessThan(CROP_LOAD - 5);
    const sowing = run(back, FALLOW + SEASON_TICKS - back.tick);
    expect(member(sowing, 'japheth')).toMatchObject({ load: null, where: { kind: 'place' } });
    expect(ticksUntil(sowing, farming)).toBeLessThanOrEqual(1);
  });
});

describe('step 22h (the review of step 22g): the reason a farmer is shown with is true', () => {
  const SOWING = 4 * SEASON_TICKS;
  const FALLOW = 7 * SEASON_TICKS;
  const japheth = (s: RtState) => view(s).members.find((m) => m.id === 'japheth');
  const farmer = (s: RtState) => acting(s, { type: 'set_role', member: 'japheth', role: 'farmer' });

  it('made a farmer at home in the last 30 to 40 ticks of a sowing, he walks to the fields for the next season and tells no reason while sowing is left on them', () => {
    for (const late of [30, 35, 40]) {
      let s = farmer(patchRt(storing(400), { tick: SOWING + SEASON_TICKS - late }));
      const faults: string[] = [];
      let walked = 0;
      while (s.tick < SOWING + SEASON_TICKS) {
        s = run(s, 1);
        faults.push(...whyFaults(s), ...viewWhyFaults(s));
        const j = japheth(s);
        if (s.tick < SOWING + SEASON_TICKS && j?.doing === 'walk_to_work') {
          walked++;
          // Nothing is sown yet: the fields need sowing, though he cannot reach them before the season ends.
          expect(j.why, `${late} before the end, at ${s.tick}`).toBeNull();
        }
      }
      expect(walked, `${late}`).toBeGreaterThan(late / 2);
      expect(faults, `${late}`).toEqual([]);
    }
  });

  it('a farmer who waited at the fields through fallow is not shown with fallow’s reason at the first tick of sowing, and sows from his step in it', () => {
    let s = farmer(patchRt(storing(400), { tick: FALLOW }));
    s = run(s, SEASON_TICKS);
    expect(s.tick).toBe(FALLOW + SEASON_TICKS);
    const held = member(s, 'japheth');
    // The state still holds the reason of fallow's last step; the view does not tell it, the fields need sowing now.
    expect([held.doing, held.why]).toEqual(['idle', 'fields_need_nothing']);
    expect(japheth(s)?.why).toBeNull();
    expect(viewWhyFaults(s)).toEqual([]);
    expect(japheth(run(s, 1))).toMatchObject({ doing: 'sow', why: null });
    // Mid-season, with the fields sown in full, the reason is told as the state has it.
    const sown = run(patchRt(s, { fields: s.fields.map((f) => ({ ...f, sown: SOWN_MAX })) }), 5);
    expect(japheth(sown)?.why).toBe('fields_need_nothing');
  });

  /**
   * Japheth made a farmer at `start` at `tick`, with every field of his zone done for the season but
   * `needing` (unsown in `sowing`, untended in `growing`, unreaped in `harvest`), `bundled` crop lying at
   * a field (or none), and the larder and the logs as given; one tick played.
   */
  function outOfReach(tick: number, start: number, needing: number, bundled: number | null, larder: number, logs: number): RtState {
    const season = Math.floor(tick / SEASON_TICKS) % 4;
    const s = storing(larder);
    const fields = s.fields.map((f) => {
      if (!map.householdFields.includes(f.hex)) return f;
      const lying = f.hex === bundled ? 10 : 0;
      if (season === 0) return { ...f, sown: f.hex === needing ? 0 : SOWN_MAX, tended: 0, reaped: 0, bundled: lying };
      if (season === 1) return { ...f, sown: SOWN_MAX, tended: f.hex === needing ? 0 : SOWN_MAX, reaped: 0, bundled: lying };
      return { ...f, sown: f.hex === needing ? SOWN_MAX : 0, tended: f.hex === needing ? SOWN_MAX : 0, reaped: 0, bundled: lying };
    });
    const placed = withMembers(patchRt(s, { tick, fields, stock: { ...s.stock, logs } }), { japheth: { where: at(start), route: [] } });
    return run(farmer(placed), 1);
  }
  const [far, , middle, , , , , other] = map.householdFields as [number, number, number, number, number, number, number, number];

  /** What Japheth does and the reason he tells, after `outOfReach`. */
  const told = (s: RtState) => [member(s, 'japheth').doing, member(s, 'japheth').why];
  const SOWN_BY = SOWING + SEASON_TICKS;
  const TENDED_BY = SOWING + 2 * SEASON_TICKS;
  const REAPED_BY = SOWING + 3 * SEASON_TICKS;

  it('in sowing and growing, with the work left only on a field out of reach, a farmer who fetches crop meanwhile tells no reason', () => {
    const got = [SOWN_BY - 220, TENDED_BY - 220].map((t) => told(outOfReach(t, far, other, middle, STORE_RESERVE, 0)));
    expect(got).toEqual([
      ['walk_to_pile', null],
      ['walk_to_pile', null],
    ]);
  });

  it('in sowing and growing, with the work left only on a field out of reach, a farmer who hews meanwhile tells no reason', () => {
    const got = [SOWN_BY - 110, TENDED_BY - 110].map((t) => told(outOfReach(t, map.ark, far, null, STORE_RESERVE, 50)));
    expect(got).toEqual([
      ['hew', null],
      ['hew', null],
    ]);
  });

  it('in harvest, with the reaping left only on a field out of reach, a farmer who fetches crop, stores or hews meanwhile tells no reason, on the way and at the ark too', () => {
    const storingLoad = outOfReach(REAPED_BY - 60, map.home, far, null, 400, 0);
    const got = [
      told(outOfReach(REAPED_BY - 20, map.home, far, other, STORE_RESERVE, 0)),
      told(storingLoad),
      told(runUntil(storingLoad, (x) => member(x, 'japheth').doing === 'store', 60)),
      told(outOfReach(REAPED_BY - 20, map.home, far, null, STORE_RESERVE, 50)),
    ];
    expect(got).toEqual([
      ['walk_to_pile', null],
      ['carry', null],
      ['store', null],
      ['walk_to_work', null],
    ]);
    // With the reaping done on every field, the reason is told as before.
    expect(told(outOfReach(REAPED_BY - 60, map.home, -1, null, 400, 0))).toEqual(['carry', 'fields_need_nothing']);
  });

  /*
   * Storing in sowing or growing under the same untrue reason was not found in any prepared state (every
   * start at home, the ark or a field, each field left, every 10 ticks of the season's end): the load's
   * walk home, to the ark and from there to the fields never fits where the field left is out of reach.
   * The cure is the same expression (loops.ts `farmerWhy`).
   */

  it('over the review’s grid (each season, made a farmer early, late and on the last tick, after 0 to 200 ticks as storekeeper): no reason that is not true, in the state or in the view', () => {
    const faults: string[] = [];
    let cases = 0;
    for (const season of [4, 5, 6, 7]) {
      for (const at of [0, 1, SEASON_TICKS - 40, SEASON_TICKS - 30, SEASON_TICKS - 1]) {
        for (const pre of [0, 3, 40, 200]) {
          let s = farmer(run(acting(patchRt(storing(400), { tick: season * SEASON_TICKS + at - pre }), { type: 'set_role', member: 'japheth', role: 'storekeeper' }), pre));
          cases++;
          for (let i = 0; i < SEASON_TICKS + 60; i++) {
            s = run(s, 1);
            for (const f of [...whyFaults(s), ...viewWhyFaults(s)]) if (faults.length < 5) faults.push(`${season} ${at} ${pre}: ${f}`);
          }
        }
      }
    }
    expect(cases).toBe(80);
    expect(faults).toEqual([]);
  });
});

describe('step 22i (decision 235): a farmer who waits while work is left out of reach tells it', () => {
  const [far, , , , , , , other] = map.householdFields as [number, number, number, number, number, number, number, number];
  const japheth = (s: RtState) => view(s).members.find((m) => m.id === 'japheth');
  /** Japheth made a farmer at `start` at `tick` (seed 1, U75's prepared start), every field of his zone done for the season but `needing` (−1: none), no logs, the larder at its reserve; one tick played. */
  function waiting(t: number, start: number, needing: number): RtState {
    const season = Math.floor(t / SEASON_TICKS) % 4;
    const s = storing(STORE_RESERVE);
    const fields = s.fields.map((f) => {
      if (!map.householdFields.includes(f.hex)) return f;
      if (season === 0) return { ...f, sown: f.hex === needing ? 0 : SOWN_MAX, tended: 0, reaped: 0, bundled: 0 };
      if (season === 1) return { ...f, sown: SOWN_MAX, tended: f.hex === needing ? 0 : SOWN_MAX, reaped: 0, bundled: 0 };
      return { ...f, sown: f.hex === needing ? SOWN_MAX : 0, tended: f.hex === needing ? SOWN_MAX : 0, reaped: 0, bundled: 0 };
    });
    const placed = withMembers(patchRt(s, { tick: t, fields, stock: { ...s.stock, logs: 0 } }), { japheth: { where: at(start), route: [] } });
    return run(acting(placed, { type: 'set_role', member: 'japheth', role: 'farmer' }), 1);
  }
  const told = (s: RtState) => [member(s, 'japheth').doing, member(s, 'japheth').why, japheth(s)?.why];

  for (const [season, name] of [
    [4, 'sowing'],
    [5, 'growing'],
  ] as const) {
    it(`in ${name}, at a done field with the work left only on a field out of reach, he waits and tells fields_out_of_reach to the season's end; then the view tells what is true`, () => {
      const end = (season + 1) * SEASON_TICKS;
      let s = waiting(end - 200, other, far);
      let ticks = 0;
      while (s.tick < end) {
        expect(told(s), `${s.tick}`).toEqual(['idle', 'fields_out_of_reach', 'fields_out_of_reach']);
        ticks++;
        s = run(s, 1);
      }
      // About as long as U75 measured the untrue line.
      expect(ticks).toBeGreaterThanOrEqual(150);
      // The season's first tick: the state still holds the last season's reason; the view does not tell
      // it, the fields need him now (growing's tending, harvest's reaping), and his step in it works them.
      expect(member(s, 'japheth').why).toBe('fields_out_of_reach');
      expect(japheth(s)?.why).toBeNull();
      expect(told(run(s, 1))).toEqual([season === 4 ? 'tend' : 'reap', null, null]);
    });
  }

  it('in harvest, from a done field, he walks home telling no reason and waits there telling fields_out_of_reach; at fallow’s first tick the view tells fields_need_nothing', () => {
    const end = 7 * SEASON_TICKS;
    let s = waiting(end - 200, other, far);
    expect(told(s)).toEqual(['walk_home', null, null]);
    s = runUntil(s, (x) => member(x, 'japheth').doing !== 'walk_home', 200);
    let ticks = 0;
    while (s.tick < end) {
      expect(told(s), `${s.tick}`).toEqual(['idle', 'fields_out_of_reach', 'fields_out_of_reach']);
      ticks++;
      s = run(s, 1);
    }
    expect(ticks).toBeGreaterThan(50);
    expect(japheth(s)?.why).toBe('fields_need_nothing');
  });

  it('with every field done he tells fields_need_nothing, as before, in sowing, growing and harvest', () => {
    expect([4, 5, 6].map((season) => told(waiting((season + 1) * SEASON_TICKS - 200, other, -1)))).toEqual([
      ['idle', 'fields_need_nothing', 'fields_need_nothing'],
      ['idle', 'fields_need_nothing', 'fields_need_nothing'],
      ['walk_home', 'fields_need_nothing', 'fields_need_nothing'],
    ]);
  });

  /*
   * The review of step 22i: the reason is told where no way leads to the field, too (the line says "can't
   * be reached in time", not "too far"). Every household field lies in the protected home valley, and a
   * way between two places runs through home (network.ts `wayBetween`), so a field has no way from a
   * farmer who has a way home only where the field itself has none: land round it that is not explored.
   * A farmer with no way home is cut off, and `cut_off` is told first (priority.ts `nextStep`), whatever
   * his loop would tell.
   */
  it('where no way leads to the field with the work left (land round it not explored), a farmer at a done field tells fields_out_of_reach; one cut off from home by unsafe or threatened land tells cut_off', () => {
    const island = (start: number): RtState => {
      const s0 = storing(STORE_RESERVE);
      const explored = s0.explored.slice();
      for (const n of neighbours(far)) explored[n] = 0;
      const fields = s0.fields.map((f) => (map.householdFields.includes(f.hex) ? { ...f, sown: f.hex === far ? 0 : SOWN_MAX, tended: 0, reaped: 0, bundled: 0 } : f));
      const placed = withMembers(patchRt(s0, { tick: 5 * SEASON_TICKS - 500, fields, explored, stock: { ...s0.stock, logs: 0 } }), { japheth: { where: at(start), route: [] } });
      return run(acting(placed, { type: 'set_role', member: 'japheth', role: 'farmer', zone: centreOf(far) }), 1);
    };
    // 500 ticks before the sowing ends, at a done field of the zone from which the field left could be reached in time if a way led there.
    const done = map.householdFields.find((f) => f !== far && !neighbours(far).includes(f) && withinReach(f, centreOf(far), FIELD_ZONE_REACH_MM)) as number;
    const s = island(done);
    expect(wayBetween(networkFor(working(s), working(s).members.find((m) => m.id === 'japheth') as WorkingMember), done, far)).toBeNull();
    expect(told(s)).toEqual(['idle', 'fields_out_of_reach', 'fields_out_of_reach']);
    // Cut off: standing in a region beyond land made unsafe or threatened (not opened for him), with the work left on a field he could otherwise reach.
    const plain = map.hexes.findIndex((h) => h.region === 'eastern_plain' && h.terrain !== 'water');
    const others = Object.fromEntries((Object.keys(REGION_DEFS) as RegionId[]).filter((r) => r !== 'home_valley' && r !== 'eastern_plain').map((r) => [r, 'unsafe'])) as Partial<Record<RegionId, RegionStatus>>;
    for (const status of ['unsafe', 'threatened'] as const) {
      const regions = withRegions(waiting(5 * SEASON_TICKS - 200, plain, far), { ...others, ...Object.fromEntries(Object.keys(others).map((r) => [r, status])), eastern_plain: 'threatened' });
      const after = run(withMembers(regions, { japheth: { where: at(plain), route: [] } }), 1);
      expect(told(after), status).toEqual(['idle', 'cut_off', 'cut_off']);
    }
  });

  it('over whole seasons on U75’s prepared start (seed 1) and seeds 2, 5 and 12, and the review’s grid: the reason stands exactly where it is true, in the state and at each season’s first tick in the view', { timeout: LONG_PLAY_MS }, () => {
    const faults: string[] = [];
    const outBySeed = new Map<string, number>();
    let needNothing = 0;
    for (const play of reasonPlays()) {
      const key = play.name.replace(/ season.*$/, '');
      playReasons(play, (before, after) => {
        const r = fieldReasonFaults(before, after);
        for (const f of r.faults) if (faults.length < 8) faults.push(`${play.name}: ${f}`);
        outBySeed.set(key, (outBySeed.get(key) ?? 0) + r.outOfReach);
        needNothing += r.needNothing;
        if (after.tick % SEASON_TICKS !== 0) return;
        // The view at a season's first tick: a farmer who waits is told with the reason this season makes true.
        const w = working(after);
        for (const m of view(after).members) {
          const x = w.members.find((y) => y.id === m.id);
          if (!x || x.role !== 'farmer' || m.doing !== 'idle') continue;
          const want = !workLeftFor(after, m.id) ? 'fields_need_nothing' : fieldsNeed(w, x, hexOfMember(x)) ? null : 'fields_out_of_reach';
          if (m.why !== want && faults.length < 8) faults.push(`${play.name}: view of ${m.id} at ${after.tick} tells ${m.why}, ${want} is true`);
        }
      });
    }
    expect(faults).toEqual([]);
    // The new reason is told on every seed's whole seasons, and the old one where it is true.
    for (const seed of REASON_SEEDS) expect(outBySeed.get(`seed ${seed}`), `seed ${seed}`).toBeGreaterThan(0);
    expect(needNothing).toBeGreaterThan(0);
  });

  it('changes no rule: every play steps, walks and yields as on the code before step 22i (reason-pinned.json, the reasons left out)', { timeout: LONG_PLAY_MS }, () => {
    const pinned = JSON.parse(readFileSync(new URL('./reason-pinned.json', import.meta.url), 'utf8')) as { name: string; print: string }[];
    const plays = reasonPlays();
    expect(plays.map((p) => p.name)).toEqual(pinned.map((p) => p.name));
    plays.forEach((p, i) => expect(playReasons(p), p.name).toBe(pinned[i]?.print));
  });
});

describe('decision 203: the food forecast stays honest with a storekeeper at work', () => {
  const near = map.smiths[0] as number;
  /** Larders round the meal, the reserve and a load above it. */
  const LARDERS = [8.05, 14.05, 20.05, 21, 26, 35, 50.05];
  /** A household that stores: a storekeeper and a farmer, a smith's visit or none, the larder set, and `carried` ticks played so that a load may be on its way. */
  function config(season: number, visits: number, stores: number, larder: number, carried: number): RtState {
    let s = patchRt(storing(larder, stores), { tick: (4 + season) * SEASON_TICKS, tools: { felling: 50, shaping: 50 } });
    s = acting(s, { type: 'set_role', member: 'japheth', role: 'storekeeper' }, { type: 'set_role', member: 'shem', role: 'farmer' });
    if (visits > 0) s = acting(s, { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: near, sets: ['felling'] } });
    return run(s, carried);
  }
  /** The least larder (to 1e-6) at which the view says the food lasts for at least `n` season ends, the rest of the state as it is. */
  function threshold(s: RtState, n: number): number {
    let low = 0;
    let high = 120;
    while (high - low > 1e-6) {
      const mid = (low + high) / 2;
      if (view(patchRt(s, { stock: { ...s.stock, larder: mid } })).food.foodSeasons >= n) high = mid;
      else low = mid;
    }
    return high;
  }

  it('no food_out within the season ends the view says the food lasts, with a load on its way or none', { timeout: LONG_PLAY_MS }, () => {
    let cases = 0;
    let lasting = 0;
    let carrying = 0;
    for (let season = 0; season < 4; season++) {
      for (const visits of [0, 1]) {
        for (const stores of [0, 5]) {
          for (const carried of [0, 30]) {
            const base = config(season, visits, stores, 60, carried);
            const states = [...LARDERS.map((l) => config(season, visits, stores, l, carried)), ...[1, 2, 3].map((n) => patchRt(base, { stock: { ...base.stock, larder: threshold(base, n) } }))];
            for (const at of states) {
              cases++;
              if (ledger(at).toStores > 0) carrying++;
              const said = view(at).food.foodSeasons;
              if (said === 0) continue;
              lasting++;
              const first = Math.floor(at.tick / SEASON_TICKS);
              let s = at;
              while (s.tick < (first + said) * SEASON_TICKS) {
                const r = tick(s);
                expect(r.ok, `${season} ${visits} ${stores} ${carried}, larder ${at.stock.larder}: said ${said}, failed at ${s.tick}`).toBe(true);
                if (!r.ok) break;
                s = r.state;
              }
            }
          }
        }
      }
    }
    expect(cases).toBe(4 * 2 * 2 * 2 * (LARDERS.length + 3));
    expect(lasting).toBeGreaterThan(cases / 2);
    expect(carrying).toBeGreaterThan(cases / 4);
  });
});
