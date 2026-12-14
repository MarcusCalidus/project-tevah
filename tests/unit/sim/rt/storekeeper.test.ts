import { describe, expect, it } from 'vitest';
import { CAREFUL } from '../../../../tools/campaign/rt-policy.ts';
import { tickRunDriver } from '../../../../tools/campaign/tick-driver.ts';
import { STORES_SPOILAGE, STORES_TARGET } from '../../../../src/sim/data/food.ts';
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
import { checkTick, ledger } from './food-ledger.ts';
import type { LedgerFault } from './food-ledger.ts';
import { ACCOUNT, acting, allExplored, asInPlay, at, fedGame, LONG_PLAY_MS, member, patchRt, play, run, runUntil, withRegions } from './helpers.ts';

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
    };
    const faults: LedgerFault[] = [];
    let carried = 0;
    s = play(s, 4 * SEASON_TICKS, actions, (before, after) => {
      const fault = checkTick(before, after);
      if (fault) faults.push(fault);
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
