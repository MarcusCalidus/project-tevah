import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import type { RegionId, RegionStatus } from '../../../../src/sim/ids.ts';
import { buildNetwork } from '../../../../src/sim/rt/network.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { ASSIGNMENTS, base, CHANGEABLE, LAND, map, namedLost, NORTH_EAST, PART_COUNT, partOf, PINNED, playThrough, regionsOf, SLOW_CASES, SLOW_OUT, SLOW_PARTS, SOUTH_EAST, STARTS, threatenedOf, unsafeOf, WINDOW } from './escape-cases.ts';
import type { Case } from './escape-cases.ts';
import { acting, allExplored, at, fedGame, member, patchRt, withMembers } from './helpers.ts';

/*
 * Step 21, the lead's decision of 2026-12-08 after the review of step 21 (blocker 1): a recall is the
 * way out (escape.ts). The proof asked for, as tests: (i) exhaustive on the map, in eight parts
 * (escape-cases.ts, escape-a to escape-h.test.ts) that add up here, and a sample of it played tick by
 * tick; (iii) the reviewer's short form. (ii), in play, is in fareast-*.test.ts.
 */

describe('the lead’s decision of 2026-12-08 (review of step 21, 1d i): a recall is the way out, from the centre of every piece of land a member can stand on', () => {
  it('checks every case in one of its parts, and the parts add up to the whole: 598,870 cases, all home in time (with a season of 600 ticks, decision 192)', () => {
    // Every state of the regions once, in order: 3^7 − 2^7 (each region safe, unsafe or threatened, at least one threatened).
    expect(ASSIGNMENTS).toHaveLength(3 ** CHANGEABLE.length - 2 ** CHANGEABLE.length);
    expect(Array.from({ length: PART_COUNT }, (_, p) => partOf(p)).flat()).toEqual(ASSIGNMENTS);
    expect(ASSIGNMENTS.every((a) => threatenedOf(a).length > 0 && threatenedOf(a).every((r) => !unsafeOf(a.mask).includes(r)))).toBe(true);
    // Each part's pinned cases are its own (every walkable hex with a way home over safe land before).
    for (let p = 0; p < PART_COUNT; p++) expect(PINNED[p]?.cases).toBe(partOf(p).reduce((n, a) => n + (STARTS[a.mask] as readonly number[]).length, 0));
    const sum = (key: 'cases' | 'home' | 'safe'): number => PINNED.reduce((n, t) => n + t[key], 0);
    expect({ cases: sum('cases'), home: sum('home'), safe: sum('safe'), lost: sum('cases') - sum('home') - sum('safe') }).toEqual({ cases: 598870, home: 598870, safe: 0, lost: 0 });
    // The worst time to be out of threatened land, against a window of 1200 ticks; and the worst walk home.
    // With a season of 300 ticks (a window of 600) 135 cases in two corners of the far east had no way out
    // in time and 405 waited in safe land; since decision 192 every case comes home (escape-cases.ts).
    expect(WINDOW).toBe(1200);
    expect(Math.max(...PINNED.map((t) => t.worstOut))).toBe(651);
    expect(Math.max(...PINNED.map((t) => t.worstHome))).toBe(751);
    expect(ASSIGNMENTS.flatMap(namedLost)).toEqual([]);
    // The two corners are among the slowest cases, played through the engine.
    const slowHexes = new Set(SLOW_CASES.map((c) => c[2]));
    for (const h of [...NORTH_EAST, ...SOUTH_EAST]) expect(slowHexes.has(h)).toBe(true);
    for (const [mask, , hex] of SLOW_CASES) expect(STARTS[mask]).toContain(hex);
  });

  it('is what the engine does: a sample of the cases played tick by tick from the recall to the window’s end (the slowest are all played: escape-slow-*.test.ts)', () => {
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
    const kinds = sample.map(playThrough);
    expect(kinds.filter((k) => k === 'home').length).toBeGreaterThan(100);
    // Since decision 192 (a window of 1200 ticks) the three of the far east that were lost come home; the
    // one with all three river regions unsafe has no way home at all and waits in safe land.
    expect(kinds.filter((k) => k === 'safe').length).toBe(1);
    expect(kinds.filter((k) => k === 'lost').length).toBe(0);
  });

  it('counts 900 cases whose way out takes 575 ticks or more, every one of them played through the engine in escape-slow-a to -d', () => {
    expect(SLOW_OUT).toBe(575);
    expect(SLOW_CASES).toHaveLength(900);
    expect(new Set(SLOW_CASES.map((c) => c.join('/'))).size).toBe(900);
    expect(Array.from({ length: SLOW_PARTS }, (_, q) => SLOW_CASES.slice(q * 225, (q + 1) * 225)).flat()).toEqual(SLOW_CASES);
  });
});

