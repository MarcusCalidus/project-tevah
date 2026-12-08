import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { REGIONS, ROLES } from '../../../../src/sim/ids.ts';
import type { MemberId, RegionId, RoleId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act, checkRole } from '../../../../src/sim/rt/act.ts';
import { checkOrder } from '../../../../src/sim/rt/errands.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import type { RtOrder, RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { fittingLand } from '../../../../src/sim/rt/zones.ts';
import { allExplored, fedGame, hexOf, member, patchRt, run, runUntil, withRegions } from './helpers.ts';

/*
 * Step 22c: `checkRole` and `checkOrder` name the regions the player's yes would be given for
 * (`consentFor`), so that the interface need not guess them from a zone's point: a zone's land, a
 * hauler's pile and an errand's place can lie in another region than the point. Only regions the view
 * shows as `threatened` are named, in the regions' fixed order, and they are the regions the yes then
 * opens for the member.
 */

const map = getMap();
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;
const base = (): RtState => patchRt(allExplored(fedGame(3, 1e6)), { learned: ['tar_boiling'] });
const unprotected = REGIONS.filter((r) => !REGION_DEFS[r].protected && r !== 'home_valley');

/** The yes a state records for a member after `act` took the role or order with it: the role's, or the order's. */
function yesOf(s: RtState, id: MemberId): readonly RegionId[] {
  const m = member(s, id);
  return [...m.consent, ...(m.order?.consent ?? [])];
}

