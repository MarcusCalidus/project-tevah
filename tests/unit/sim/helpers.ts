import { commandedDesign, stageAmount, stageList } from '../../../src/sim/design.ts';
import { STAGE_DEFS } from '../../../src/sim/data/stages.ts';
import { DESIGN_SECTIONS } from '../../../src/sim/ids.ts';
import type { SectionId, StageId } from '../../../src/sim/ids.ts';
import { getMap } from '../../../src/sim/mapgen.ts';
import { draw } from '../../../src/sim/random.ts';
import { resolveSeason } from '../../../src/sim/resolve.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import type { MemberId, SkillId } from '../../../src/sim/ids.ts';
import type { GameState, Order, SeasonPlan, SeasonResult } from '../../../src/sim/types.ts';
import { DISAGREEMENT_CHANCE } from '../../../src/sim/data/unity.ts';

export const map = getMap();

/** A plan that keeps worship (format by season) and rest, with the given orders. */
export function plan(orders: Partial<Record<MemberId, Order>> = {}, settings: Partial<SeasonPlan> = {}): SeasonPlan {
  return {
    worship: 'account',
    prepareTopic: null,
    rest: true,
    talk: false,
    comfort: false,
    focusSkill: null,
    orders,
    ...settings,
  };
}

/** A copy of a state with some fields replaced. */
export function patch(state: GameState, changes: Partial<GameState>): GameState {
  return { ...state, ...changes };
}

/** Every hex explored. */
export function exploreAll(state: GameState): GameState {
  return patch(state, { explored: state.explored.map(() => 1) });
}

export function learn(state: GameState, ...skills: SkillId[]): GameState {
  return patch(state, { learned: [...new Set([...state.learned, ...skills])] });
}

/** A state with the commanded design set throughout. */
export function commanded(state: GameState): GameState {
  return patch(state, { design: commandedDesign() });
}

/** A state with the commanded design whose current stage is `stage` (every earlier stage finished and passed). */
export function atStage(state: GameState, stage: StageId): GameState {
  const design = commandedDesign();
  const list = stageList(design);
  const built = { ...state.built };
  const passed: SectionId[] = [];
  for (const s of list.slice(0, list.indexOf(stage))) {
    built[s] = stageAmount(design, s) ?? 0;
  }
  for (const section of DESIGN_SECTIONS) {
    const stages = list.filter((s) => STAGE_DEFS[s].section === section);
    if (stages.every((s) => list.indexOf(s) < list.indexOf(stage))) passed.push(section);
  }
  return patch(state, { design, built, passed });
}

/** A seed for which no disagreement begins in the given turn (keeps unity tests free of noise). */
export function quietSeed(turn = 0, from = 1): number {
  for (let seed = from; ; seed++) {
    if (draw(seed, turn, 'disagreement', 0) >= DISAGREEMENT_CHANCE) return seed;
  }
}

/** A fresh, quiet game: no disagreement in its first season. */
export function quietGame(): GameState {
  return newGame(quietSeed());
}

/** Resolves and asserts success. */
export function ok(result: SeasonResult): Extract<SeasonResult, { ok: true }> {
  if (!result.ok) throw new Error(`season failed: ${JSON.stringify(result.failure)}`);
  return result;
}

export function resolveOk(state: GameState, p: SeasonPlan): Extract<SeasonResult, { ok: true }> {
  return ok(resolveSeason(state, p));
}

/** Deep-freezes plain data so that any change to it throws. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** The forest hexes with their full timber, nearest first. */
export function forestsByCost(costOf: (hex: number) => number): number[] {
  return [...map.forests].sort((a, b) => costOf(a) - costOf(b) || a - b);
}
