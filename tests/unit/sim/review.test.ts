import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { DESIGN_PARAMETERS } from '../../../src/sim/data/design.ts';
import { FIELD_MIN_NEAR_HOME, FIELD_NEAR_RADIUS } from '../../../src/sim/data/map.ts';
import { SKILL_DEFS } from '../../../src/sim/data/skills.ts';
import { distance } from '../../../src/sim/hex.ts';
import { REGIONS } from '../../../src/sim/ids.ts';
import type { RegionId, StageId } from '../../../src/sim/ids.ts';
import { draw } from '../../../src/sim/random.ts';
import type { GameState, SeasonPlan } from '../../../src/sim/types.ts';
import { siteCosts } from '../../../src/sim/world.ts';
import baseline from './reference-baseline.json' with { type: 'json' };
import { atStage, deepFreeze, exploreAll, learn, map, patch, plan, quietSeed, resolveOk } from './helpers.ts';

const ALL_SKILLS = ['carpentry', 'joinery', 'scaffolding', 'felling_craft', 'log_sledges', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying', 'store_keeping'] as const;
const game = (seed = quietSeed()) => exploreAll(sim.newGame(seed));
const join = { task: 'join', hex: map.ark } as const;
const coat = { task: 'coat', hex: map.ark } as const;
const setRegion = (state: GameState, id: RegionId, status: 'safe' | 'threatened' | 'unsafe', safeAfter = -1): GameState =>
  patch(state, { regions: state.regions.map((r) => (r.id === id ? { ...r, status, safeAfter } : r)) });
const workers = ['shem', 'ham', 'japheth'] as const;
const team = (n: number, order: typeof join | typeof coat) => Object.fromEntries(workers.slice(0, n).map((m) => [m, order]));

describe('section 5: only the stage current at the season’s start is worked on', () => {
  /** A state whose `stage` needs 5 more, with plenty of beams and pitch. */
  function nearlyDone(stage: StageId, skills: readonly (typeof ALL_SKILLS)[number][]): GameState {
    const s = learn(atStage(game(), stage), ...skills);
    const amount = sim.stageAmount(s.design, stage)!;
    return patch(s, { built: { ...s.built, [stage]: amount - 5 }, stock: { ...s.stock, beams: 200, pitch: 200 } });
  }

  for (const n of [2, 3]) {
    it(`frame into the entrance (${n} members): leftover joining builds nothing; the beams stay`, () => {
      const r = resolveOk(nearlyDone('frame', ['carpentry', 'joinery']), plan(team(n, join)));
      expect(r.state.built.frame).toBe(720);
      expect(r.state.built.door).toBe(0);
      expect(r.state.stock.beams).toBeCloseTo(195, 9);
    });

    it(`deck_2 into deck_3 without scaffolding (${n} members)`, () => {
      const r = resolveOk(nearlyDone('deck_2', ['carpentry', 'joinery']), plan(team(n, join)));
      expect(r.state.built.deck_2).toBe(276);
      expect(r.state.built.deck_3).toBe(0);
      expect(r.state.stock.beams).toBeCloseTo(195, 9);
    });

    it(`compartments into coating (${n} members): no beams in the coating, no pitch used`, () => {
      const state = nearlyDone('compartments', [...ALL_SKILLS]);
      const r = resolveOk(state, plan(team(n, join)));
      expect(r.state.built.compartments).toBe(432);
      expect(r.state.built.coating).toBe(0);
      expect(r.state.stock.pitch).toBe(200);
      expect(r.state.stock.beams).toBeCloseTo(195, 9);
      // Coating cannot be given in that season either: the coating is not yet current.
      expect(sim.checkOrder(state, 'noah', coat)).toEqual({ ok: false, reason: 'wrong_stage' });
    });

    it(`coating into window (${n} members): leftover coating builds nothing; no beams used`, () => {
      const r = resolveOk(nearlyDone('coating', [...ALL_SKILLS]), plan(team(n, coat)));
      expect(r.state.built.coating).toBe(480);
      expect(r.state.built.window).toBe(0);
      expect(r.state.stock.beams).toBe(200);
      expect(r.state.stock.pitch).toBeCloseTo(195, 9);
    });
  }
});

describe('section 2: fields next to a settlement belong to it', () => {
  it('the household may not farm them; the map still has its own fields near home', () => {
    expect(map.settlementFields.length).toBeGreaterThan(0);
    for (const f of map.settlementFields) {
      expect(map.settlements.some((s) => distance(s, f) === 1)).toBe(true);
      expect(sim.checkOrder(game(), 'shem', { task: 'farm', hex: f })).toEqual({ ok: false, reason: 'settlement_field' });
    }
    const own = map.householdFields.filter((f) => distance(f, map.home) <= FIELD_NEAR_RADIUS);
    expect(own.length).toBeGreaterThanOrEqual(FIELD_MIN_NEAR_HOME);
    expect([...map.householdFields, ...map.settlementFields].sort((a, b) => a - b)).toEqual([...map.fields]);
    expect(sim.REFUSAL_REASONS).toContain('settlement_field');
  });

  it('section 2: the protected regions are part of the map data', () => {
    expect(sim.getMap().protectedRegions).toEqual(['home_valley', 'western_woods']);
  });
});

describe('section 12: halved drops are rounded towards zero; unity is a whole number', () => {
  const unityAfter = (state: GameState, p: SeasonPlan = plan()) => resolveOk(state, p).state.unity;
  const prepared = (s: GameState, until: number) => patch(s, { preparedUntil: { ridicule: until, violence: until } });

  it('a named event: −5, or −2 when prepared for violence', () => {
    const state = patch(game(quietSeed(40)), { turn: 40, violence: 18, namedEvents: 0, unity: 60 });
    expect(unityAfter(prepared(state, 40)) - unityAfter(state)).toBe(3);
  });

  it('ridicule after a warning: −3, or −1 when prepared for ridicule', () => {
    let seed = 1;
    while (draw(seed, 1, 'warn_kind', 0) >= 0.5 || draw(seed, 1, 'disagreement', 0) < 0.06) seed++;
    const state = patch(game(seed), { turn: 1, unity: 60 });
    const warn = plan({ noah: { task: 'warn', hex: map.settlements[0]! } });
    expect(unityAfter(state, warn)).toBe(unityAfter(state) - 3);
    expect(unityAfter(prepared(state, 1), warn)).toBe(unityAfter(state) - 1);
  });

  it('Lamech’s death is never halved', () => {
    const base = learn(atStage(patch(game(quietSeed(20)), { turn: 20, unity: 60 }), 'compartments'), 'carpentry', 'joinery');
    const state = patch(base, { built: { ...base.built, compartments: 427 }, stock: { ...base.stock, beams: 50 } });
    const without = patch(base, { stock: { ...base.stock, beams: 0 } });
    const p = plan({ shem: join });
    expect(unityAfter(without, p) - unityAfter(state, p)).toBe(20);
    expect(unityAfter(prepared(without, 30), p) - unityAfter(prepared(state, 30), p)).toBe(20);
  });

  it('the prepared window covers the 4 seasons after the evening and no more', () => {
    const first = resolveOk(patch(game(quietSeed(0)), { unity: 60 }), plan({}, { worship: 'prepare', prepareTopic: 'violence' }));
    for (let k = 1; k <= 6; k++) {
      const at = setRegion(patch(first.state, { turn: k }), 'northern_hills', 'threatened');
      const unprepared = patch(at, { preparedUntil: { ridicule: -1, violence: -1 } });
      expect(unityAfter(at) - unityAfter(unprepared), `turn ${k}`).toBe(k <= 4 ? 1 : 0);
    }
  });

  it('unity stays a whole number through a whole campaign', () => {
    let c = sim.newCampaign(8);
    while (!c.current.complete) {
      const r = sim.referenceSeason(c);
      if (!r.ok) throw new Error('failed');
      c = r.campaign;
      expect(Number.isInteger(c.current.unity)).toBe(true);
    }
  });
});

describe('section 12: prepare without a topic', () => {
  it('counts as a worship evening and prepares for nothing', () => {
    const state = patch(game(), { unity: 60 });
    const r = resolveOk(state, plan({}, { worship: 'prepare', prepareTopic: null }));
    expect(r.state.preparedUntil).toEqual({ ridicule: -1, violence: -1 });
    expect(r.state.unity).toBe(60 + 1 + 1 + 0);
    expect(r.events).toContainEqual({ id: 'worship', params: { format: 'prepare' } });
  });
});

describe('section 15: design changes during a failed season', () => {
  it('are kept after the failure; restartSeason discards them', () => {
    const base = learn(atStage(game(), 'frame'), 'carpentry');
    const state = patch(base, { built: { ...base.built, frame: 715 }, stock: { ...base.stock, beams: 50 }, passed: [] });
    const campaign = sim.campaignFromState(state);
    const changed = sim.changeDesign(campaign, 'hull', { hull_width: 40 });
    if (!changed.ok) throw new Error('refused');
    const failed = sim.endSeason(changed.campaign, plan({ shem: join }));
    expect(failed.ok).toBe(false);
    expect(failed.campaign.current.design.hull_width).toBe(40);
    expect(sim.restartSeason(failed.campaign).current.design.hull_width).toBe(50);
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

  it('every question works from a campaign as from its state', () => {
    const campaign = sim.fixtureCampaign('midgame');
    const state = campaign.current;
    const turn = sim.referenceTurn(state);
    const forest = map.forests[0]!;
    expect(sim.checkOrder(campaign, 'shem', { task: 'fell', hex: forest })).toEqual(sim.checkOrder(state, 'shem', { task: 'fell', hex: forest }));
    expect(sim.forecast(campaign, turn.plan)).toEqual(sim.forecast(state, turn.plan));
    expect(sim.skillStatus(campaign)).toEqual(sim.skillStatus(state));
    expect(sim.stageStatus(campaign)).toEqual(sim.stageStatus(state));
    expect(sim.pathTo(campaign, forest)).toEqual(sim.pathTo(state, forest));
    expect(sim.isThreatened(campaign, forest)).toBe(sim.isThreatened(state, forest));
    expect(sim.unityWord(campaign)).toBe(sim.unityWord(state));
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
  const tryMutate = (fn: () => void) => expect(fn).toThrow(TypeError);

  it('states, results, campaigns, fixtures, forecasts, views and answers are frozen', () => {
    const state = sim.newGame(1);
    tryMutate(() => ((state as { turn: number }).turn = 5));
    tryMutate(() => ((state.explored as number[])[0] = 1));
    tryMutate(() => ((state.stock as { larder: number }).larder = 999));
    const result = sim.resolveSeason(state, plan());
    if (!result.ok) throw new Error('failed');
    tryMutate(() => (result.report as unknown[]).push({}));
    tryMutate(() => ((result.state.members[0]!.practice as { fell: number }).fell = 9));
    expect(result.report).not.toBe(result.state.lastReport);
    expect(result.report).toEqual(result.state.lastReport);
    const campaign = sim.newCampaign(1);
    tryMutate(() => ((campaign as { current: GameState }).current = state));
    const ended = sim.endSeason(campaign, plan());
    tryMutate(() => (ended.campaign.restorePoints as unknown[]).pop());
    const fixture = sim.fixtureCampaign('early');
    tryMutate(() => ((fixture.current.regions[0] as { status: string }).status = 'unsafe'));
    const f = sim.forecast(fixture, plan());
    tryMutate(() => ((f.outputs[0] as { amount: number }).amount = 1));
    const view = sim.playerView(fixture);
    tryMutate(() => ((view.stock as { beams: number }).beams = 1));
    tryMutate(() => ((sim.checkOrder(fixture, 'shem', { task: 'stay' }) as { ok: boolean }).ok = false));
    tryMutate(() => (sim.pathTo(fixture, map.home)!.path as number[]).push(1));
    tryMutate(() => ((sim.skillStatus(fixture)[0] as { points: number }).points = 99));
    tryMutate(() => ((sim.stageStatus(fixture)[0] as { built: number }).built = 99));
    const turn = sim.referenceTurn(fixture.current);
    tryMutate(() => ((turn.plan as { rest: boolean }).rest = false));
    const loaded = sim.deserializeCampaign(sim.serializeCampaign(campaign));
    if (!loaded.ok) throw new Error('not loaded');
    tryMutate(() => ((loaded.campaign.current as { unity: number }).unity = 1));
    const designed = sim.setDesign(state, 'hull', { hull_length: 300 });
    if (!designed.ok) throw new Error('refused');
    tryMutate(() => ((designed.state.design as { hull_length: number }).hull_length = 200));
    tryMutate(() => ((sim.emptyPlan() as { rest: boolean }).rest = true));
    tryMutate(() => ((sim.getMap().hexes[0] as { terrain: string }).terrain = 'water'));
    // The fixture is the same when asked again.
    expect(sim.fixtureCampaign('early')).toEqual(fixture);
  });

  it('never freezes or changes a value the caller handed in', () => {
    const mine = JSON.parse(JSON.stringify(sim.newGame(2))) as GameState;
    const p = plan();
    sim.resolveSeason(mine, p);
    sim.playerView(mine);
    sim.referenceTurn(mine);
    sim.campaignFromState(mine);
    expect(Object.isFrozen(mine)).toBe(false);
    expect(Object.isFrozen(p)).toBe(false);
    expect(mine).toEqual(JSON.parse(JSON.stringify(sim.newGame(2))));
  });

  it('never freezes the inner objects of a value the caller froze only at the top', () => {
    const mine = JSON.parse(JSON.stringify(sim.newGame(2))) as GameState;
    Object.freeze(mine);
    const before = JSON.stringify(mine);
    const p = Object.freeze(plan({ shem: { task: 'fell', hex: map.forests[0]! } }));
    sim.resolveSeason(mine, p);
    sim.playerView(mine);
    sim.forecast(mine, p);
    sim.referenceTurn(mine);
    sim.checkOrder(mine, 'shem', { task: 'stay' });
    sim.pathTo(mine, map.home);
    sim.setDesign(mine, 'hull', { hull_length: 300 });
    const campaign = Object.freeze({ formatVersion: sim.FORMAT_VERSION, current: mine, seasonStart: mine, restorePoints: [mine] });
    sim.endSeason(campaign, plan());
    sim.changeDesign(campaign, 'hull', { hull_length: 300 });
    sim.restartSeason(campaign);
    sim.returnToYear(campaign, 1);
    sim.playerView(campaign);
    for (const inner of [mine.stock, mine.explored, mine.members, mine.members[0]!, mine.members[0]!.practice, mine.regions, mine.regions[0]!, mine.tools, mine.design, p.orders, campaign.restorePoints]) {
      expect(Object.isFrozen(inner)).toBe(false);
    }
    expect(JSON.stringify(mine)).toBe(before);
  });

  it('the path cache does not go stale for a state frozen only at the top', () => {
    const own = JSON.parse(JSON.stringify(game())) as { regions: { id: string; status: string }[] } & GameState;
    const mine = Object.freeze(own);
    const target = map.forests.find((f) => map.hexes[f]!.region === 'far_uplands')!;
    expect(sim.pathTo(mine, target)).not.toBeNull();
    for (const r of own.regions) if (!['home_valley', 'western_woods', 'far_uplands'].includes(r.id)) r.status = 'unsafe';
    expect(sim.pathTo(mine, target)).toBeNull();
  });

  it('every exported constant and id list is frozen all the way down; changing one throws', () => {
    const frozenThroughout = (value: unknown, path: string) => {
      if (value === null || typeof value !== 'object') return;
      expect(Object.isFrozen(value), path).toBe(true);
      for (const [k, v] of Object.entries(value)) frozenThroughout(v, `${path}.${k}`);
    };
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
    tryMutate(() => ((sim.DESIGN_PARAMETERS[1] as { commanded: number }).commanded = 250));
    tryMutate(() => (sim.DESIGN_PARAMETERS[1]!.options as number[]).push(275));
    tryMutate(() => ((sim.REFERENCE_DEFAULTS as { rest: boolean }).rest = false));
    tryMutate(() => (sim.MEMBERS as unknown as string[]).push('stranger'));
    tryMutate(() => ((sim.TASKS as unknown as string[])[0] = 'attack'));
    tryMutate(() => ((sim.MIGRATIONS as Record<number, unknown>)[2] = () => ({})));
    expect(sim.DESIGN_PARAMETERS[1]!.commanded).toBe(300);
    expect(sim.REFERENCE_DEFAULTS.rest).toBe(true);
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

  it('resolveSeason does not change the plan it was given', () => {
    const p = deepFreeze(plan({ shem: { task: 'fell', hex: map.forests[0]! } }, { focusSkill: 'felling_craft' }));
    const before = JSON.stringify(p);
    expect(sim.resolveSeason(game(), p).ok).toBe(true);
    expect(JSON.stringify(p)).toBe(before);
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

describe('the reference strategy reads only what the player sees', () => {
  it('ignores the hidden values (the season of the last visit is the player’s own memory)', () => {
    for (const name of ['early', 'midgame', 'late'] as const) {
      const state = sim.fixtureState(name);
      const other = patch(state, {
        seed: state.seed + 7,
        violence: 79,
        namedEvents: 0,
        unity: state.unity >= 90 ? state.unity - 1 : state.unity,
        preparedUntil: { ridicule: -1, violence: -1 },
        regions: state.regions.map((r) => (r.status === 'unsafe' ? { ...r, safeAfter: r.safeAfter + 9 } : r)),
      });
      expect(sim.referenceTurn(other)).toEqual(sim.referenceTurn(state));
    }
  });

  it('prepares for violence while a region is threatened or unsafe, otherwise for ridicule', () => {
    const at = patch(game(), { turn: 3 });
    expect(sim.referenceTurn(at).plan.prepareTopic).toBe('ridicule');
    expect(sim.referenceTurn(setRegion(at, 'river_bend', 'threatened')).plan.prepareTopic).toBe('violence');
  });
});

describe('the reference strategy’s options', () => {
  const fingerprint = (seed: number, options: Partial<sim.ReferenceOptions> = {}) => {
    let c = sim.newCampaign(seed);
    const plans = createHash('sha256');
    while (!c.current.complete && c.current.turn < 400) {
      plans.update(JSON.stringify(sim.referenceTurn(c.current, options)));
      const r = sim.referenceSeason(c, options);
      if (!r.ok) throw new Error(`seed ${seed} failed`);
      c = r.campaign;
    }
    return {
      turn: c.current.turn,
      plans: plans.digest('hex').slice(0, 16),
      state: createHash('sha256').update(JSON.stringify(c.current)).digest('hex').slice(0, 16),
    };
  };

  it('defaults give the 40 recorded campaigns (baseline regenerated in step 9: amounts times 1.2 and the entrance second, decisions 90 and 91)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      expect(fingerprint(seed, sim.REFERENCE_DEFAULTS), `seed ${seed}`).toEqual((baseline as Record<string, unknown>)[seed]);
    }
    // Forty full campaigns: a few seconds on a busy machine, so the default five-second limit is too tight.
  }, 60_000);

  const state = sim.fixtureState('midgame');
  const orders = (t: sim.ReferenceTurn) => Object.values(t.plan.orders);

  it('worship and rest can be switched off', () => {
    expect(sim.referenceTurn(state, { worship: false }).plan.worship).toBe('none');
    expect(sim.referenceTurn(state, { rest: false }).plan.rest).toBe(false);
  });

  it('warning: never, about once a year, or every season', () => {
    const due = patch(state, { lastWarnTurn: state.turn - 1, turn: state.turn - (state.turn % 4) + 1 });
    const settled = due.regions.every((r) => r.status === 'safe') ? due : patch(due, { regions: due.regions.map((r) => ({ ...r, status: 'safe' as const, safeAfter: -1 })) });
    const tasks = (o: Partial<sim.ReferenceOptions>) => orders(sim.referenceTurn(settled, o)).map((x) => x.task);
    expect(tasks({ warn: 'never' })).not.toContain('warn');
    expect(tasks({ warn: 'yearly' })).not.toContain('warn');
    expect(tasks({ warn: 'every_season' })).toContain('warn');
  });

  it('threatened regions can be entered, or everything kept inside protected regions', () => {
    const forest = map.forests.find((f) => map.hexes[f]!.region === 'southern_hills')!;
    const threatened = patch(setRegion(sim.fixtureState('early'), 'southern_hills', 'threatened'), {
      explored: sim.fixtureState('early').explored.map(() => 1),
    });
    const hexes = (o: Partial<sim.ReferenceOptions>) => orders(sim.referenceTurn(threatened, o)).flatMap((x) => (x.task === 'stay' ? [] : [x.hex]));
    expect(hexes({}).some((h) => map.hexes[h]!.region === 'southern_hills')).toBe(false);
    void forest;
    const inside = hexes({ protectedOnly: true });
    expect(inside.every((h) => map.protectedRegions.includes(map.hexes[h]!.region))).toBe(true);
    // With every protected forest felled and every other region threatened, only a careless player fells.
    const bare = patch(exploreAll(state), {
      timber: state.timber.map((t, i) => (map.protectedRegions.includes(map.hexes[i]!.region) ? 0 : t)),
      piles: [],
      stock: { ...state.stock, logs: 0, beams: 0 },
      regions: state.regions.map((r) => (map.protectedRegions.includes(r.id) ? r : { ...r, status: 'threatened' as const, safeAfter: -1 })),
    });
    const fell = (o: Partial<sim.ReferenceOptions>) => orders(sim.referenceTurn(bare, o)).filter((x) => x.task === 'fell').length;
    expect(fell({})).toBe(0);
    expect(fell({ avoidThreatened: false })).toBeGreaterThan(0);
  });

  it('food can be stored as soon as it is allowed or only after the last stage; farmers per field can change', () => {
    const storersIn = (s: GameState, o: Partial<sim.ReferenceOptions>) => orders(sim.referenceTurn(s, o)).filter((x) => x.task === 'store').length;
    // Section 9 (decision 51): before the compartments are built nobody stores, whatever the option.
    const early = patch(learn(state, 'food_drying'), { stock: { ...state.stock, larder: 40 } });
    for (const storeFood of ['final_phase', 'from_start', 'after_build'] as const) expect(storersIn(early, { storeFood }), storeFood).toBe(0);
    const late = sim.fixtureState('late');
    // A fallow season, so that nobody is needed on the fields.
    const store = patch(learn(late, 'food_drying'), { turn: late.turn - (late.turn % 4) + 3, stock: { ...late.stock, larder: 40, stores: 0 } });
    const storers = (o: Partial<sim.ReferenceOptions>) => storersIn(store, o);
    expect(storers({})).toBeGreaterThan(0);
    expect(storers({ storeFood: 'from_start' })).toBeGreaterThan(0);
    expect(storers({ storeFood: 'after_build' })).toBe(0);
    // A sowing season with little food left: the household needs more than one field.
    const sowing = patch(sim.fixtureState('early'), { turn: 12, stock: { ...sim.fixtureState('early').stock, larder: 10, stores: 0 } });
    const most = (o: Partial<sim.ReferenceOptions>) => {
      const perField = new Map<number, number>();
      for (const x of orders(sim.referenceTurn(sowing, o))) if (x.task === 'farm') perField.set(x.hex, (perField.get(x.hex) ?? 0) + 1);
      return { most: Math.max(...perField.values()), fields: perField.size };
    };
    expect(most({ farmers: -1 }).most).toBe(1);
    expect(most({}).most).toBeLessThanOrEqual(2);
    expect(most({ farmers: 1 }).most).toBeLessThanOrEqual(3);
    // H2 of the balance report: a smaller team per field plans more fields, by the crop its team gives.
    expect(most({ farmers: -1 }).fields).toBeGreaterThan(most({}).fields);
  });

  it('skills need not be chosen; the design can be set to its cheapest options', () => {
    expect(sim.referenceTurn(state, { learnSkills: false }).plan.focusSkill).toBeNull();
    const cheap = sim.referenceTurn(sim.newGame(1), { design: 'cheapest' }).design[0]!;
    expect(cheap).toEqual({ section: 'hull', values: { hull_material: 'any_wood', hull_length: 200, hull_width: 40, hull_height: 20 } });
    const commanded = sim.referenceTurn(sim.newGame(1)).design[0]!;
    expect(commanded.values).toEqual(Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === 'hull').map((p) => [p.id, p.commanded])));
  });

  it('can be called without options, as before', () => {
    expect(sim.referenceTurn(state)).toEqual(sim.referenceTurn(state, sim.REFERENCE_DEFAULTS));
  });
});

describe('tests that must fail when a rule is broken', () => {
  it('section 6: a skill is not learned one point early', () => {
    const base = patch(game(), { stock: { ...game().stock, logs: 100 } });
    const cost = SKILL_DEFS.carpentry.cost;
    const almost = resolveOk(patch(base, { skillPoints: { ...base.skillPoints, carpentry: cost - 2 } }), plan({ shem: { task: 'hew', hex: map.ark } }, { focusSkill: 'carpentry' }));
    expect(almost.state.learned).not.toContain('carpentry');
    expect(almost.state.skillPoints.carpentry).toBe(cost - 1);
  });

  it('section 11: each region’s threat draw uses its own index, whatever regions before it are not safe', () => {
    let threatened = 0;
    for (let seed = 1; seed <= 80; seed++) {
      let state = patch(game(seed), { violence: 70, namedEvents: 4 });
      state = setRegion(setRegion(state, 'northern_hills', 'unsafe', 50), 'upper_river', 'unsafe', 50);
      const r = sim.resolveSeason(state, plan());
      if (!r.ok) continue;
      REGIONS.forEach((id, k) => {
        if (['northern_hills', 'upper_river', 'home_valley', 'western_woods'].includes(id)) return;
        const weight = { southern_hills: 1, lower_river: 2, river_bend: 3, eastern_plain: 3, far_uplands: 3 }[id as string]!;
        const expected = draw(seed, 0, 'region_threat', k) < 0.7 * weight * 0.12;
        expect(r.state.regions[k]!.status).toBe(expected ? 'threatened' : 'safe');
        if (expected) threatened++;
      });
    }
    expect(threatened).toBeGreaterThan(5);
  });

  it('section 16: boil_tar comes before coat, and farm before store', () => {
    const coating = patch(learn(atStage(game(), 'coating'), 'tar_boiling', 'hull_coating'), { stock: { ...game().stock, rawTar: 50, pitch: 0 } });
    const coated = resolveOk(coating, plan({ japheth: { task: 'boil_tar', hex: map.ark }, shem: coat }));
    expect(coated.state.built.coating).toBeGreaterThan(0);
    const field = map.householdFields[0]!;
    const harvest = patch(learn(atStage(game(), 'coating'), 'field_care', 'food_drying'), {
      turn: 2,
      stock: { ...game().stock, larder: 0, stores: 100 },
      fields: game().fields.map((f) => (f.hex === field ? { ...f, sown: 20, tended: 20 } : f)),
    });
    const stored = resolveOk(harvest, plan({ shem: { task: 'farm', hex: field }, ham: { task: 'farm', hex: field }, japheth: { task: 'store', hex: map.home } }));
    expect(stored.report.find((r) => r.id === 'stored')!.params.food).toBeGreaterThan(0);
  });
});
