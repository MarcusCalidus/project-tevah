import {
  DESIGN_PARAMETERS,
  MEMBERS,
  REGIONS,
  checkOrder,
  currentStage,
  getMap,
  referenceTurn,
  setDesign,
  stageStatus,
} from '../../src/sim/index.ts';
import type { Campaign, DesignChange, GameState, MemberId, Order, ReferenceTurn, RegionId, SectionId, SeasonPlan } from '../../src/sim/index.ts';
import type { DesignOption, DesignParameterDef, FailureId } from '../../src/sim/index.ts';

/** The two regions that never become unsafe (docs/tier1-rules.md section 2). The public surface does not expose this flag. */
export const PROTECTED_REGIONS: readonly RegionId[] = ['home_valley', 'western_woods'];

/** A strategy: from the campaign to the next action (design changes first, then the plan). */
export interface Strategy {
  readonly name: string;
  readonly description: string;
  act(campaign: Campaign): ReferenceTurn;
}

type Orders = Partial<Record<MemberId, Order>>;

function withOrders(plan: SeasonPlan, orders: Orders): SeasonPlan {
  return { ...plan, orders };
}

/** The reference turn of a state in which some regions look different: the reference then plans around them. */
function referenceSeeing(state: GameState, change: (status: GameState['regions'][number]) => GameState['regions'][number]): ReferenceTurn {
  return referenceTurn({ ...state, regions: state.regions.map(change) });
}

/** The action a player who corrects the plan takes: the reference plan, and the failed design section as commanded. */
export function recoveryAction(campaign: Campaign, failed: { readonly kind: FailureId; readonly section?: SectionId | undefined } | null): ReferenceTurn {
  const turn = referenceTurn(campaign.current);
  if (failed?.kind !== 'design_mismatch' || failed.section === undefined) return turn;
  const section = failed.section;
  const commanded = Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => [p.id, p.commanded]));
  return { design: [{ section, values: commanded }, ...turn.design.filter((d) => d.section !== section)], plan: turn.plan };
}

function plan(change: (plan: SeasonPlan, state: GameState) => SeasonPlan): (campaign: Campaign) => ReferenceTurn {
  return (campaign) => {
    const turn = referenceTurn(campaign.current);
    return { design: turn.design, plan: change(turn.plan, campaign.current) };
  };
}

function dropOrders(p: SeasonPlan, drop: (order: Order, member: MemberId) => boolean): SeasonPlan {
  const orders: Orders = {};
  for (const m of MEMBERS) {
    const order = p.orders[m];
    if (order && !drop(order, m)) orders[m] = order;
  }
  return withOrders(p, orders);
}

/** Noah's cheapest possible warning visit, or null. */
function bestWarn(state: GameState): Order | null {
  let best: { hex: number; cost: number } | null = null;
  for (const hex of getMap().settlements) {
    const check = checkOrder(state, 'noah', { task: 'warn', hex });
    if (check.ok && (!best || check.cost < best.cost)) best = { hex, cost: check.cost };
  }
  return best ? { task: 'warn', hex: best.hex } : null;
}

function alwaysWarn(p: SeasonPlan, state: GameState): SeasonPlan {
  const warn = bestWarn(state);
  return warn ? withOrders(p, { ...p.orders, noah: warn }) : p;
}

function farmOrders(p: SeasonPlan): { member: MemberId; order: Order }[] {
  return MEMBERS.flatMap((member) => {
    const order = p.orders[member];
    return order?.task === 'farm' ? [{ member, order }] : [];
  });
}

function fewerFarmers(p: SeasonPlan): SeasonPlan {
  const farmers = farmOrders(p);
  const last = farmers[farmers.length - 1];
  return last ? dropOrders(p, (_o, m) => m === last.member) : p;
}

function moreFarmers(p: SeasonPlan, state: GameState): SeasonPlan {
  const farmers = farmOrders(p);
  const first = farmers[0];
  if (!first) return p;
  const free = [...MEMBERS.filter((m) => m !== 'noah'), 'noah' as const].filter((m) => !p.orders[m] || p.orders[m]?.task === 'stay');
  for (const member of free) {
    if (checkOrder(state, member, first.order).ok) return withOrders(p, { ...p.orders, [member]: first.order });
  }
  return p;
}

function allValues(def: readonly DesignParameterDef[]): Record<string, DesignOption>[] {
  let combos: Record<string, DesignOption>[] = [{}];
  for (const param of def) combos = combos.flatMap((c) => param.options.map((o) => ({ ...c, [param.id]: o })));
  return combos;
}

