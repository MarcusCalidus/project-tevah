import { CAREFUL, POLICIES } from '../../../../tools/campaign/rt-policy.ts';
import { tickRunDriver } from '../../../../tools/campaign/tick-driver.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { comfortPossible } from '../../../../src/sim/rt/routine.ts';
import { comfortCost, eveningCost } from '../../../../src/sim/rt/staycost.ts';
import type { RtStayCost } from '../../../../src/sim/rt/staycost.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtAction, RtState, RtWorship } from '../../../../src/sim/rt/types.ts';
import { atStage } from '../helpers.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { ACCOUNT, allExplored, fedGame, patchRt, PRAYER, PREPARE_RIDICULE, RETELL } from './helpers.ts';

/*
 * Step 22h: a spread of real states on which the answer to "what would this stay keep the family from"
 * (staycost.ts, decision 204) is pinned and measured. Campaigns of the harness's careful and careless
 * players at many ticks of all four seasons, the careful player's window for comfort, and prepared
 * starts with and without farmers; each with rest days on and, for some, switched off.
 */

/** The rotations the evening is asked with (the last one is refused: an entry twice). */
export const ROTATIONS: readonly (readonly RtWorship[])[] = [[ACCOUNT], [ACCOUNT, PRAYER], [PREPARE_RIDICULE, RETELL], [ACCOUNT, ACCOUNT]];

/** One state of the spread, with a name that says where it comes from. */
export interface StayCase {
  readonly name: string;
  readonly state: RtState;
}

const NO_WORSHIP = POLICIES.find((p) => p.name === 'no_worship');

/** Rest days switched off, where the action is taken. */
function restOff(s: RtState): RtState | null {
  const r = act(s, { type: 'set_rest', on: false });
  return r.ok && r.state !== s ? r.state : null;
}

/** The careless player who keeps no evening: every `every` ticks (from `from`) until it arranges one. */
function carelessStates(seed: number, every: number, from = 0): RtState[] {
  if (!NO_WORSHIP) throw new Error('no_worship');
  const out: RtState[] = [];
  let found = false;
  const session = tickRunDriver(NO_WORSHIP, () => ({
    tick(before) {
      if (!found && before.tick >= from && before.tick % every === 0) out.push(before);
    },
    acted(_before, _after, action) {
      if (action.type === 'set_worship') found = true;
    },
  })).open(seed, 40 * 4);
  while (!found && session.advance().status === 'playing');
  return out;
}

/** The careful player: every `every` ticks up to `until`, then every `windowEvery` ticks of the window for comfort, until it closes. */
function carefulStates(seed: number, every: number, until: number, windowEvery: number): RtState[] {
  const out: RtState[] = [];
  let done = false;
  let opened = false;
  const session = tickRunDriver(CAREFUL, () => ({
    tick(before) {
      if (comfortPossible(before)) {
        opened = true;
        if (before.tick % windowEvery === 0) out.push(before);
      } else if (opened) done = true;
      else if (before.tick <= until && before.tick % every === 0) out.push(before);
    },
  })).open(seed, 70 * 4);
  while (!done && session.advance().status === 'playing');
  return out;
}

/** Runs `count` ticks of the engine itself; null where a tick fails. */
export function ticks(s: RtState, count: number): RtState | null {
  let x = s;
  for (let i = 0; i < count; i++) {
    const r = tick(x);
    if (!r.ok) return null;
    x = r.state;
  }
  return x;
}

