import { designMissingFor, reachesAmount, sectionMatches, sectionStages, stageAmount, stageList, stageReady } from '../design.ts';
import { DESIGN_SECTIONS } from '../ids.ts';
import type { SectionId, StageId } from '../ids.ts';
import type { DesignValues } from '../types.ts';
import { isSealed } from '../world.ts';
import type { RtState } from './types.ts';

/*
 * Tier 1 sections 7 and 8, as a tick reads them: what follows from a design (its stages, their
 * amounts, which sections they wait for, whether a section matches the commission) is worked out by
 * design.ts once for each design the core sealed, and looked up by its identity; a design changes
 * only through an action. So a tick need not work it out again for every member and every check.
 */

/** What follows from a design. */
export interface DesignFacts {
  /** The stages of the design, in build order (`stageList`). */
  readonly list: readonly StageId[];
  /** Each stage's amount, or null while it is not set (`stageAmount`). */
  readonly amount: Readonly<Partial<Record<StageId, number | null>>>;
  /** Whether each stage can be worked on (`stageReady`). */
  readonly ready: Readonly<Partial<Record<StageId, boolean>>>;
  /** The sections each stage still waits for (`designMissingFor`). */
  readonly missing: Readonly<Partial<Record<StageId, readonly SectionId[]>>>;
  /** The stages of each section (`sectionStages`). */
  readonly sections: Readonly<Record<SectionId, readonly StageId[]>>;
  /** Whether each section has its commanded values (`sectionMatches`). */
  readonly matches: Readonly<Record<SectionId, boolean>>;
}

const cache = new WeakMap<DesignValues, DesignFacts>();

function compute(design: DesignValues): DesignFacts {
  const list = stageList(design);
  return {
    list,
    amount: Object.fromEntries(list.map((s) => [s, stageAmount(design, s)])),
    ready: Object.fromEntries(list.map((s) => [s, stageReady(design, s)])),
    missing: Object.fromEntries(list.map((s) => [s, designMissingFor(design, s)])),
    sections: Object.fromEntries(DESIGN_SECTIONS.map((sec) => [sec, sectionStages(design, sec)])) as Record<SectionId, StageId[]>,
    matches: Object.fromEntries(DESIGN_SECTIONS.map((sec) => [sec, sectionMatches(design, sec)])) as Record<SectionId, boolean>,
  };
}

/** What follows from a design; cached for a design the core sealed. */
export function factsOf(design: DesignValues): DesignFacts {
  if (!isSealed(design)) return compute(design);
  let facts = cache.get(design);
  if (!facts) {
    facts = compute(design);
    cache.set(design, facts);
  }
  return facts;
}

/** Tier 1 section 7: whether a stage is finished, as `stageFinished` says. */
export function isFinished(state: Pick<RtState, 'design' | 'built'>, stage: StageId): boolean {
  return reachesAmount(state.built[stage], factsOf(state.design).amount[stage] ?? null);
}

/** Tier 1 section 7: the first stage that is not finished, or null, as `currentStage` says. */
export function currentOf(state: Pick<RtState, 'design' | 'built'>): StageId | null {
  return factsOf(state.design).list.find((s) => !isFinished(state, s)) ?? null;
}
