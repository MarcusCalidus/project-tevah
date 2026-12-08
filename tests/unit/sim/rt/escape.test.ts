import { describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../../src/sim/data/map.ts';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { REGIONS } from '../../../../src/sim/ids.ts';
import type { RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape, windowEnd } from '../../../../src/sim/rt/escape.ts';
import type { Escape } from '../../../../src/sim/rt/escape.ts';
import { buildNetwork } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { ticksAlong } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, fedGame, member, patchRt, withMembers } from './helpers.ts';

/*
 * Step 21, the lead's decision of 2026-12-08 after the review of step 21 (blocker 1): a recall is the
 * way out (escape.ts). The proof asked for, as tests: (i) exhaustive on the map, (iii) the reviewer's
 * short form. (ii), in play, is in fareast-*.test.ts.
 */

const map = getMap();
/** The seven regions whose state can change (the other two are protected). */
const CHANGEABLE = REGIONS.filter((r) => !REGION_DEFS[r].protected);
/** The recall comes at the start of season 7, at the alert of the end of season 6: the window ends at the end of season 8. */
const START = 7 * SEASON_TICKS;
const CHANGE_AT = 6 + THREAT_WINDOW_SEASONS;
const WINDOW = windowEnd({ changeAt: CHANGE_AT }) - START;
const LAND = map.hexes.map((_, k) => k).filter((k) => map.hexes[k]?.terrain !== 'water');
const base = allExplored(fedGame(7, 1e6));

/** The state of the regions: `unsafe` ones until season 27, `threatened` ones with whole windows from season 6. */
function regionsOf(unsafe: readonly RegionId[], threatened: readonly RegionId[]) {
  return base.regions.map((r) => (unsafe.includes(r.id) ? { ...r, status: 'unsafe' as const, changeAt: 27 } : threatened.includes(r.id) ? { ...r, status: 'threatened' as const, changeAt: CHANGE_AT } : r));
}

/** What a plan gives when walked exactly (`ticksAlong`, the arithmetic of `walkTick`): the ticks until it is out of every threatened region it crosses, and until it ends. */
function walked(out: Escape, threatened: readonly RegionId[]): { readonly out: number; readonly end: number } {
  let leaves = 0;
  for (let k = 1; k < out.way.length; k++) {
    if (threatened.includes(map.hexes[out.way[k - 1] as number]?.region as RegionId)) leaves = ticksAlong(out.way.slice(0, k + 1), 0, false, true);
  }
  return { out: leaves, end: ticksAlong(out.way, 0, false, true) };
}

type Case = { readonly unsafe: readonly RegionId[]; readonly threatened: readonly RegionId[]; readonly hex: number };

