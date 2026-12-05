import { DESIGN_PARAMETERS, referenceTurn } from '../../src/sim/index.ts';
import type { Campaign, FailureId, ReferenceOptions, ReferenceTurn, SectionId, SeasonPlan, WorshipFormat } from '../../src/sim/index.ts';

/** The options of a turn: fixed, or by turn number. */
type Options = Partial<ReferenceOptions> | ((turn: number) => Partial<ReferenceOptions>);

/**
 * A strategy: a name, options of the reference strategy, and (for the worship format only, which
 * the options cannot express) a change of the format after planning.
 */
export interface Strategy {
  readonly name: string;
  readonly description: string;
  readonly options: Options;
  /** Changes the planned worship format; null is `none`. Missing option: a worship-format choice. */
  readonly format?: (planned: WorshipFormat | 'none', turn: number) => WorshipFormat | 'none';
  act(campaign: Campaign): ReferenceTurn;
}

function define(spec: Omit<Strategy, 'act'>): Strategy {
  return {
    ...spec,
    act(campaign) {
      const turn = campaign.current.turn;
      const options = typeof spec.options === 'function' ? spec.options(turn) : spec.options;
      const planned = referenceTurn(campaign.current, options);
      if (!spec.format) return planned;
      const worship = spec.format(planned.plan.worship, turn);
      if (worship === planned.plan.worship) return planned;
      const plan: SeasonPlan = { ...planned.plan, worship, prepareTopic: worship === 'prepare' ? planned.plan.prepareTopic : null };
      return { design: planned.design, plan };
    },
  };
}

/** The action a player who corrects the plan takes: the reference plan, and the failed design section as commanded. */
export function recoveryAction(campaign: Campaign, failed: { readonly kind: FailureId; readonly section?: SectionId | undefined } | null): ReferenceTurn {
  const turn = referenceTurn(campaign.current);
  if (failed?.kind !== 'design_mismatch' || failed.section === undefined) return turn;
  const section = failed.section;
  const commanded = Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => [p.id, p.commanded]));
  return { design: [{ section, values: commanded }, ...turn.design.filter((d) => d.section !== section)], plan: turn.plan };
}

export const STRATEGIES: readonly Strategy[] = [
  define({ name: 'reference', description: 'The reference strategy with its default options.', options: {} }),
  define({ name: 'no_worship', description: 'Never worships.', options: { worship: false } }),
  define({ name: 'no_rest', description: 'Never rests (worship kept).', options: { rest: false } }),
  define({ name: 'no_worship_no_rest', description: 'Neither worships nor rests.', options: { worship: false, rest: false } }),
  define({ name: 'alternate_worship', description: 'Worships every second season.', options: (turn) => ({ worship: turn % 2 === 0 }) }),
  define({ name: 'one_format', description: 'Worships every season, always the format account.', options: {}, format: (w) => (w === 'none' ? w : 'account') }),
  define({ name: 'no_prepare', description: 'Worships every season but never the format prepare (account instead).', options: {}, format: (w) => (w === 'prepare' ? 'account' : w) }),
  define({ name: 'never_warn', description: 'Noah never warns.', options: { warn: 'never' } }),
  define({ name: 'always_warn', description: 'Noah warns every season a settlement can be reached (threatened regions still avoided).', options: { warn: 'every_season' } }),
  define({ name: 'home_only', description: 'Nobody works outside the protected regions.', options: { protectedOnly: true } }),
  define({ name: 'ignore_threat', description: 'Orders into a threatened region are not avoided.', options: { avoidThreatened: false } }),
  define({ name: 'careless_design', description: 'Every design section set to its cheapest options.', options: { design: 'cheapest' } }),
  define({ name: 'stores_from_start', description: 'Food stored for the ark from the start.', options: { storeFood: 'from_start' } }),
  define({ name: 'no_stores_until_late', description: 'No food stored for the ark until the last build stage is done.', options: { storeFood: 'after_build' } }),
  define({ name: 'fewer_farmers', description: 'One farmer fewer than the reference.', options: { farmers: -1 } }),
  define({ name: 'more_farmers', description: 'One farmer more than the reference.', options: { farmers: 1 } }),
  define({ name: 'no_skill_focus', description: 'Never chooses a skill to learn.', options: { learnSkills: false } }),
];

export const STRATEGY_NAMES: readonly string[] = STRATEGIES.map((s) => s.name);

export function strategyByName(name: string): Strategy | undefined {
  return STRATEGIES.find((s) => s.name === name);
}
