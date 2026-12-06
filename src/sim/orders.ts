import { FOOD_PER_SEASON } from './data/food.ts';
import { STAGE_DEFS } from './data/stages.ts';
import { SMITH_PRICE, TOOL_FULL } from './data/tools.ts';
import { currentStage, stageFinished, stageReady } from './design.ts';
import { HEX_COUNT, neighbours } from './hex.ts';
import { TOOL_SETS } from './ids.ts';
import type { MemberId, TaskId, TerrainId } from './ids.ts';
import { getMap } from './mapgen.ts';
import type { GameState, Order, OrderCheck } from './types.ts';
import { orderedSets } from './work.ts';
import { hasSkill, hexStatus, pathTo, seasonOf } from './world.ts';

/** Section 5: where each task can be given. `null`: any hex (explore). */
const TASK_TERRAIN: Readonly<Record<Exclude<TaskId, 'stay'>, readonly TerrainId[] | null>> = {
  fell: ['forest'],
  haul: ['forest', 'tarpit'],
  hew: ['ark'],
  join: ['ark'],
  gather_tar: ['tarpit'],
  boil_tar: ['ark'],
  coat: ['ark'],
  farm: ['field'],
  store: ['home'],
  explore: null,
  warn: ['settlement'],
  visit_smith: ['settlement'],
};

/** Section 5: the tasks done at the site. Their place is the `ark` hex (`map.ark`). */
const SITE_TASKS: readonly TaskId[] = ['hew', 'join', 'boil_tar', 'coat'];
/** Sections 2 and 5 (decision 79, the lead's reading): the tasks that may name any hex of the ark's footprint. */
const FOOTPRINT_TASKS: readonly TaskId[] = [...SITE_TASKS, 'store'];

/**
 * Sections 2 and 5 (decision 79, the lead's reading): the ark's footprint is one place for orders.
 * A site task given on any footprint hex is the same order on the `ark` hex; `store` given there is
 * the same order on `home`, where it is given otherwise. Every other order is returned as it is.
 * `checkOrder` and the resolution both read orders through this one function, so the work, the
 * path cost `d`, the team and the member's position at the season's end are those of that place.
 */
export function normalizeOrder(order: Order): Order {
  if (order.task === 'stay' || !FOOTPRINT_TASKS.includes(order.task)) return order;
  const map = getMap();
  if (!map.arkFootprint.includes(order.hex)) return order;
  const hex = order.task === 'store' ? map.home : map.ark;
  return hex === order.hex ? order : { ...order, hex };
}

/**
 * Section 9 (decision 51): food can be put into the ark only once the compartments stage is
 * finished and its design check has passed.
 */
export function storeAllowed(state: GameState): boolean {
  return state.passed.includes('compartments') && stageFinished(state, 'compartments');
}

/**
 * Section 5: whether a member can be given an order now, and if not, why. The checks run in a
 * fixed order so that the reason is the first that applies. Pure and cheap.
 */
