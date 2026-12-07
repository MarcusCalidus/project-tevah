import {
  ANY_WOOD_FACTOR,
  DESIGN_PARAMETERS,
  ONE_SIDE_FACTOR,
  OPEN_HOLDS_FACTOR,
  SIZE_REFERENCE,
} from './data/design.ts';
import type { DesignOption, DesignParameterDef } from './data/design.ts';
import { DECK_STAGES, STAGE_DEFS, STAGE_EPSILON } from './data/stages.ts';
import { DESIGN_PARAMETER_IDS, DESIGN_SECTIONS, STAGES } from './ids.ts';
import type { DesignParameterId, DesignRefusal, SectionId, StageId } from './ids.ts';
import type { DesignValues, GameState } from './types.ts';
import { deepFreeze, owned } from './world.ts';

const PARAM_BY_ID = Object.fromEntries(DESIGN_PARAMETERS.map((p) => [p.id, p])) as Record<DesignParameterId, DesignParameterDef>;

/** The parameters of a design section. */
export function sectionParameters(section: SectionId): readonly DesignParameterDef[] {
  return DESIGN_PARAMETERS.filter((p) => p.section === section);
}

/** An empty design: nothing set yet. */
export function emptyDesign(): DesignValues {
  return Object.fromEntries(DESIGN_PARAMETER_IDS.map((id) => [id, null])) as DesignValues;
}

/** The commanded design (section 8). */
export function commandedDesign(): DesignValues {
  return Object.fromEntries(DESIGN_PARAMETERS.map((p) => [p.id, p.commanded])) as DesignValues;
}

/** True when every parameter of the section has a value. */
export function sectionIsSet(design: DesignValues, section: SectionId): boolean {
  return sectionParameters(section).every((p) => design[p.id] !== null);
}

/** True when every parameter of the section has its commanded value. */
export function sectionMatches(design: DesignValues, section: SectionId): boolean {
  return sectionParameters(section).every((p) => design[p.id] === p.commanded);
}

function num(design: DesignValues, id: DesignParameterId): number | null {
  const v = design[id];
  return typeof v === 'number' ? v : null;
}

/** Section 8: the fewest decks a design on offer can have. Every design has at least these deck stages. */
const FEWEST_DECKS = Math.min(...PARAM_BY_ID.deck_count.options.map(Number));

/**
 * Sections 7 and 20: the stages of this design, in build order. While the deck count is not set,
 * the list holds only the deck stages every design on offer has (`deck_1`), so that it tells
 * nothing of the commanded number; the others appear once the count is set.
 */
export function stageList(design: DesignValues): StageId[] {
  const decks = DECK_STAGES.slice(0, num(design, 'deck_count') ?? FEWEST_DECKS);
  return STAGES.filter((s) => !s.startsWith('deck_') || decks.includes(s));
}

/** Section 8: the stages of a design section. */
export function sectionStages(design: DesignValues, section: SectionId): StageId[] {
  return stageList(design).filter((s) => STAGE_DEFS[s].section === section);
}

/** Section 8: the size factor, or `null` while the hull is not set. */
export function sizeFactor(design: DesignValues): number | null {
  const length = num(design, 'hull_length');
  const width = num(design, 'hull_width');
  const height = num(design, 'hull_height');
  if (length === null || width === null || height === null) return null;
  return (length / SIZE_REFERENCE.length + width / SIZE_REFERENCE.width + height / SIZE_REFERENCE.height) / 3;
}

/**
 * Sections 7 and 8: the amount of material a stage needs in this design (rounded to whole units),
 * or `null` while the hull or the stage's own section is not set.
 */
export function stageAmount(design: DesignValues, stage: StageId): number | null {
  return amountFrom(design, stage, STAGE_DEFS[stage].amount);
}

