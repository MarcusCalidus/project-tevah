/** Plain logic of the play screen, without the DOM: easy to test. */
import { MEMBERS, getMap, hexIndex, neighbours } from '../../sim/index.ts';
import type { GameEvent, MemberId, Order, SeasonPlan } from '../../sim/index.ts';

/** The hex an order names, or null for an order without one (stay). */
export function orderHex(order: Order | undefined): number | null {
  return order && order.task !== 'stay' ? order.hex : null;
}

/** The members without an order, in the order of the household. */
export function idleMembers(plan: SeasonPlan): readonly MemberId[] {
  return MEMBERS.filter((member) => {
    const order = plan.orders[member];
    return order === undefined;
  });
}

/** The next member after `from` (wrapping round) that has no order; `from` itself if everybody has one. */
export function nextWithoutOrder(plan: SeasonPlan, from: MemberId): MemberId {
  const start = MEMBERS.indexOf(from);
  for (let step = 1; step <= MEMBERS.length; step++) {
    const member = MEMBERS[(start + step) % MEMBERS.length] as MemberId;
    if (plan.orders[member] === undefined) return member;
  }
  return from;
}

/**
 * Places that a member's order could go to, without the map: the places of the other orders of this
 * plan, the places of last season's orders, the household's home and the ark site. Each only once, at most `limit`.
 */
export function suggestedPlaces(
  plan: SeasonPlan,
  lastPlan: SeasonPlan | null,
  member: MemberId,
  fixed: readonly number[],
  limit = 8,
): readonly number[] {
  const out: number[] = [];
  const add = (hex: number | null): void => {
    if (hex !== null && !out.includes(hex)) out.push(hex);
  };
  for (const other of MEMBERS) if (other !== member) add(orderHex(plan.orders[other]));
  for (const other of MEMBERS) add(orderHex(lastPlan?.orders[other]));
  for (const hex of fixed) add(hex);
  return out.slice(0, limit);
}

/**
 * The content item that holds the text of an event (`src/content/items.ts`), for its reference, link and
 * "not yet checked" mark.
 */
export function contentIdOfEvent(event: GameEvent): string {
  const params = event.params;
  switch (event.id) {
    case 'worship': {
      const format = params['format'];
      const topic = params['topic'];
      if (format === 'prayer') return 'worship.prayer';
      if (format === 'prepare') return `worship.prepare.${String(topic)}`;
      return `worship.topic.${String(topic)}`;
    }
    case 'warn_response':
      return `response.${String(params['kind'])}`;
    default:
      return `event.${event.id}`;
  }
}

/** The screens of the interface, named in `location.hash`. The last three are reached from the play screen, not by name. */
export const SCREENS = ['play', 'design', 'notes', 'skills', 'menu', 'restore', 'failure', 'complete'] as const;
export type ScreenName = (typeof SCREENS)[number];
/** The names that `location.hash` may open on its own. */
const NAMED: readonly ScreenName[] = ['play', 'design', 'notes', 'skills', 'menu'];

export function parseHash(hash: string): ScreenName | null {
  const name = hash.replace(/^#/, '');
  return (NAMED as readonly string[]).includes(name) ? (name as ScreenName) : null;
}

/** What the controller's status leaves of the interface's own choice of screen. */
export function screenFor(status: 'no_campaign' | 'playing' | 'failed' | 'complete', open: ScreenName): ScreenName {
  if (status === 'no_campaign') return open === 'notes' ? 'notes' : 'menu';
  // After a failure only the failure panel, the menu, the notes, the earlier years and (to read) the design are offered.
  if (status === 'failed') return open === 'menu' || open === 'notes' || open === 'restore' || open === 'design' ? open : 'failure';
  // `failure` is only for a failed season, `complete` only for a finished ark.
  if (open === 'failure') return 'play';
  if (open === 'complete' && status !== 'complete') return 'play';
  return open;
}

/** Rounds a stock for display: the larder may hold a fraction, shown with one decimal at most. */
export function shownAmount(value: number): number {
  return Math.round(value * 10) / 10;
}

export type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/**
 * The hex that an arrow key moves the selection to (odd rows are shifted half a hex to the right). Left and right go to
 * the neighbour in the same row. Up and down go to the row above or below, to the right on one press and to the left on
 * the next, as the rows of hexes do, so that a run of presses climbs in a straight line; `flip` is that alternation and
 * is handed back changed. At the edge of the map nothing moves.
 */
export function stepHex(from: number, key: ArrowKey, flip: boolean): { readonly hex: number; readonly flip: boolean } {
  const at = getMap().hexes[from];
  if (!at) return { hex: from, flip };
  const odd = at.row % 2 === 1;
  let col = at.col;
  let row = at.row;
  let nextFlip = flip;
  if (key === 'ArrowLeft') col -= 1;
  else if (key === 'ArrowRight') col += 1;
  else {
    row += key === 'ArrowUp' ? -1 : 1;
    // The two neighbours in that row: the left one is at col - 1 (even row) or col (odd row), the right one one further.
    col = flip ? (odd ? col + 1 : col) : odd ? col : col - 1;
    nextFlip = !flip;
  }
  const hex = hexIndex(col, row);
  const valid = neighbours(from).includes(hex);
  return valid ? { hex, flip: nextFlip } : { hex: from, flip };
}
