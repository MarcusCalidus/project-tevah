import {
  CARGOS,
  MEMBERS,
  PREPARE_TOPICS,
  SKILLS,
  TASKS,
  TOOL_SETS,
  WORSHIP_FORMATS,
  checkOrder,
  comfortPossible,
  emptyPlan,
  skillStatus,
  talkPossible,
} from '../../sim/index.ts';
import type { Campaign, MemberId, Order, PrepareTopic, SeasonPlan, SkillId, ToolSet, WorshipFormat } from '../../sim/index.ts';

/*
 * The season plan in the making: shape checks for what comes from outside (an action, a stored
 * record), and the fit of a plan to the campaign it is for. Plans are built with their orders in
 * the order of MEMBERS, so that the same choices always give the same plan, byte for byte.
 */

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value);

/** An order rebuilt from its known fields, or null if it is not the shape of an order. */
export function normalizeOrder(raw: unknown): Order | null {
  if (!isRecord(raw) || !isOneOf(TASKS, raw.task)) return null;
  const task = raw.task;
  if (task === 'stay') return { task };
  const hex = raw.hex;
  if (typeof hex !== 'number' || !Number.isInteger(hex)) return null;
  if (task === 'haul') return isOneOf(CARGOS, raw.cargo) ? { task, hex, cargo: raw.cargo } : null;
  if (task === 'visit_smith') {
    const sets = raw.sets;
    if (!Array.isArray(sets) || sets.length === 0 || !sets.every((s) => isOneOf(TOOL_SETS, s))) return null;
    // Each set once, in the order of TOOL_SETS.
    const named = TOOL_SETS.filter((set: ToolSet) => (sets as unknown[]).includes(set));
    return { task, hex, sets: named };
  }
  return { task, hex };
}

/** Orders in the order of MEMBERS. */
function ordered(orders: Partial<Record<MemberId, Order>>): Partial<Record<MemberId, Order>> {
  const result: Partial<Record<MemberId, Order>> = {};
  for (const member of MEMBERS) {
    const order = orders[member];
    if (order) result[member] = order;
  }
  return result;
}

/** A plan with the given orders, in the order of MEMBERS. */
export function withOrders(plan: SeasonPlan, orders: Partial<Record<MemberId, Order>>): SeasonPlan {
  return { ...plan, orders: ordered(orders) };
}

/** Whether a skill can be the focus now. */
export function canFocus(campaign: Campaign, skill: SkillId): boolean {
  return skillStatus(campaign).some((s) => s.skill === skill && s.canFocus);
}

/**
 * The plan as far as it still fits the campaign: orders that are no longer possible are dropped,
 * and talk, comfort, the focus skill and the topic are switched off where they cannot be chosen.
 */
export function fitPlan(campaign: Campaign, plan: SeasonPlan): SeasonPlan {
  const orders: Partial<Record<MemberId, Order>> = {};
  for (const member of MEMBERS) {
    const order = plan.orders[member];
    if (order && checkOrder(campaign, member, order).ok) orders[member] = order;
  }
  return {
    worship: plan.worship,
    prepareTopic: plan.worship === 'prepare' ? plan.prepareTopic : null,
    rest: plan.rest,
    talk: plan.talk && talkPossible(campaign),
    comfort: plan.comfort && comfortPossible(campaign),
    focusSkill: plan.focusSkill !== null && canFocus(campaign, plan.focusSkill) ? plan.focusSkill : null,
    orders,
  };
}

/** A plan read from outside, or null if any part of it is not the shape of a plan. */
export function parsePlan(raw: unknown): SeasonPlan | null {
  if (!isRecord(raw)) return null;
  const { worship, prepareTopic, rest, talk, comfort, focusSkill, orders } = raw;
  if (worship !== 'none' && !isOneOf<WorshipFormat>(WORSHIP_FORMATS, worship)) return null;
  if (prepareTopic !== null && !isOneOf<PrepareTopic>(PREPARE_TOPICS, prepareTopic)) return null;
  if (typeof rest !== 'boolean' || typeof talk !== 'boolean' || typeof comfort !== 'boolean') return null;
  if (focusSkill !== null && !isOneOf<SkillId>(SKILLS, focusSkill)) return null;
  if (!isRecord(orders)) return null;
  const parsed: Partial<Record<MemberId, Order>> = {};
  for (const [member, order] of Object.entries(orders)) {
    if (!isOneOf<MemberId>(MEMBERS, member)) return null;
    const normal = normalizeOrder(order);
    if (!normal) return null;
    parsed[member] = normal;
  }
  return { worship, prepareTopic, rest, talk, comfort, focusSkill, orders: ordered(parsed) };
}

/**
 * The stored record of the plan in the making. It names the campaign's seed and turn, so that a
 * plan that was made for another season or another campaign is not applied.
 */
export function serializePlan(campaign: Campaign, plan: SeasonPlan): string {
  return JSON.stringify({ seed: campaign.current.seed, turn: campaign.current.turn, plan });
}

/** The stored plan if it belongs to this campaign's season, fitted to it; otherwise an empty plan. */
export function readPlan(text: string | null, campaign: Campaign): SeasonPlan {
  // A plan stored before decision 89 (rest kept from the start) keeps the settings it was stored with, rest off included: it is the player's stored plan, not a new one.
  if (text === null) return emptyPlan();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return emptyPlan();
  }
  if (!isRecord(data) || data.seed !== campaign.current.seed || data.turn !== campaign.current.turn) return emptyPlan();
  const plan = parsePlan(data.plan);
  return plan ? fitPlan(campaign, plan) : emptyPlan();
}
