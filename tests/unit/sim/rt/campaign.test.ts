import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { NAMED_EVENT_REGIONS } from '../../../../src/sim/data/map.ts';
import { NAMED_EVENT_LEVELS } from '../../../../src/sim/data/violence.ts';
import { commandedDesign, stageAmount } from '../../../../src/sim/design.ts';
import type { SkillId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { actCampaign, newRtCampaign, returnTo, returnYears, rtCampaignFromState, tickCampaign } from '../../../../src/sim/rt/campaign.ts';
import type { RtCampaign, RtCampaignTickResult } from '../../../../src/sim/rt/campaign.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { loadRtCampaign, serializeRtCampaign } from '../../../../src/sim/rt/saves.ts';
import type { RtAction, RtState } from '../../../../src/sim/rt/types.ts';
import { fittingLand } from '../../../../src/sim/rt/zones.ts';
import type { DesignValues } from '../../../../src/sim/types.ts';
import { atStage } from '../helpers.ts';
import { allExplored, asInPlay, at, fedGame, lastTickOf, patchRt, withMembers } from './helpers.ts';

const map = getMap();
const homeWood = map.forests.find((h) => newRtCampaign(1).current.explored[h] === 1 && map.hexes[h]?.region === 'home_valley') as number;

/** Ticks a campaign `count` times, carrying out the actions given for a tick before it; throws on a failure or refusal. */
function ticks(start: RtCampaign, count: number, actions: Readonly<Record<number, readonly RtAction[]>> = {}): RtCampaign {
  let c = start;
  for (let i = 0; i < count; i++) {
    for (const a of actions[c.current.tick] ?? []) {
      const r = actCampaign(c, a);
      if (!r.ok) throw new Error(`${a.type} at ${c.current.tick}: ${r.reason}`);
      c = r.campaign;
    }
    const r = tickCampaign(c);
    if (!r.ok) throw new Error(`at ${c.current.tick}: ${JSON.stringify('failure' in r ? r.failure : r.refusal)}`);
    c = r.campaign;
  }
  return c;
}

/** Ticks until the first failure (at most `limit` ticks), with the tick it came at; throws if none comes. */
function untilFailure(start: RtCampaign, limit: number, actions: Readonly<Record<number, readonly RtAction[]>> = {}): { at: number; result: Extract<RtCampaignTickResult, { failure: unknown }> } {
  let c = start;
  for (let i = 0; i < limit; i++) {
    for (const a of actions[c.current.tick] ?? []) {
      const r = actCampaign(c, a);
      if (!r.ok) throw new Error(`${a.type} at ${c.current.tick}: ${r.reason}`);
      c = r.campaign;
    }
    const r = tickCampaign(c);
    if (!r.ok && 'failure' in r) return { at: c.current.tick, result: r };
    if (!r.ok) throw new Error('refused');
    c = r.campaign;
  }
  throw new Error(`no failure in ${limit} ticks`);
}

const startTicks = (list: readonly RtState[]) => list.map((s) => s.tick);

describe('rules section 13: restore points', () => {
  it('keeps the start of each of the last four seasons and of every year', () => {
    const c0 = rtCampaignFromState(fedGame(1, 1e6));
    expect(startTicks(c0.seasonStarts)).toEqual([0]);
    expect(startTicks(c0.yearStarts)).toEqual([0]);
    expect(newRtCampaign(1)).toMatchObject({ formatVersion: 6, seasonStarts: [{ tick: 0 }], yearStarts: [{ tick: 0 }], suggested: [] });
    const c = ticks(c0, 10 * SEASON_TICKS + 5);
    expect(c.current.tick).toBe(10 * SEASON_TICKS + 5);
    expect(startTicks(c.seasonStarts)).toEqual([7, 8, 9, 10].map((k) => k * SEASON_TICKS));
    expect(startTicks(c.yearStarts)).toEqual([0, 4, 8].map((k) => k * SEASON_TICKS));
    expect(returnYears(c)).toEqual([1, 2, 3]);
    // A point is the state as the tick that began the season left it: before any action at that tick.
    expect(c.seasonStarts[3]).toEqual(ticks(c0, 10 * SEASON_TICKS).current);
  });

  it('returns to the start of this season or of a kept year, with everything as it stood, and discards the later points', () => {
    const wood = homeWood;
    const c0 = rtCampaignFromState(fedGame(1, 1e6));
    const c = ticks(c0, 10 * SEASON_TICKS + 5, { [10 * SEASON_TICKS]: [{ type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(wood) }] });
    const season = returnTo(c, { kind: 'season' });
    expect(season?.current.tick).toBe(10 * SEASON_TICKS);
    expect(season?.current.members[0]?.role).toBeNull();
    expect(startTicks(season?.seasonStarts ?? [])).toEqual([7, 8, 9, 10].map((k) => k * SEASON_TICKS));
    const year = returnTo(c, { kind: 'year', year: 2 });
    expect(year?.current).toBe(c.yearStarts[1]);
    expect(startTicks(year?.seasonStarts ?? [])).toEqual([4 * SEASON_TICKS]);
    expect(startTicks(year?.yearStarts ?? [])).toEqual([0, 4 * SEASON_TICKS]);
    expect(returnYears(year as RtCampaign)).toEqual([1, 2]);
    expect(returnTo(c, { kind: 'year', year: 4 })).toBeNull();
    expect(returnTo(c, { kind: 'year', year: 0 })).toBeNull();
    expect(returnTo(c, { kind: 'year', year: 1.5 })).toBeNull();
    // Played on from the return, the points grow again as before.
    expect(startTicks(ticks(year as RtCampaign, 2 * SEASON_TICKS).seasonStarts)).toEqual([4, 5, 6].map((k) => k * SEASON_TICKS));
  });

  it('refuses a tick of a complete campaign and still returns to an earlier year', () => {
    const c = ticks(rtCampaignFromState(fedGame(1, 1e6)), 5 * SEASON_TICKS);
    const done = { ...c, current: patchRt(c.current, { complete: true }) };
    const r = tickCampaign(done);
    expect(r).toMatchObject({ ok: false, refusal: 'campaign_complete' });
    const back = returnTo(done, { kind: 'year', year: 1 });
    expect(back?.current.complete).toBe(false);
    expect(back && tickCampaign(back).ok).toBe(true);
  });

  it('gives the same campaign, byte for byte, for the same seed and the same actions; and a campaign survives a JSON round trip', () => {
    const wood = homeWood;
    const actions = { 10: [{ type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(wood) } as RtAction, { type: 'set_role', member: 'ham', role: 'hauler' } as RtAction] };
    const a = ticks(rtCampaignFromState(asInPlay(fedGame(4, 1e6))), 6 * SEASON_TICKS, actions);
    const b = ticks(rtCampaignFromState(asInPlay(fedGame(4, 1e6))), 6 * SEASON_TICKS, actions);
    expect(serializeRtCampaign(a)).toBe(serializeRtCampaign(b));
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    const read = loadRtCampaign(serializeRtCampaign(a));
    expect(read.ok && serializeRtCampaign(read.campaign)).toBe(serializeRtCampaign(a));
    // Read back, it goes on exactly as the one it was written from.
    if (!read.ok) return;
    expect(serializeRtCampaign(ticks(read.campaign, 400))).toBe(serializeRtCampaign(ticks(a, 400)));
  });

  it('keeps the restore points as they are when the caller replaces only the current state, and never freezes what the caller hands in', () => {
    const c = ticks(newRtCampaign(2), SEASON_TICKS + 5);
    const mine = { ...c, current: { ...c.current, stock: { ...c.current.stock } } };
    const r = tickCampaign(mine);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // The restore points are the very same data, not copies made at every tick.
    expect(r.campaign.yearStarts[0]).toBe(c.yearStarts[0]);
    expect(r.campaign.seasonStarts[1]).toBe(c.seasonStarts[1]);
    expect(Object.isFrozen(mine)).toBe(false);
    expect(Object.isFrozen(mine.current)).toBe(false);
    expect(Object.isFrozen(mine.current.stock)).toBe(false);
    expect(r.campaign.current.tick).toBe(c.current.tick + 1);
  });
});

describe('rules section 13: a failure returns to its restore point', () => {
  /** Shem fells in the river bend's wood; the next named event threatens it at the end of season 0. */
  function riverBend(): RtState {
    const s0 = allExplored(fedGame(3, 1e6));
    const wood = map.forests.find((h) => map.hexes[h]?.region === 'river_bend' && fittingLand(s0, 'wood', centreOf(h)).every((k) => map.hexes[k]?.region === 'river_bend')) as number;
    const k = NAMED_EVENT_REGIONS.indexOf('river_bend');
    const s = withMembers(s0, { shem: { where: at(wood), role: 'feller', zone: centreOf(wood), doing: 'fell', why: null } });
    return patchRt(s, { violence: NAMED_EVENT_LEVELS[k] as number, namedEvents: k });
  }

  it('member_in_danger: back to the start of the season that began with the alert, the alert up and the whole window ahead; the same choices fail at the same tick; a recall passes', () => {
    const c0 = rtCampaignFromState(riverBend());
    const first = untilFailure(c0, 4 * SEASON_TICKS);
    expect(first.at).toBe(lastTickOf(2));
    expect(first.result.failure).toEqual({ id: 'member_in_danger', params: { member: 'shem', region: 'river_bend', count: 1 } });
    const back = first.result.campaign;
    expect(back.current.tick).toBe(SEASON_TICKS);
    expect(back.current.alerts).toContainEqual({ region: 'river_bend', members: ['shem'] });
    expect(back.current.regions.find((r) => r.id === 'river_bend')).toMatchObject({ status: 'threatened', changeAt: 2 });
    // The panel offers the start of this year too (the lead's decision of 2026-12-08); there is no year before it.
    expect(first.result.offers).toEqual([{ kind: 'year', year: 1 }]);
    expect(returnTo(back, { kind: 'year', year: 1 })?.current.tick).toBe(0);
    expect(startTicks(back.seasonStarts)).toEqual([0, SEASON_TICKS]);
    // Nothing changed: the same tick fails again.
    const again = untilFailure(back, 4 * SEASON_TICKS);
    expect(again.at).toBe(first.at);
    expect(again.result.failure).toEqual(first.result.failure);
    // Recalled at once: the window passes, nobody inside.
    const recalled = actCampaign(back, { type: 'recall', region: 'river_bend' });
    expect(recalled.ok).toBe(true);
    if (!recalled.ok) return;
    const safe = ticks(recalled.campaign, 3 * SEASON_TICKS);
    expect(safe.current.regions.find((r) => r.id === 'river_bend')?.status).toBe('unsafe');
    // Left there again from the alert's season start (another run of the same choices): it fails at the same tick.
    expect(untilFailure(back, 4 * SEASON_TICKS).at).toBe(first.at);
  });

  it('member_in_danger across a year’s start: the year’s point lies ahead of the return and is discarded, the earlier years are kept and offered, and the year’s point is kept anew when the year begins again', () => {
    // Played to the last tick of season 6; then, from the state of `riverBend` (the restore points of
    // the run kept), Shem fells in the river bend's wood and the named event
    // threatens it at the end of season 6 (the third season of year 2). It becomes unsafe at the end of
    // season 8, the first of year 3: the failure returns to the start of season 7, in year 2.
    const played = ticks(rtCampaignFromState(allExplored(fedGame(3, 1e6))), lastTickOf(6));
    expect(startTicks(played.yearStarts)).toEqual([0, 4 * SEASON_TICKS]);
    // The regions as at the start (all safe), so that only the named event changes them.
    const c0 = { ...played, current: patchRt(riverBend(), { tick: played.current.tick }) };
    const first = untilFailure(c0, 4 * SEASON_TICKS);
    expect(first.at).toBe(lastTickOf(8));
    expect(first.result.failure).toMatchObject({ id: 'member_in_danger', params: { member: 'shem', region: 'river_bend' } });
    const back = first.result.campaign;
    expect(back.current.tick).toBe(7 * SEASON_TICKS);
    // The start of year 3 (season 8) lay ahead of the state returned to: discarded. Years 1 and 2 are kept, and offered.
    expect(startTicks(back.yearStarts)).toEqual([0, 4 * SEASON_TICKS]);
    expect(first.result.offers).toEqual([
      { kind: 'year', year: 2 },
      { kind: 'year', year: 1 },
    ]);
    const year1 = returnTo(back, { kind: 'year', year: 1 });
    expect(year1?.current.tick).toBe(0);
    expect(year1 && ticks(year1, 10).current.tick).toBe(10);
    // Recalled at once and played on: year 3 begins again, and its point is kept anew.
    const recalled = actCampaign(back, { type: 'recall', region: 'river_bend' });
    expect(recalled.ok).toBe(true);
    if (!recalled.ok) return;
    const on = ticks(recalled.campaign, 2 * SEASON_TICKS);
    expect(startTicks(on.yearStarts)).toEqual([0, 4, 8].map((k) => k * SEASON_TICKS));
    // No earlier year's point was lost on the way: the points of years 1 and 2 are the very ones of before the failure.
    expect(on.yearStarts[0]).toEqual(played.yearStarts[0]);
    expect(on.yearStarts[1]).toEqual(played.yearStarts[1]);
  });

  it('design_mismatch: back to the start of the season, with the design as the player has it now; corrected, it passes', () => {
    const ALL: SkillId[] = ['carpentry', 'joinery', 'scaffolding', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying'];
    const g = atStage(newGame(1), 'frame');
    const design = commandedDesign();
    const left = 5;
    const built = { ...g.built, frame: (stageAmount(design, 'frame') ?? 0) - left };
    // Fifty ticks before the end of season 0, so that the start of season 1 is kept before the frame is finished.
    const s0 = patchRt(fedGame(1, 1e6), { tick: SEASON_TICKS - 50, design, built, passed: g.passed, learned: ALL, stock: { ...fedGame(1).stock, larder: 1e6, beams: 100 } });
    const s = withMembers(s0, { noah: { where: at(map.ark), role: 'joiner' } });
    const c0 = ticks(rtCampaignFromState(s), 52);
    expect(c0.current.passed).not.toContain('hull');
    // During season 1 the player sets a hull that is shorter than commanded: the frame is finished at once, and the check fails.
    const smaller: DesignValues = { ...design, hull_length: 250 };
    const changed = actCampaign(c0, { type: 'set_design', section: 'hull', values: { hull_length: 250 } });
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    const fail = untilFailure(changed.campaign, 10);
    expect(fail.result.failure).toEqual({ id: 'design_mismatch', params: { section: 'hull' } });
    expect(fail.result.campaign.current.tick).toBe(SEASON_TICKS);
    expect(fail.result.campaign.current.design).toEqual(smaller);
    expect(fail.result.campaign.seasonStarts[fail.result.campaign.seasonStarts.length - 1]?.design).toEqual(design);
    expect(fail.result.offers).toEqual([]);
    // Unchanged, it fails again at the first tick; corrected, the frame is built and the hull passes.
    expect(untilFailure(fail.result.campaign, 10).at).toBe(SEASON_TICKS);
    const fixed = actCampaign(fail.result.campaign, { type: 'set_design', section: 'hull', values: { hull_length: 300 } });
    expect(fixed.ok).toBe(true);
    if (!fixed.ok) return;
    expect(ticks(fixed.campaign, 2 * SEASON_TICKS).current.passed).toContain('hull');
  });

  it('food_out: back to the start of that season, offering the start of this year and of the year before; the same choices fail at the same tick', () => {
    // A new game with nobody at work eats its larder in six seasons.
    const first = untilFailure(newRtCampaign(1), 8 * SEASON_TICKS);
    expect(first.at).toBe(lastTickOf(5));
    expect(first.result.failure.id).toBe('food_out');
    expect(first.result.campaign.current.tick).toBe(5 * SEASON_TICKS);
    expect(first.result.offers).toEqual([
      { kind: 'year', year: 2 },
      { kind: 'year', year: 1 },
    ]);
    expect(untilFailure(first.result.campaign, 2 * SEASON_TICKS).at).toBe(first.at);
    // From the start of year 1, farmers at work from the first tick: no failure in those seasons.
    const year = returnTo(first.result.campaign, { kind: 'year', year: 1 }) as RtCampaign;
    expect(year.current.tick).toBe(0);
    const farmers = ticks(year, 8 * SEASON_TICKS, { 0: [{ type: 'set_role', member: 'ham', role: 'farmer' }, { type: 'set_role', member: 'ham_wife', role: 'farmer' }, { type: 'set_role', member: 'shem', role: 'farmer' }] });
    expect(farmers.current.tick).toBe(8 * SEASON_TICKS);
  });

  it('unity_lost: back to the start of that season; the start of this year is not offered when it is that same point', () => {
    const s = patchRt(fedGame(1, 1e6), { disagreement: { a: 'shem', b: 'ham', variant: 0 } });
    const c = ticks(rtCampaignFromState(s), 4 * SEASON_TICKS);
    // Year 2 begins with this season: offered, the year before; the start of this year is this season's start.
    // The test's routine counts the evening as kept (+1); the disagreement costs 2: from 1, unity reaches 0.
    const lost = { ...c, current: patchRt(c.current, { unity: 1 }) };
    const fail = untilFailure(lost, SEASON_TICKS);
    expect(fail.result.failure).toEqual({ id: 'unity_lost', params: {} });
    expect(fail.result.campaign.current.tick).toBe(4 * SEASON_TICKS);
    expect(fail.result.offers).toEqual([{ kind: 'year', year: 1 }]);
  });
});
