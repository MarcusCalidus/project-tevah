import type { DesignOption, DesignParameterId, DesignValues, SectionId, StageId } from '../../sim/index.ts';
import { DESIGN_PARAMETERS, stageAmount, stageList } from '../../sim/index.ts';

/**
 * Which design section a build stage belongs to (docs/tier1-rules.md section 7). The controller reports it
 * only for the stages of the design as it stands; to ask what another value would need, the screen has to
 * know it for the stages of that design too (a fourth deck, for example).
 */
const SECTION_OF_STAGE: Readonly<Record<StageId, SectionId>> = {
  frame: 'hull',
  deck_1: 'decks',
  deck_2: 'decks',
  deck_3: 'decks',
  deck_4: 'decks',
  compartments: 'compartments',
  coating: 'coating',
  window: 'window',
  door: 'door',
};

/** The parameters of one design section, in the order of `DESIGN_PARAMETERS`. */
export function parametersOf(section: SectionId): typeof DESIGN_PARAMETERS {
  return DESIGN_PARAMETERS.filter((p) => p.section === section);
}

/** True when every parameter of the section has a value. */
export function isSet(design: DesignValues, section: SectionId): boolean {
  return parametersOf(section).every((p) => design[p.id] !== null);
}

/** The stages of a section in a design, in build order. */
export function stagesOf(design: DesignValues, section: SectionId): StageId[] {
  return stageList(design).filter((stage) => SECTION_OF_STAGE[stage] === section);
}

/**
 * What the stages of a section need in a design, in total, or null while that is not known (a value of the
 * section or the hull is not set). The numbers are the simulation's own (`stageAmount`).
 */
export function sectionAmount(design: DesignValues, section: SectionId): number | null {
  let sum = 0;
  for (const stage of stagesOf(design, section)) {
    const amount = stageAmount(design, stage);
    if (amount === null) return null;
    sum += amount;
  }
  return sum;
}

/** The design with one value changed, to ask what that would need. Nothing is sent anywhere. */
export function withValue(design: DesignValues, parameter: DesignParameterId, option: DesignOption): DesignValues {
  return { ...design, [parameter]: option };
}

/**
 * The options of a parameter in the order the screen shows them: numbers ascending, words by their id in plain
 * alphabetical order. The order never depends on which option the commission names (`DESIGN_PARAMETERS` lists
 * that one first for some parameters).
 */
export function orderOptions(options: readonly DesignOption[]): DesignOption[] {
  return [...options].sort((a, b) => {
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    const x = String(a);
    const y = String(b);
    return x < y ? -1 : x > y ? 1 : 0;
  });
}
