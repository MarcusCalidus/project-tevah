import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserializeCampaign, serializeCampaign } from '../../../../src/sim/campaign.ts';
import type { Campaign } from '../../../../src/sim/campaign.ts';
import { COMING_HOME_SEASONS, RT_TICK_LIMIT, SEASON_TICKS, TALK_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { distance, neighbours } from '../../../../src/sim/hex.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { checkRole } from '../../../../src/sim/rt/act.ts';
import { actCampaign, returnTo, returnYears, rtCampaignFromState, tickCampaign } from '../../../../src/sim/rt/campaign.ts';
import type { RtCampaign } from '../../../../src/sim/rt/campaign.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { comfortPossible } from '../../../../src/sim/rt/routine.ts';
import { loadRtCampaign, serializeRtCampaign } from '../../../../src/sim/rt/saves.ts';
import type { RtAction, RtState } from '../../../../src/sim/rt/types.ts';
import { invalidRtStateField } from '../../../../src/sim/rt/validate.ts';
import { fittingLand } from '../../../../src/sim/rt/zones.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import type { GameState } from '../../../../src/sim/types.ts';
import { allExplored, asInPlay, careful, fedGame, withRegions } from './helpers.ts';

/*
 * Step 21, rules section 18 (decision 175): saved campaigns in real time (format 6), and the saves of
 * the season engine carried over. The two saves read here are the real ones of the season engine's
 * tests: format 3 (seed 5, turn 22) and format 4 (seed 7, complete).
 */

// A save as plain JSON, to be edited by hand.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const SAVE_3 = readFileSync(new URL('../saves/format3-seed5-turn22.json', import.meta.url), 'utf8');
const SAVE_4 = readFileSync(new URL('../saves/format4-seed7-complete.json', import.meta.url), 'utf8');
const map = getMap();

function load(text: string): { campaign: RtCampaign; carriedOver: boolean } {
  const r = loadRtCampaign(text);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r;
}

function seasonEngine(text: string): Campaign {
  const r = deserializeCampaign(text);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.campaign;
}

/** A campaign with an action of the player carried out; throws on a refusal. */
function acted(c: RtCampaign, a: RtAction): RtCampaign {
  const r = actCampaign(c, a);
  if (!r.ok) throw new Error(`${a.type}: ${r.reason}`);
  return r.campaign;
}

/** Every state of a campaign in real time. */
const statesOf = (c: RtCampaign): RtState[] => [c.current, ...c.seasonStarts, ...c.yearStarts];

/** What every carried state keeps as it was, by field (rules section 18). */
function expectCarried(rt: RtState, g: GameState): void {
  expect(rt.tick).toBe(g.turn * SEASON_TICKS);
  for (const key of ['seed', 'complete', 'stock', 'tools', 'piles', 'timber', 'explored', 'violence', 'namedEvents', 'unity', 'worshipNeglect', 'restNeglect', 'disagreement', 'smithOfferTold', 'skillPoints', 'learned', 'design', 'passed', 'built', 'recentBuilt', 'lastEvents'] as const) {
    expect(rt[key], key).toEqual(g[key]);
  }
  expect(rt.fields).toEqual(g.fields.map((f) => ({ ...f, reaped: 0, bundled: 0 })));
  expect(rt.members.map((m) => m.practice)).toEqual(g.members.map((m) => m.practice));
  for (const m of rt.members) expect(m).toMatchObject({ where: { kind: 'place', hex: map.home }, role: null, zone: null, load: null, order: null, doing: 'idle', why: 'no_role', recall: null, consent: [] });
  expect(rt.lamechDeathSeason).toBe(g.lamechDeathTurn);
  expect(rt.lastWarnSeason).toBe(g.lastWarnTurn);
  expect(rt.routine).toMatchObject({ rotation: [], rest: true, stay: 'none', worshipKept: false, restKept: null, topic: g.nextTopic });
  expect(rt.focus).toBeNull();
  for (const [k, r] of g.regions.entries()) {
    const now = rt.regions[k];
    expect(now?.status).toBe(r.status);
    expect(now?.changeAt).toBe(r.status === 'unsafe' ? r.safeAfter : r.status === 'threatened' ? g.turn + 1 : -1);
  }
  expect(rt.alerts).toEqual(g.regions.filter((r) => r.status === 'threatened').map((r) => ({ region: r.id, members: [] })));
  expect(invalidRtStateField(rt)).toBeNull();
}

describe('rules section 18: a save of the season engine is carried over (decision 175)', () => {
  it('carries a real format-3 save (seed 5, turn 22) over, every yearly restore point with it, each value as the season engine reads it', () => {
    const { campaign, carriedOver } = load(SAVE_3);
    const old = seasonEngine(SAVE_3);
    expect(carriedOver).toBe(true);
    expect(campaign.formatVersion).toBe(6);
    expectCarried(campaign.current, old.current);
    expectCarried(campaign.seasonStarts[0] as RtState, old.seasonStart);
    expect(campaign.seasonStarts).toHaveLength(1);
    expect(campaign.yearStarts).toHaveLength(old.restorePoints.length);
    for (const [k, g] of old.restorePoints.entries()) expectCarried(campaign.yearStarts[k] as RtState, g);
    expect(returnYears(campaign)).toEqual([1, 2, 3, 4, 5, 6]);
    // This save in particular: the lower river threatened (its whole window anew), the upper river unsafe
    // until the end of season 23, the disagreement open, prepared for violence two seasons more (24 of
    // forty-eight), the last evening `retell`, the next coming home the calendar's season 23.
    const s = campaign.current;
    expect(s.tick).toBe(22 * SEASON_TICKS);
    expect(s.regions.find((r) => r.id === 'lower_river')).toEqual({ id: 'lower_river', status: 'threatened', changeAt: 23, named: false });
    expect(s.regions.find((r) => r.id === 'upper_river')).toEqual({ id: 'upper_river', status: 'unsafe', changeAt: 23, named: false });
    expect(s.disagreement).toEqual({ a: 'shem', b: 'ham', variant: 2 });
    expect(s.preparedUntil).toEqual({ ridicule: 7, violence: 45 });
    expect(view(s).prepared).toEqual({ ridicule: false, violence: true });
    expect(s.routine).toMatchObject({ last: { format: 'retell', topic: null }, dueSeason: 23 });
    // The roles suggested, from the last report: each could be given as it is.
    expect(campaign.suggested.map((x) => [x.member, x.role])).toEqual([
      ['noah', 'feller'],
      ['noah_wife', 'farmer'],
      ['shem', 'farmer'],
      ['shem_wife', 'hewer'],
      ['ham', 'hewer'],
      ['ham_wife', 'hauler'],
      ['japheth', 'hewer'],
      ['japheth_wife', 'hewer'],
    ]);
    for (const x of campaign.suggested) expect(checkRole(s, x.member, x.role, x.zone)).toEqual({ ok: true, notes: [], consentFor: [] });
    // The save itself is not changed, and the old text reads as before.
    expect(SAVE_3).toBe(readFileSync(new URL('../saves/format3-seed5-turn22.json', import.meta.url), 'utf8'));
  });

  it('plays on from the carried-over format-3 save: it fails by its own history, and from the offered start of year 6 the campaign runs five years', () => {
    // The save stands at the start of a harvest (season 22) with 13.6 food in the larder and one field
    // sown, re-seated in format 4 farther from home than a walk there and back in one season. Played on
    // with the suggested roles, the entrance set, the disagreement talked through and rest days off
    // (so that the farmers reap the far field before the calendar's coming home), it reaps 19.5: not
    // enough for four meals before the next harvest. The larder runs out at the end of season 25
    // (measured; see the report of step 21), and the panel offers the start of this year and of year 6.
    // Decision 192 (a season of 600 ticks, walking as it was): the walks to the far field cost half as
    // much of a season, and the larder no longer runs out; with no evening arranged and rest days off,
    // unity is lost at the end of season 29 instead (measured), and the panel offers the start of year 8
    // and of year 7. The larder's lowest value on the way: 13.55 with the balance of step 22b and the
    // lines of decision 193; since balance pass 4 (farming at tier 1's rate) 5.00, as it was with
    // decision 192 alone (measured). It does not run out.
    const { campaign } = load(SAVE_3);
    let c = campaign;
    for (const a of [
      ...campaign.suggested.map((x): RtAction => ({ type: 'set_role', member: x.member, role: x.role, zone: x.zone })),
      { type: 'set_design', section: 'door', values: { door_position: 'side' } },
      { type: 'talk' },
      { type: 'set_rest', on: false },
    ] as RtAction[]) c = acted(c, a);
    // The first action cleared the suggestions.
    expect(c.suggested).toEqual([]);
    for (const m of c.current.members) expect(m.role).not.toBeNull();
    let lowestBefore = Infinity;
    let failed: Extract<ReturnType<typeof tickCampaign>, { failure: unknown }> | null = null;
    while (!failed) {
      c = { ...c, current: careful(c.current) };
      const r = tickCampaign(c);
      if (!r.ok && 'failure' in r) failed = r;
      else if (!r.ok) throw new Error('refused');
      else c = r.campaign;
      lowestBefore = Math.min(lowestBefore, c.current.stock.larder);
      expect(c.current.tick).toBeLessThan(32 * SEASON_TICKS);
    }
    expect(c.current.tick).toBe(30 * SEASON_TICKS - 1);
    expect(failed.failure.id).toBe('unity_lost');
    expect(lowestBefore).toBeCloseTo(4.998, 3);
    expect(failed.campaign.current.tick).toBe(29 * SEASON_TICKS);
    expect(failed.offers).toEqual([
      { kind: 'year', year: 8 },
      { kind: 'year', year: 7 },
    ]);
    // Back at the start of year 6 (a carried restore point: turn 20, `sowing`). Until step 22b the
    // larder was filled here, as in step 20's twenty-year run, because the household of this save could
    // not feed itself in real time (the farmers' walks between far fields and the calendar's comings
    // home both cost a season's work; see the report of step 21). Since decision 192, the balance of
    // step 22b and decision 193 it feeds itself under this careful play: the larder is left as it was
    // (33.6 at the start of year 6), its lowest value is 13.55 (measured), and five years show that the
    // carried campaign runs on, with its routine, its regions and its restore points.
    let y = returnTo(failed.campaign, { kind: 'year', year: 6 }) as RtCampaign;
    expect(y.current.tick).toBe(20 * SEASON_TICKS);
    expect(y.yearStarts).toHaveLength(6);
    let lowest = Infinity;
    const frameThen = y.current.built.frame;
    // The nearest explored wood: a feller far away would keep the whole family waiting at each coming home.
    const wood = map.forests
      .filter((h) => y.current.explored[h] === 1 && map.hexes[h]?.region === 'home_valley' && (y.current.timber[h] ?? 0) > 0)
      .sort((p, q) => distance(p, map.home) - distance(q, map.home) || p - q)[0] as number;
    for (const a of [
      { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood) },
      { type: 'set_role', member: 'noah_wife', role: 'farmer' },
      { type: 'set_role', member: 'shem', role: 'farmer' },
      { type: 'set_role', member: 'shem_wife', role: 'farmer' },
      { type: 'set_role', member: 'ham', role: 'hauler' },
      { type: 'set_role', member: 'ham_wife', role: 'farmer' },
      { type: 'set_role', member: 'japheth', role: 'joiner' },
      { type: 'set_role', member: 'japheth_wife', role: 'farmer' },
      { type: 'set_design', section: 'door', values: { door_position: 'side' } },
    ] as RtAction[]) y = acted(y, a);
    const end = y.current.tick + 20 * SEASON_TICKS;
    while (y.current.tick < end) {
      if (y.current.tick === 23 * SEASON_TICKS) y = acted(y, { type: 'set_worship', rotation: [{ format: 'account', topic: null }, { format: 'prayer', topic: null }] });
      if (y.current.disagreement && y.current.talk === null) y = acted(y, { type: 'talk' });
      y = { ...y, current: careful(y.current) };
      const r = tickCampaign(y);
      if (!r.ok) throw new Error(`at ${y.current.tick}: ${JSON.stringify('failure' in r ? r.failure : r.refusal)}`);
      y = r.campaign;
      lowest = Math.min(lowest, y.current.stock.larder);
    }
    expect(y.current.tick).toBe(40 * SEASON_TICKS);
    expect(lowest).toBeGreaterThan(10);
    expect(y.current.built.frame).toBeGreaterThan(frameThen);
    expect(returnYears(y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    // Every state the campaign holds is one the strict check of a save accepts.
    for (const s of statesOf(y)) expect(invalidRtStateField(s)).toBeNull();
  });

  it('carries a real format-4 save of a complete campaign over: complete stays complete, no tick, every year can be returned to', () => {
    const { campaign } = load(SAVE_4);
    const old = seasonEngine(SAVE_4);
    expect(campaign.current.complete).toBe(true);
    expectCarried(campaign.current, old.current);
    expect(campaign.yearStarts).toHaveLength(36);
    expect(tickCampaign(campaign)).toMatchObject({ ok: false, refusal: 'campaign_complete' });
    // Written in format 6, it reads back: complete, as a campaign can be.
    const again = loadRtCampaign(serializeRtCampaign(campaign));
    expect(again.ok && again.campaign).toEqual(campaign);
    const back = returnTo(campaign, { kind: 'year', year: 30 });
    expect(back?.current.complete).toBe(false);
    expect(back?.current.tick).toBe(29 * 4 * SEASON_TICKS);
    expect(back && tickCampaign(back).ok).toBe(true);
  });

  it('carries a format-5 save made here over: mid-game, a threatened region, a disagreement, worn tools, prepared, Lamech’s death, a warning, and the roles of the last report', () => {
    const base = seasonEngine(SAVE_3);
    const g = base.current;
    const homeWood = map.forests.find((h) => g.explored[h] === 1 && map.hexes[h]?.region === 'home_valley' && (g.timber[h] ?? 0) > 0) as number;
    const riverWood = map.forests.find((h) => g.explored[h] === 1 && (g.timber[h] ?? 0) > 0 && fittingLand(g, 'wood', centreOf(h)).every((k) => map.hexes[k]?.region === 'lower_river'));
    const current: GameState = {
      ...g,
      tools: { felling: 40, shaping: 20 },
      preparedUntil: { ridicule: 22, violence: -1 },
      lastWorship: 'prepare',
      lamechDeathTurn: 21,
      lastWarnTurn: 21,
      worshipNeglect: 2,
      restNeglect: 1,
      lastReport: [
        { id: 'warned', params: { member: 'noah', hex: map.settlements[0] as number } },
        { id: 'felled', params: { member: 'noah', hex: homeWood, logs: 4 } },
        { id: 'felled', params: { member: 'shem', hex: riverWood ?? homeWood, logs: 4 } },
        { id: 'hauled', params: { member: 'ham', hex: homeWood, cargo: 'logs', amount: 3 } },
        { id: 'sown', params: { member: 'ham_wife', hex: map.fields[0] as number, amount: 3 } },
        { id: 'coated', params: { member: 'japheth', pitch: 1 } },
        { id: 'stayed', params: { member: 'japheth_wife' } },
      ],
    };
    const text = serializeCampaign({ ...base, current, seasonStart: current });
    expect((JSON.parse(text) as Json).formatVersion).toBe(5);
    const { campaign, carriedOver } = load(text);
    expect(carriedOver).toBe(true);
    const s = campaign.current;
    expectCarried(s, current);
    expect(s.tools).toEqual({ felling: 40, shaping: 20 });
    expect(view(s).tools).toEqual({ felling: 'worn', shaping: 'blunt' });
    // One season of four left becomes twelve of forty-eight; the last evening was `prepare`, for ridicule.
    expect(s.preparedUntil).toEqual({ ridicule: 22 + 12 - 1, violence: -1 });
    expect(s.routine.last).toEqual({ format: 'prepare', topic: 'ridicule' });
    expect(comfortPossible(s)).toBe(true);
    expect(s.lastWarnSeason).toBe(21);
    expect(s.worshipNeglect).toBe(2);
    expect(s.alerts).toEqual([{ region: 'lower_river', members: [] }]);
    // A warning and a stay suggest nothing; a wood in the threatened region needs a yes, so it is not suggested.
    const suggested = Object.fromEntries(campaign.suggested.map((x) => [x.member, x]));
    expect(suggested.noah).toEqual({ member: 'noah', role: 'feller', zone: centreOf(homeWood) });
    expect(suggested.ham).toEqual({ member: 'ham', role: 'hauler', zone: null });
    expect(suggested.ham_wife).toEqual({ member: 'ham_wife', role: 'farmer', zone: null });
    expect(suggested.japheth?.role).toBe(checkRole(s, 'japheth', 'pitch_worker', null).ok ? 'pitch_worker' : undefined);
    expect(suggested.japheth_wife).toBeUndefined();
    if (riverWood !== undefined) expect(suggested.shem).toBeUndefined();
    // It plays on: the first tick passes.
    expect(tickCampaign(campaign).ok).toBe(true);
  });
});

describe('rules section 18: format 6', () => {
  /** A campaign in the middle of things: an alert up, a member given a yes, a member recalled, an errand, loads carried. */
  function midGame(): RtCampaign {
    const s0 = allExplored(fedGame(3, 1e6));
    let c = rtCampaignFromState(asInPlay(patchAlerts(withRegions(s0, { river_bend: 'threatened' }))));
    const wood = map.forests.find((h) => map.hexes[h]?.region === 'river_bend') as number;
    const home = map.forests.find((h) => map.hexes[h]?.region === 'home_valley') as number;
    const actions: RtAction[] = [
      { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(wood), confirmed: true },
      { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(home) },
      { type: 'set_role', member: 'ham', role: 'hauler' },
      { type: 'order', member: 'japheth', order: { kind: 'explore', ...centreOf(map.home) } },
    ];
    for (const a of actions) c = acted(c, a);
    // Into the second season (400 ticks with a season of 300 ticks; decision 192).
    for (let k = 0; k < SEASON_TICKS + 100; k++) {
      const r = tickCampaign(c);
      if (!r.ok) throw new Error(JSON.stringify(r));
      c = r.campaign;
    }
    return acted(c, { type: 'recall', members: ['noah'] });
  }



  /** The test's threatened region with its open alert. */
  const patchAlerts = (s: RtState): RtState => ({ ...s, alerts: [{ region: 'river_bend', members: ['shem'] }] });

  it('writes a campaign as text that reads back to the same campaign and the same text', () => {
    const c = midGame();
    expect(c.current.members.find((m) => m.id === 'shem')?.consent).toEqual(['river_bend']);
    expect(c.current.members.find((m) => m.id === 'noah')?.recall).not.toBeNull();
    const text = serializeRtCampaign(c);
    const { campaign, carriedOver } = load(text);
    expect(carriedOver).toBe(false);
    expect(campaign).toEqual(c);
    expect(serializeRtCampaign(campaign)).toBe(text);
    expect(Object.isFrozen(campaign.current.members[0])).toBe(true);
  });

  it('refuses a wrong field with its path, an unknown field, an unknown format, and restore points out of place', () => {
    const text = serializeRtCampaign(midGame());
    const edit = (change: (d: Json) => void): ReturnType<typeof loadRtCampaign> => {
      const d = JSON.parse(text) as Json;
      change(d);
      return loadRtCampaign(JSON.stringify(d));
    };
    const refused = (change: (d: Json) => void) => {
      const r = edit(change);
      return r.ok ? null : [r.reason, r.field];
    };
    expect(refused((d) => (d.current.members[2].where = { kind: 'way', from: 0, to: 1, mm: -1 }))).toEqual(['invalid_state', 'current.members[2].where.mm']);
    expect(refused((d) => (d.current.members[1].consent = ['atlantis']))).toEqual(['invalid_state', 'current.members[1].consent']);
    expect(refused((d) => (d.current.members[0].recall = { from: [], why: 'x' }))).toEqual(['invalid_state', 'current.members[0].recall.why']);
    expect(refused((d) => (d.current.alerts = [{ region: 'river_bend', members: ['shem', 'shem'] }]))).toEqual(['invalid_state', 'current.alerts[0].members']);
    expect(refused((d) => (d.current.routine.stay = 'away'))).toEqual(['invalid_state', 'current.routine.stay']);
    expect(refused((d) => (d.current.regions[3].changeAt = -2))).toEqual(['invalid_state', 'current.regions[3].changeAt']);
    expect(refused((d) => (d.current.extra = 1))).toEqual(['invalid_state', 'current.extra']);
    expect(refused((d) => delete d.current.alerts)).toEqual(['invalid_state', 'current.alerts']);
    expect(refused((d) => (d.seasonStarts[0].unity = 101))).toEqual(['invalid_state', 'seasonStarts[0].unity']);
    expect(refused((d) => (d.yearStarts[0].members[3].job.field = -2))).toEqual(['invalid_state', 'yearStarts[0].members[3].job.field']);
    expect(refused((d) => (d.extra = 1))).toEqual(['invalid', 'extra']);
    expect(refused((d) => (d.suggested = [{ member: 'noah', role: 'fighter', zone: null }]))).toEqual(['invalid', 'suggested[0]']);
    expect(refused((d) => (d.seasonStarts = []))).toEqual(['invalid', 'seasonStarts']);
    expect(refused((d) => (d.seasonStarts[0].tick += 1))).toEqual(['invalid_state', 'seasonStarts[0].tick']);
    expect(refused((d) => (d.yearStarts[0].seed += 1))).toEqual(['invalid_state', 'yearStarts[0].tick']);
    expect(refused((d) => (d.formatVersion = 7))).toEqual(['unknown_version', null]);
    expect(refused((d) => (d.formatVersion = '6'))).toEqual(['invalid', 'formatVersion']);
    expect(loadRtCampaign('{')).toEqual({ ok: false, reason: 'invalid', field: null });
    expect(loadRtCampaign('[]')).toEqual({ ok: false, reason: 'invalid', field: null });
    // An old save that the season engine refuses is refused as it refuses it.
    const broken = JSON.parse(SAVE_3) as Json;
    broken.current.unity = 'high';
    const old = deserializeCampaign(JSON.stringify(broken));
    expect(old.ok).toBe(false);
    expect(loadRtCampaign(JSON.stringify(broken))).toEqual(old);
    // Unchanged, it reads.
    expect(edit(() => {}).ok).toBe(true);
  });

  it('refuses what cannot be (the review of step 21, points 3 and 4): water where someone stands or walks to, a tick no campaign reaches, and states well formed but impossible', () => {
    const c = midGame();
    const text = serializeRtCampaign(c);
    const refused = (change: (d: Json) => void): (string | null)[] | null => {
      const d = JSON.parse(text) as Json;
      change(d);
      const r = loadRtCampaign(JSON.stringify(d));
      return r.ok ? null : [r.reason, r.field];
    };
    const land = (h: number): boolean => map.hexes[h]?.terrain !== 'water';
    const water = map.hexes.findIndex((h) => h.terrain === 'water');
    const shore = neighbours(water).find(land) as number;
    const [a, b] = [map.forests[0] as number, neighbours(map.forests[0] as number).find(land) as number];
    const far = map.forests.find((h) => distance(h, b) > 3) as number;
    expect(map.fields.includes(a)).toBe(false);
    const errand = { order: { kind: 'explore', ...centreOf(map.home) }, stage: 'going', waits: null, target: map.home, until: -1, consent: [] };
    const season = Math.floor(c.current.tick / SEASON_TICKS);
    const bend = c.current.regions.findIndex((r) => r.id === 'river_bend');
    expect(c.current.regions[bend]?.status).toBe('threatened');
    expect(c.current.routine.stay).toBe('none');
    expect(c.current.talk).toBeNull();

    // Point 3: every hex someone stands on or walks to is land.
    expect(refused((d) => (d.current.members[2].where = { kind: 'place', hex: water }))).toEqual(['invalid_state', 'current.members[2].where.hex']);
    expect(refused((d) => (d.current.members[2].where = { kind: 'way', from: water, to: shore, mm: 0 }))).toEqual(['invalid_state', 'current.members[2].where.from']);
    expect(refused((d) => (d.current.members[2].where = { kind: 'way', from: shore, to: water, mm: 0 }))).toEqual(['invalid_state', 'current.members[2].where.to']);
    expect(refused((d) => Object.assign(d.current.members[2], { where: { kind: 'way', from: a, to: b, mm: 0 }, route: [water] }))).toEqual(['invalid_state', 'current.members[2].route[0]']);
    expect(refused((d) => (d.current.piles[0].hex = water))).toEqual(['invalid_state', 'current.piles[0].hex']);
    expect(refused((d) => (d.current.members[0].job.claim = { hex: water, cargo: 'logs', amount: 1 }))).toEqual(['invalid_state', 'current.members[0].job.claim.hex']);
    expect(refused((d) => (d.current.members[0].job.field = a))).toEqual(['invalid_state', 'current.members[0].job.field']);
    expect(refused((d) => (d.current.members[6].order = { ...errand, target: water }))).toEqual(['invalid_state', 'current.members[6].order.target']);
    // Step 22c: an `explore` order's point may lie over water (an order to land not explored never depends on its
    // terrain); nobody walks to it: the errand's target, which is walked to, must be land (above).
    expect(refused((d) => (d.current.members[6].order = { ...errand, order: { kind: 'explore', ...centreOf(water) } }))).toBeNull();
    // Step 22c (the review's N6): but its point lies on the map: a point off it, in whole millimetres, is refused.
    expect(refused((d) => (d.current.members[6].order = { ...errand, order: { kind: 'explore', x: -40000, y: -40000 } }))).toEqual(['invalid_state', 'current.members[6].order.order.x']);
    // A zone's point may lie over water: only the land it takes in counts.
    expect(refused((d) => (d.current.members[6].zone = centreOf(water)))).toBeNull();

    // Point 4: the tick is bounded by what a campaign can reach.
    expect(refused((d) => (d.current.tick = RT_TICK_LIMIT + SEASON_TICKS))).toEqual(['invalid_state', 'current.tick']);
    // Well formed, but no play leads there.
    expect(refused((d) => (d.current.talk = { stage: 'together', ends: c.current.tick + 10 }))).toEqual(['invalid_state', 'current.talk']);
    expect(refused((d) => Object.assign(d.current, { disagreement: { a: 'shem', b: 'ham', variant: 0 }, talk: { stage: 'together', ends: c.current.tick + TALK_TICKS + 1 } }))).toEqual(['invalid_state', 'current.talk.ends']);
    expect(refused((d) => Object.assign(d.current, { disagreement: { a: 'shem', b: 'ham', variant: 0 }, talk: { stage: 'together', ends: c.current.tick + TALK_TICKS } }))).toBeNull();
    expect(refused((d) => Object.assign(d.current.routine, { stay: 'called', callDue: c.current.routine.dueSeason * SEASON_TICKS + 1 }))).toEqual(['invalid_state', 'current.routine.callDue']);
    expect(refused((d) => Object.assign(d.current.routine, { stay: 'called', callDue: c.current.routine.dueSeason * SEASON_TICKS }))).toBeNull();
    expect(refused((d) => (d.current.routine.dueSeason = season + 2 * COMING_HOME_SEASONS + 1))).toEqual(['invalid_state', 'current.routine.dueSeason']);
    expect(refused((d) => (d.current.routine.stay = 'evening'))).toEqual(['invalid_state', 'current.routine.callDue']);
    expect(refused((d) => (d.current.members[6].order = { ...errand, stage: 'there' }))).toEqual(['invalid_state', 'current.members[6].order.until']);
    expect(refused((d) => (d.current.members[6].order = { ...errand, stage: 'waiting' }))).toEqual(['invalid_state', 'current.members[6].order.target']);
    expect(refused((d) => (d.current.members[6].order = errand))).toBeNull();
    expect(refused((d) => Object.assign(d.current.members[2], { where: { kind: 'way', from: a, to: b, mm: 0 }, route: [far] }))).toEqual(['invalid_state', 'current.members[2].route']);
    expect(refused((d) => (d.current.members[2].route = [b]))).toEqual(['invalid_state', 'current.members[2].route']);
    expect(refused((d) => (d.current.piles[1].hex = d.current.piles[0].hex))).toEqual(['invalid_state', 'current.piles[1].hex']);
    expect(refused((d) => (d.current.regions[bend].changeAt = season - 1))).toEqual(['invalid_state', `current.regions[${bend}].changeAt`]);
    expect(refused((d) => (d.current.regions[bend].changeAt = season + THREAT_WINDOW_SEASONS))).toEqual(['invalid_state', `current.regions[${bend}].changeAt`]);
    expect(refused((d) => (d.current.alerts = []))).toEqual(['invalid_state', 'current.alerts']);
    expect(refused((d) => d.current.alerts.push({ region: 'eastern_plain', members: [] }))).toEqual(['invalid_state', 'current.alerts']);
    expect(refused((d) => (d.current.lamechDeathSeason = season + 1))).toEqual(['invalid_state', 'current.lamechDeathSeason']);
    expect(refused((d) => (d.current.complete = true))).toEqual(['invalid_state', 'current.complete']);
    // Restore points out of order, or later than the state played.
    expect(c.seasonStarts.map((s) => s.tick)).toEqual([0, SEASON_TICKS]);
    expect(refused((d) => d.seasonStarts.reverse())).toEqual(['invalid_state', 'seasonStarts[1].tick']);
    expect(refused((d) => (d.current.tick = SEASON_TICKS - 1))).toEqual(['invalid_state', 'seasonStarts[1].tick']);
  });
});
