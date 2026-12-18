import { describe, expect, it } from 'vitest';
import { normalizeOrder } from '../../../src/sim/orders.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { pathTo } from '../../../src/sim/world.ts';
import { exploreAll, map } from './helpers.ts';

const farForest = map.forests.find((f) => map.hexes[f]!.region === 'far_uplands' || map.hexes[f]!.region === 'eastern_plain')!;
const nearForest = [...map.forests].sort((a, b) => (pathTo(exploreAll(newGame(1)), a)?.cost ?? 99) - (pathTo(exploreAll(newGame(1)), b)?.cost ?? 99))[0]!;

describe('section 2: the cheapest way', () => {
  it('is the cheapest sum of entry costs over explored hexes', () => {
    const state = exploreAll(newGame(1));
    const path = pathTo(state, nearForest)!;
    expect(path.path[0]).toBe(map.ark);
    expect(path.path[path.path.length - 1]).toBe(nearForest);
    const sum = path.path.slice(1).reduce((s, h) => s + ({ plain: 1, field: 1, forest: 2, hill: 3, ford: 2, tarpit: 1, settlement: 1, home: 1, ark: 1, water: 99 })[map.hexes[h]!.terrain], 0);
    expect(path.cost).toBe(sum);
    expect(pathTo(state, map.ark)!.cost).toBe(0);
    expect(pathTo(state, map.home)!.cost).toBe(1);
    // Unexplored hexes are not crossed.
    const fresh = newGame(1);
    const far = pathTo(fresh, farForest);
    expect(far).toBeNull();
  });

});

describe('decision 79: the footprint is one place for orders (normalizeOrder)', () => {
  it('a site task on any of the ark footprint’s hexes is the order at the ark hex; store there is the order at home; other orders stay as they are', () => {
    const ground = map.arkFootprint.filter((h) => h !== map.ark);
    expect(ground).toHaveLength(23);
    for (const task of ['hew', 'join', 'boil_tar'] as const) expect(normalizeOrder({ task, hex: ground[5]! })).toEqual({ task, hex: map.ark });
    expect(normalizeOrder({ task: 'store', hex: ground[3]! })).toEqual({ task: 'store', hex: map.home });
    expect(normalizeOrder({ task: 'explore', hex: ground[0]! })).toEqual({ task: 'explore', hex: ground[0]! });
    expect(normalizeOrder({ task: 'fell', hex: nearForest })).toEqual({ task: 'fell', hex: nearForest });
  });
});
