/** Plain logic of the play screen, without the DOM: easy to test. */
import { MEMBERS, getMap, hexIndex, neighbours } from '../../sim/index.ts';
import type { GameEvent, MemberId, Order, SeasonPlan, SectionId } from '../../sim/index.ts';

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
 * The hex that an arrow key moves the selection to, a function of the hex alone (odd rows are shifted half a hex to the
 * right). Left and right go to the neighbour in the same row. Up goes to the upper right from an even row and to the upper
 * left from an odd row, down to the lower right from an even row and to the lower left from an odd row: by the grid's own
 * offset rule that is the same column, so a run of presses climbs or descends in a straight line. At the edge of the map
 * nothing moves.
 */
export function stepHex(from: number, key: ArrowKey): number {
  const at = getMap().hexes[from];
  if (!at) return from;
  const col = key === 'ArrowLeft' ? at.col - 1 : key === 'ArrowRight' ? at.col + 1 : at.col;
  const row = key === 'ArrowUp' ? at.row - 1 : key === 'ArrowDown' ? at.row + 1 : at.row;
  const hex = hexIndex(col, row);
  return neighbours(from).includes(hex) ? hex : from;
}

/** Whether the member's order ends in a region that will be unsafe when the season ends (only where the order ends counts, not the way there). */
export function endangered(plan: SeasonPlan, isThreatened: (hex: number) => boolean | null, member: MemberId): boolean {
  const hex = orderHex(plan.orders[member]);
  return hex !== null && isThreatened(hex) === true;
}

/**
 * What the round button that ends the season says it is still waiting for, most pressing first. Only members are counted
 * (those without an order); nothing else is counted anywhere: no evenings, no prayers, no warnings (CONTRIBUTING section 2).
 */
export type EndLabel =
  | { readonly kind: 'idle'; readonly count: number }
  | { readonly kind: 'design' }
  | { readonly kind: 'worship' }
  | { readonly kind: 'ready' };

export function endLabel(plan: SeasonPlan, designMissing: readonly SectionId[]): EndLabel {
  const count = idleMembers(plan).length;
  if (count > 0) return { kind: 'idle', count };
  if (designMissing.length > 0) return { kind: 'design' };
  if (plan.worship === 'none') return { kind: 'worship' };
  return { kind: 'ready' };
}

/** The layouts of the play screen, from the window: where the parts stand and what is folded (docs/development.md). */
/** The least height at which the wide layout has room for the selection panel and "this season" open together. */
export const FULL_MIN_HEIGHT = 740;
/**
 * The least height of the compact wide layout: the strip (about 80 px), the two cards of the tracker made short (about 290 px) and the family's
 * tiles with their name tags (about 140 px) stand one above the other with room left over, and the other screens switch to their roomy layouts
 * (min-height 600 px) at the same height. A laptop's browser leaves 600 to 740 px.
 */
export const COMPACT_MIN_HEIGHT = 600;
/** The widest window that is a phone held sideways, by height. */
export const PHONE_MAX_HEIGHT = 500;

export type Layout = 'full' | 'compact' | 'mid' | 'narrow' | 'phone';

export function layoutFor(width: number, height: number): Layout {
  // A phone held sideways, and any window up to 500 px high, has no room for the wide layout.
  if (height <= PHONE_MAX_HEIGHT) return 'phone';
  if (width >= 1100) {
    if (height >= FULL_MIN_HEIGHT) return 'full';
    // A wide window of 600 to 739 px high (a laptop): the wide layout with "this season" and the plan's lines folded behind a button.
    return height >= COMPACT_MIN_HEIGHT ? 'compact' : 'phone';
  }
  return width >= 700 ? 'mid' : 'narrow';
}

/**
 * The short sound for the end of a season, if one is due: only when the season was resolved without a failure. The controller says
 * `ok` for a failed season too (it is begun again, not ended), and its status says which it was. The lead's reading
 * (docs/development.md, "Readings").
 */
export function seasonEndSound(status: 'no_campaign' | 'playing' | 'failed' | 'complete'): 'sound.season_end' | null {
  return status === 'failed' ? null : 'sound.season_end';
}
