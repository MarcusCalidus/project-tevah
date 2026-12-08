import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { HURRY_PACE, SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { NAMED_EVENT_LEVELS } from '../../../../src/sim/data/violence.ts';
import { NAMED_EVENT_REGIONS } from '../../../../src/sim/data/map.ts';
import type { MemberId, RegionId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act, checkRole } from '../../../../src/sim/rt/act.ts';
import { inDangerFrom } from '../../../../src/sim/rt/danger.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { checkOrder } from '../../../../src/sim/rt/errands.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { buildNetwork, wayBetween, wayHome } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import { seasonIndexOf } from '../../../../src/sim/rt/time.ts';
import type { RtAction, RtRegion, RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { cutOff, openFor, sightFrom, speedInto, ticksAlong, ticksTo } from '../../../../src/sim/rt/walk.ts';
import { fittingLand, hexOfMember, stretchLength as stretch } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, fedGame, hexOf, isHome, lastTickOf, member, patchRt, run, runUntil, withMembers, withRegions } from './helpers.ts';

const map = getMap();
const regionOf = (h: number): RegionId => map.hexes[h]?.region as RegionId;

/** A wood whose land all lies in the region, in a state with everything explored. */
function woodIn(s: RtState, region: RegionId): number {
  const wood = map.forests.find((h) => regionOf(h) === region && fittingLand(s, 'wood', centreOf(h)).every((k) => regionOf(k) === region));
  if (wood === undefined) throw new Error(`no wood in ${region}`);
  return wood;
}

/** The state set one tick before its season's end, so that the next named event falls on `region` then. */
function threatenAtEnd(s: RtState, region: RegionId): RtState {
  const k = NAMED_EVENT_REGIONS.indexOf(region);
  if (k < 0) throw new Error(`no named event on ${region}`);
  return patchRt(s, { tick: lastTickOf(seasonIndexOf(s.tick)), violence: NAMED_EVENT_LEVELS[k] as number, namedEvents: k });
}

/** The region `threatened`, its window ending at this season's end: it becomes `unsafe` at the next tick that ends a season. */
function unsafeAtEnd(s: RtState, region: RegionId): RtState {
  const season = seasonIndexOf(s.tick);
  return patchRt(s, { regions: s.regions.map((r) => (r.id === region ? { ...r, status: 'threatened', changeAt: season, named: false } : r)) });
}

/** The reason an action is refused, or null. */
function refusal(s: RtState, action: RtAction): string | null {
  const r = act(s, action);
  return r.ok ? null : r.reason;
}

const base = (): RtState => allExplored(fedGame(3, 1e6));

describe('rules section 11: whom an alert concerns (who would be in danger if nothing were done; the second review of step 21)', () => {
  it('concerns a member in the region and one whose route leads into it, while it does; not one whose work is elsewhere, nor anybody at home in no role', () => {
    const s0 = base();
    const wood = woodIn(s0, 'river_bend');
    const homeWood = woodIn(s0, 'home_valley');
    const s1 = acting(
      s0,
      { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(wood) },
      { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood) },
      { type: 'set_role', member: 'ham', role: 'feller', zone: centreOf(homeWood) },
    );
    // Shem stands in the wood; Noah is at home and sets off for the wood in the alert's tick; Ham works near home.
    const s = withMembers(s1, { shem: { where: at(wood), route: [], doing: 'fell', why: null }, noah: { where: at(map.home), route: [] }, ham: { where: at(homeWood), route: [], doing: 'fell', why: null } });
    const r = tick(threatenAtEnd(s, 'river_bend'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.events).toContainEqual({ id: 'region_threatened', params: { region: 'river_bend', concerns: true } });
    // Noah's route, planned before the alert, leads into the region: he is in danger while it does.
    expect(member(r.state, 'noah')).toMatchObject({ where: { kind: 'way', from: map.home }, doing: 'walk_to_work' });
    expect(member(r.state, 'noah').route.some((h) => regionOf(h) === 'river_bend')).toBe(true);
    const alert = r.state.alerts.find((a) => a.region === 'river_bend');
    expect(alert?.members).toEqual(['noah', 'shem']);
    // The view shows it, as the state has it; the recall by region brings the same home.
    // Step 22c: with the season at whose end its window closes, the second after the alert's (rules section 11).
    expect(view(r.state).alerts).toContainEqual({ region: 'river_bend', members: ['noah', 'shem'], unsafeAfter: { season: 'harvest', year: 1 } });
    expect(inDangerFrom(r.state, 'river_bend')).toEqual(['noah', 'shem']);
    // At the end of his first stretch he turns home without the yes, and is listed no more.
    const later = run(r.state, 55);
    expect(member(later, 'noah')).toMatchObject({ doing: 'walk_home', why: 'zone_threatened' });
    expect(later.alerts.find((a) => a.region === 'river_bend')?.members).toEqual(['shem']);
  });

  it('lists nobody at home whose zone lies in the region, from the tick the alert comes: no pause, and the recall has nobody to bring home (the second review of step 21)', () => {
    // The reviewer's case: Japheth a feller with his zone in eastern_plain (hex 21), at home in a rest stay as the season ends.
    const g = allExplored(fedGame(7, 1e6));
    const zone = centreOf(21);
    expect(fittingLand(g, 'wood', zone).every((h) => regionOf(h) === 'eastern_plain')).toBe(true);
    const s0 = acting(g, { type: 'set_role', member: 'japheth', role: 'feller', zone });
    const s = patchRt(withMembers(s0, { japheth: { where: at(map.home), route: [] } }), { tick: SEASON_TICKS - 1, violence: 100, routine: { ...s0.routine, stay: 'rest', callDue: SEASON_TICKS - 11, ends: SEASON_TICKS + 49, dueSeason: 1 } });
    const r = tick(s);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.events).toContainEqual({ id: 'region_threatened', params: { region: 'eastern_plain', concerns: false } });
    expect(r.state.alerts.find((a) => a.region === 'eastern_plain')).toEqual({ region: 'eastern_plain', members: [] });
    expect(view(r.state).alerts).toContainEqual({ region: 'eastern_plain', members: [], unsafeAfter: { season: 'harvest', year: 1 } });
    expect(refusal(r.state, { type: 'recall', region: 'eastern_plain' })).toBe('no_alert');
    expect(member(r.state, 'japheth')).toMatchObject({ where: { kind: 'place', hex: map.home } });
    // The restore point of the season's first tick keeps the same list.
    expect(run(r.state, 1).alerts.find((a) => a.region === 'eastern_plain')).toEqual({ region: 'eastern_plain', members: [] });
  });

  it('concerns nobody when nobody is in the region or has a way into it, and the event says so', () => {
    const r = tick(threatenAtEnd(base(), 'eastern_plain'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.events).toContainEqual({ id: 'region_threatened', params: { region: 'eastern_plain', concerns: false } });
    expect(r.state.alerts.find((a) => a.region === 'eastern_plain')).toEqual({ region: 'eastern_plain', members: [] });
    // Its recall has nobody to bring home.
    expect(refusal(r.state, { type: 'recall', region: 'eastern_plain' })).toBe('no_alert');
  });

  it('concerns a member on a walk whose route leads through the region, and no longer once they have gone round it', () => {
    const s0 = base();
    const net = buildNetwork(s0.explored, s0.regions);
    // A hex past the river bend whose way home leads through it, and that has a way home round it too.
    const round = buildNetwork(s0.explored, s0.regions.map((r) => (r.id === 'river_bend' ? { ...r, status: 'threatened' as const } : r)));
    const far = map.hexes.findIndex((h, k) => h.region !== 'river_bend' && h.terrain !== 'water' && (wayHome(net, k)?.slice(1, -1).some((x) => regionOf(x) === 'river_bend') ?? false) && wayHome(round, k) !== null);
    expect(far).toBeGreaterThanOrEqual(0);
    const way = wayHome(net, far) as number[];
    const threatened = (s: RtState): RtState => patchRt(s, { regions: s.regions.map((r) => (r.id === 'river_bend' ? { ...r, status: 'threatened', changeAt: 1000 } : r)) });
    // On the walk home through it (a route planned before the alert): in danger.
    const walking = threatened(withMembers(s0, { japheth: { where: { kind: 'way', from: far, to: way[1] as number, mm: 0 }, route: way.slice(2), doing: 'walk_home', why: null } }));
    expect(inDangerFrom(walking, 'river_bend')).toContain('japheth');
    // Standing there with a way home round it: not in danger.
    expect(inDangerFrom(threatened(withMembers(s0, { japheth: { where: at(far), route: [], doing: 'idle', why: 'no_role' } })), 'river_bend')).not.toContain('japheth');
    // Gone round it: the route avoids it, and he is listed no more.
    const other = wayHome(round, far) as number[];
    const roundAbout = threatened(withMembers(s0, { japheth: { where: { kind: 'way', from: far, to: other[1] as number, mm: 0 }, route: other.slice(2), doing: 'walk_home', why: null } }));
    expect(inDangerFrom(roundAbout, 'river_bend')).not.toContain('japheth');
  });

  it('concerns a member who has no way home once both of two regions threatened at once are left out, for the one their way does not lead through as well', () => {
    // Searched on the map: a hex whose way home leads through one region when a second is closed,
    // and through the second when the first is; only the land of those two ways is explored, so
    // that with both closed the member has no way home.
    const s0 = fedGame(3, 1e6);
    const all = s0.explored.map(() => 1);
    const ids = s0.regions.map((r) => r.id).filter((r) => !REGION_DEFS[r].protected);
    const closed = (list: RegionId[]) => s0.regions.map((r) => ({ id: r.id, status: list.includes(r.id) ? ('threatened' as const) : ('safe' as const) }));
    let found: { hex: number; a: RegionId; b: RegionId; ways: number[][] } | null = null;
    for (const a of ids) {
      for (const b of ids) {
        if (a === b || found) continue;
        for (let h = 0; h < map.hexes.length && !found; h++) {
          if (regionOf(h) === a || regionOf(h) === b) continue;
          const viaA = wayHome(buildNetwork(all, closed([b])), h);
          const viaB = wayHome(buildNetwork(all, closed([a])), h);
          if (viaA?.some((x) => regionOf(x) === a) && viaB?.some((x) => regionOf(x) === b)) found = { hex: h, a, b, ways: [viaA, viaB] };
        }
      }
    }
    expect(found).not.toBeNull();
    if (!found) return;
    const explored = s0.explored.map((_, k) => (found.ways.some((w) => w.includes(k)) ? 1 : 0));
    const s = withMembers(patchRt(s0, { explored }), { japheth: { where: at(found.hex), route: [] } });
    const was = buildNetwork(s.explored, s.regions);
    // The way home before leads through one of the two (the shorter); call it `through`, the other `beside`.
    const through = wayHome(was, found.hex)?.some((x) => regionOf(x) === found.a) ? found.a : found.b;
    const beside = through === found.a ? found.b : found.a;
    const after = (list: RegionId[]): RtRegion[] => s.regions.map((r) => (list.includes(r.id) ? { ...r, status: 'threatened' } : r));
    const concernedBy = (state: RtState, regions: readonly RtRegion[], region: RegionId): MemberId[] => inDangerFrom(patchRt(state, { regions: [...regions] }), region);
    // `beside` alone: the way home avoids it, and stays open: not concerned.
    expect(concernedBy(s, after([beside]), beside)).not.toContain('japheth');
    // Both at once: concerned by each (no way home once its land is unsafe, with the other closed too).
    expect(concernedBy(s, after([through, beside]), through)).toContain('japheth');
    expect(concernedBy(s, after([through, beside]), beside)).toContain('japheth');
    // A member who has no way home either way (here: already cut off by an unsafe region) is not concerned by an alert that changes nothing for them.
    const cut = patchRt(s, { regions: s.regions.map((r) => (r.id === through ? { ...r, status: 'unsafe', changeAt: 1000 } : r)) });
    expect(cutOff(working(cut), working(cut).members.find((m) => m.id === 'japheth') as WorkingMember)).toBe(false);
    const both = cut.regions.map((r) => (r.id === beside ? { ...r, status: 'threatened' as const } : r));
    expect(concernedBy(cut, both, beside)).toContain('japheth');
    const cutAlready = patchRt(s, { regions: s.regions.map((r) => (r.id === through || r.id === beside ? { ...r, status: 'unsafe', changeAt: 1000 } : r)) });
    const third = ids.find((r) => r !== through && r !== beside && !found.ways.some((w) => w.some((x) => regionOf(x) === r))) as RegionId;
    expect(third).toBeDefined();
    expect(concernedBy(cutAlready, cutAlready.regions.map((r) => (r.id === third ? { ...r, status: 'threatened' as const } : r)), third)).not.toContain('japheth');
  });
});

describe('rules section 4: a new role or zone in a threatened region asks for a yes of its own (the second review of step 21)', () => {
  /** Tick 2100, eastern_plain threatened (`changeAt` 8) with its alert. */
  function threatenedEast(): RtState {
    const g = allExplored(fedGame(7, 1e6));
    return patchRt(g, { tick: 2100, regions: g.regions.map((r) => (r.id === 'eastern_plain' ? { ...r, status: 'threatened', changeAt: 8 } : r)), alerts: [{ region: 'eastern_plain', members: [] }] });
  }
  const second = centreOf(45);
  /**
   * Plays to the window's last tick, checking at every tick that Japheth heads for the new zone with the
   * yes and is never sent home for want of one. (From home the zone, in the far corner, is more than a
   * window's walk away: the player would recall him in time.)
   */
  const headsThere = (from: RtState): void => {
    let x = from;
    while (x.tick < 2699) {
      const m = member(x, 'japheth');
      expect(m.consent, `tick ${x.tick}`).toEqual(['eastern_plain']);
      expect(m.why, `tick ${x.tick}`).not.toBe('zone_threatened');
      expect(m.doing, `tick ${x.tick}`).toBe('walk_to_work');
      expect(fittingLand(x, 'wood', second)).toContain(m.route[m.route.length - 1] ?? (m.where.kind === 'way' ? m.where.to : -1));
      x = run(x, 1);
    }
  };

  it('asks again for a zone moved inside the region, and with the yes he keeps one and goes in to work there', () => {
    const sent = acting(threatenedEast(), { type: 'set_role', member: 'japheth', role: 'feller', zone: centreOf(21), confirmed: true });
    expect(member(sent, 'japheth').consent).toEqual(['eastern_plain']);
    const s = run(sent, 50);
    expect(fittingLand(s, 'wood', second).every((h) => regionOf(h) === 'eastern_plain')).toBe(true);
    expect(checkRole(s, 'japheth', 'feller', second)).toEqual({ ok: true, notes: ['region_threatened'], consentFor: ['eastern_plain'] });
    expect(refusal(s, { type: 'set_zone', member: 'japheth', zone: second })).toBe('region_threatened');
    const moved = acting(s, { type: 'set_zone', member: 'japheth', zone: second, confirmed: true });
    expect(member(moved, 'japheth')).toMatchObject({ zone: second, consent: ['eastern_plain'] });
    headsThere(moved);
    // Standing in his first zone, inside the region, he needs no yes for land of the region he is in
    // (rules section 4): the new zone is taken unasked, and he fells there.
    const inside = withMembers(sent, { japheth: { where: at(21), route: [], doing: 'fell', why: null } });
    expect(checkRole(inside, 'japheth', 'feller', second)).toEqual({ ok: true, notes: [], consentFor: [] });
    const there = runUntil(acting(inside, { type: 'set_zone', member: 'japheth', zone: second }), (x) => member(x, 'japheth').doing === 'fell' && fittingLand(x, 'wood', second).includes(hexOf(x, 'japheth')), 100);
    expect(member(there, 'japheth').zone).toEqual(second);
  });

  it('asks for a role given while an order with a yes into the region is under way, and with the yes gives it for the role, and he goes in for it', () => {
    const ordered = acting(threatenedEast(), { type: 'order', member: 'japheth', order: { kind: 'explore', ...centreOf(21) }, confirmed: true });
    const going = run(ordered, 20);
    expect(member(going, 'japheth').order).toMatchObject({ stage: 'going', consent: ['eastern_plain'] });
    expect(checkRole(going, 'japheth', 'feller', second)).toEqual({ ok: true, notes: ['region_threatened'], consentFor: ['eastern_plain'] });
    expect(refusal(going, { type: 'set_role', member: 'japheth', role: 'feller', zone: second })).toBe('region_threatened');
    const given = acting(going, { type: 'set_role', member: 'japheth', role: 'feller', zone: second, confirmed: true });
    expect(member(given, 'japheth')).toMatchObject({ role: 'feller', zone: second, order: null, consent: ['eastern_plain'] });
    headsThere(given);
  });
});

describe('rules sections 4 to 6: nobody enters a threatened region unasked', () => {
  it('takes a zone in a threatened region only with the player’s yes, for that member alone, and lets them in and out', () => {
    const s0 = withRegions(base(), { river_bend: 'threatened' });
    const wood = woodIn(s0, 'river_bend');
    const give = (id: MemberId, confirmed?: boolean): RtAction => ({ type: 'set_role', member: id, role: 'feller', zone: centreOf(wood), ...(confirmed === undefined ? {} : { confirmed }) });
    expect(checkRole(s0, 'shem', 'feller', centreOf(wood))).toEqual({ ok: true, notes: ['region_threatened'], consentFor: ['river_bend'] });
    expect(checkRole(s0, 'shem', 'feller', centreOf(woodIn(s0, 'home_valley')))).toEqual({ ok: true, notes: [], consentFor: [] });
    expect(checkRole(s0, 'shem', 'joiner', null)).toEqual({ ok: false, reason: 'skill_missing' });
    expect(refusal(s0, give('shem'))).toBe('region_threatened');
    expect(refusal(s0, give('shem', false))).toBe('region_threatened');
    const s = acting(s0, give('shem', true), { type: 'set_role', member: 'ham', role: 'hauler' });
    expect(member(s, 'shem').consent).toEqual(['river_bend']);
    expect(view(s).members.find((m) => m.id === 'shem')?.consent).toEqual(['river_bend']);
    // Shem walks in and fells; the hauler, who was not asked about it, does not go in for the logs.
    const there = runUntil(s, (x) => member(x, 'shem').doing === 'fell', 3000);
    expect(regionOf(hexOf(there, 'shem'))).toBe('river_bend');
    const later = run(there, 600);
    expect(later.piles.some((p) => regionOf(p.hex) === 'river_bend' && p.logs > 0)).toBe(true);
    for (let t = 0, x = there; t < 600; t++) {
      x = run(x, 1);
      expect(regionOf(hexOf(x, 'ham'))).not.toBe('river_bend');
    }
    // A zone set without the yes for the same wood is refused for another member, with the yes given to Shem.
    expect(refusal(there, give('noah'))).toBe('region_threatened');
    // A new role replaces the yes.
    expect(member(acting(there, { type: 'set_role', member: 'shem', role: 'hauler' }), 'shem').consent).toEqual([]);
  });

  it('takes an order into a threatened region only with the yes, which opens it for that member while it stays threatened', () => {
    const s0 = withRegions(base(), { river_bend: 'threatened' });
    const smith = map.smiths.find((h) => regionOf(h) === 'river_bend') as number;
    const order = { kind: 'warn', settlement: smith } as const;
    expect(checkOrder(s0, 'noah', order)).toEqual({ ok: true, notes: expect.arrayContaining(['region_threatened']) as unknown as string[], consentFor: ['river_bend'] });
    expect(refusal(s0, { type: 'order', member: 'noah', order })).toBe('region_threatened');
    const s = acting(s0, { type: 'order', member: 'noah', order, confirmed: true });
    // The yes is the order's (the lead's decision of 2026-12-08); the view shows it as the member's.
    expect(member(s, 'noah').consent).toEqual([]);
    expect(member(s, 'noah').order).toMatchObject({ stage: 'going', consent: ['river_bend'] });
    expect(view(s).members.find((m) => m.id === 'noah')?.consent).toEqual(['river_bend']);
    const arrived = runUntil(s, (x) => member(x, 'noah').order?.stage === 'there', 3000);
    expect(hexOf(arrived, 'noah')).toBe(smith);
  });

  describe('the yes belongs to what it was given with (the lead’s decision of 2026-12-08, the review of step 21)', () => {
    /** The reviewer's case: 200 logs on the first forest hex of river_bend, which is threatened (`changeAt` 8, the alert on nobody); Shem a hauler with no pile to fetch. */
    function reviewersCase(): { s: RtState; pile: number; plain: number } {
      const g = allExplored(fedGame(7, 1e6));
      const pile = map.forests.find((h) => regionOf(h) === 'river_bend') as number;
      // The plain of the region nearest home.
      const net = buildNetwork(g.explored, g.regions, ['river_bend']);
      const ticks = (h: number) => net.cost[h] as number;
      const plain = map.hexes.map((h, k) => ({ h, k })).filter(({ h, k }) => h.region === 'river_bend' && h.terrain === 'plain' && ticks(k) >= 0).sort((a, b) => ticks(a.k) - ticks(b.k) || a.k - b.k)[0]?.k as number;
      const threatened = patchRt(g, {
        tick: 2100,
        piles: [{ hex: pile, logs: 200, rawTar: 0 }],
        regions: g.regions.map((r) => (r.id === 'river_bend' ? { ...r, status: 'threatened', changeAt: 8 } : r)),
        alerts: [{ region: 'river_bend', members: [] }],
      });
      const s = acting(threatened, { type: 'set_role', member: 'shem', role: 'hauler' });
      expect(member(s, 'shem')).toMatchObject({ doing: 'idle', why: 'no_pile', consent: [] });
      return { s, pile, plain };
    }
    const neverEnters = (s: RtState, until: number) => {
      for (let x = s; x.tick < until; ) {
        x = run(x, 1);
        expect(regionOf(hexOf(x, 'shem')), `tick ${x.tick}`).not.toBe('river_bend');
      }
    };

    it('ends with the order taken back: no yes is left, and the hauler never goes in for the pile', () => {
      const { s, plain } = reviewersCase();
      const sent = acting(s, { type: 'order', member: 'shem', order: { kind: 'explore', ...centreOf(plain) }, confirmed: true });
      expect(view(sent).members.find((m) => m.id === 'shem')?.consent).toEqual(['river_bend']);
      const back = acting(sent, { type: 'order', member: 'shem', order: null });
      expect(member(back, 'shem')).toMatchObject({ order: null, consent: [] });
      expect(view(back).members.find((m) => m.id === 'shem')?.consent).toEqual([]);
      // He finishes the stretch he set out on, which does not lead into the region, and walks home: not in
      // danger, so not listed (the second review of step 21: the list is who is in danger now).
      expect(member(back, 'shem').where).toMatchObject({ kind: 'way' });
      expect(back.alerts).toEqual([{ region: 'river_bend', members: [] }]);
      neverEnters(back, 2700);
      expect(run(back, 200).alerts).toEqual([{ region: 'river_bend', members: [] }]);
    });

    it('ends with the order done: the explorer comes home, and the hauler does not go back in for the pile', () => {
      const { s, plain } = reviewersCase();
      const sent = acting(s, { type: 'order', member: 'shem', order: { kind: 'explore', ...centreOf(plain) }, confirmed: true });
      const done = runUntil(sent, (x) => member(x, 'shem').order === null, 600);
      expect(isHome(done, 'shem')).toBe(true);
      expect(member(done, 'shem').consent).toEqual([]);
      expect(done.tick).toBeLessThan(2700);
      neverEnters(done, 2700);
    });

    it('ends with the order replaced, and opens nothing while the order waits, when the member works the role', () => {
      const { s, plain } = reviewersCase();
      const sent = acting(s, { type: 'order', member: 'shem', order: { kind: 'explore', ...centreOf(plain) }, confirmed: true });
      // Replaced by an order outside the region: the new order has no yes, and none is left.
      const home = map.hexes.findIndex((h, k) => h.region === 'home_valley' && h.terrain === 'plain' && k !== map.home);
      const other = acting(sent, { type: 'order', member: 'shem', order: { kind: 'explore', ...centreOf(home) } });
      expect(member(other, 'shem').order).toMatchObject({ consent: [] });
      expect(view(other).members.find((m) => m.id === 'shem')?.consent).toEqual([]);
      // An order replaced by the same order needs the yes again.
      expect(refusal(sent, { type: 'order', member: 'shem', order: { kind: 'explore', ...centreOf(plain) } })).toBe('region_threatened');
      // An order with a yes that waits (here: the family is called home): the region is not opened for
      // him meanwhile; he is in danger from it all the same (he will go in), and listed under its alert.
      const called = patchRt(s, { routine: { ...s.routine, stay: 'called', callDue: 2400 } });
      const waiting = acting(called, { type: 'order', member: 'shem', order: { kind: 'explore', ...centreOf(plain) }, confirmed: true });
      expect(member(waiting, 'shem').order).toMatchObject({ stage: 'waiting', consent: ['river_bend'] });
      const w = working(waiting);
      const shem = w.members.find((m) => m.id === 'shem') as WorkingMember;
      expect(openFor(w, shem)).toEqual([]);
      expect(openFor(w, { ...shem, order: { ...(shem.order as NonNullable<typeof shem.order>), stage: 'going' } })).toEqual(['river_bend']);
      expect(waiting.alerts).toEqual([{ region: 'river_bend', members: ['shem'] }]);
    });
  });

  it('ends the yes when the region stops being threatened, and nobody goes in unasked under the next threat', () => {
    const s0 = withRegions(base(), { river_bend: 'threatened' });
    const wood = woodIn(s0, 'river_bend');
    const s = acting(s0, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(wood), confirmed: true });
    // He is at home when the region becomes unsafe (here, set by the test): the yes ends with the threat.
    const home = withMembers(s, { shem: { where: at(map.home), route: [], doing: 'idle', why: null } });
    const r = tick(unsafeAtEnd(patchRt(home, { tick: lastTickOf(0) }), 'river_bend'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(member(r.state, 'shem').consent).toEqual([]);
    // Safe again, he works there as his role says; then a new threat: he is at home then, and waits there.
    const safe = patchRt(r.state, { regions: r.state.regions.map((x) => (x.id === 'river_bend' ? { ...x, status: 'safe', changeAt: -1 } : x)) });
    const working1 = runUntil(safe, (x) => member(x, 'shem').doing === 'fell', 3000);
    expect(regionOf(hexOf(working1, 'shem'))).toBe('river_bend');
    const again = withMembers(working1, { shem: { where: at(map.home), route: [], doing: 'idle', why: null } });
    const next = tick(threatenAtEnd(again, 'river_bend'));
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.state.alerts.find((a) => a.region === 'river_bend')?.members).toContain('shem');
    const after = run(next.state, 400);
    expect(member(after, 'shem')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'zone_threatened', consent: [] });
  });
});

