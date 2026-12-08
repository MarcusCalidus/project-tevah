import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../src/sim/data/rt.ts';
import { getMap } from '../../../src/sim/mapgen.ts';
import { tick } from '../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../src/sim/rt/types.ts';
import { view } from '../../../src/sim/rt/view.ts';
import { acting, allExplored, fedGame, patchRt, withMembers } from '../sim/rt/helpers.ts';

/*
 * Step 22c, the review's B1 (rules section 8): whenever the view says the food lasts for N season ends,
 * the engine played on as the household stands has no `food_out` at any of them. A sweep that would
 * have found the case of the review (a load of crop that comes home before the smith takes his price):
 * every season, at its start and 200 and 400 ticks into it (one seed each); nobody, one member or two
 * members going to the smith (the near smith is reached in about 470 ticks, the far one in about 630,
 * so the prices fall into the first and the second season of the count, apart or together); food
 * coming home in between (a bundled crop, a load carried, the harvest reaped); stores of 0 and 5; and
 * larders just above every point where the count goes up (found by halving on the view itself: the
 * least larder that says one, two and three), and in steps below and just above the meal and the meal
 * and one and two prices.
 */

const map = getMap();
const NEAR = map.smiths[0] as number;
const FAR = map.smiths[1] as number;
const SEASONS = ['sowing', 'growing', 'harvest', 'fallow'] as const;
/** Larders round the meal (8) and the meal and one and two prices (14, 20): the food that comes home in these states is 3.5 at the most before the harvest. */
const ROUND = [7.9, 8.05, 11, 12.5, 13.5, 13.9, 14.05, 17, 18.5, 19.5, 19.9, 20.05];

function config(seed: number, season: number, offset: number, visits: number, stores: number): RtState {
  let s = allExplored(fedGame(seed));
  s = patchRt(s, { tick: (4 + season) * SEASON_TICKS + offset, stock: { ...s.stock, stores }, tools: { ...s.tools, felling: 50, shaping: 50 } });
  const [a, b] = map.householdFields;
  s = patchRt(s, {
    fields: s.fields.map((f) => {
      if (!map.householdFields.includes(f.hex)) return f;
      const tended = season === 0 ? 0 : season === 1 ? 10 : 20;
      return { ...f, sown: season === 3 ? 0 : 20, tended: season === 3 ? 0 : tended, reaped: 0, bundled: f.hex === a ? 0.5 : f.hex === b ? 2 : 0 };
    }),
  });
  s = withMembers(s, { noah: { load: { cargo: 'food', amount: 1 } } });
  s = acting(s, { type: 'set_role', member: 'shem', role: 'farmer' });
  if (visits >= 1) s = acting(s, { type: 'order', member: 'ham', order: { kind: 'visit_smith', settlement: NEAR, sets: ['felling'] } });
  if (visits >= 2) s = acting(s, { type: 'order', member: 'japheth', order: { kind: 'visit_smith', settlement: FAR, sets: ['shaping'] } });
  return s;
}

const withLarder = (s: RtState, larder: number) => patchRt(s, { stock: { ...s.stock, larder } });

/** The least larder (to 1e-6) at which the view says the food lasts for at least `n` season ends. */
function threshold(s: RtState, n: number): number {
  let low = 0;
  let high = 80;
  while (high - low > 1e-6) {
    const mid = (low + high) / 2;
    if (view(withLarder(s, mid)).food.foodSeasons >= n) high = mid;
    else low = mid;
  }
  return high;
}

interface Played {
  readonly out: number | null;
  readonly paidIn: number[];
  readonly homeBeforePaid: boolean;
}

/** Plays to the `n`-th season end from the state's season: the season (from 0) of a `food_out`, the seasons each price was paid in, and whether food came home before a price was paid. */
function playOn(s: RtState, n: number): Played {
  const first = Math.floor(s.tick / SEASON_TICKS);
  const paidIn: number[] = [];
  let home = false;
  let homeBeforePaid = false;
  let at = s;
  while (at.tick < (first + n) * SEASON_TICKS) {
    const r = tick(at);
    if (!r.ok) return { out: Math.floor(at.tick / SEASON_TICKS) - first, paidIn, homeBeforePaid };
    for (const e of r.events) {
      if (e.id !== 'tools_repaired') continue;
      paidIn.push(Math.floor(at.tick / SEASON_TICKS) - first);
      if (home) homeBeforePaid = true;
    }
    // Food came home: the larder grew within a season (not by a season's end).
    if (r.state.stock.larder > at.stock.larder + 1e-9 && Math.floor(r.state.tick / SEASON_TICKS) === Math.floor(at.tick / SEASON_TICKS)) home = true;
    at = r.state;
  }
  return { out: null, paidIn, homeBeforePaid };
}

describe('step 22c: the food forecast never says more than the engine gives (B1)', () => {
  const paidIn = new Set<string>();
  let homeBeforePaid = 0;

  it.each([
    [1, 0],
    [2, 200],
    [3, 400],
  ])('seed %i, %i ticks into each season: no food_out within the season ends the view says the food lasts', { timeout: 180_000 }, (seed, offset) => {
    let cases = 0;
    let lasting = 0;
    for (let season = 0; season < 4; season++) {
      for (const visits of [0, 1, 2]) {
        for (const stores of [0, 5]) {
          const s = config(seed, season, offset, visits, stores);
          const larders = [...ROUND, ...[1, 2, 3].map((n) => threshold(s, n))];
          for (const larder of larders) {
            const at = withLarder(s, larder);
            const said = view(at).food.foodSeasons;
            cases++;
            if (said === 0) continue;
            lasting++;
            const played = playOn(at, said);
            expect(played.out, `${SEASONS[season]} +${offset}, ${visits} visits, stores ${stores}, larder ${larder}: said ${said}`).toBeNull();
            if (played.paidIn.length > 0) paidIn.add(`${visits}:${played.paidIn.join(',')}`);
            if (played.homeBeforePaid) homeBeforePaid++;
          }
        }
      }
    }
    expect(cases).toBe(4 * 3 * 2 * (ROUND.length + 3));
    expect(lasting).toBeGreaterThan(cases / 2);
  });

  it('covered prices paid in the first and the second season of the count, one visit and two, apart and together, after food came home', () => {
    expect([...paidIn].sort()).toEqual(expect.arrayContaining(['1:0', '1:1', '2:0,1', '2:1,1']));
    expect(homeBeforePaid).toBeGreaterThan(0);
  });
});