describe('the lead’s decision of 2026-12-08 (review of step 21, 1d i): a recall is the way out, everywhere on the map', () => {
  it('brings every member who had a way home over safe land out of every threatened region before its window ends, home or to safe land, but for 135 cases reported to the lead', () => {
    let cases = 0;
    let home = 0;
    let safe = 0;
    let worstOut = 0;
    let worstHome = 0;
    const lost: Case[] = [];
    for (let mask = 0; mask < 1 << CHANGEABLE.length; mask++) {
      const unsafe = CHANGEABLE.filter((_, i) => mask & (1 << i));
      const safeOnes = CHANGEABLE.filter((_, i) => !(mask & (1 << i)));
      // Every walkable hex that had a way home over safe land before.
      const before = buildNetwork(base.explored, regionsOf(unsafe, []));
      const starts = LAND.filter((h) => (before.cost[h] as number) >= 0);
      for (let sub = 1; sub < 1 << safeOnes.length; sub++) {
        const threatened = safeOnes.filter((_, i) => sub & (1 << i));
        const s = withMembers(patchRt(base, { tick: START, regions: regionsOf(unsafe, threatened) }), { japheth: { recall: { from: [] } } });
        const w = working(s);
        const m = w.members.find((x) => x.id === 'japheth') as WorkingMember;
        for (const h of starts) {
          cases++;
          m.where = { kind: 'place', hex: h };
          m.route = [];
          const out = escape(w, m);
          if (out === null) {
            // Standing in safe land a member always has a way of one hex: they stay. So this one stands in threatened land and cannot get out.
            expect(threatened).toContain(map.hexes[h]?.region);
            lost.push({ unsafe, threatened, hex: h });
            continue;
          }
          const times = walked(out, threatened);
          // Out in time, by the exact arithmetic of the walk, and never over unsafe land.
          expect(times.out, `${unsafe}|${threatened}|${h}`).toBeLessThanOrEqual(WINDOW);
          expect(out.way.every((k) => !unsafe.includes(map.hexes[k]?.region as RegionId))).toBe(true);
          worstOut = Math.max(worstOut, times.out);
          if (out.home) {
            home++;
            worstHome = Math.max(worstHome, times.end);
          } else {
            // Waiting in safe land: the way ends in a safe region.
            expect(safeOnes.filter((r) => !threatened.includes(r)).concat(['home_valley', 'western_woods'])).toContain(map.hexes[out.way[out.way.length - 1] as number]?.region);
            safe++;
          }
        }
      }
    }
    expect({ cases, home, safe, lost: lost.length }).toEqual({ cases: 598870, home: 598330, safe: 405, lost: 135 });
    // The worst time to be out of threatened land, against a window of 600 ticks; and the worst walk home.
    expect(worstOut).toBe(589);
    expect(worstHome).toBe(751);
    // The cases with no way out in time, reported to the lead (it is the lead's to decide): two corners of
    // the far east, when two of the three river regions are unsafe and the third turns threatened together
    // with eastern_plain and far_uplands (and any of the hills). The quickest way out there takes 712 to
    // 751 ticks.
    const corners = new Map<string, number[]>();
    for (const c of lost) {
      const key = `${c.unsafe.join(',')}|${c.threatened.join(',')}`;
      corners.set(key, [...(corners.get(key) ?? []), c.hex]);
    }
    const NORTH_EAST = [19, 20, 21, 22, 23, 43, 44, 45, 46, 47];
    const SOUTH_EAST = [379, 380, 381, 382, 383];
    const hills = (list: readonly RegionId[]) => list.filter((r) => r === 'northern_hills' || r === 'southern_hills');
    for (const [key, hexes] of corners) {
      const [u, t] = key.split('|').map((x) => x.split(',') as RegionId[]) as [RegionId[], RegionId[]];
      const rest = [...u, ...t].filter((r) => !hills([r]).length).sort();
      if (u.includes('upper_river')) {
        expect(rest).toEqual(['eastern_plain', 'far_uplands', 'lower_river', 'river_bend', 'upper_river']);
        expect(t.filter((r) => !hills([r]).length).sort()).toEqual(['eastern_plain', 'far_uplands', 'lower_river']);
        expect(hexes).toEqual(NORTH_EAST);
      } else {
        expect(t.filter((r) => !hills([r]).length).sort()).toEqual(['eastern_plain', 'far_uplands', 'upper_river']);
        expect(u.filter((r) => !hills([r]).length).sort()).toEqual(['lower_river', 'river_bend']);
        expect(hexes).toEqual(SOUTH_EAST);
      }
    }
    expect(corners.size).toBe(18);
  });

  it('is what the engine does: a sample of the cases played tick by tick from the recall to the window’s end', () => {
    // One case in about four thousand, every lost hex of one state of the regions, and a member who waits in safe land.
    const sample: Case[] = [];
    let n = 0;
    for (let mask = 0; mask < 1 << CHANGEABLE.length; mask++) {
      const unsafe = CHANGEABLE.filter((_, i) => mask & (1 << i));
      const safeOnes = CHANGEABLE.filter((_, i) => !(mask & (1 << i)));
      const before = buildNetwork(base.explored, regionsOf(unsafe, []));
      for (let sub = 1; sub < 1 << safeOnes.length; sub++) {
        const threatened = safeOnes.filter((_, i) => sub & (1 << i));
        for (const h of LAND) if ((before.cost[h] as number) >= 0 && n++ % 3989 === 0) sample.push({ unsafe, threatened, hex: h });
      }
    }
    for (const hex of [19, 23, 47]) sample.push({ unsafe: ['upper_river', 'river_bend'], threatened: ['lower_river', 'eastern_plain', 'far_uplands'], hex });
    sample.push({ unsafe: ['upper_river', 'lower_river', 'river_bend'], threatened: ['eastern_plain'], hex: 20 });
    let kinds = { home: 0, safe: 0, lost: 0 };
    for (const c of sample) {
      const s0 = withMembers(patchRt(base, { tick: START, violence: 0, regions: regionsOf(c.unsafe, c.threatened) }), { japheth: { where: at(c.hex), doing: 'idle', why: null } });
      const w = working(withMembers(s0, { japheth: { recall: { from: [] } } }));
      const plan = escape(w, w.members.find((x) => x.id === 'japheth') as WorkingMember);
      let s: RtState = acting(s0, { type: 'recall', members: ['japheth'] });
      let failed: string | null = null;
      let homeAt = -1;
      while (s.tick < START + WINDOW) {
        const r = tick(s);
        if (!r.ok) {
          failed = `${r.failure.id}:${String(r.failure.params.member)}:${s.tick}`;
          break;
        }
        s = r.state;
        if (homeAt < 0 && member(s, 'japheth').where.kind === 'place' && hexOfMember(member(s, 'japheth')) === map.home) homeAt = s.tick;
      }
      if (plan === null) {
        kinds = { ...kinds, lost: kinds.lost + 1 };
        expect(failed).toBe(`member_in_danger:japheth:${START + WINDOW - 1}`);
      } else if (plan.home) {
        kinds = { ...kinds, home: kinds.home + 1 };
        expect(failed).toBeNull();
        // Never later than the plan's count.
        const due = Math.ceil(plan.arrives / 1000);
        if (due <= START + WINDOW) expect(homeAt, `${JSON.stringify(c)}`).toBeGreaterThan(0);
        if (homeAt > 0) expect(homeAt).toBeLessThanOrEqual(due);
      } else {
        kinds = { ...kinds, safe: kinds.safe + 1 };
        expect(failed).toBeNull();
        expect(member(s, 'japheth')).toMatchObject({ where: { kind: 'place', hex: plan.way[plan.way.length - 1] }, doing: 'idle', why: 'cut_off' });
      }
    }
    expect(kinds.home).toBeGreaterThan(100);
    expect(kinds.safe).toBeGreaterThan(0);
    expect(kinds.lost).toBe(3);
  });
});