describe('the lead’s decision of 2026-12-08 (review of step 21, 1d iii): the reviewer’s short form', () => {
  /** `fedGame(7)`, all explored, the start of season 7, Japheth at hex 20 in eastern_plain, the three river regions unsafe until 27, eastern_plain threatened (`changeAt` 8), the alert on him. */
  function shortForm(extra: Partial<Record<RegionId, RegionStatus>> = {}): RtState {
    const g = allExplored(fedGame(7, 1e6));
    const set: Partial<Record<RegionId, readonly [RegionStatus, number]>> = { upper_river: ['unsafe', 27], lower_river: ['unsafe', 27], river_bend: ['unsafe', 27], eastern_plain: ['threatened', 8] };
    for (const [r, status] of Object.entries(extra)) set[r as RegionId] = [status, 27];
    return patchRt(withMembers(g, { japheth: { where: at(20), doing: 'idle', why: null } }), {
      tick: 7 * SEASON_TICKS,
      violence: 0,
      regions: g.regions.map((r) => (set[r.id] ? { ...r, status: set[r.id]?.[0] as RegionStatus, changeAt: set[r.id]?.[1] as number } : r)),
      alerts: [{ region: 'eastern_plain', members: ['japheth'] }],
    });
  }

  it('recalled, Japheth cannot come home (the rivers are unsafe): he hurries to the nearest safe land, far_uplands, and waits there, in safety', () => {
    const s = acting(shortForm(), { type: 'recall', region: 'eastern_plain' });
    expect(member(s, 'japheth')).toMatchObject({ doing: 'hurry_home', why: 'recalled', recall: { from: ['eastern_plain'] } });
    let x = s;
    for (let t = 0; t < WINDOW + 50; t++) {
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
    while (c.current.tick < 7 * SEASON_TICKS) {
      const r = tickCampaign(c);
      if (!r.ok) throw new Error('failed before the case');
      c = r.campaign;
    }
    c = { ...c, current: s };
    let failure = null;
    while (failure === null && c.current.tick < 10 * SEASON_TICKS) {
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

describe('the second review of step 21 (point 1): a recalled member on a stretch never walks on into land under threat', () => {
  /**
   * The reviewer's case: `fedGame(7)`, all explored, violence 0, northern_hills threatened (`changeAt` 8:
   * its window ends at the end of season 8, `END`) with its alert; Japheth on the stretch from hex 25 (western_woods) to
   * hex 26 (northern_hills), `mm` along, with the yes for northern_hills, `left` ticks before the
   * window ends; then recalled.
   */
  const END = 9 * SEASON_TICKS;
  function onTheStretch(mm: number, left: number): RtState {
    const g = allExplored(fedGame(7, 1e6));
    const s = patchRt(withMembers(g, { japheth: { where: { kind: 'way', from: 25, to: 26, mm }, route: [], consent: ['northern_hills'], doing: 'walk_to_work', why: null } }), {
      tick: END - left,
      violence: 0,
      regions: g.regions.map((r) => (r.id === 'northern_hills' ? { ...r, status: 'threatened', changeAt: 8 } : r)),
      alerts: [{ region: 'northern_hills', members: ['japheth'] }],
    });
    return acting(s, { type: 'recall', members: ['japheth'] });
  }
  const regionAt = (s: RtState): RegionId => map.hexes[hexOfMember(member(s, 'japheth'))]?.region as RegionId;
  /** Plays to the window's end (the safety check at its last tick): the failure, or null. */
  function toTheEnd(s: RtState, each: (x: RtState) => void = () => {}): string | null {
    let x = s;
    while (x.tick < END) {
      const r = tick(x);
      if (!r.ok) return `${r.failure.id}@${x.tick}`;
      x = r.state;
      each(x);
    }
    return null;
  }

  it('turns round at once and is out in time: the reproduction (mm 6000, 8 ticks left), and mm 8000 and 9000 with 4 to 14 ticks left', () => {
    expect(map.hexes[25]?.region).toBe('western_woods');
    expect(map.hexes[26]?.region).toBe('northern_hills');
    for (const mm of [6000, 8000, 9000]) {
      for (let left = 4; left <= 14; left++) {
        const s = onTheStretch(mm, left);
        const at = `mm ${mm}, ${left} left`;
        expect(member(s, 'japheth').where, at).toMatchObject({ kind: 'way', from: 26, to: 25 });
        expect(member(s, 'japheth').doing, at).toBe('hurry_home');
        expect(toTheEnd(s, (x) => expect(regionAt(x), `${at}, tick ${x.tick}`).not.toBe('northern_hills')), at).toBeNull();
      }
    }
  });

  it('turns round from inside the region where he can be nearer the safe end when the window ends, by the safety check’s own measure', () => {
    // At mm 11000 he is in northern_hills; 1001 mm back he is nearer hex 25: two ticks at the hurrying pace into western_woods.
    for (const left of [2, 3, 6]) {
      const s = onTheStretch(11000, left);
      expect(member(s, 'japheth').where).toMatchObject({ kind: 'way', from: 26, to: 25 });
      expect(toTheEnd(s), `${left} left`).toBeNull();
    }
  });

  it('with no way out in time, still turns towards the safe end and never walks on into the region', () => {
    // At mm 15000 the way back to hex 25's side takes ten ticks: with four left he is lost wherever he goes.
    const s = onTheStretch(15000, 4);
    expect(member(s, 'japheth')).toMatchObject({ where: { kind: 'way', from: 26, to: 25, mm: 5000 }, route: [], doing: 'hurry_home' });
    let last = 5000;
    expect(
      toTheEnd(s, (x) => {
        const where = member(x, 'japheth').where;
        expect(where).toMatchObject({ kind: 'way', from: 26, to: 25 });
        expect(where.kind === 'way' && where.mm > last).toBe(true);
        last = where.kind === 'way' ? where.mm : last;
      }),
    ).toBe(`member_in_danger@${END - 1}`);
    // With ten ticks left he is out in time.
    expect(toTheEnd(onTheStretch(15000, 10))).toBeNull();
  });
});