/** The ticks a member needs to walk home from where they stand: hurrying or not. */
function homeTicks(s: RtState, id: MemberId, hurry: boolean): number {
  const w = working(s);
  const m = w.members.find((x) => x.id === id) as WorkingMember;
  return ticksTo(w, { ...m, recall: hurry ? { from: [] } : null }, map.home, false) as number;
}

/** A household with a feller in the home valley's wood and a hauler, run until the hauler carries logs on a way. */
function haulerOnTheWay(): RtState {
  const s0 = base();
  const wood = woodIn(s0, 'home_valley');
  const s = acting(s0, { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood) }, { type: 'set_role', member: 'shem', role: 'hauler' });
  return runUntil(s, (x) => member(x, 'shem').load?.cargo === 'logs' && member(x, 'shem').where.kind === 'way' && (member(x, 'shem').where as { mm: number }).mm > 0, 6000);
}

describe('rules sections 6 and 11: the recall', () => {
  it('puts the logs on a pile where the member stands and hurries home at the hurrying pace', () => {
    const s = haulerOnTheWay();
    const shem = member(s, 'shem');
    const amount = shem.load?.amount as number;
    const where = hexOfMember(shem);
    const pile = (x: RtState) => x.piles.find((p) => p.hex === where)?.logs ?? 0;
    const r = acting(s, { type: 'recall', members: ['shem'] });
    expect(member(r, 'shem')).toMatchObject({ load: null, doing: 'hurry_home', why: 'recalled', recall: { from: [] }, order: null });
    expect(pile(r)).toBeCloseTo(pile(s) + amount, 9);
    expect(view(r).members.find((m) => m.id === 'shem')?.recalled).toBe(true);
    // Home in the ticks the hurrying pace gives, about two thirds of a walk's.
    const hurry = homeTicks(r, 'shem', true);
    const walk = homeTicks(r, 'shem', false);
    expect(hurry).toBeLessThan(walk);
    expect(hurry).toBeGreaterThanOrEqual(Math.floor(walk / HURRY_PACE) - 2);
    const home = runUntil(r, (x) => isHome(x, 'shem'), 2000);
    expect(home.tick - r.tick).toBe(hurry);
    expect(speedInto(map.home, false, true)).toBeGreaterThan(speedInto(map.home, false));
    // There he stays: no region to wait for, so only a role or an order ends it.
    const later = run(home, 3 * SEASON_TICKS);
    expect(member(later, 'shem')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'recalled' });
    // A role given ends it at once.
    const given = acting(later, { type: 'set_role', member: 'shem', role: 'hauler' });
    expect(member(given, 'shem').recall).toBeNull();
    expect(member(given, 'shem').doing).not.toBe('idle');
    // So does an order.
    const ordered = acting(later, { type: 'order', member: 'shem', order: { kind: 'explore', ...centreOf(map.home) } });
    expect(member(ordered, 'shem').recall).toBeNull();
  });

  it('lays a crop load back at the field it came from', () => {
    const s0 = acting(base(), { type: 'set_role', member: 'ham', role: 'farmer' });
    const fields = s0.fields.map((f) => ({ ...f, bundled: 0 }));
    const field = map.home === fields[0]?.hex ? fields[1] : fields[0];
    const s1 = patchRt(s0, { fields: fields.map((f) => (f.hex === field?.hex ? { ...f, bundled: 4 } : f)), tick: 2 * SEASON_TICKS + 10 });
    const s = runUntil(s1, (x) => member(x, 'ham').load?.cargo === 'food', 3000);
    const ham = member(s, 'ham');
    const at0 = s.fields.find((f) => f.hex === ham.job.field)?.bundled as number;
    const r = acting(s, { type: 'recall', members: ['ham'] });
    expect(member(r, 'ham').load).toBeNull();
    expect(r.fields.find((f) => f.hex === ham.job.field)?.bundled).toBeCloseTo(at0 + (ham.load?.amount as number), 9);
    expect(r.stock.larder).toBe(s.stock.larder);
  });

  it('ends an errand under way, and is refused where it would change nothing', () => {
    const s0 = base();
    const smith = map.smiths.find((h) => regionOf(h) === 'river_bend') as number;
    const sent = run(acting(s0, { type: 'order', member: 'noah', order: { kind: 'warn', settlement: smith } }), 20);
    const r = acting(sent, { type: 'recall', members: ['noah'] });
    expect(member(r, 'noah').order).toBeNull();
    expect(member(r, 'noah').recall).toEqual({ from: [] });
    // At home with nothing to end: refused; with an order still waiting there: taken, and the order ends.
    expect(refusal(s0, { type: 'recall', members: ['noah'] })).toBe('at_home');
    expect(refusal(s0, { type: 'recall', members: ['noah', 'shem'] })).toBe('at_home');
    expect(refusal(s0, { type: 'recall', region: 'river_bend' })).toBe('no_alert');
    for (const bad of [{ type: 'recall' }, { type: 'recall', members: [] }, { type: 'recall', members: ['noah', 'noah'] }, { type: 'recall', members: ['lamech'] }, { type: 'recall', region: 'atlantis' }, { type: 'recall', members: ['noah'], region: 'river_bend' }]) {
      expect(refusal(sent, bad as RtAction), JSON.stringify(bad)).toBe('invalid_value');
    }
    const later = patchRt(s0, { routine: { ...s0.routine, stay: 'called', callDue: 1_000_000 } });
    const waiting = acting(later, { type: 'order', member: 'noah', order: { kind: 'warn', settlement: smith } });
    expect(member(waiting, 'noah').order?.stage).toBe('waiting');
    expect(member(acting(waiting, { type: 'recall', members: ['noah'] }), 'noah').order).toBeNull();
    // A recall leaves the input as it was.
    const text = JSON.stringify(sent);
    act(sent, { type: 'recall', members: ['noah'] });
    expect(JSON.stringify(sent)).toBe(text);
  });

  it('recalls everybody an alert concerns with one action; they stay home through the unsafe time and take the role up again when the region is safe', () => {
    const s0 = base();
    const wood = woodIn(s0, 'river_bend');
    const s1 = acting(s0, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(wood) }, { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood) });
    const placed = withMembers(s1, { shem: { where: at(wood), route: [], doing: 'fell', why: null } });
    const r = tick(threatenAtEnd(placed, 'river_bend'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const recalled = acting(r.state, { type: 'recall', region: 'river_bend' });
    for (const id of ['noah', 'shem'] as const) expect(member(recalled, id).recall).toEqual({ from: ['river_bend'] });
    const home = runUntil(recalled, (x) => isHome(x, 'shem'), 600);
    // The window: unsafe at the end of the second season after the alert, nobody inside.
    const season = seasonIndexOf(r.state.tick);
    const unsafe = run(home, (season + THREAT_WINDOW_SEASONS) * SEASON_TICKS + SEASON_TICKS - home.tick);
    expect(unsafe.regions.find((x) => x.id === 'river_bend')?.status).toBe('unsafe');
    expect(unsafe.alerts.find((a) => a.region === 'river_bend')).toBeUndefined();
    for (const id of ['noah', 'shem'] as const) expect(member(unsafe, id)).toMatchObject({ where: at(map.home), recall: { from: ['river_bend'] }, why: 'recalled' });
    // Safe again at a season's end: the recall ends there, and the fellers set off at the next tick.
    const end = unsafe.regions.find((x) => x.id === 'river_bend')?.changeAt as number;
    const safe = run(patchRt(unsafe, { tick: lastTickOf(end) }), 1);
    expect(safe.regions.find((x) => x.id === 'river_bend')?.status).toBe('safe');
    expect(member(safe, 'shem').recall).toBeNull();
    const off = run(safe, 1);
    expect(member(off, 'shem').doing).toBe('walk_to_work');
  });

  it('leaves a recalled member who has no way home where they are, cut off, and brings them home unasked when a way opens', () => {
    const s0 = fedGame(3, 1e6);
    const all = s0.explored.map(() => 1);
    const net = buildNetwork(all, s0.regions);
    // A hex in the far uplands whose way home crosses another region that is not protected; only that way is explored.
    const hex = map.hexes.findIndex((h, k) => h.region === 'far_uplands' && (wayHome(net, k)?.some((x) => regionOf(x) !== 'far_uplands' && !REGION_DEFS[regionOf(x)].protected) ?? false));
    const way = wayHome(net, hex) as number[];
    const between = regionOf(way.find((x) => regionOf(x) !== 'far_uplands' && !REGION_DEFS[regionOf(x)].protected) as number);
    // Decision 206: a recalled member walks home over land nobody has explored where no explored way does,
    // so only land closed on every side keeps him: every region beside the far uplands is unsafe.
    expect(['eastern_plain', 'river_bend', 'lower_river']).toContain(between);
    const s = withRegions(withMembers(patchRt(s0, { explored: s0.explored.map((e, k) => (way.includes(k) ? 1 : e)) }), { japheth: { where: at(hex), route: [], doing: 'idle', why: 'no_role' } }), { eastern_plain: 'unsafe', river_bend: 'unsafe', lower_river: 'unsafe' });
    const r = acting(s, { type: 'recall', members: ['japheth'] });
    expect(member(r, 'japheth')).toMatchObject({ where: at(hex), doing: 'idle', why: 'cut_off' });
    expect(view(r).members.find((m) => m.id === 'japheth')).toMatchObject({ cutOff: true, recalled: true });
    const still = run(r, 200);
    expect(member(still, 'japheth')).toMatchObject({ where: at(hex), why: 'cut_off' });
    const open = patchRt(still, { regions: still.regions.map((x) => (x.id === between ? { ...x, status: 'safe', changeAt: -1 } : x)) });
    const next = run(open, 1);
    expect(member(next, 'japheth')).toMatchObject({ doing: 'hurry_home', why: 'recalled' });
    expect(isHome(runUntil(next, (x) => isHome(x, 'japheth'), 3000), 'japheth')).toBe(true);
  });

  it('decision 206: brings a recalled member whose only explored way home is closed home over land nobody has explored', () => {
    const s0 = fedGame(3, 1e6);
    const net = buildNetwork(s0.explored.map(() => 1), s0.regions);
    // A hex in the far uplands whose way home crosses another region that is not protected (`between`);
    // explored: that way and what is in sight of the hex (he walked there). With `between` unsafe, no
    // explored way leads home.
    const setUp = (k: number) => {
      const way = wayHome(net, k) ?? [];
      const between = regionOf(way.find((x) => regionOf(x) !== 'far_uplands' && !REGION_DEFS[regionOf(x)].protected) ?? k);
      const s = withRegions(withMembers(patchRt(s0, { explored: s0.explored.map((e, x) => (way.includes(x) || sightFrom(k).includes(x) ? 1 : e)) }), { japheth: { where: at(k), route: [], doing: 'idle', why: 'no_role' } }), { [between]: 'unsafe' });
      return { s, between };
    };
    const hex = map.hexes.findIndex((h, k) => h.region === 'far_uplands' && setUp(k).between !== 'far_uplands' && buildNetwork(setUp(k).s.explored, setUp(k).s.regions).cost[k] === -1);
    expect(hex).toBeGreaterThan(-1);
    const { s, between } = setUp(hex);
    expect(member(run(s, 1), 'japheth').why).toBe('cut_off');
    const r = acting(s, { type: 'recall', members: ['japheth'] });
    expect(member(r, 'japheth')).toMatchObject({ doing: 'hurry_home', why: 'recalled' });
    expect(view(r).members.find((m) => m.id === 'japheth')).toMatchObject({ cutOff: false, recalled: true });
    let x = r;
    while (!isHome(x, 'japheth') && x.tick < r.tick + 3000) {
      x = run(x, 1);
      const m = member(x, 'japheth');
      // He explores by walking: he never stands in land that is not explored, nor in the unsafe region.
      expect(x.explored[hexOfMember(m)]).toBe(1);
      expect(regionOf(hexOfMember(m))).not.toBe(between);
    }
    expect(isHome(x, 'japheth')).toBe(true);
  });

  it('puts a talk and a comfort off while a member they call is cut off, holding nobody for them, and calls them again when a way opens', () => {
    const s0 = fedGame(3, 1e6);
    const net = buildNetwork(s0.explored.map(() => 1), s0.regions);
    const hex = map.hexes.findIndex((h, k) => h.region === 'far_uplands' && (wayHome(net, k)?.some((x) => regionOf(x) !== 'far_uplands' && !REGION_DEFS[regionOf(x)].protected) ?? false));
    const way = wayHome(net, hex) as number[];
    const between = regionOf(way.find((x) => regionOf(x) !== 'far_uplands' && !REGION_DEFS[regionOf(x)].protected) as number);
    const placed = withMembers(patchRt(s0, { explored: s0.explored.map((e, k) => (way.includes(k) ? 1 : e)) }), { japheth: { where: at(hex), route: [], doing: 'idle', why: 'no_role' } });
    // In season 2, with Lamech's death in season 1, so that comforting can be taken.
    const cut = withRegions(patchRt(placed, { tick: 2 * SEASON_TICKS + 10, disagreement: { a: 'shem', b: 'japheth', variant: 0 }, lamechDeathSeason: 1 }), { [between]: 'unsafe' });
    const taken = acting(cut, { type: 'talk' }, { type: 'comfort' });
    expect(taken.talk).toEqual({ stage: 'called', ends: -1 });
    expect(taken.comfort).toEqual({ stage: 'called', ends: -1 });
    // At the next tick both are put off: Japheth, whom both call, has no way home.
    const off = run(taken, 1);
    expect(off.talk).toEqual({ stage: 'put_off', ends: -1 });
    expect(off.comfort).toEqual({ stage: 'put_off', ends: -1 });
    // Nobody is called home for them or held at home: the others go on as they were.
    const later = run(off, 50);
    expect(later.talk?.stage).toBe('put_off');
    expect(later.comfort?.stage).toBe('put_off');
    for (const m of later.members) expect(['talk_called', 'comfort_called']).not.toContain(m.why);
    expect(member(later, 'japheth')).toMatchObject({ where: at(hex), why: 'cut_off' });
    // The way opens: both are called again at once, and Japheth walks home for them.
    const open = patchRt(later, { regions: later.regions.map((x) => (x.id === between ? { ...x, status: 'safe', changeAt: -1 } : x)) });
    const called = run(open, 1);
    expect(called.talk).toEqual({ stage: 'called', ends: -1 });
    expect(called.comfort).toEqual({ stage: 'called', ends: -1 });
    expect(member(called, 'japheth').doing).toBe('walk_home');
    expect(member(called, 'shem').why).toBe('comfort_called');
  });

  it('lists a member sent in with the yes after the alert at once, brings them home with the region’s recall before the window ends, and drops them from the list once home without the yes (the lead’s decision of 2026-12-08)', () => {
    const s0 = base();
    const wood = woodIn(s0, 'river_bend');
    const r = tick(threatenAtEnd(s0, 'river_bend'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const alerted = r.state;
    const listed = (s: RtState) => s.alerts.find((a) => a.region === 'river_bend')?.members;
    // Everybody is at home with no role: the alert concerns nobody, and a recall of the region is refused.
    expect(listed(alerted)).toEqual([]);
    expect(refusal(alerted, { type: 'recall', region: 'river_bend' })).toBe('no_alert');
    // Ham is sent to fell in the region with the player's yes: he is on the alert's list at that moment, also in the view.
    const sent = acting(alerted, { type: 'set_role', member: 'ham', role: 'feller', zone: centreOf(wood), confirmed: true });
    expect(listed(sent)).toEqual(['ham']);
    expect(view(sent).alerts.find((a) => a.region === 'river_bend')?.members).toEqual(['ham']);
    const inside = runUntil(sent, (x) => member(x, 'ham').doing === 'fell', 3000);
    expect(regionOf(hexOf(inside, 'ham'))).toBe('river_bend');
    expect(listed(inside)).toEqual(['ham']);
    // One recall of the region brings him home and ends his yes; he stays on the list until he is home.
    const recalled = acting(inside, { type: 'recall', region: 'river_bend' });
    expect(member(recalled, 'ham')).toMatchObject({ consent: [], recall: { from: ['river_bend'] }, doing: 'hurry_home' });
    expect(listed(recalled)).toEqual(['ham']);
    const home = runUntil(recalled, (x) => isHome(x, 'ham'), 3000);
    expect(listed(home)).toEqual([]);
    // Out before the window ends: the alert came at the end of season 0, the region turns unsafe at the end of season 2.
    const unsafeAt = (0 + THREAT_WINDOW_SEASONS + 1) * SEASON_TICKS;
    expect(home.tick).toBeLessThan(unsafeAt);
    const after = run(home, unsafeAt - home.tick);
    expect(after.regions.find((x) => x.id === 'river_bend')?.status).toBe('unsafe');
    // Left where he was (no recall), he would have been inside: the season fails.
    const left = run(inside, unsafeAt - 1 - inside.tick);
    expect(regionOf(hexOf(left, 'ham'))).toBe('river_bend');
    expect(tick(left)).toMatchObject({ ok: false, failure: { id: 'member_in_danger', params: { member: 'ham', region: 'river_bend' } } });
  });

  it('has a recalled member at home take part in the family’s evening', () => {
    const s = haulerOnTheWay();
    const r = runUntil(acting(s, { type: 'recall', members: ['shem'] }), (x) => isHome(x, 'shem'), 2000);
    // An evening arranged in a season that has none kept calls the family at once (the test's routine counts the evening as kept).
    const arranged = acting(patchRt(r, { routine: { ...r.routine, worshipKept: false } }), { type: 'set_worship', rotation: [{ format: 'account', topic: null }] });
    const evening = runUntil(arranged, (x) => x.routine.stay === 'evening', 3000);
    const next = run(evening, 1);
    expect(member(next, 'shem')).toMatchObject({ doing: 'worship', recall: { from: [] } });
  });
});

describe('rules section 11: the safety check', () => {
  it('fails the season when a member is inside a region at the moment it becomes unsafe: the first in the household’s order, and how many', () => {
    const s0 = base();
    const wood = woodIn(s0, 'river_bend');
    const s = unsafeAtEnd(patchRt(withMembers(s0, { ham: { where: at(wood), route: [] }, shem: { where: at(wood), route: [] } }), { tick: lastTickOf(0) }), 'river_bend');
    const r = tick(s);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.failure).toEqual({ id: 'member_in_danger', params: { member: 'shem', region: 'river_bend', count: 2 } });
    // One tick earlier nothing fails, and with both away it passes.
    expect(tick(patchRt(s, { tick: lastTickOf(0) - 1 })).ok).toBe(true);
    expect(tick(withMembers(s, { ham: { where: at(map.home) }, shem: { where: at(map.home) } })).ok).toBe(true);
  });

  it('counts a member on a way in the hex of the stretch’s nearer end', () => {
    const s0 = base();
    const wood = woodIn(s0, 'river_bend');
    const net = buildNetwork(s0.explored, s0.regions);
    const way = wayBetween(net, wood, map.home) as number[];
    const k = way.findIndex((x) => regionOf(x) !== 'river_bend');
    const [from, to] = [way[k - 1] as number, way[k] as number];
    const half = Math.floor(stretch(from, to) / 2);
    const on = (mm: number) => unsafeAtEnd(patchRt(withMembers(s0, { ham: { where: { kind: 'way', from, to, mm }, route: [map.home], doing: 'walk_home', why: null } }), { tick: lastTickOf(0) }), 'river_bend');
    expect(tick(on(half - 5000)).ok).toBe(false);
    expect(tick(on(half + 5000)).ok).toBe(true);
  });
});