describe('the lead’s decision of 2026-12-08 (review of step 21, 1d iii): the reviewer’s short form', () => {
  /** `fedGame(7)`, all explored, tick 2100, Japheth at hex 20 in eastern_plain, the three river regions unsafe until 27, eastern_plain threatened (`changeAt` 8), the alert on him. */
  function shortForm(extra: Partial<Record<RegionId, RegionStatus>> = {}): RtState {
    const g = allExplored(fedGame(7, 1e6));
    const set: Partial<Record<RegionId, readonly [RegionStatus, number]>> = { upper_river: ['unsafe', 27], lower_river: ['unsafe', 27], river_bend: ['unsafe', 27], eastern_plain: ['threatened', 8] };
    for (const [r, status] of Object.entries(extra)) set[r as RegionId] = [status, 27];
    return patchRt(withMembers(g, { japheth: { where: at(20), doing: 'idle', why: null } }), {
      tick: 2100,
      violence: 0,
      regions: g.regions.map((r) => (set[r.id] ? { ...r, status: set[r.id]?.[0] as RegionStatus, changeAt: set[r.id]?.[1] as number } : r)),
      alerts: [{ region: 'eastern_plain', members: ['japheth'] }],
    });
  }

  it('recalled, Japheth cannot come home (the rivers are unsafe): he hurries to the nearest safe land, far_uplands, and waits there, in safety', () => {
    const s = acting(shortForm(), { type: 'recall', region: 'eastern_plain' });
    expect(member(s, 'japheth')).toMatchObject({ doing: 'hurry_home', why: 'recalled', recall: { from: ['eastern_plain'] } });
    let x = s;
    for (let t = 0; t < 650; t++) {
      const r = tick(x);
      expect(r.ok, `tick ${x.tick}`).toBe(true);
      if (!r.ok) return;
      x = r.state;
    }
    expect(x.regions.find((r) => r.id === 'eastern_plain')?.status).toBe('unsafe');
    const m = member(x, 'japheth');
    expect(m).toMatchObject({ where: { kind: 'place' }, doing: 'idle', why: 'cut_off' });
    expect(map.hexes[hexOfMember(m)]?.region).toBe('far_uplands');
  });

  it('sealed in, with far_uplands unsafe too, he waits where he is; the failure returns to the alert’s season and offers the earlier years, and a return to one is playable', async () => {
    const { rtCampaignFromState, tickCampaign, returnTo } = await import('../../../../src/sim/rt/campaign.ts');
    const s = acting(shortForm({ far_uplands: 'unsafe' }), { type: 'recall', region: 'eastern_plain' });
    expect(member(s, 'japheth')).toMatchObject({ doing: 'idle', why: 'cut_off', where: { kind: 'place', hex: 20 } });
    // A campaign that has played its first two years, then stands at this state.
    let c = rtCampaignFromState(allExplored(fedGame(7, 1e6)));
    while (c.current.tick < 2100) {
      const r = tickCampaign(c);
      if (!r.ok) throw new Error('failed before the case');
      c = r.campaign;
    }
    c = { ...c, current: s };
    let failure = null;
    while (failure === null && c.current.tick < 3000) {
      const r = tickCampaign(c);
      if (!r.ok && 'failure' in r) failure = r;
      else if (r.ok) c = r.campaign;
    }
    expect(failure?.failure).toMatchObject({ id: 'member_in_danger', params: { member: 'japheth', region: 'eastern_plain' } });
    expect(failure?.offers).toEqual([
      { kind: 'year', year: 2 },
      { kind: 'year', year: 1 },
    ]);
    const back = failure ? returnTo(failure.campaign, { kind: 'year', year: 1 }) : null;
    expect(back?.current.tick).toBe(0);
    let played = back as NonNullable<typeof back>;
    for (let t = 0; t < 600; t++) {
      const r = tickCampaign(played);
      expect(r.ok).toBe(true);
      if (r.ok) played = r.campaign;
    }
    expect(played.current.tick).toBe(600);
  });
});
