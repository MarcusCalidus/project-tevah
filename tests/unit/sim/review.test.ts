import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import type { RtCampaign } from '../../../src/sim/rt/campaign.ts';
import type { RtAction, RtOrder, RtState, RtWorship } from '../../../src/sim/rt/types.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { siteCosts } from '../../../src/sim/world.ts';
import { atStage, exploreAll, map, patch, quietSeed } from './helpers.ts';
import { patchRt } from './rt/helpers.ts';
import { prepared, ticks } from './rt/stay-cases.ts';
import { fixtureCampaign, fixtureState } from '../../../src/sim/fixtures.ts';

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
    const view = sim.playerView(fixtureCampaign('midgame'));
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
    const state = fixtureState('midgame');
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

  /*
   * Step 32d's review: the five tests below went with the season engine. They come back for every export of src/sim/index.ts that is
   * kept and for the engine in real time (rtEngine, rt, rtSaves); the season engine's own questions (resolveSeason, endSeason, forecast,
   * referenceTurn, checkOrder of a season's order, skillStatus, stageStatus) went with it.
   */
  const tryMutate = (fn: () => void) => expect(fn).toThrow(TypeError);
  const frozenThroughout = (value: unknown, path: string): void => {
    if (value === null || typeof value !== 'object') return;
    expect(Object.isFrozen(value), path).toBe(true);
    for (const [k, v] of Object.entries(value)) frozenThroughout(v, `${path}.${k}`);
  };
  const HOME = map.home;
  const SHEM_EXPLORES: RtOrder = { kind: 'explore', ...sim.rt.centreOf(HOME) };
  /** A state in which the evening's answer is one (stay-pinned.json: `prepared 1 farmers due @299`). */
  const askable = (): RtState => {
    const s = ticks(prepared(1, true, true), 299);
    if (!s) throw new Error('failed');
    return s;
  };

  it('states, results, campaigns, fixtures, views and answers are frozen', () => {
    const state = sim.newGame(1);
    tryMutate(() => ((state as { turn: number }).turn = 5));
    tryMutate(() => ((state.explored as number[])[0] = 1));
    tryMutate(() => ((state.stock as { larder: number }).larder = 999));
    const fixture = fixtureCampaign('early');
    tryMutate(() => ((fixture.current.regions[0] as { status: string }).status = 'unsafe'));
    const view = sim.playerView(fixture);
    tryMutate(() => ((view.stock as { beams: number }).beams = 1));
    tryMutate(() => (sim.pathTo(fixture, HOME)!.path as number[]).push(1));
    tryMutate(() => (sim.designMissing(sim.newGame(1)) as string[]).push('hull'));
    tryMutate(() => (sim.stageList(fixture.current.design) as string[]).push('frame'));
    const loaded = sim.deserializeCampaign(sim.serializeCampaign(fixture));
    if (!loaded.ok) throw new Error('not loaded');
    tryMutate(() => ((loaded.campaign.current as { unity: number }).unity = 1));
    const designed = sim.setDesign(state, 'hull', { hull_length: 300 });
    if (!designed.ok) throw new Error('refused');
    tryMutate(() => ((designed.state.design as { hull_length: number }).hull_length = 200));
    tryMutate(() => ((sim.emptyPlan() as { rest: boolean }).rest = true));
    tryMutate(() => ((sim.getMap().hexes[0] as { terrain: string }).terrain = 'water'));
    for (const [name, value] of Object.entries({ state, fixture, fixtureState: fixtureState('midgame'), view, loaded, designed, map: sim.getMap() })) frozenThroughout(value, name);
    // The fixture is the same when asked again.
    expect(fixtureCampaign('early')).toEqual(fixture);

    // The engine in real time: its states, results, campaigns, saves read back, the view and every answer.
    const e = sim.rtEngine;
    const rtState = e.newRtGame(1);
    tryMutate(() => ((rtState as { tick: number }).tick = 5));
    tryMutate(() => ((rtState.members[0]!.practice as { fell: number }).fell = 9));
    const ticked = e.tick(rtState);
    if (!ticked.ok) throw new Error('failed');
    tryMutate(() => (ticked.events as unknown[]).push({}));
    const acted = e.act(rtState, { type: 'set_rest', on: false });
    if (!acted.ok) throw new Error('refused');
    tryMutate(() => ((acted.state.routine as { rest: boolean }).rest = true));
    const rtView = e.view(rtState);
    tryMutate(() => ((rtView.stock as { larder: number }).larder = 1));
    const asked = askable();
    const costs = { evening: e.eveningCost(asked, [{ format: 'account', topic: null }]), comfort: e.comfortCost(asked), rest: e.restCost(patchRt(asked, { routine: { ...asked.routine, rest: false } })) };
    expect(costs.evening, 'the evening costs something here').not.toBeNull();
    const campaign = e.newRtCampaign(1);
    tryMutate(() => ((campaign as { current: unknown }).current = rtState));
    const tickedCampaign = e.tickCampaign(campaign);
    const actedCampaign = e.actCampaign(campaign, { type: 'set_rest', on: false });
    const back = e.returnTo(campaign, { kind: 'season' });
    expect(back).not.toBeNull();
    const read = sim.rtSaves.loadRtCampaign(sim.rtSaves.serializeRtCampaign(campaign));
    expect(read.ok).toBe(true);
    const network = sim.rt.buildNetwork(rtState.explored, rtState.regions);
    const answers = {
      rtState,
      ticked,
      acted,
      rtView,
      checkOrder: e.checkOrder(rtState, 'shem', SHEM_EXPLORES),
      checkRole: e.checkRole(rtState, 'shem', 'hewer', null),
      outlook: e.outlook(rtState, 'shem', 'hewer', null),
      eveningCost: costs.evening,
      comfortCost: costs.comfort,
      restCost: costs.rest,
      campaign,
      tickedCampaign,
      actedCampaign,
      back,
      returnYears: e.returnYears(campaign),
      read,
      network,
    };
    for (const [name, value] of Object.entries(answers)) frozenThroughout(value, name);
    // What is worked out anew on every call is the caller's to change, and changing it changes no later answer.
    const way = sim.rt.wayHome(network, HOME);
    const centre = sim.rt.centreOf(HOME);
    way?.push(1);
    (centre as { x: number }).x = -1;
    expect(sim.rt.wayHome(network, HOME)).toEqual([HOME]);
    expect(sim.rt.centreOf(HOME).x).toBeGreaterThan(0);
    expect(e.view(rtState)).toEqual(rtView);
  });

  it('never freezes or changes a value the caller handed in', () => {
    const mine = JSON.parse(JSON.stringify(sim.newGame(2))) as GameState;
    sim.playerView(mine);
    sim.setDesign(mine, 'hull', { hull_length: 300 });
    sim.pathTo(mine, HOME);
    sim.designMissing(mine);
    sim.owned(mine);
    expect(Object.isFrozen(mine)).toBe(false);
    expect(mine).toEqual(JSON.parse(JSON.stringify(sim.newGame(2))));
    // The engine in real time.
    const text = JSON.stringify(askable());
    const rtMine = JSON.parse(text) as RtState;
    const action: RtAction = { type: 'set_rest', on: false };
    const rotation: RtWorship[] = [{ format: 'account', topic: null }];
    const e = sim.rtEngine;
    e.tick(rtMine);
    e.act(rtMine, action);
    e.view(rtMine);
    e.checkOrder(rtMine, 'shem', SHEM_EXPLORES);
    e.checkRole(rtMine, 'shem', 'hewer', null);
    e.outlook(rtMine, 'shem', 'hewer', null);
    e.eveningCost(rtMine, rotation);
    e.comfortCost(rtMine);
    e.restCost(rtMine);
    const campaignText = JSON.stringify(e.newRtCampaign(2));
    const campaign = JSON.parse(campaignText) as RtCampaign;
    e.tickCampaign(campaign);
    e.actCampaign(campaign, action);
    e.returnTo(campaign, { kind: 'season' });
    e.returnYears(campaign);
    sim.rtSaves.serializeRtCampaign(campaign);
    for (const value of [rtMine, action, rotation, campaign]) expect(Object.isFrozen(value)).toBe(false);
    expect(JSON.stringify(rtMine)).toBe(text);
    expect(JSON.stringify(campaign)).toBe(campaignText);
    expect(action).toEqual({ type: 'set_rest', on: false });
  });

  it('never freezes the inner objects of a value the caller froze only at the top', () => {
    const mine = JSON.parse(JSON.stringify(sim.newGame(2))) as GameState;
    Object.freeze(mine);
    const before = JSON.stringify(mine);
    sim.playerView(mine);
    sim.pathTo(mine, HOME);
    sim.setDesign(mine, 'hull', { hull_length: 300 });
    sim.designMissing(mine);
    const old = Object.freeze({ formatVersion: sim.FORMAT_VERSION, current: mine, seasonStart: mine, restorePoints: [mine] });
    sim.playerView(old);
    sim.serializeCampaign(old);
    for (const inner of [mine.stock, mine.explored, mine.members, mine.members[0]!, mine.members[0]!.practice, mine.regions, mine.regions[0]!, mine.tools, mine.design, old.restorePoints]) {
      expect(Object.isFrozen(inner)).toBe(false);
    }
    expect(JSON.stringify(mine)).toBe(before);
    // The engine in real time.
    const rtMine = Object.freeze(JSON.parse(JSON.stringify(askable())) as RtState);
    const rtBefore = JSON.stringify(rtMine);
    const action = Object.freeze({ type: 'set_role', member: 'ham', role: 'hewer' } as RtAction);
    const e = sim.rtEngine;
    e.tick(rtMine);
    e.act(rtMine, action);
    e.view(rtMine);
    e.checkOrder(rtMine, 'shem', SHEM_EXPLORES);
    e.checkRole(rtMine, 'shem', 'hewer', null);
    e.outlook(rtMine, 'shem', 'hewer', null);
    e.eveningCost(rtMine, [{ format: 'account', topic: null }]);
    e.comfortCost(rtMine);
    e.restCost(rtMine);
    const fresh = e.newRtCampaign(2);
    const campaign = Object.freeze(JSON.parse(JSON.stringify(fresh)) as RtCampaign);
    const campaignBefore = JSON.stringify(campaign);
    e.tickCampaign(campaign);
    e.actCampaign(campaign, action);
    e.returnTo(campaign, { kind: 'season' });
    e.returnYears(campaign);
    const rtInner = [rtMine.stock, rtMine.explored, rtMine.members, rtMine.members[0]!, rtMine.members[0]!.practice, rtMine.regions, rtMine.regions[0]!, rtMine.routine, rtMine.tools, rtMine.design, rtMine.fields, rtMine.piles];
    for (const inner of [...rtInner, campaign.current, campaign.current.members, campaign.seasonStarts, campaign.yearStarts]) expect(Object.isFrozen(inner)).toBe(false);
    expect(JSON.stringify(rtMine)).toBe(rtBefore);
    expect(JSON.stringify(campaign)).toBe(campaignBefore);
  });

  it('every exported constant and id list is frozen all the way down; changing one throws', () => {
    let checked = 0;
    for (const [name, value] of Object.entries(sim)) {
      if (value === null || typeof value !== 'object') continue;
      frozenThroughout(value, name);
      checked++;
      const target = value as Record<string, unknown>;
      if (Array.isArray(value)) tryMutate(() => (value as unknown[]).push('x'));
      tryMutate(() => (target.added = 1));
      const first = Object.keys(target)[0];
      if (first !== undefined) tryMutate(() => (target[first] = 'changed'));
    }
    expect(checked).toBeGreaterThan(30);
    for (const name of ['rt', 'rtEngine', 'rtSaves']) expect(Object.keys(sim), name).toContain(name);
    tryMutate(() => ((sim.DESIGN_PARAMETERS[1] as { commanded: number }).commanded = 250));
    tryMutate(() => (sim.DESIGN_PARAMETERS[1]!.options as number[]).push(275));
    tryMutate(() => (sim.MEMBERS as unknown as string[]).push('stranger'));
    tryMutate(() => ((sim.TASKS as unknown as string[])[0] = 'attack'));
    tryMutate(() => ((sim.MIGRATIONS as Record<number, unknown>)[2] = () => ({})));
    tryMutate(() => (sim.rt.ROLES as unknown as string[]).push('soldier'));
    tryMutate(() => ((sim.rt as { SEASON_TICKS: number }).SEASON_TICKS = 1));
    tryMutate(() => ((sim.rtEngine as { tick: unknown }).tick = () => null));
    tryMutate(() => ((sim.rtSaves as { loadRtCampaign: unknown }).loadRtCampaign = () => null));
    expect(sim.DESIGN_PARAMETERS[1]!.commanded).toBe(300);
    expect(sim.rt.ROLES).not.toContain('soldier');
  });

  it('every question works from a campaign as from its state', () => {
    // The kept questions that take a state or a campaign (src/sim/api.ts, `Source`). The engine in real time asks of a state only
    // (rtEngine.view, checkOrder, checkRole, outlook and the stay's answers take an RtState: src/sim/rt/index.ts).
    const campaign = fixtureCampaign('midgame');
    const state = campaign.current;
    const forest = map.forests[0]!;
    expect(sim.playerView(campaign)).toEqual(sim.playerView(state));
    expect(sim.pathTo(campaign, forest)).toEqual(sim.pathTo(state, forest));
    expect(sim.isThreatened(campaign, forest)).toBe(sim.isThreatened(state, forest));
    expect(sim.currentStage(campaign)).toBe(sim.currentStage(state));
    expect(sim.designNeeded(campaign)).toBe(sim.designNeeded(state));
    expect(sim.designMissing(campaign)).toEqual(sim.designMissing(state));
    expect(sim.comfortPossible(campaign)).toBe(sim.comfortPossible(state));
    expect(sim.talkPossible(campaign)).toBe(sim.talkPossible(state));
    // And from another campaign's state, another answer: the campaign's own state is read, not a fixed one.
    const late = fixtureCampaign('late');
    expect(sim.playerView(late)).toEqual(sim.playerView(late.current));
    expect(sim.playerView(late)).not.toEqual(sim.playerView(campaign));
  });
});

describe('saving: a broken save is refused with the field that is wrong', () => {
  const text = sim.serializeCampaign(fixtureCampaign('early'));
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

