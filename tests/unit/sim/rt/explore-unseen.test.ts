import { describe, expect, it } from 'vitest';
import { neighbours } from '../../../../src/sim/hex.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { checkOrder } from '../../../../src/sim/rt/errands.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtOrder, RtState } from '../../../../src/sim/rt/types.ts';
import { allExplored, fedGame, member } from './helpers.ts';

/*
 * Step 22c (the lead's reading of rules sections 6 and 17): exploring never tells what land that is not
 * explored is. For a point on such land the answer of `checkOrder` and of `act` never depends on its
 * terrain: `deep_unexplored` where no explored land lies within one hex, otherwise the region's state
 * and the way; `water` only for water the player sees. The errand walks to the explored land nearest the
 * point and explores everything within reach of it, water too.
 */

const map = getMap();
const isWater = (h: number): boolean => map.hexes[h]?.terrain === 'water';
const EXPLORER: MemberId = 'japheth';

/** The unexplored hexes with explored land within one hex: the edge the player may send an explorer to. */
const edge = (s: RtState): number[] => map.hexes.map((_, k) => k).filter((k) => s.explored[k] !== 1 && neighbours(k).some((n) => s.explored[n] === 1));

const exploreAt = (hex: number): RtOrder => ({ kind: 'explore', ...centreOf(hex) });

/** Plays an explore order to its end (the member home, the order done), checking every tick that nobody stands on or walks into water. */
function carryOut(s0: RtState, hex: number): RtState {
  const given = act(s0, { type: 'order', member: EXPLORER, order: exploreAt(hex), confirmed: true });
  if (!given.ok) throw new Error(given.reason);
  let s = given.state;
  for (let i = 0; i < 20000 && member(s, EXPLORER).order !== null; i++) {
    const r = tick(s);
    if (!r.ok) throw new Error(r.failure.id);
    s = r.state;
    for (const m of s.members) {
      const w = m.where;
      // Off a line (step 22e: a recalled member who left it) the line's two ends stand for it, as a way's and a line's do.
      const hexes = w.kind === 'place' ? [w.hex] : w.kind === 'off_line' ? [w.lineFrom, w.lineTo] : [w.from, w.to];
      for (const h of hexes) expect(isWater(h), `${m.id} at tick ${s.tick}`).toBe(false);
    }
  }
  expect(member(s, EXPLORER).order).toBeNull();
  return s;
}

/** Checks the edge of a state: never `water`, a water hex answered as a land hex of the same region at the edge, and `act` as the check. */
function checkEdge(s: RtState): { water: number; paired: number } {
  let water = 0;
  let paired = 0;
  const hexes = edge(s);
  for (const h of hexes) {
    const check = checkOrder(s, EXPLORER, exploreAt(h));
    expect(check.ok === false && check.reason === 'water', `hex ${h}`).toBe(false);
    // `act` takes what the check takes (with the yes where it notes a threatened region) and refuses as it refuses.
    const done = act(s, { type: 'order', member: EXPLORER, order: exploreAt(h), confirmed: check.ok && check.notes.includes('region_threatened') });
    if (check.ok) expect(done.ok, `hex ${h}`).toBe(true);
    else expect(done, `hex ${h}`).toEqual({ ok: false, reason: check.reason });
    if (!isWater(h)) continue;
    water++;
    // The same answer as for a land hex of the edge in the same region: for land that is not explored, nothing else counts.
    const land = hexes.find((k) => !isWater(k) && map.hexes[k]?.region === map.hexes[h]?.region);
    if (land === undefined) continue;
    paired++;
    expect(check, `water ${h} against land ${land}`).toEqual(checkOrder(s, EXPLORER, exploreAt(land)));
  }
  return { water, paired };
}

describe('step 22c: exploring never tells what land that is not explored is', () => {
  it('answers a point at the edge alike for water and land, over seeds and the land explored as play goes on', () => {
    let water = 0;
    let paired = 0;
    let edgesSeen = 0;
    for (const seed of [1, 2, 3]) {
      let s = fedGame(seed, 1e6);
      // Explore outwards: each time the edge hex nearest home in a direction chosen by the seed, ten errands.
      for (let k = 0; k < 10; k++) {
        const r = checkEdge(s);
        water += r.water;
        paired += r.paired;
        edgesSeen++;
        const candidates = edge(s).filter((h) => {
          const c = checkOrder(s, EXPLORER, exploreAt(h));
          return c.ok && !c.notes.includes('region_threatened');
        });
        if (candidates.length === 0) break;
        s = carryOut(s, candidates[(seed * 7 + k * 13) % candidates.length] as number);
      }
    }
    expect(edgesSeen).toBeGreaterThan(20);
    expect(water).toBeGreaterThan(0);
    expect(paired).toBeGreaterThan(0);
  });

  it('carries an explore order to an unexplored water point to its end, never into water, and the water is explored then', () => {
    let s = fedGame(1, 1e6);
    let target = edge(s).find((h) => isWater(h) && checkOrder(s, EXPLORER, exploreAt(h)).ok);
    // Explore towards the river until the edge holds water the order can be given to.
    for (let k = 0; target === undefined && k < 12; k++) {
      const land = edge(s).filter((h) => checkOrder(s, EXPLORER, exploreAt(h)).ok);
      const towards = land.sort((a, b) => nearestWater(a) - nearestWater(b) || a - b)[0];
      if (towards === undefined) break;
      s = carryOut(s, towards);
      target = edge(s).find((h) => isWater(h) && checkOrder(s, EXPLORER, exploreAt(h)).ok);
    }
    expect(target).toBeDefined();
    if (target === undefined) return;
    expect(s.explored[target]).not.toBe(1);
    const after = carryOut(s, target);
    expect(after.explored[target]).toBe(1);
    expect(after.lastEvents.some((e) => e.id === 'explored') || after.explored.filter((x) => x === 1).length > s.explored.filter((x) => x === 1).length).toBe(true);
    // Now the player sees the water: it is refused as `water`.
    expect(checkOrder(after, EXPLORER, exploreAt(target))).toEqual({ ok: false, reason: 'water' });
  });

  it('still refuses an explored water point as water, in the check and in act', () => {
    const s = allExplored(fedGame(1));
    const w = map.hexes.findIndex((h) => h.terrain === 'water');
    expect(checkOrder(s, EXPLORER, exploreAt(w))).toEqual({ ok: false, reason: 'water' });
    expect(act(s, { type: 'order', member: EXPLORER, order: exploreAt(w), confirmed: true })).toEqual({ ok: false, reason: 'water' });
  });
});

/** Hexes from `h` to the nearest water, by the rows and columns of the map (a guide for where to explore in the test only). */
function nearestWater(h: number): number {
  const a = map.hexes[h];
  let best = Infinity;
  for (const w of map.hexes) if (w.terrain === 'water' && a) best = Math.min(best, Math.abs(w.row - a.row) + Math.abs(w.col - a.col));
  return best;
}
