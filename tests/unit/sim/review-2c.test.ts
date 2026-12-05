import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import type { MemberId } from '../../../src/sim/ids.ts';
import type { GameState, Order } from '../../../src/sim/types.ts';
import { hexStatus } from '../../../src/sim/world.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietSeed, resolveOk } from './helpers.ts';

/*
 * Leftovers of the review of step 2c: gaps that let a mutation through, the tie at the smith's, and
 * the option of the reference strategy behind the harness's `many_warn`.
 */

// A save as plain JSON, to be edited by hand.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

const game = (seed = quietSeed()) => exploreAll(sim.newGame(seed));
const allSafe = (state: GameState) => patch(state, { regions: state.regions.map((r) => ({ ...r, status: 'safe' as const, safeAfter: -1 })) });

describe('save format 2 to 3: the restore points are migrated too', () => {
  /** Six seasons in which Noah warns at a settlement in a safe region: the restore point of year 2 holds a response. */
  function campaignWithWarnings(): sim.Campaign {
    for (let seed = 1; seed < 50; seed++) {
      const start = game(seed);
      let c = sim.campaignFromState(patch(start, { stock: { ...start.stock, larder: 200 } }));
      for (let k = 0; k < 6 && c; k++) {
        const hex = map.settlements.find((h) => hexStatus(c.current, h) === 'safe');
        const r = sim.endSeason(c, plan(hex === undefined ? {} : { noah: { task: 'warn', hex } }));
        c = r.ok ? r.campaign : (null as unknown as sim.Campaign);
      }
      if (c?.restorePoints[1]?.lastEvents.some((e) => e.id === 'warn_response')) return c;
    }
    throw new Error('no campaign');
  }

  it('a warn_response without member in a restore point names Noah after loading', () => {
    const c = campaignWithWarnings();
    expect(c.restorePoints).toHaveLength(2);
    const old = JSON.parse(sim.serializeCampaign(c)) as Json;
    old.formatVersion = 2;
    const stripped = { current: 0, seasonStart: 0, restorePoints: 0 };
    const strip = (s: Json, where: keyof typeof stripped) => {
      for (const e of s.lastEvents) {
        if (e.id !== 'warn_response') continue;
        delete e.params.member;
        stripped[where]++;
      }
    };
    strip(old.current, 'current');
    strip(old.seasonStart, 'seasonStart');
    for (const s of old.restorePoints) strip(s, 'restorePoints');
    expect(stripped.restorePoints).toBeGreaterThan(0);
    const loaded = sim.deserializeCampaign(JSON.stringify(old));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    const responses = (s: GameState) => s.lastEvents.filter((e) => e.id === 'warn_response');
    expect(responses(loaded.campaign.restorePoints[1]!).length).toBeGreaterThan(0);
    for (const e of responses(loaded.campaign.restorePoints[1]!)) expect(e.params.member).toBe('noah');
    expect(loaded.campaign.restorePoints).toEqual(c.restorePoints);
    expect(loaded.campaign).toEqual(c);
  });
});

describe('the reference strategy keeps the meal back when it sends someone to the smith', () => {
  // Coating under way, food going into the ark, a set of tools worn, no harvest this season: storers
  // would take the larder down to what the smith costs, and the meal comes first at resolution.
  const base = learn(atStage(allSafe(game(quietSeed(1))), 'coating'), 'food_drying', 'tar_boiling', 'hull_coating');
  const at = (larder: number) => patch(base, { turn: 1, tools: { felling: 45, shaping: 100 }, stock: { ...base.stock, larder, stores: 100 } });

  it('plans a visit and storing in the same season, and the smith is paid: the larder keeps price and meal', () => {
    let checked = 0;
    for (let larder = 20; larder <= 60; larder += 2) {
      const state = at(larder);
      const orders = Object.values(sim.referenceTurn(state).plan.orders) as Order[];
      if (!orders.some((o) => o.task === 'visit_smith') || !orders.some((o) => o.task === 'store')) continue;
      const r = resolveOk(state, sim.referenceTurn(state).plan);
      expect(r.report.some((e) => e.id === 'tools_unpaid'), `larder ${larder}`).toBe(false);
      expect(r.state.tools.felling, `larder ${larder}`).toBe(100);
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
  });
});

describe('section 22: when the larder covers one set only and both are in the same condition, the felling tools', () => {
  it('felling repaired, shaping unpaid, whatever the order of the sets and the condition', () => {
    for (const condition of [0, 29, 30, 45, 59.9, 99]) {
      for (const sets of [['felling', 'shaping'], ['shaping', 'felling']] as const) {
        const state = patch(game(), { tools: { felling: condition, shaping: condition }, stock: { ...game().stock, larder: 14, stores: 0 } });
        const r = resolveOk(state, plan({ ham: { task: 'visit_smith', hex: map.smiths[0]!, sets } }));
        expect(r.state.tools, `${condition} ${sets.join(' ')}`).toEqual({ felling: 100, shaping: condition });
        expect(r.report).toContainEqual({ id: 'tools_repaired', params: { member: 'ham', set: 'felling', food: 6 } });
        expect(r.report).toContainEqual({ id: 'tools_unpaid', params: { member: 'ham', set: 'shaping', price: 6 } });
      }
    }
  });
});

describe('the reference strategy: the option warners (for the harness strategy many_warn)', () => {
  const state = allSafe(sim.fixtureState('midgame'));
  const warners = (o: Partial<sim.ReferenceOptions>) =>
    (Object.entries(sim.referenceTurn(state, o).plan.orders) as [MemberId, Order][]).filter(([, x]) => x.task === 'warn').map(([m]) => m);

  it('defaults to one warner, so the default plans are unchanged', () => {
    expect(sim.REFERENCE_DEFAULTS.warners).toBe(1);
    expect(warners({ warn: 'every_season' })).toEqual(['noah']);
    expect(warners({ warn: 'every_season', warner: 'least_useful' })).toHaveLength(1);
  });

  it('three warners: Noah and two more, each at a settlement in a safe region; the rest of the plan as with one', () => {
    const three = warners({ warn: 'every_season', warners: 3 });
    expect(three).toHaveLength(3);
    expect(three).toContain('noah');
    const orders = sim.referenceTurn(state, { warn: 'every_season', warners: 3 }).plan.orders;
    for (const m of three) {
      const o = orders[m]!;
      expect(o.task === 'warn' && hexStatus(state, o.hex)).toBe('safe');
    }
    expect(warners({ warn: 'every_season', warners: 3, warner: 'least_useful' })).toHaveLength(3);
    expect(warners({ warn: 'never', warners: 3 })).toEqual([]);
  });
});
