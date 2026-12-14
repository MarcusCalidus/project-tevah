import { describe, expect, it } from 'vitest';
import { getMap, rt, rtEngine } from '../../../src/sim/index.ts';
import type { RtAction, RtPoint, RtState } from '../../../src/sim/index.ts';
import { CAREFUL, internals, newMemory } from '../../../tools/campaign/rt-policy.ts';
import { LINE_SHARE, RULES, seasonWork } from '../../../tools/campaign/rt-rules.ts';

/*
 * The careful player's own rules, each on the smallest state that shows the fault it cures (balance passes 3 and 4,
 * 2026-12-08). The states are the game's start with a few values set, as a player would meet them later.
 */

const SEASON = rt.SEASON_TICKS;
const YEAR = 4 * SEASON;
const map = getMap();
const start = rtEngine.newRtGame(1);
/** The game's start with all land explored and rest days off, so that no coming home is on the calendar. */
const base: RtState = { ...start, explored: start.explored.map(() => 1), routine: { ...start.routine, rest: false } };
const sightOf = (state: RtState) => new internals.Sight(rtEngine.view(state));
/** `base` with the design as commanded (the careful player's own actions). */
const designed: RtState = internals.planDesign(rtEngine.view(base)).reduce((s: RtState, a) => {
  const done = rtEngine.act(s, a);
  return done.ok ? done.state : s;
}, base);

/**
 * The careful player asked as the driver asks it: with the failure if one is given, its actions carried out (the design
 * and the routine first), and asked again; the actions and the state after them.
 */
function decide(state: RtState, failure: { id: 'food_out'; params: Record<string, never> } | null = null): { actions: RtAction[]; now: RtState } {
  const policy = CAREFUL.make();
  let now = state;
  const actions: RtAction[] = [];
  for (let round = 0; round < 3; round++) {
    const first = round === 0;
    const at = now;
    const asked = policy({
      view: rtEngine.view(at),
      events: [],
      triggers: first ? (failure ? ['failure'] : ['season']) : [],
      checkOrder: (member, order) => rtEngine.checkOrder(at, member, order),
      failure: first ? failure : null,
    });
    actions.push(...asked);
    for (const a of asked) {
      const done = rtEngine.act(now, a);
      if (done.ok) now = done.state;
    }
  }
  return { actions, now };
}

/** The explored hex farthest from home by the ways, within a season's walk. */
function farHex(state: RtState): { hex: number; ticks: number } {
  const sight = sightOf(state);
  let best = { hex: -1, ticks: 0 };
  for (let hex = 0; hex < map.hexes.length; hex++) {
    const t = sight.ticks(hex, map.home);
    if (t !== null && t > best.ticks && t < SEASON) best = { hex, ticks: t };
  }
  return best;
}

describe('comfort after Lamech’s death is taken only if the food lasts until a crop sown after the stay', () => {
  // Year 11, the first tick of `harvest`; Lamech's death was told at the end of `growing`.
  const harvest = 10 * YEAR + 2 * SEASON;
  const offered: RtState = { ...base, tick: harvest, lamechDeathSeason: harvest / SEASON - 1, stock: { ...base.stock, larder: 75, stores: 0 } };

  it('with everybody at home the stay ends as `sowing` begins, and the larder feeds the household until that crop', () => {
    expect(internals.planComfort(sightOf(offered))).toEqual([{ type: 'comfort' }]);
  });

  it('with somebody far off the stay runs into `sowing`, the crop is a year later, and the same larder is not enough', () => {
    const far = farHex(offered);
    expect(far.ticks).toBeGreaterThan(SEASON / 2);
    const away: RtState = { ...offered, members: offered.members.map((m, i) => (i === 7 ? { ...m, where: { kind: 'place', hex: far.hex } } : m)) };
    expect(internals.planComfort(sightOf(away))).toEqual([]);
  });

  // Decision 203 (step 22g): a storekeeper carries food from the larder to the ark. The load is the household's food (it
  // goes into the stores, or back into the larder when the family is called home), and the game's forecast counts it as
  // still in the larder. Left out, the comfort was refused on seed 2 at tick 82200 (larder 69, 19.5 in a storekeeper's
  // hands), where it had been taken before the storekeeper walked. Here the compartments are finished and checked and
  // `food_drying` is learned, so that food may go into the ark; she stands at home with the load she has just taken up
  // (anybody away from home would make the stay run into `sowing`).
  it('food a storekeeper carries to the ark counts as in the larder: 45 in it and a load of 30 in her hands is the same 75', () => {
    const stages = rtEngine.view(designed).stages;
    const storing: RtState = {
      ...designed,
      tick: offered.tick,
      lamechDeathSeason: offered.lamechDeathSeason,
      built: Object.fromEntries(stages.map((s) => [s.stage, s.stage === 'window' || s.stage === 'coating' ? 0 : (s.amount ?? 0)])) as RtState['built'],
      passed: ['hull', 'door', 'decks', 'compartments'],
      learned: [...designed.learned, 'food_drying', 'carpentry'],
      routine: { ...designed.routine, rest: false },
      stock: { ...designed.stock, larder: 45, stores: 0 },
    };
    const carrying: RtState = {
      ...storing,
      members: storing.members.map((m) => (m.id === 'ham_wife' ? { ...m, role: 'storekeeper', where: { kind: 'place', hex: map.home }, load: { cargo: 'food', amount: 30 }, job: { ...m.job, field: -1 } } : m)),
    };
    expect(internals.planComfort(sightOf({ ...storing, stock: { ...storing.stock, larder: 75 } }))).toEqual([{ type: 'comfort' }]);
    expect(internals.planComfort(sightOf(carrying))).toEqual([{ type: 'comfort' }]);
    // The larder alone is not enough: the load is what makes it last.
    expect(internals.planComfort(sightOf(storing))).toEqual([]);
  });
});

