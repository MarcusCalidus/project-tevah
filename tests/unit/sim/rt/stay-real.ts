import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { SeasonId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { cropLeft } from '../../../../src/sim/rt/loops.ts';
import { lossCounts, lossOn } from '../../../../src/sim/rt/staycost.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import { seasonOfTick, yearOfTick } from '../../../../src/sim/rt/time.ts';
import type { RtAction, RtState } from '../../../../src/sim/rt/types.ts';

/*
 * Decision 204, the check against play: the stay played by the real engine (`tick`, with every draw and
 * every hidden value), with the choice and without it, judged by the same reading as staycost.ts
 * (`lossOn`, `lossCounts`): a field is kept from a harvest when more of its crop is left standing at its
 * end with the stay, from a sowing when less is sown on it at its end, and from tending when less crop
 * stands on it at a growing season's end for the tending not done (the review of step 22g); over the
 * seasons from the one under way to the one in which everybody is back at work.
 */

type Snap = ReadonlyMap<number, { readonly sown: number; readonly tended: number; readonly left: number; readonly per: number }>;

/** Whether a stay that keeps the family at home is under way (staycost.ts `stayOf`). */
export function stayUnderWay(s: RtState): boolean {
  const r = s.routine.stay;
  const c = s.comfort?.stage;
  return r === 'called' || r === 'gathered' || r === 'evening' || r === 'rest' || r === 'put_off' || s.routine.atOnce || c === 'called' || c === 'together' || c === 'put_off';
}

function snap(s: RtState): Snap {
  const map = getMap();
  return new Map(
    s.fields
      .filter((f) => map.householdFields.includes(f.hex) && s.explored[f.hex] === 1)
      .map((f) => [f.hex, { sown: f.sown, tended: f.tended, left: cropLeft({ base: s }, f), per: cropLeft({ base: s }, { ...f, sown: 1, tended: 0, reaped: 0 }) }]),
  );
}

/** The fields just before each season's end (by season index), the tick the stay ends (−1: none), and the tick that failed (−1: none). */
function playReal(start: RtState, until: number): { ends: Map<number, Snap>; back: number; failed: number } {
  const ends = new Map<number, Snap>();
  let s = start;
  let back = -1;
  let held = stayUnderWay(s);
  let failed = -1;
  while (s.tick < until) {
    if ((s.tick + 1) % SEASON_TICKS === 0) ends.set(Math.floor(s.tick / SEASON_TICKS), snap(s));
    const r = tick(s);
    if (!r.ok) {
      failed = s.tick;
      break;
    }
    s = r.state;
    if (held && back < 0 && !stayUnderWay(s)) back = s.tick;
    held = held || stayUnderWay(s);
  }
  return { ends, back, failed };
}

/** A loss found in play: the season (as staycost.ts names it), how many fields, how much. */
export interface PlayedLoss {
  readonly season: SeasonId;
  readonly year: number;
  readonly fields: number;
  readonly amount: number;
}

/**
 * What the stay costs when played: for each of the harvest, the sowing and tending (`growing`), the
 * first season of it in which fields were kept from it, or null; `comparable` false when either play
 * failed before the end of a season judged (a failure returns no state to compare; the fields just
 * before the failing tick are what that tick's season ended with). `kinds`: the seasons judged.
 */
export function playedCost(state: RtState, action: RtAction, kinds: readonly SeasonId[] = ['harvest', 'sowing', 'growing']): { harvest: PlayedLoss | null; sowing: PlayedLoss | null; growing: PlayedLoss | null; comparable: boolean } {
  const done = act(state, action);
  if (!done.ok) throw new Error(`refused: ${done.reason}`);
  const first = Math.floor(state.tick / SEASON_TICKS);
  const until = (first + 8) * SEASON_TICKS;
  const a = playReal(done.state, until);
  const b = playReal(state, until);
  const last = Math.max(first, Math.floor(((a.back < 0 ? until : a.back) - 1) / SEASON_TICKS));
  const out: { harvest: PlayedLoss | null; sowing: PlayedLoss | null; growing: PlayedLoss | null; comparable: boolean } = { harvest: null, sowing: null, growing: null, comparable: true };
  for (let k = first; k <= last; k++) {
    const season = seasonOfTick(k * SEASON_TICKS);
    if (season === 'fallow' || !kinds.includes(season) || out[season]) continue;
    const withStay = a.ends.get(k);
    const without = b.ends.get(k);
    if (!withStay || !without) {
      out.comparable = false;
      break;
    }
    let fields = 0;
    let amount = 0;
    for (const [hex, f] of without) {
      const g = withStay.get(hex);
      if (!g) continue;
      const lost = lossOn(season, g, f);
      if (lossCounts(lost)) {
        fields++;
        amount += lost;
      }
    }
    if (fields > 0) out[season] = { season, year: yearOfTick(k * SEASON_TICKS), fields, amount };
  }
  return out;
}
