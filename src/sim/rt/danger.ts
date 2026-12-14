import type { MemberId, RegionId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { deepFreeze } from '../world.ts';
import { working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import type { RtRegion, RtState } from './types.ts';
import { consentOf, cutOff } from './walk.ts';
import { lineAhead } from './line.ts';
import { hexOfMember } from './zones.ts';

/*
 * Step 21, rules section 11: who is in danger from a threatened region (the alert's list), and the
 * safety check at a season's end (season.ts, step 4). Pure functions of a state.
 */

/**
 * Whether a member is in a region now, or on a way into or through it: the stretch they are on touches
 * it, or the route ahead (the way to where they are going now) leads through it. On a line (decision
 * 193; rules section 3, "the alert's list counts the land still ahead"): a hex of the line from the
 * point on lies in it, the land under the point and ahead; the land behind does not count (the review
 * of step 22b: the whole line was counted). Off a line (step 22e) the walk to the middle stays in the
 * land under the point, so that land and the route on count.
 */
function inOrTowards(m: RtState['members'][number], region: RegionId): boolean {
  const hexes = getMap().hexes;
  const inRegion = (h: number): boolean => hexes[h]?.region === region;
  if (inRegion(hexOfMember(m))) return true;
  if (m.where.kind === 'way' && (inRegion(m.where.from) || inRegion(m.where.to))) return true;
  if (m.where.kind === 'line' && lineAhead(m.where.from, m.where.to, m.where.mm).some(inRegion)) return true;
  return m.route.some(inRegion);
}

/**
 * The regions with one of them set to `safe` or `unsafe`: the same sealed array for the same regions, so
 * that the networks built on it are kept from tick to tick (draft.ts `networkOf`).
 */
const variants = new WeakMap<readonly RtRegion[], Map<string, readonly RtRegion[]>>();
function withStatus(regions: readonly RtRegion[], region: RegionId, status: 'safe' | 'unsafe'): readonly RtRegion[] {
  let byKey = variants.get(regions);
  if (!byKey) {
    byKey = new Map();
    variants.set(regions, byKey);
  }
  const key = `${region}:${status}`;
  let out = byKey.get(key);
  if (!out) {
    out = deepFreeze(regions.map((r) => (r.id === region ? { ...r, status, changeAt: status === 'safe' ? -1 : r.changeAt } : { ...r })));
    byKey.set(key, out);
  }
  return out;
}

/**
 * Step 21, the lead's decisions of 2026-12-08 (rules section 11, "Whom it concerns", after the second
 * review of step 21): who is in danger from a threatened region, in the household's order: exactly who
 * would be in danger if nothing were done.
 * - a member in the region;
 * - a member whose stretch or route (the way to where they are going now) leads into or through it;
 * - a member who would have no way home once it is `unsafe`, and would have one with it `safe`
 *   (`cutOff`; a recalled member's way out, escape.ts);
 * - a member who holds the player's yes for it (with the role or zone, or with the order).
 * A member at home with only a zone there, and no yes, is not in danger; a member who has gone round the
 * region is no longer. One definition for the alert's event (`concerns`), the alert's list in the state
 * and in the view, the recall by region and the restore point, from the tick the alert comes.
 */
export function inDangerFrom(state: RtState, region: RegionId): MemberId[] {
  const home = getMap().home;
  let unsafe: Working | null = null;
  let safe: Working | null = null;
  const out: MemberId[] = [];
  for (const [k, m] of state.members.entries()) {
    if (consentOf(m).includes(region) || inOrTowards(m, region)) {
      out.push(m.id);
      continue;
    }
    // A member at home is never cut off: the network is made from home.
    if (m.where.kind === 'place' && m.where.hex === home) continue;
    unsafe ??= working({ ...state, regions: withStatus(state.regions, region, 'unsafe') });
    safe ??= working({ ...state, regions: withStatus(state.regions, region, 'safe') });
    if (cutOff(unsafe, unsafe.members[k] as WorkingMember) && !cutOff(safe, safe.members[k] as WorkingMember)) out.push(m.id);
  }
  return out;
}

/**
 * Step 21: the open alerts with their lists brought up to date (`inDangerFrom`), after every action of
 * the player and at the end of every tick (at a season's end too, once the regions have changed): the
 * list is always who would be in danger if nothing were done. The same state when nothing changed.
 */
export function alertsNow(state: RtState): RtState {
  let changed = false;
  const alerts = state.alerts.map((a) => {
    const members = inDangerFrom(state, a.region);
    if (members.length === a.members.length && members.every((id, k) => id === a.members[k])) return a;
    changed = true;
    return { region: a.region, members };
  });
  return changed ? { ...state, alerts } : state;
}

/**
 * Rules section 11, "The safety check": the members inside a region at the moment it becomes `unsafe`
 * (the hex they are in, `hexOfMember`), in the household's order, each with that region.
 */
export function inDanger(state: RtState, before: readonly RtRegion[], after: readonly RtRegion[]): { readonly member: MemberId; readonly region: RegionId }[] {
  const hexes = getMap().hexes;
  const now = new Set(after.filter((r, k) => r.status === 'unsafe' && before[k]?.status !== 'unsafe').map((r) => r.id));
  const out: { member: MemberId; region: RegionId }[] = [];
  for (const m of state.members) {
    const region = hexes[hexOfMember(m)]?.region;
    if (region !== undefined && now.has(region)) out.push({ member: m.id, region });
  }
  return out;
}
