import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { siteCosts } from '../../../src/sim/world.ts';
import { atStage, exploreAll, map, patch, quietSeed } from './helpers.ts';

const game = (seed = quietSeed()) => exploreAll(sim.newGame(seed));

describe('section 2: fields next to a settlement belong to it', () => {

  it('section 2: the protected regions are part of the map data', () => {
    expect(sim.getMap().protectedRegions).toEqual(['home_valley', 'western_woods']);
  });
});

describe('section 21: the player’s view', () => {
  const hidden = ['seed', 'safeAfter', 'preparedUntil', 'lastWarnTurn', 'namedEvents', 'lamechDeathTurn', 'named'];

  function keys(value: unknown, out = new Set<string>()): Set<string> {
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        out.add(k);
        keys(v, out);
      }
    }
    return out;
  }

  it('holds what the interface needs and none of the hidden values', () => {
    const view = sim.playerView(sim.fixtureCampaign('midgame'));
    for (const k of hidden) expect(keys(view).has(k), k).toBe(false);
    expect('violence' in view).toBe(false);
    expect(typeof view.unity).toBe('string');
    expect(view.members).toHaveLength(8);
    expect(view.regions.some((r) => r.status !== 'safe')).toBe(true);
    expect(view.timber).toHaveLength(map.forests.length);
    expect(view.stages.filter((s) => s.current)).toHaveLength(1);
    expect(view.skills).toHaveLength(10);
    expect(view.prepared).toEqual({ ridicule: expect.any(Boolean), violence: expect.any(Boolean) });
  });

  it('does not change when only hidden values change', () => {
    const state = sim.fixtureState('midgame');
    const other = patch(state, {
      seed: state.seed + 1,
      violence: state.violence + 5,
      lastWarnTurn: state.lastWarnTurn - 1,
      unity: state.unity >= 90 ? state.unity - 1 : state.unity,
      regions: state.regions.map((r) => (r.status === 'unsafe' ? { ...r, safeAfter: r.safeAfter + 3 } : r)),
      // Section 22: a set's condition is shown only as its word.
      tools: { felling: state.tools.felling >= 80 ? state.tools.felling - 10 : state.tools.felling, shaping: state.tools.shaping >= 80 ? state.tools.shaping - 10 : state.tools.shaping },
      preparedUntil: {
        ridicule: state.preparedUntil.ridicule >= state.turn ? state.preparedUntil.ridicule + 1 : -1,
        violence: state.preparedUntil.violence >= state.turn ? state.preparedUntil.violence + 1 : -1,
      },
    });
    expect(sim.playerView(other)).toEqual(sim.playerView(state));
  });

  it('says which section must be set, and whether talk and comfort can be chosen', () => {
    expect(sim.designNeeded(sim.newGame(1))).toBe('hull');
    expect(sim.designNeeded(atStage(game(), 'frame'))).toBeNull();
    const deck = atStage(game(), 'deck_1');
    expect(sim.designNeeded(patch(deck, { design: { ...deck.design, deck_count: null } }))).toBe('decks');
    expect(sim.talkPossible(game())).toBe(false);
    expect(sim.talkPossible(patch(game(), { disagreement: { a: 'shem', b: 'ham', variant: 0 } }))).toBe(true);
    expect(sim.comfortPossible(patch(game(), { turn: 5, lamechDeathTurn: 4 }))).toBe(true);
    expect(sim.comfortPossible(patch(game(), { turn: 7, lamechDeathTurn: 4 }))).toBe(false);
    expect(sim.playerView(patch(game(), { turn: 5, lamechDeathTurn: 4 })).comfortPossible).toBe(true);
  });
});

describe('robustness: nothing a caller does to a returned value changes a later result', () => {
  it('the path cache does not go stale for a state frozen only at the top', () => {
    const own = JSON.parse(JSON.stringify(game())) as { regions: { id: string; status: string }[] } & GameState;
    const mine = Object.freeze(own);
    const target = map.forests.find((f) => map.hexes[f]!.region === 'far_uplands')!;
    expect(sim.pathTo(mine, target)).not.toBeNull();
    for (const r of own.regions) if (!['home_valley', 'western_woods', 'far_uplands'].includes(r.id)) r.status = 'unsafe';
    expect(sim.pathTo(mine, target)).toBeNull();
  });

  it('the path cache does not go stale when a caller changes its own state object', () => {
    const mine = JSON.parse(JSON.stringify(game())) as { regions: { id: string; status: string }[] } & GameState;
    const target = map.forests.find((f) => map.hexes[f]!.region === 'far_uplands')!;
    expect(sim.pathTo(mine, target)).not.toBeNull();
    expect(Number.isFinite(siteCosts(mine).cost[target])).toBe(true);
    for (const r of mine.regions) if (!['home_valley', 'western_woods', 'far_uplands'].includes(r.id)) r.status = 'unsafe';
    expect(sim.pathTo(mine, target)).toBeNull();
    expect(Number.isFinite(siteCosts(mine).cost[target])).toBe(false);
  });

});

describe('saving: a broken save is refused with the field that is wrong', () => {
  const text = sim.serializeCampaign(sim.fixtureCampaign('early'));
  const DELETE = Symbol('delete');
  /** The save with the value at a dotted path replaced (or deleted). */
  const broken = (path: string, value: unknown) => {
    const c = JSON.parse(text) as unknown;
    const keys = path.split('.');
    let node = c as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) node = node[k] as Record<string, unknown>;
    const last = keys[keys.length - 1]!;
    if (value === DELETE) delete node[last];
    else node[last] = value;
    return sim.deserializeCampaign(JSON.stringify(c));
  };
  const explored = (JSON.parse(text) as { current: { explored: number[] } }).current.explored.slice(1);
  const cases: [string, string, unknown][] = [
    ['current.members', 'current.members', DELETE],
    ['current.explored', 'current.explored', explored],
    ['current.regions[0]', 'current.regions.0.status', 'burning'],
    ['current.design.hull_length', 'current.design.hull_length', 123],
    ['restorePoints[0].stock.larder', 'restorePoints.0.stock.larder', -5],
    ['current.lastReport[0]', 'current.lastReport.0', { id: 'no_such_entry', params: {} }],
    ['current.unity', 'current.unity', 50.5],
    ['seasonStart.skillPoints.carpentry', 'seasonStart.skillPoints.carpentry', 'many'],
    ['current.members[2].id', 'current.members.2.id', 'stranger'],
    ['current.disagreement', 'current.disagreement', { a: 'shem', b: 'shem', variant: 0 }],
  ];
  for (const [field, path, value] of cases) {
    it(`refuses ${field}`, () => {
      expect(broken(path, value)).toEqual({ ok: false, reason: 'invalid_state', field });
    });
  }

  it('loads a valid save', () => {
    expect(sim.deserializeCampaign(text).ok).toBe(true);
    expect(sim.LOAD_REFUSALS).toEqual(['invalid', 'unknown_version', 'invalid_state']);
  });
});

