import type { MemberId, RegionId } from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { working } from './draft.ts';
import type { Working, WorkingMember } from './draft.ts';
import { targetFor } from './errands.ts';
import { wayBetween } from './network.ts';
import type { RtAlert, RtRegion, RtState } from './types.ts';
import { cutOff, networkFor, openFor } from './walk.ts';
import { hexOfMember, zoneKindOf, zoneLand } from './zones.ts';

/*
 * Step 21, rules section 11: the alert and the safety check, at a season's end (season.ts, step 4).
 * Pure functions of the state before the regions changed and the regions after.
 */

/**
 * The places a member's ways lead to now (rules section 11, "Whom it concerns"): home; the place of
 * an errand (begun or waiting); and the place of work of the role: the land of the zone (a feller's
 * wood, a tar gatherer's pit, a farmer's fields, a hauler's zone), the building ground (the hewer, the
 * joiner, the pitch worker, a hauler, who brings its loads there), home (the storekeeper), and the pile
 * a hauler has spoken for.
 */
function placesOf(w: Working, m: WorkingMember): number[] {
  const map = getMap();
  const out = [map.home];
  if (m.order) {
    const target = m.order.target >= 0 ? m.order.target : targetFor(w, m, m.order.order);
    if (target !== null) out.push(target);
  }
  if (m.job.claim) out.push(m.job.claim.hex);
  const role = m.role;
  if (role === null) return out;
  const kind = zoneKindOf(role);
  if (kind !== null && m.zone !== null) {
    const land = { timber: w.timber, piles: w.piles, explored: w.explored, regions: w.base.regions };
    out.push(...zoneLand(land, kind, m.zone, openFor(w, m)).land);
  }
  if (role === 'hauler' || role === 'hewer' || role === 'joiner' || role === 'pitch_worker') out.push(map.ark);
  return out;
}

/** Whether a member's way, in the network as it stood before (`w`), leads into or through a region: the walk under way, or a way from where they are to one of their places. */
function wayInto(w: Working, m: WorkingMember, region: RegionId): boolean {
  const hexes = getMap().hexes;
  const inRegion = (h: number): boolean => hexes[h]?.region === region;
  const start = m.where.kind === 'place' ? m.where.hex : m.where.to;
  if (m.where.kind === 'way' && (inRegion(m.where.from) || inRegion(m.where.to))) return true;
  if (m.route.some(inRegion)) return true;
  const net = networkFor(w, m);
  return placesOf(w, m).some((p) => wayBetween(net, start, p)?.some(inRegion) ?? false);
}

/**
 * Rules section 11, "Whom it concerns": the members an alert for `region` concerns, in the household's
 * order, worked out once, at the season's end at which it became threatened: a member who is in the
 * region; a member whose way, as the network stood before the alert (`before`), led into or through
 * it; and a member who has no way home once its land is left out of the network, as the regions are
 * after the season's end (`after`), and who would have one with this region as it was. The last
 * matters when more than one region changes at a season's end: a way home that avoids each of two
 * regions threatened at once may lead through one of them. A member who has no way home either way
 * (cut off already by another region) is not concerned by this alert for it.
 */
export function concernedBy(before: RtState, after: readonly RtRegion[], region: RegionId): MemberId[] {
  const hexes = getMap().hexes;
  const was = working(before);
  const now = working({ ...before, regions: after });
  const old = before.regions.find((r) => r.id === region);
  const without = working({ ...before, regions: after.map((r) => (r.id === region && old ? old : r)) });
  return before.members
    .filter((m, k) => {
      if (hexes[hexOfMember(m)]?.region === region) return true;
      if (wayInto(was, was.members[k] as WorkingMember, region)) return true;
      return cutOff(now, now.members[k] as WorkingMember) && !cutOff(without, without.members[k] as WorkingMember);
    })
    .map((m) => m.id);
}

/**
 * Rules section 11: the alerts after a season's end: those still open (their region still
 * `threatened`), and one for each region that has just become threatened, in the order of the regions.
 */
export function alertsAfter(before: RtState, after: readonly RtRegion[]): RtAlert[] {
  const was = new Map(before.alerts.map((a) => [a.region, a]));
  const out: RtAlert[] = [];
  for (const r of after) {
    if (r.status !== 'threatened') continue;
    const open = was.get(r.id);
    out.push(open ?? { region: r.id, members: concernedBy(before, after, r.id) });
  }
  return out;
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
