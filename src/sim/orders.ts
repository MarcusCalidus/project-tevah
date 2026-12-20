import type { TaskId } from './ids.ts';
import { getMap } from './mapgen.ts';
import type { Order } from './types.ts';

/** Section 5: the tasks done at the site. Their place is the `ark` hex (`map.ark`). */
const SITE_TASKS: readonly TaskId[] = ['hew', 'join', 'boil_tar', 'coat'];
/** Sections 2 and 5 (decision 79, the lead's reading): the tasks that may name any hex of the ark's footprint. */
const FOOTPRINT_TASKS: readonly TaskId[] = [...SITE_TASKS, 'store'];

/**
 * Sections 2 and 5 (decision 79, the lead's reading): the ark's footprint is one place for orders.
 * A site task given on any footprint hex is the same order on the `ark` hex; `store` given there is
 * the same order on `home`, where it is given otherwise. Every other order is returned as it is.
 * The map's layout reads orders through this one function (decision 131).
 */
export function normalizeOrder(order: Order): Order {
  if (order.task === 'stay' || !FOOTPRINT_TASKS.includes(order.task)) return order;
  const map = getMap();
  if (!map.arkFootprint.includes(order.hex)) return order;
  const hex = order.task === 'store' ? map.home : map.ark;
  return hex === order.hex ? order : { ...order, hex };
}