describe('after a return to the middle of a farming year, the farmers stay on the fields that are sown', () => {
  // Year 5, the first tick of `growing`. The field that the plan from the year's start would take last was sown, and
  // its farmer stands there: the player has just come back here after a `food_out`.
  const growing = 4 * YEAR + SEASON;
  const at: RtState = { ...base, tick: growing };
  const points = internals.fieldPoints(sightOf(at));
  const fromStart = internals.planFarming(sightOf(at), newMemory(), true).map((p) => p.hex);
  const sown = [...points.keys()].find((hex) => !fromStart.includes(hex)) as number;
  const point = points.get(sown) as RtPoint;
  const state: RtState = {
    ...at,
    fields: at.fields.map((f) => (f.hex === sown ? { ...f, sown: 15 } : f)),
    members: at.members.map((m) => (m.id === 'shem' ? { ...m, role: 'farmer', zone: point, where: { kind: 'place', hex: sown } } : m)),
  };

  it('the field sown is one a plan from the year’s start leaves out', () => {
    expect(sown).toBeDefined();
    expect(fromStart).not.toContain(sown);
  });

  it('its farmer is neither given another role nor moved to another field', () => {
    // As the driver does: the policy is asked with the failure, its actions are carried out (the design and the routine
    // first), and it is asked again.
    const { actions, now } = decide(state, { id: 'food_out', params: {} });
    expect(actions.filter((a) => (a.type === 'set_role' || a.type === 'set_zone') && a.member === 'shem')).toEqual([]);
    expect(now.members.find((m) => m.id === 'shem')?.zone).toEqual(point);
  });
});

describe('the stores are filled over the years the rest of the build takes, not in one year', () => {
  // Year 35, the first tick of `fallow`: every timber stage up to the compartments finished and checked, food may go
  // into the ark, the stores empty; the coating with `coated` of its pitch done and `pitch` boiled.
  const stages = rtEngine.view(designed).stages;
  const at = (coated: number, pitch: number): RtState => ({
    ...designed,
    tick: 34 * YEAR + 3 * SEASON,
    built: Object.fromEntries(stages.map((s) => [s.stage, s.stage === 'window' ? 0 : s.stage === 'coating' ? coated : (s.amount ?? 0)])) as RtState['built'],
    passed: ['hull', 'door', 'decks', 'compartments'],
    learned: [...designed.learned, 'food_drying', 'tar_boiling', 'carpentry', 'hull_coating'],
    stock: { ...designed.stock, larder: 100, stores: 0, pitch },
  });
  const farmers = (state: RtState) => internals.planFarming(sightOf(state), newMemory(), false).reduce((a, p) => a + p.farmers, 0);

  it('with the whole coating ahead, years of build are left and fewer members farm', () => {
    const early = at(0, 0);
    const late = at(470, 10);
    expect(internals.buildYearsLeft(sightOf(early))).toBeGreaterThan(2);
    expect(internals.buildYearsLeft(sightOf(late))).toBe(1);
    expect(farmers(early)).toBeLessThan(farmers(late));
  });
});