export function checkOrder(state: GameState, member: MemberId, given: Order): OrderCheck {
  const order = normalizeOrder(given);
  if (order.task === 'stay') return { ok: true, cost: 0 };
  const map = getMap();
  const hex = order.hex;
  const h = Number.isInteger(hex) && hex >= 0 && hex < HEX_COUNT ? map.hexes[hex] : undefined;
  if (!h) return { ok: false, reason: 'wrong_place' };

  const terrains = TASK_TERRAIN[order.task];
  if (terrains && !terrains.includes(h.terrain)) return { ok: false, reason: 'wrong_place' };
  if (SITE_TASKS.includes(order.task) && hex !== map.ark) return { ok: false, reason: 'wrong_place' };
  // Section 2 (decision 79): the footprint is explored from the start and is one place for orders;
  // `explore` there would leave a member on building ground.
  if (order.task === 'explore' && map.arkFootprint.includes(hex)) return { ok: false, reason: 'wrong_place' };
  if (order.task === 'haul' && (order.cargo === 'logs') !== (h.terrain === 'forest')) return { ok: false, reason: 'wrong_place' };
  if (order.task === 'visit_smith' && !map.smiths.includes(hex)) return { ok: false, reason: 'no_smith' };

  if (state.explored[hex] !== 1) {
    const touches = neighbours(hex).some((n) => state.explored[n] === 1);
    if (order.task !== 'explore' || !touches) return { ok: false, reason: 'unexplored' };
  }
  if (hexStatus(state, hex) === 'unsafe') return { ok: false, reason: 'region_unsafe' };
  const path = pathTo(state, hex);
  if (!path) return { ok: false, reason: 'path_blocked' };

  switch (order.task) {
    case 'farm':
      if (getMap().settlementFields.includes(hex)) return { ok: false, reason: 'settlement_field' };
      if (seasonOf(state.turn) === 'fallow') return { ok: false, reason: 'wrong_season' };
      break;
    case 'join': {
      const stage = currentStage(state);
      if (!stage || STAGE_DEFS[stage].material !== 'beams') return { ok: false, reason: 'wrong_stage' };
      // Section 8: every section the stage waits for is set (the frame: the hull and the entrance, decision 91).
      if (!stageReady(state.design, stage)) return { ok: false, reason: 'design_not_set' };
      if (!hasSkill(state, 'carpentry') || !hasSkill(state, STAGE_DEFS[stage].skill)) return { ok: false, reason: 'skill_missing' };
      break;
    }
    case 'coat': {
      const stage = currentStage(state);
      if (stage !== 'coating') return { ok: false, reason: 'wrong_stage' };
      if (!stageReady(state.design, stage)) return { ok: false, reason: 'design_not_set' };
      if (!hasSkill(state, 'hull_coating')) return { ok: false, reason: 'skill_missing' };
      break;
    }
    case 'boil_tar':
      if (!hasSkill(state, 'tar_boiling')) return { ok: false, reason: 'skill_missing' };
      break;
    case 'store':
      if (!hasSkill(state, 'food_drying')) return { ok: false, reason: 'skill_missing' };
      if (!storeAllowed(state)) return { ok: false, reason: 'compartments_not_built' };
      break;
    case 'visit_smith':
      // Section 22: at least one named set below full condition, and the larder holds one price
      // beyond this season's meal now. At resolution the payment is checked again (resolve.ts).
      if (orderedSets(order.sets).every((set) => state.tools[set] >= TOOL_FULL)) return { ok: false, reason: 'nothing_to_repair' };
      if (state.stock.larder - FOOD_PER_SEASON < SMITH_PRICE - 1e-9) return { ok: false, reason: 'price_not_spare' };
      break;
    default:
      break;
  }
  return { ok: true, cost: path.cost };
}

/**
 * The orders that make sense on a hex (by its terrain), each with its check. On every hex of the
 * ark's footprint these are the orders of the site and `store`, as `normalizeOrder` gives them (on
 * the `ark` hex and on `home`); `explore` is not offered there, as the footprint is explored from
 * the start.
 */
export function ordersAt(state: GameState, member: MemberId, hex: number): { readonly order: Order; readonly check: OrderCheck }[] {
  const h = getMap().hexes[hex];
  if (!h) return [];
  if (getMap().arkFootprint.includes(hex)) {
    const orders = FOOTPRINT_TASKS.map((task) => normalizeOrder({ task, hex } as Order));
    return orders.map((order) => ({ order, check: checkOrder(state, member, order) }));
  }
  const orders: Order[] = [];
  for (const [task, terrains] of Object.entries(TASK_TERRAIN) as [Exclude<TaskId, 'stay'>, readonly TerrainId[] | null][]) {
    if (task === 'explore' || (terrains && !terrains.includes(h.terrain))) continue;
    if (task === 'visit_smith') {
      if (!getMap().smiths.includes(hex)) continue;
      // Every set that is below full condition; both sets (refused as nothing to repair) when none is.
      const due = TOOL_SETS.filter((set) => state.tools[set] < TOOL_FULL);
      orders.push({ task, hex, sets: due.length > 0 ? due : [...TOOL_SETS] });
    } else if (task === 'haul') orders.push({ task, hex, cargo: h.terrain === 'forest' ? 'logs' : 'raw_tar' });
    else orders.push({ task, hex });
  }
  orders.push({ task: 'explore', hex });
  if (hex === getMap().home) orders.push({ task: 'stay' });
  return orders.map((order) => ({ order, check: checkOrder(state, member, order) }));
}