/** The options of a section with the smallest build amount in its stages; on a tie, the most that differ from the commanded design. */
export function cheapestValues(state: GameState, section: SectionId): DesignChange['values'] {
  const params = DESIGN_PARAMETERS.filter((p) => p.section === section);
  let best: { values: Record<string, DesignOption>; amount: number; different: number } | null = null;
  for (const values of allValues(params)) {
    const result = setDesign(state, section, values);
    if (!result.ok) continue;
    const amount = stageStatus(result.state).reduce((sum, st) => (st.section === section ? sum + (st.amount ?? 0) : sum), 0);
    const different = params.filter((p) => values[p.id] !== p.commanded).length;
    if (!best || amount < best.amount || (amount === best.amount && different > best.different)) best = { values, amount, different };
  }
  return best ? best.values : Object.fromEntries(params.map((p) => [p.id, p.commanded]));
}

function carelessDesign(campaign: Campaign): ReferenceTurn {
  const first = referenceTurn(campaign.current);
  let state = campaign.current;
  const design: DesignChange[] = [];
  for (const change of first.design) {
    const values = cheapestValues(state, change.section);
    const result = setDesign(state, change.section, values);
    if (!result.ok) continue;
    state = result.state;
    design.push({ section: change.section, values });
  }
  return { design, plan: referenceTurn(state).plan };
}

const reference: Strategy['act'] = (campaign) => referenceTurn(campaign.current);

/** The reference plans no storing for the ark when the household cannot dry food, so the others take up the other work. */
const noStoresUntilLate = (campaign: Campaign): ReferenceTurn => {
  const state = campaign.current;
  if (currentStage(state) === null) return referenceTurn(state);
  const turn = referenceTurn({ ...state, learned: state.learned.filter((s) => s !== 'food_drying') });
  return { design: turn.design, plan: dropOrders(turn.plan, (o) => o.task === 'store') };
};

export const STRATEGIES: readonly Strategy[] = [
  { name: 'reference', description: 'The reference strategy as exported.', act: reference },
  { name: 'no_worship', description: 'Never worships.', act: plan((p) => ({ ...p, worship: 'none', prepareTopic: null })) },
  { name: 'no_rest', description: 'Never rests.', act: plan((p) => ({ ...p, rest: false })) },
  {
    name: 'no_worship_no_rest',
    description: 'Neither worships nor rests.',
    act: plan((p) => ({ ...p, worship: 'none', prepareTopic: null, rest: false })),
  },
  { name: 'never_warn', description: 'Noah never warns.', act: plan((p) => dropOrders(p, (o) => o.task === 'warn')) },
  { name: 'always_warn', description: 'Noah warns every season a settlement can be reached.', act: plan(alwaysWarn) },
  {
    name: 'home_only',
    description: 'Nobody works outside the two protected regions.',
    act: (campaign) => {
      const turn = referenceSeeing(campaign.current, (r) => (PROTECTED_REGIONS.includes(r.id) ? r : { ...r, status: 'unsafe' }));
      const map = getMap();
      const outside = (o: Order): boolean => o.task !== 'stay' && !PROTECTED_REGIONS.includes(map.hexes[o.hex]?.region ?? REGIONS[0]);
      return { design: turn.design, plan: dropOrders(turn.plan, outside) };
    },
  },
  {
    name: 'ignore_threat',
    description: 'Orders into a threatened region are not avoided.',
    act: (campaign) => referenceSeeing(campaign.current, (r) => (r.status === 'threatened' ? { ...r, status: 'safe' } : r)),
  },
  { name: 'careless_design', description: 'Every design section first set to its cheapest options.', act: carelessDesign },
  { name: 'no_stores_until_late', description: 'No food stored for the ark until the last build stage is done.', act: noStoresUntilLate },
  { name: 'fewer_farmers', description: 'One farmer fewer than the reference.', act: plan(fewerFarmers) },
  { name: 'more_farmers', description: 'One farmer more than the reference.', act: plan(moreFarmers) },
  { name: 'no_skill_focus', description: 'Never chooses a skill to learn.', act: plan((p) => ({ ...p, focusSkill: null })) },
];

export const STRATEGY_NAMES: readonly string[] = STRATEGIES.map((s) => s.name);

export function strategyByName(name: string): Strategy | undefined {
  return STRATEGIES.find((s) => s.name === name);
}