describe('while pitch workers are planned, one hauler has a zone at the tar pit', () => {
  // Year 10, the first tick of `growing`: the tar is known, the coating still needs all its pitch, nothing is boiled.
  // Carpentry is not learned, so that there is no joiners' line and a member is left for a second hauler.
  const state: RtState = { ...designed, tick: 9 * YEAR + SEASON, learned: [...designed.learned, 'tar_boiling'] };
  const pit = internals.choosePit(sightOf(state)) as number;

  it('the pit is known and safe', () => {
    expect(pit).not.toBeNull();
  });

  it('pitch workers are planned and exactly one hauler is zoned at the pit', () => {
    const { now } = decide(state);
    expect(now.members.some((m) => m.role === 'pitch_worker')).toBe(true);
    const zoned = now.members.filter((m) => m.role === 'hauler' && m.zone !== null);
    expect(zoned.map((m) => m.zone)).toEqual([rt.centreOf(pit)]);
  });

  it('raw tar on a pile at another pit that can be reached: the hauler’s zone is there', () => {
    const sight = sightOf(state);
    const other = map.tarpits.find((h) => h !== pit && sight.safe(h) && sight.roundTrip(h) !== null) as number;
    expect(other).toBeDefined();
    const piled: RtState = { ...state, piles: [{ hex: other, logs: 0, rawTar: 60 }] };
    const zoned = decide(piled).now.members.filter((m) => m.role === 'hauler' && m.zone !== null);
    expect(zoned.map((m) => m.zone)).toEqual([rt.centreOf(other)]);
  });

  it('raw tar a carrier laid down on the way, where it can be fetched: the hauler’s zone is there', () => {
    const sight = sightOf(state);
    const way = map.hexes.findIndex((x, h) => x.region === 'home_valley' && !map.tarpits.includes(h) && h !== map.ark && h !== map.home && sight.roundTrip(h) !== null);
    const piled: RtState = { ...state, piles: [{ hex: way, logs: 0, rawTar: 40 }] };
    const zoned = decide(piled).now.members.filter((m) => m.role === 'hauler' && m.zone !== null);
    expect(zoned.map((m) => m.zone)).toEqual([rt.centreOf(way)]);
  });

  it('raw tar on a pile in land that is not safe is not counted as gathered', () => {
    const sight = sightOf(state);
    const other = map.tarpits.find((h) => h !== pit && sight.safe(h) && sight.roundTrip(h) !== null && map.hexes[h]?.region !== map.hexes[pit]?.region) as number;
    const region = map.hexes[other]?.region;
    const piled: RtState = { ...state, piles: [{ hex: other, logs: 0, rawTar: 60 }] };
    const cut: RtState = { ...piled, regions: piled.regions.map((r) => (r.id === region ? { ...r, status: 'unsafe' } : r)) };
    const gather = (s: RtState) => internals.workLeft(sightOf(s), 1, null, null).work.tar_gatherer ?? 0;
    expect(gather(piled)).toBeLessThan(gather(state));
    expect(gather(cut)).toBeCloseTo(gather(state), 6);
  });

  it('with no pitch left to boil, no hauler keeps a zone', () => {
    const { now } = decide(state);
    const coated: RtState = { ...now, stock: { ...now.stock, pitch: 480 } };
    const after = decide(coated).now;
    expect(after.members.filter((m) => m.role === 'hauler' && m.zone !== null)).toEqual([]);
  });
});

describe('the fellers move on while their wood still has body', () => {
  // The fellers' wood is the forest nearest the building ground; one feller fells a season's work (15 logs) a season.
  const sight0 = sightOf(base);
  const nearest = [...map.forests].filter((h) => sight0.ticks(map.ark, h) !== null).sort((a, b) => (sight0.ticks(map.ark, a) ?? 0) - (sight0.ticks(map.ark, b) ?? 0))[0] as number;
  const current = rt.centreOf(nearest);
  const season = internals.seasonFelling(1);
  /** `base` with the current wood's land holding `logs` in all, spread evenly. */
  const holding = (logs: number): RtState => {
    const land = internals.woodLand(sightOf(base), current);
    return { ...base, timber: base.timber.map((t, h) => (land.includes(h) ? logs / land.length : t)) };
  };

  it('a wood with two seasons of felling left is left for one that holds a year’s', () => {
    expect(internals.chooseWood(sightOf(holding(2 * season)), current, 1)).not.toEqual(current);
  });

  it('a wood that holds a year’s felling is kept', () => {
    expect(internals.chooseWood(sightOf(holding(5 * season)), current, 1)).toEqual(current);
  });
});

describe('the share-out counts each line at what a member of it brings (LINE_SHARE, the bench)', () => {
  it('fellers and hewers: the logs still to fell and hew over a season’s work times the bench’s share', () => {
    const view = rtEngine.view(designed);
    const beams = view.stages.filter((s) => s.material === 'beams').reduce((a, s) => a + (s.amount ?? 0) - s.built, 0);
    const work = internals.workLeft(sightOf(designed), 1, null, null).work;
    expect(work.hewer).toBeCloseTo(beams / (seasonWork('hew') * RULES.HEW_FACTOR * LINE_SHARE.hewer), 6);
    expect(work.feller).toBeCloseTo(beams / (seasonWork('fell') * RULES.FELL_FACTOR * LINE_SHARE.feller), 6);
  });
});
