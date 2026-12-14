import { describe, expect, it } from 'vitest';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { stateAt } from '../../../../src/sim/rt/clock.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { escape } from '../../../../src/sim/rt/escape.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { sightFrom, ticksAlong } from '../../../../src/sim/rt/walk.ts';
import { hexOfMember } from '../../../../src/sim/rt/zones.ts';
import { acting, at, member, patchRt, withMembers } from './helpers.ts';
import { ASSIGNMENTS, base, caseName, map, regionsOf, START, STARTS, threatenedOf, unsafeOf, WINDOW } from './escape-cases.ts';

/*
 * Decision 206 (2026-12-08): a recalled member who has no way home over explored land walks home over
 * land nobody has explored, never `unsafe`, water only at a ford, out of every threatened region in time.
 * With decision 194 (no land is ever cut off) a recall in the alert's tick then leads home from
 * everywhere. The exhaustive check of rules section 11 (escape-cases.ts: 385,066 cases, the whole map
 * explored) was run again with the land explored only round home and round the member's place (what is
 * in sight of each, rules section 2), each member recalled in the tick of the alert: every one of the
 * 385,066 is home in time, none waits in safe land, none is lost (step 22e, 2026-12-08, by a script
 * beside this file's checks, in about six minutes). This file checks a share of them by a fixed rule
 * (every SAMPLE-th case in the order of the check) on every run, and plays every PLAY-th of those
 * through the engine, tick by tick, until home.
 */

const SAMPLE = 97;
const PLAY = 50;
/** Of the sampled cases, those whose way home runs over land not explored. */
const OVER_UNEXPLORED = 2857;

/** Land explored round home and round `hex` only. */
const EXPLORED: readonly (readonly number[])[] = map.hexes.map((_, h) => {
  const out = new Array<number>(map.hexes.length).fill(0);
  for (const x of [...sightFrom(map.home), ...sightFrom(h)]) out[x] = 1;
  return out;
});

interface Sampled {
  readonly unsafe: readonly RegionId[];
  readonly threatened: readonly RegionId[];
  readonly hex: number;
  readonly play: boolean;
}

/** The cases of the check in its order, every SAMPLE-th; of those, every PLAY-th to be played. */
function sampled(): Sampled[] {
  const out: Sampled[] = [];
  let k = 0;
  for (const a of ASSIGNMENTS) {
    for (const hex of STARTS[a.mask] as readonly number[]) {
      if (k % SAMPLE === 0) out.push({ unsafe: unsafeOf(a.mask), threatened: threatenedOf(a), hex, play: out.length % PLAY === 0 });
      k++;
    }
  }
  return out;
}

function stateOf(c: Sampled): RtState {
  return withMembers(patchRt(base, { tick: START, violence: 0, regions: regionsOf(c.unsafe, c.threatened), explored: [...(EXPLORED[c.hex] as readonly number[])] }), { japheth: { where: at(c.hex), doing: 'idle', why: null } });
}

describe('decision 206: a recall leads home from everywhere, over land nobody has explored where no explored way does', () => {
  const cases = sampled();

  it('plans a way home in time for every sampled case of the exhaustive check, with the land explored only round home and round the member, never over unsafe land', () => {
    let overUnexplored = 0;
    for (const c of cases) {
      const name = caseName(c.unsafe, c.threatened, c.hex);
      const s = stateOf(c);
      const w = working(withMembers(s, { japheth: { recall: { from: [] } } }));
      const plan = escape(w, w.members.find((x) => x.id === 'japheth') as WorkingMember);
      if (!plan?.home) expect(plan, name).toMatchObject({ home: true });
      if (!plan) continue;
      if (plan.way.some((h) => c.unsafe.includes(map.hexes[h]?.region as RegionId))) expect(plan.way, name).toEqual('no unsafe land');
      let leaves = 0;
      for (let k = 1; k < plan.way.length; k++) if (c.threatened.includes(map.hexes[plan.way[k - 1] as number]?.region as RegionId)) leaves = ticksAlong(plan.way.slice(0, k + 1), 0, false, true);
      if (leaves > WINDOW) expect(leaves, name).toBeLessThanOrEqual(WINDOW);
      if (plan.way.some((h) => s.explored[h] !== 1)) overUnexplored++;
    }
    expect(cases.length).toBe(3970);
    // Most of them have no explored way home, and walk over land nobody has explored.
    expect(overUnexplored).toBe(OVER_UNEXPLORED);
  }, 120_000);

  it('brings every played case home through the engine, exploring as they walk, never on unsafe land, no later than planned', () => {
    const played = cases.filter((c) => c.play && c.hex !== map.home);
    expect(played.length).toBe(79);
    for (const c of played) {
      const name = caseName(c.unsafe, c.threatened, c.hex);
      const s0 = stateOf(c);
      const w = working(withMembers(s0, { japheth: { recall: { from: [] } } }));
      const plan = escape(w, w.members.find((x) => x.id === 'japheth') as WorkingMember);
      let s = acting(s0, { type: 'recall', members: ['japheth'] });
      let homeAt = -1;
      while (homeAt < 0 && s.tick < START + 2 * WINDOW) {
        const r = tick(s);
        if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.failure)} at ${s.tick}`);
        s = r.state;
        const m = member(s, 'japheth');
        const hex = hexOfMember(m);
        if (s.regions.find((x) => x.id === map.hexes[hex]?.region)?.status === 'unsafe') expect(hex, `${name}: on unsafe land`).toBe(-1);
        if (s.explored[hex] !== 1) expect(hex, `${name}: in land not explored`).toBe(-1);
        if (m.where.kind === 'place' && m.where.hex === map.home) homeAt = s.tick;
      }
      expect(homeAt, name).toBeGreaterThan(0);
      expect(homeAt, name).toBeLessThanOrEqual(stateAt(plan?.arrives as number));
    }
  }, 120_000);
});