describe('rules section 11: the window is long enough for a recall, by play', () => {
  it('has every member who hurries from any hex of a region that can become unsafe out of it for good within four fifths of the window', () => {
    const s0 = allExplored(fedGame(3, 1e6));
    const window = THREAT_WINDOW_SEASONS * SEASON_TICKS;
    const regions = s0.regions.map((r) => r.id).filter((r) => !REGION_DEFS[r].protected);
    let worst = 0;
    const played: { region: RegionId; hex: number; bound: number }[] = [];
    for (const region of regions) {
      const threatened = s0.regions.map((r) => (r.id === region ? { ...r, status: 'threatened' as const } : r));
      const net = buildNetwork(s0.explored, threatened, [region]);
      const hexes = map.hexes.filter((h) => h.region === region && h.terrain !== 'water').map((h) => h.index);
      let most = { hex: -1, bound: -1 };
      for (const [n, hex] of hexes.entries()) {
        const way = wayHome(net, hex);
        expect(way, `${region} ${hex}`).not.toBeNull();
        if (!way) continue;
        // Out for good once past the middle of the stretch that leaves the region for the last time: at its end at the latest.
        const last = way.reduce((k, x, i) => (regionOf(x) === region ? i : k), 0);
        const bound = ticksAlong(way.slice(0, last + 2), 0, false, true);
        expect(bound, `${region} ${hex}`).toBeLessThanOrEqual(Math.floor((window * 4) / 5));
        if (bound > most.bound) most = { hex, bound };
        if (n % 6 === 0) played.push({ region, hex, bound });
        worst = Math.max(worst, bound);
      }
      played.push({ region, ...most });
    }
    // Measured: 334 ticks (33.4 seconds) at the worst point, as the rules say (34 seconds); the window is 600.
    expect(worst).toBeGreaterThan(300);
    // Played: the member recalled at the first tick after the alert is out within the bound and never goes back in.
    for (const p of played) {
      const season = 4;
      const s = patchRt(withMembers(s0, { japheth: { where: at(p.hex), route: [], doing: 'idle', why: 'no_role' } }), {
        tick: season * SEASON_TICKS,
        regions: s0.regions.map((r) => (r.id === p.region ? { ...r, status: 'threatened', changeAt: season - 1 + THREAT_WINDOW_SEASONS, named: false } : r)),
      });
      let x = acting(s, { type: 'recall', members: ['japheth'] });
      let out = -1;
      while (!isHome(x, 'japheth') && member(x, 'japheth').why !== 'cut_off') {
        x = run(x, 1);
        const inside = regionOf(hexOf(x, 'japheth')) === p.region;
        if (!inside && out < 0) out = x.tick - s.tick;
        if (inside) out = -1;
        expect(x.tick - s.tick, `${p.region} ${p.hex}`).toBeLessThan(window);
      }
      expect(out, `${p.region} ${p.hex}`).toBeLessThanOrEqual(p.bound);
    }
    expect(played.length).toBeGreaterThan(30);
  });
});
