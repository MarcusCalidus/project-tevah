import { describe, expect, it } from 'vitest';
import type { RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { buildNetwork } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { ASSIGNMENTS, base, CHANGEABLE, LAND, map, namedLost, NORTH_EAST, PART_COUNT, partOf, PINNED, regionsOf, SOUTH_EAST, START, STARTS, threatenedOf, unsafeOf, WINDOW } from './escape-cases.ts';
import { acting, allExplored, at, fedGame, member, patchRt, withMembers } from './helpers.ts';

/*
 * Step 21, the lead's decision of 2026-12-08 after the review of step 21 (blocker 1): a recall is the
 * way out (escape.ts). The proof asked for, as tests: (i) exhaustive on the map, in eight parts
 * (escape-cases.ts, escape-a to escape-h.test.ts) that add up here, and a sample of it played tick by
 * tick; (iii) the reviewer's short form. (ii), in play, is in fareast-*.test.ts.
 */

type Case = { readonly unsafe: readonly RegionId[]; readonly threatened: readonly RegionId[]; readonly hex: number };

describe('the lead’s decision of 2026-12-08 (review of step 21, 1d i): a recall is the way out, everywhere on the map', () => {
  it('checks every case in one of its parts, and the parts add up to the whole: 598,870 cases, 598,330 home and 405 in safe land in time, 135 lost by name', () => {
    // Every state of the regions once, in order: 3^7 − 2^7 (each region safe, unsafe or threatened, at least one threatened).
    expect(ASSIGNMENTS).toHaveLength(3 ** CHANGEABLE.length - 2 ** CHANGEABLE.length);
    expect(Array.from({ length: PART_COUNT }, (_, p) => partOf(p)).flat()).toEqual(ASSIGNMENTS);
    expect(ASSIGNMENTS.every((a) => threatenedOf(a).length > 0 && threatenedOf(a).every((r) => !unsafeOf(a.mask).includes(r)))).toBe(true);
    // Each part's pinned cases are its own (every walkable hex with a way home over safe land before).
    for (let p = 0; p < PART_COUNT; p++) expect(PINNED[p]?.cases).toBe(partOf(p).reduce((n, a) => n + (STARTS[a.mask] as readonly number[]).length, 0));
    const sum = (key: 'cases' | 'home' | 'safe'): number => PINNED.reduce((n, t) => n + t[key], 0);
    expect({ cases: sum('cases'), home: sum('home'), safe: sum('safe'), lost: sum('cases') - sum('home') - sum('safe') }).toEqual({ cases: 598870, home: 598330, safe: 405, lost: 135 });
    // The worst time to be out of threatened land, against a window of 600 ticks; and the worst walk home.
    expect(WINDOW).toBe(600);
    expect(Math.max(...PINNED.map((t) => t.worstOut))).toBe(589);
    expect(Math.max(...PINNED.map((t) => t.worstHome))).toBe(751);
    // The cases with no way out in time, by name (each part finds exactly its own of them): two corners of
    // the far east, when two of the three river regions are unsafe and the third turns threatened together
    // with eastern_plain and far_uplands, the hills in any of their three states. Decided 2026-12-08:
    // nothing is built for them (rules section 11, "How far the window reaches").
    const named = ASSIGNMENTS.flatMap(namedLost);
    expect(named).toHaveLength(135);
    expect(new Set(named.map((c) => c.slice(0, c.lastIndexOf('|')))).size).toBe(18);
    expect([...new Set(named.map((c) => Number(c.slice(c.lastIndexOf('|') + 1))))].sort((a, b) => a - b)).toEqual([...NORTH_EAST, ...SOUTH_EAST]);
    // Every named case is a case: a hex that had a way home over safe land before.
    for (const a of ASSIGNMENTS) for (const c of namedLost(a)) expect(STARTS[a.mask]).toContain(Number(c.slice(c.lastIndexOf('|') + 1)));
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