/** A prepared start (as storekeeper.test.ts prepares it): the compartments passed, food_drying learned, everything explored. */
export function prepared(seed: number, farmers: boolean, coming: boolean): RtState {
  const late = atStage(newGame(seed), 'coating');
  const s0 = allExplored(fedGame(seed, 400));
  let s = patchRt(s0, { design: late.design, built: late.built, passed: late.passed, learned: ['carpentry', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying'], stock: { ...s0.stock, larder: 400, stores: 0 } });
  const zone = centreOf(getMap().householdFields[0] as number);
  const roles: RtAction[] = [
    { type: 'set_role', member: 'japheth', role: 'storekeeper' },
    { type: 'set_role', member: 'shem', role: 'hewer' },
    { type: 'set_role', member: 'noah', role: 'hewer' },
  ];
  if (farmers) roles.push({ type: 'set_role', member: 'ham', role: 'farmer', zone }, { type: 'set_role', member: 'ham_wife', role: 'farmer', zone });
  for (const a of roles) {
    const r = act(s, a);
    if (r.ok) s = r.state;
  }
  // A coming home due and none arranged: arranging the evening calls the family home at once.
  if (coming) s = patchRt(s, { routine: { ...s.routine, worshipKept: false, dueSeason: Math.floor(s.tick / SEASON_TICKS) } });
  return s;
}

/** The spread of step 22h's measurement (524 states): careless campaigns, careful ones, prepared starts. `careless`, `careful`: the seeds of each. */
export function stayCases(careless: readonly number[] = [1, 2, 5], careful: readonly number[] = [1, 2]): StayCase[] {
  const cases: StayCase[] = [];
  const add = (name: string, s: RtState | null): void => {
    if (s && !s.complete) cases.push({ name: `${name} @${s.tick}`, state: s });
  };
  // The careless player (the evening's case): every 150 ticks of three campaigns; every third also with rest off.
  for (const seed of careless) {
    carelessStates(seed, 150).forEach((s, k) => {
      add(`careless ${seed}`, s);
      if (k % 3 === 0) add(`careless ${seed} rest off`, restOff(s));
    });
  }
  // The careful player: the first years, every 450 ticks, and the window for comfort every 75 ticks.
  for (const seed of careful) {
    carefulStates(seed, 450, 12 * 4 * SEASON_TICKS, 75).forEach((s, k) => {
      add(`careful ${seed}`, s);
      if (k % 4 === 1) add(`careful ${seed} rest off`, restOff(s));
    });
  }
  // Prepared starts: with and without farmers, with a coming home due or not, at ticks of all four seasons.
  for (const seed of [1, 12]) {
    for (const farmers of [true, false]) {
      for (const coming of [true, false]) {
        const start = prepared(seed, farmers, coming);
        for (const at of [0, 37, 299, 570, 600 + 120, 1200 + 450, 1800 + 20, 1800 + 590]) {
          const s = ticks(start, at);
          add(`prepared ${seed}${farmers ? ' farmers' : ''}${coming ? ' due' : ''}`, s);
          if (s && at % 2 === 0) add(`prepared ${seed}${farmers ? ' farmers' : ''}${coming ? ' due' : ''} rest off`, restOff(s));
        }
      }
    }
  }
  return cases;
}

/**
 * The states the pinning test holds (the lead's choice in the review of step 22h): of the spread, every
 * prepared start with farmers (56) and every state in the window for comfort (52; careful seed 2 has
 * none in it), 92 in all, in the spread's order. The review's changes of the play (the play with the
 * stay one season short, the kept play not played on, the play without it one season short) were each
 * caught by the prepared starts with farmers alone.
 */
export function pinnedCases(): StayCase[] {
  return stayCases([], [1]).filter((c) => /^prepared (1|12) farmers/.test(c.name) || comfortPossible(c.state));
}

/** The asks of one state: the evening with each rotation, and comfort. */
export function asksOf(): readonly ({ readonly kind: 'evening'; readonly rotation: readonly RtWorship[] } | { readonly kind: 'comfort' })[] {
  return [...ROTATIONS.map((rotation) => ({ kind: 'evening' as const, rotation })), { kind: 'comfort' as const }];
}

/** What is pinned of one state: the evening's answer (the same for every rotation that is taken), and comfort's. */
export interface PinnedAnswer {
  readonly name: string;
  readonly evening: RtStayCost | null;
  readonly comfort: RtStayCost | null;
}

/** The answers of the code for the spread, as they are pinned (stay-pinned.json); throws where the rotations taken differ. */
export function pinnedAnswers(cases: readonly StayCase[]): PinnedAnswer[] {
  return cases.map((c) => {
    const evenings = ROTATIONS.slice(0, 3).map((rotation) => eveningCost(c.state, rotation));
    const text = JSON.stringify(evenings[0]);
    if (evenings.some((e) => JSON.stringify(e) !== text)) throw new Error(`${c.name}: the rotations differ`);
    return { name: c.name, evening: evenings[0] ?? null, comfort: comfortCost(c.state) };
  });
}
