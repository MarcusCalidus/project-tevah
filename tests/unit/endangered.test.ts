import { describe, expect, it } from 'vitest';
import { endangered as endangeredBy } from '../../src/ui/play/logic.ts';
import { emptyPlan, getMap, isThreatened } from '../../src/sim/index.ts';
import type { GameState, MemberId, Order, RegionId } from '../../src/sim/index.ts';
import { fixtureState } from '../../src/sim/fixtures.ts';

/** A state of the midgame fixture in which the named regions have the given status and every other one is safe. */
function withRegions(status: 'safe' | 'threatened' | 'unsafe', only?: RegionId): GameState {
  const state = fixtureState('midgame');
  return { ...state, regions: state.regions.map((r) => ({ ...r, status: only === undefined || r.id === only ? status : 'safe' })) };
}

/** A plan that gives Noah the order, with the state's own question about threatened hexes. */
const ctxFor = (state: GameState, order: Order) => ({ plan: { ...emptyPlan(), orders: { noah: order } }, state });
const endangered = (c: ReturnType<typeof ctxFor>, member: MemberId): boolean => endangeredBy(c.plan, (hex) => isThreatened(c.state, hex), member);

const noah: MemberId = 'noah';
const firstHex = (terrain: string, region?: RegionId): number => {
  const found = getMap().hexes.find((h) => h.terrain === terrain && (region === undefined || h.region === region));
  if (!found) throw new Error(`no ${terrain} hex`);
  return found.index;
};

describe('a member whose order ends in a region that will be unsafe is flagged', () => {
  const state = withRegions('threatened');
  it('explore, warn, visit the smith, and haul to a pile', () => {
    const smith = getMap().smiths[0] ?? firstHex('settlement');
    const orders: Order[] = [
      { task: 'explore', hex: firstHex('plain') },
      { task: 'warn', hex: firstHex('settlement') },
      { task: 'visit_smith', hex: smith, sets: ['felling'] },
      { task: 'haul', hex: firstHex('forest'), cargo: 'logs' },
      { task: 'haul', hex: firstHex('tarpit'), cargo: 'raw_tar' },
    ];
    for (const order of orders) expect(endangered(ctxFor(state, order), noah), order.task).toBe(true);
  });

  it('but not a member who stays, or has no order', () => {
    expect(endangered(ctxFor(state, { task: 'stay' }), noah)).toBe(false);
    expect(endangered(ctxFor(state, { task: 'stay' }), 'shem')).toBe(false);
  });
});

describe('a member whose order ends where it is safe is not flagged', () => {
  it('in a safe region, and in an unsafe one (the order is refused there, and the word is "threatened" only)', () => {
    const plain = firstHex('plain');
    expect(endangered(ctxFor(withRegions('safe'), { task: 'explore', hex: plain }), noah)).toBe(false);
    expect(endangered(ctxFor(withRegions('unsafe'), { task: 'explore', hex: plain }), noah)).toBe(false);
  });

  it('when only the route passes through a threatened region and the order ends outside it', () => {
    const map = getMap();
    const target = map.hexes.find((h) => h.terrain === 'forest' && h.region !== map.hexes[map.home]?.region);
    if (!target) throw new Error('no forest outside the home region');
    // The region of the home is threatened, the target's is safe: the way from the site starts in the one and ends in the other.
    const home = map.hexes[map.home]?.region as RegionId;
    const state = withRegions('threatened', home);
    expect(isThreatened(state, map.home)).toBe(true);
    expect(isThreatened(state, target.index)).toBe(false);
    expect(endangered(ctxFor(state, { task: 'haul', hex: target.index, cargo: 'logs' }), noah)).toBe(false);
  });
});