describe('step 22c: the regions a yes is asked for', () => {
  it('a zone whose point lies in one region and whose land lies in another: the yes is for the land’s region', () => {
    const s0 = base();
    // A point on a hex of one region whose wood lies all in another, unprotected region.
    let found: { point: number; region: RegionId } | null = null;
    for (let h = 0; h < map.hexes.length && !found; h++) {
      const land = fittingLand(s0, 'wood', centreOf(h));
      const there = land.length > 0 ? regionOf(land[0] as number) : null;
      if (there !== null && there !== regionOf(h) && unprotected.includes(there) && land.every((k) => regionOf(k) === there)) found = { point: h, region: there };
    }
    expect(found).not.toBeNull();
    if (!found) return;
    const s = withRegions(s0, { [found.region]: 'threatened' });
    const check = checkRole(s, 'shem', 'feller', centreOf(found.point));
    expect(check).toEqual({ ok: true, notes: ['region_threatened'], consentFor: [found.region] });
    expect(check.ok && check.consentFor).not.toContain(regionOf(found.point));
    const given = act(s, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(found.point), confirmed: true });
    expect(given.ok && yesOf(given.state, 'shem')).toEqual([found.region]);
  });

  it('a hauler’s zone whose point lies in one region and whose piles lie in another: the yes is for the piles’ region', () => {
    const s0 = base();
    // A point on a hex of one region whose land for piles lies all in another, unprotected region; a pile on it.
    let found: { point: number; pile: number } | null = null;
    for (let h = 0; h < map.hexes.length && !found; h++) {
      const land = fittingLand(s0, 'piles', centreOf(h));
      const pile = land[0];
      if (pile !== undefined && regionOf(pile) !== regionOf(h) && unprotected.includes(regionOf(pile)) && land.every((k) => regionOf(k) === regionOf(pile))) found = { point: h, pile };
    }
    expect(found).not.toBeNull();
    if (!found) return;
    const region = regionOf(found.pile);
    const s = withRegions(patchRt(s0, { piles: [{ hex: found.pile, logs: 100, rawTar: 0 }] }), { [region]: 'threatened' });
    expect(fittingLand(s, 'piles', centreOf(found.point))).toContain(found.pile);
    const check = checkRole(s, 'ham', 'hauler', centreOf(found.point));
    expect(check).toEqual({ ok: true, notes: ['region_threatened'], consentFor: [region] });
    expect(check.ok && check.consentFor).not.toContain(regionOf(found.point));
    const given = act(s, { type: 'set_role', member: 'ham', role: 'hauler', zone: centreOf(found.point), confirmed: true });
    expect(given.ok && yesOf(given.state, 'ham')).toEqual([region]);
  });

  it('an errand: the yes is for the region of its place, and the way there needs no other', () => {
    const s0 = base();
    // Warn at a settlement in a threatened region.
    const settlement = map.settlements.find((h) => unprotected.includes(regionOf(h))) as number;
    const region = regionOf(settlement);
    const s = withRegions(s0, { [region]: 'threatened' });
    const warn: RtOrder = { kind: 'warn', settlement };
    expect(checkOrder(s, 'noah', warn)).toMatchObject({ ok: true, consentFor: [region] });
    // Explore at the point of a hex of that region.
    const point = map.hexes.findIndex((h, k) => h.terrain !== 'water' && regionOf(k) === region && k !== settlement);
    const explore: RtOrder = { kind: 'explore', ...centreOf(point) };
    expect(checkOrder(s, 'noah', explore)).toEqual({ ok: true, notes: ['region_threatened'], consentFor: [region] });
    // With the yes, the way leads through no threatened region but that one.
    const sent = act(s, { type: 'order', member: 'noah', order: warn, confirmed: true });
    expect(sent.ok).toBe(true);
    if (!sent.ok) return;
    expect(yesOf(sent.state, 'noah')).toEqual([region]);
    const threatened = new Set(s.regions.filter((r) => r.status === 'threatened').map((r) => r.id));
    let x = sent.state;
    runUntil(
      x,
      (y) => {
        const r = regionOf(hexOf(y, 'noah'));
        if (threatened.has(r)) expect(r).toBe(region);
        x = y;
        return member(y, 'noah').order?.stage === 'there';
      },
      4000,
    );
    expect(hexOf(x, 'noah')).toBe(settlement);
  });

  it('names only regions the view shows as threatened, in their fixed order, and they are the regions the yes opens', () => {
    let asked = 0;
    for (const seed of [3, 8]) {
      // Several regions threatened at once, a few seasons into play so that members stand in various places.
      const threatened = unprotected.filter((_, k) => (k + seed) % 2 === 0);
      const s = run(withRegions(patchRt(allExplored(fedGame(seed, 1e6)), { learned: ['tar_boiling'], piles: map.forests.filter((_, k) => k % 7 === 0).map((hex) => ({ hex, logs: 60, rawTar: 0 })) }), Object.fromEntries(threatened.map((r) => [r, 'threatened']))), 40);
      const shown = view(s)
        .regions.filter((r) => r.status === 'threatened')
        .map((r) => r.id);
      const points = map.hexes.map((_, k) => k).filter((k) => k % 5 === 0);
      const ensure = (consentFor: readonly RegionId[], noted: boolean): void => {
        for (const r of consentFor) expect(shown).toContain(r);
        expect([...consentFor]).toEqual(REGIONS.filter((r) => consentFor.includes(r)));
        expect(consentFor.length > 0).toBe(noted);
      };
      for (const m of s.members) {
        for (const role of ROLES as readonly RoleId[]) {
          for (const hex of [null, ...points]) {
            const zone = hex === null ? null : centreOf(hex);
            const check = checkRole(s, m.id, role, zone);
            if (!check.ok) continue;
            ensure(check.consentFor, check.notes.includes('region_threatened'));
            if (check.consentFor.length === 0) continue;
            asked++;
            const given = act(s, { type: 'set_role', member: m.id, role, zone, confirmed: true });
            expect(given.ok).toBe(true);
            if (given.ok) expect([...yesOf(given.state, m.id)].sort()).toEqual([...check.consentFor].sort());
          }
        }
        const orders: RtOrder[] = [...map.settlements.map((settlement) => ({ kind: 'warn', settlement }) as const), ...points.map((h) => ({ kind: 'explore', ...centreOf(h) }) as const)];
        for (const order of orders) {
          const check = checkOrder(s, m.id, order);
          if (!check.ok) continue;
          ensure(check.consentFor, check.notes.includes('region_threatened'));
          if (check.consentFor.length === 0) continue;
          asked++;
          const given = act(s, { type: 'order', member: m.id, order, confirmed: true });
          expect(given.ok).toBe(true);
          if (given.ok) expect(member(given.state, m.id).order?.consent).toEqual(check.consentFor);
        }
      }
    }
    expect(asked).toBeGreaterThan(50);
  });
});
