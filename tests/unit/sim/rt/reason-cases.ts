import { SOWN_MAX } from '../../../../src/sim/data/food.ts';
import { SEASON_TICKS, STORE_RESERVE } from '../../../../src/sim/data/rt.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { atStage } from '../helpers.ts';
import { acting, allExplored, fedGame, fnv1a, patchRt, run } from './helpers.ts';
import { prepared } from './stay-cases.ts';

/*
 * Step 22i (decision 235): the plays on which a farmer's reason is checked, and on which the new reason
 * is proved to change no rule. This file runs unchanged on the code before step 22i (57f792a0), which
 * recorded reason-pinned.json: for each play, a fingerprint of every tick's members, stocks and fields
 * and of the whole last state, each with every member's reason (`why`) left out. The plays:
 * - the review's grid of step 22h (storekeeper.test.ts): Japheth made a farmer in each season, early,
 *   late and on its last tick, after 0 to 200 ticks as storekeeper, on the prepared start of U75's
 *   record (`storing`, seed 1); 660 ticks each;
 * - whole sowings, growing seasons and harvests on that start for seeds 1, 2, 5 and 12: the household's
 *   fields as the season begins them (unsown, sown, sown and tended), no logs and the larder at its
 *   reserve (so that a farmer with nothing on the fields waits), one or two farmers made at the
 *   season's start or 300, 450 or 520 ticks into it, played to 20 ticks past its end;
 * - the prepared starts with farmers of stay-cases.ts for seeds 1, 2, 5 and 12, through a whole year.
 */

/** The prepared start of U75's record (storekeeper.test.ts `storing`): the compartments finished, food_drying learned, everything explored. */
export function storing(seed: number, larder = 400, stores = 0): RtState {
  const late = atStage(newGame(seed), 'coating');
  const s0 = allExplored(fedGame(seed, larder));
  return patchRt(s0, {
    design: late.design,
    built: late.built,
    passed: late.passed,
    learned: ['carpentry', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying'],
    stock: { ...s0.stock, larder, stores },
  });
}

/** One play: a start and how many ticks it runs. */
export interface ReasonPlay {
  readonly name: string;
  readonly start: RtState;
  readonly ticks: number;
}

/** The seeds the whole seasons are played on. */
export const REASON_SEEDS = [1, 2, 5, 12] as const;

/** A whole season of `season` (0 sowing, 1 growing, 2 harvest) in the second year, its farmers made `at` ticks into it. */
export function seasonPlay(seed: number, season: number, at: number, two: boolean): ReasonPlay {
  const map = getMap();
  const s0 = storing(seed, STORE_RESERVE);
  const fields = s0.fields.map((f) => {
    if (!map.householdFields.includes(f.hex)) return f;
    if (season === 0) return { ...f, sown: 0, tended: 0, reaped: 0, bundled: 0 };
    if (season === 1) return { ...f, sown: SOWN_MAX, tended: 0, reaped: 0, bundled: 0 };
    return { ...f, sown: SOWN_MAX, tended: SOWN_MAX, reaped: 0, bundled: 0 };
  });
  let s = patchRt(s0, { tick: (4 + season) * SEASON_TICKS + at, fields, stock: { ...s0.stock, logs: 0 } });
  s = acting(s, { type: 'set_role', member: 'japheth', role: 'farmer' });
  if (two) s = acting(s, { type: 'set_role', member: 'ham', role: 'farmer' });
  return { name: `seed ${seed} season ${season} at ${at}${two ? ' two farmers' : ''}`, start: s, ticks: SEASON_TICKS - at + 20 };
}

/** Every play of this file, in a fixed order. */
export function reasonPlays(): ReasonPlay[] {
  const plays: ReasonPlay[] = [];
  for (const season of [4, 5, 6, 7]) {
    for (const at of [0, 1, SEASON_TICKS - 40, SEASON_TICKS - 30, SEASON_TICKS - 1]) {
      for (const pre of [0, 3, 40, 200]) {
        const keeper = run(acting(patchRt(storing(1, 400), { tick: season * SEASON_TICKS + at - pre }), { type: 'set_role', member: 'japheth', role: 'storekeeper' }), pre);
        plays.push({ name: `grid ${season} ${at} ${pre}`, start: acting(keeper, { type: 'set_role', member: 'japheth', role: 'farmer' }), ticks: SEASON_TICKS + 60 });
      }
    }
  }
  for (const seed of REASON_SEEDS) for (const season of [0, 1, 2]) for (const at of [0, 300, 450, 520]) for (const two of [false, true]) plays.push(seasonPlay(seed, season, at, two));
  for (const seed of REASON_SEEDS) plays.push({ name: `prepared ${seed}`, start: prepared(seed, true, false), ticks: 4 * SEASON_TICKS });
  return plays;
}

/** A state with every member's reason left out. */
function withoutWhy(s: RtState): unknown {
  return { ...s, members: s.members.map((m) => ({ ...m, why: null })) };
}

/**
 * Plays `play` tick by tick with the engine's own `tick`, calling `each(before, after)` on every tick,
 * and returns its fingerprint with the reasons left out: every tick's members, stocks and fields, and
 * the last state whole. Throws on a failure.
 */
export function playReasons(play: ReasonPlay, each: (before: RtState, after: RtState) => void = () => undefined): string {
  let s = play.start;
  let trail = '';
  for (let i = 0; i < play.ticks; i++) {
    const r = tick(s);
    if (!r.ok) throw new Error(`${play.name}: failed at ${s.tick}`);
    each(s, r.state);
    s = r.state;
    trail = fnv1a(trail + JSON.stringify([s.members.map((m) => ({ ...m, why: null })), s.stock, s.fields]));
  }
  return `${trail}:${fnv1a(JSON.stringify(withoutWhy(s)))}`;
}