/** Section 8: `stageAmount` for a stage whose commanded amount is `base` (the save migration reads old amounts through it). */
export function amountFrom(design: DesignValues, stage: StageId, base: number): number | null {
  const def = STAGE_DEFS[stage];
  const size = sizeFactor(design);
  if (size === null || design.hull_material === null || !sectionIsSet(design, def.section)) return null;
  let amount = base * size;
  if (def.material === 'beams' && design.hull_material === 'any_wood') amount *= ANY_WOOD_FACTOR;
  if (stage === 'compartments' && design.compartments_layout === 'open_holds') amount *= OPEN_HOLDS_FACTOR;
  if (stage === 'coating' && design.coating_sides !== 'both') amount *= ONE_SIDE_FACTOR;
  return Math.round(amount);
}

/** Section 7: a stage is finished when the material built into it reaches its amount. */
export function stageFinished(state: Pick<GameState, 'design' | 'built'>, stage: StageId): boolean {
  return reachesAmount(state.built[stage], stageAmount(state.design, stage));
}

/** Section 7: whether material built reaches a stage's amount (with the tolerance STAGE_EPSILON); never while the amount is not set. */
export function reachesAmount(built: number, amount: number | null): boolean {
  return amount !== null && built >= amount - STAGE_EPSILON;
}

/** Section 7: the first stage that is not finished, or `null` when all are. */
export function currentStage(state: Pick<GameState, 'design' | 'built'>): StageId | null {
  return stageList(state.design).find((s) => !stageFinished(state, s)) ?? null;
}

/**
 * Section 8: the design sections that must still be set before a stage can be worked on, in the
 * order of `STAGE_DEFS[stage].needs` (the hull first). The frame waits for the hull and the
 * entrance (decision 91). Empty when the stage can be worked on.
 */
export function designMissingFor(design: DesignValues, stage: StageId): SectionId[] {
  return STAGE_DEFS[stage].needs.filter((section) => !sectionIsSet(design, section));
}

/** Section 8: whether every section a stage waits for is set, so that it can be worked on. */
export function stageReady(design: DesignValues, stage: StageId): boolean {
  return designMissingFor(design, stage).length === 0 && stageAmount(design, stage) !== null;
}

/**
 * The fields of a state that a design change reads and writes. `GameState` has them, and so does the
 * state of the engine in real time (`src/sim/rt`).
 */
export type DesignHolder = Pick<GameState, 'design' | 'built' | 'passed'>;

/** Result of a design change: the state of the kind that was handed in. */
export type DesignResult<S extends DesignHolder = GameState> = { readonly ok: true; readonly state: S } | { readonly ok: false; readonly reason: DesignRefusal };

/** The values a design change sets: parameters of one section. */
export type SectionValues = Readonly<Partial<Record<DesignParameterId, DesignOption>>>;

/**
 * Section 8: sets parameters of one design section. Takes effect at once. Refused once the
 * section's check has passed. Material already built into a stage is kept up to the new amount;
 * the excess is lost. Pure: returns a new state.
 */
export function setDesign<S extends DesignHolder>(input: S, section: SectionId, values: SectionValues): DesignResult<S> {
  const state = owned(input);
  if (!DESIGN_SECTIONS.includes(section)) return { ok: false, reason: 'invalid_value' };
  if (state.passed.includes(section)) return { ok: false, reason: 'section_locked' };
  const design: Record<DesignParameterId, DesignOption | null> = { ...state.design };
  for (const [key, value] of Object.entries(values)) {
    const def = PARAM_BY_ID[key as DesignParameterId] as DesignParameterDef | undefined;
    if (!def || def.section !== section || value === undefined || !def.options.includes(value)) {
      return { ok: false, reason: 'invalid_value' };
    }
    design[def.id] = value;
  }
  const stages = stageList(design);
  const built: Record<StageId, number> = { ...state.built };
  for (const stage of STAGES) {
    if (!stages.includes(stage)) {
      built[stage] = 0;
      continue;
    }
    const amount = stageAmount(design, stage);
    if (amount !== null) built[stage] = Math.min(built[stage], amount);
  }
  return deepFreeze({ ok: true, state: { ...state, design, built } });
}
