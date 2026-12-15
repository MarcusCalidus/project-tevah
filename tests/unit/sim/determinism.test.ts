import { describe, expect, it } from 'vitest';
import { deserializeCampaign, serializeCampaign } from '../../../src/sim/campaign.ts';
import { newCampaign } from '../../../src/sim/season-campaign.ts';
import { setDesign } from '../../../src/sim/design.ts';
import type { Campaign } from '../../../src/sim/campaign.ts';
import { distance } from '../../../src/sim/hex.ts';
import { FIXTURES, MEMBERS } from '../../../src/sim/ids.ts';
import { draw } from '../../../src/sim/random.ts';
import { resolveSeason } from '../../../src/sim/resolve.ts';
import { fixtureCampaign, fixtureState } from '../../../src/sim/fixtures.ts';
import { referenceSeason, referenceTurn } from '../../../src/sim/strategy.ts';
import type { GameState, SeasonPlan } from '../../../src/sim/types.ts';
import { deepFreeze, map } from './helpers.ts';

/** True if a value is plain JSON data: no undefined, functions, classes, Map, Set, Date, NaN or Infinity. */
function isPlainJson(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((v, i) => i in value && isPlainJson(v));
  if (typeof value === 'object') {
    if (Object.getPrototypeOf(value) !== Object.prototype) return false;
    return Object.values(value as object).every(isPlainJson);
  }
  return false;
}

function step(campaign: Campaign): Campaign {
  const result = referenceSeason(campaign);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.campaign;
}

describe('section 18: randomness', () => {
  it('a draw is a pure function of (seed, turn, tag, index), not of the draws before it', () => {
    const a = [draw(1, 2, 'x', 3), draw(1, 2, 'y', 3), draw(1, 3, 'x', 3)];
    const b = [draw(1, 3, 'x', 3), draw(1, 2, 'y', 3), draw(1, 2, 'x', 3)].reverse();
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(3);
    for (let i = 0; i < 1000; i++) {
      const x = draw(i, i * 7, 'tag', i % 13);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    let sum = 0;
    for (let i = 0; i < 10000; i++) sum += draw(42, i, 'mean', 0);
    expect(sum / 10000).toBeCloseTo(0.5, 1);
  });

  it('the same seed and the same plans give deeply equal states after every season', () => {
    let a = newCampaign(11);
    let b = newCampaign(11);
    for (let i = 0; i < 80; i++) {
      a = step(a);
      b = step(b);
      expect(b.current).toEqual(a.current);
    }
  });

  it('a campaign serialized and parsed in the middle continues identically', () => {
    let a = newCampaign(12);
    for (let i = 0; i < 40; i++) a = step(a);
    const loaded = deserializeCampaign(serializeCampaign(a));
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    let b = loaded.campaign;
    for (let i = 0; i < 40; i++) {
      a = step(a);
      b = step(b);
      expect(b).toEqual(a);
    }
  });

  it('changing one member’s unrelated order does not change which regions become threatened or which events occur', () => {
    let campaign = fixtureCampaign('midgame');
    let compared = 0;
    for (let i = 0; i < 30 && !campaign.current.complete; i++) {
      const turn = referenceTurn(campaign.current);
      const state = withDesign(campaign.current, turn);
      // An unrelated order: a member working far from every settlement who neither joins, coats nor warns, sent home instead.
      const member = MEMBERS.find((m) => {
        const o = turn.plan.orders[m];
        return o && o.task !== 'stay' && o.task !== 'join' && o.task !== 'coat' && o.task !== 'warn' && map.settlements.every((s) => distance(s, o.hex) > 4);
      });
      if (member) {
        const changed: SeasonPlan = { ...turn.plan, orders: { ...turn.plan.orders, [member]: { task: 'stay' } } };
        const a = resolveSeason(state, turn.plan);
        const b = resolveSeason(state, changed);
        if (a.ok && b.ok) {
          expect(b.state.regions).toEqual(a.state.regions);
          expect(b.events).toEqual(a.events);
          compared++;
        }
      }
      campaign = step(campaign);
    }
    expect(compared).toBeGreaterThan(10);
  });

  it('resolution never changes its input', () => {
    const state = deepFreeze(JSON.parse(JSON.stringify(fixtureState('midgame'))));
    const before = JSON.stringify(state);
    const turn = referenceTurn(state);
    resolveSeason(state, turn.plan);
    expect(JSON.stringify(state)).toBe(before);
  });
});

/** The current state with the reference strategy's design changes applied (what the season resolves). */
function withDesign(state: GameState, turn: ReturnType<typeof referenceTurn>): GameState {
  let s = state;
  for (const change of turn.design) {
    const result = setDesign(s, change.section, change.values);
    if (result.ok) s = result.state;
  }
  return s;
}

describe('plain data: the state survives a JSON round trip unchanged', () => {
  for (const name of FIXTURES) {
    it(`fixture ${name}`, () => {
      const state = fixtureState(name);
      expect(isPlainJson(state)).toBe(true);
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
      const campaign = fixtureCampaign(name);
      expect(isPlainJson(campaign)).toBe(true);
    });
  }

  it('a state after a season with every kind of event', () => {
    let campaign = newCampaign(21);
    for (let i = 0; i < 120; i++) {
      campaign = step(campaign);
      expect(isPlainJson(campaign.current)).toBe(true);
    }
    expect(JSON.parse(JSON.stringify(campaign))).toEqual(campaign);
  });
});
