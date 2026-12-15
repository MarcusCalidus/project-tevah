import { describe, expect, it } from 'vitest';
import { campaignFromState, deserializeCampaign, FORMAT_VERSION, MIGRATIONS, serializeCampaign } from '../../../src/sim/campaign.ts';
import { changeDesign, endSeason, newCampaign, restartSeason, restoreYears, returnToYear } from '../../../src/sim/season-campaign.ts';
import type { Campaign } from '../../../src/sim/campaign.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { resolveSeason } from '../../../src/sim/resolve.ts';
import { referenceSeason } from '../../../src/sim/strategy.ts';
import type { FailureId } from '../../../src/sim/ids.ts';
import type { GameState, SeasonPlan } from '../../../src/sim/types.ts';
import { atStage, deepFreeze, exploreAll, learn, map, patch, plan, quietSeed } from './helpers.ts';

const homeField = map.fields.find((f) => map.hexes[f]!.region === 'home_valley')!;
const homeForest = map.forests.find((f) => map.hexes[f]!.region === 'home_valley')!;
const hillsForest = map.forests.find((f) => map.hexes[f]!.region === 'southern_hills')!;

/** For each failure: a state, a plan that fails with it, and a changed plan that passes. */
function cases(): Record<FailureId, { state: GameState; fails: SeasonPlan; passes: SeasonPlan }> {
  const base = exploreAll(newGame(quietSeed(2)));
  const harvest = patch(base, {
    turn: 2,
    stock: { ...base.stock, larder: 3 },
    fields: base.fields.map((f) => (f.hex === homeField ? { ...f, sown: 20, tended: 20 } : f)),
  });
  const farm = { task: 'farm', hex: homeField } as const;
  const danger = patch(base, { regions: base.regions.map((r) => (r.id === 'southern_hills' ? { ...r, status: 'threatened' } : r)) });
  const frame = learn(atStage(base, 'frame'), 'carpentry');
  const mismatch = patch(frame, {
    design: { ...frame.design, hull_length: 250 },
    built: { ...frame.built, frame: 673 },
    passed: [],
    stock: { ...frame.stock, beams: 50 },
  });
  return {
    food_out: { state: harvest, fails: plan(), passes: plan({ shem: farm, ham: farm }) },
    member_in_danger: {
      state: danger,
      fails: plan({ shem: { task: 'fell', hex: hillsForest } }),
      passes: plan({ shem: { task: 'fell', hex: homeForest } }),
    },
    design_mismatch: { state: mismatch, fails: plan({ shem: { task: 'join', hex: map.ark } }), passes: plan() },
    unity_lost: { state: patch(base, { unity: 4 }), fails: plan({}, { worship: 'none', rest: false }), passes: plan() },
  };
}

describe('section 15: failure', () => {
  for (const [id, c] of Object.entries(cases()) as [FailureId, ReturnType<typeof cases>[FailureId]][]) {
    it(`${id}: a failed season leaves the campaign unchanged; the same plan fails again; a changed plan can pass`, () => {
      const campaign = deepFreeze(campaignFromState(c.state));
      const before = serializeCampaign(campaign);
      const first = endSeason(campaign, c.fails);
      expect(first.ok).toBe(false);
      if (first.ok || !('failure' in first)) throw new Error('expected a failure');
      expect(first.failure.id).toBe(id);
      expect(first.campaign).toBe(campaign);
      expect(serializeCampaign(campaign)).toBe(before);
      const again = endSeason(campaign, c.fails);
      expect(again).toEqual(first);
      const changed = endSeason(campaign, c.passes);
      expect(changed.ok).toBe(true);
    });
  }

  it('a failed resolution returns no state and never changes its input', () => {
    const c = cases().member_in_danger;
    const frozen = deepFreeze(JSON.parse(JSON.stringify(c.state)) as GameState);
    const result = resolveSeason(frozen, c.fails);
    expect(result).not.toHaveProperty('state');
    expect(JSON.stringify(frozen)).toBe(JSON.stringify(c.state));
  });

  it('keeps a restore point at the start of every year; returning discards the later ones', () => {
    let campaign: Campaign = newCampaign(3);
    expect(restoreYears(campaign)).toEqual([1]);
    for (let i = 0; i < 9; i++) {
      const result = referenceSeason(campaign);
      expect(result.ok).toBe(true);
      if (result.ok) campaign = result.campaign;
    }
    expect(campaign.current.turn).toBe(9);
    expect(restoreYears(campaign)).toEqual([1, 2, 3]);
    expect(campaign.restorePoints.map((s) => s.turn)).toEqual([0, 4, 8]);
    const back = returnToYear(campaign, 2)!;
    expect(back.current.turn).toBe(4);
    expect(back.seasonStart).toBe(back.current);
    expect(restoreYears(back)).toEqual([1, 2]);
    expect(returnToYear(campaign, 4)).toBeNull();
    expect(returnToYear(campaign, 0)).toBeNull();
    // Playing on from the restore point keeps one restore point per year again.
    let replay = back;
    for (let i = 0; i < 4; i++) {
      const result = referenceSeason(replay);
      if (result.ok) replay = result.campaign;
    }
    expect(replay.restorePoints.map((s) => s.turn)).toEqual([0, 4, 8]);
  });

  it('section 19: endSeason on a complete campaign returns the refusal campaign_complete instead of throwing', () => {
    const done = campaignFromState({ ...newGame(1), complete: true });
    const result = endSeason(done, plan());
    expect(result).toEqual({ ok: false, refusal: 'campaign_complete', campaign: done });
    expect(result.campaign).toBe(done);
    expect(() => resolveSeason(done.current, plan())).toThrow('campaign_complete');
  });

  it('restartSeason drops design changes made during the season', () => {
    const campaign = newCampaign(1);
    const changed = changeDesign(campaign, 'hull', { hull_length: 250 });
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    expect(changed.campaign.current.design.hull_length).toBe(250);
    expect(changed.campaign.seasonStart.design.hull_length).toBeNull();
    expect(restartSeason(changed.campaign).current.design.hull_length).toBeNull();
  });
});

describe('saving: versioned JSON with a place for migrations', () => {
  it('round-trips a campaign', () => {
    let campaign = newCampaign(5);
    for (let i = 0; i < 6; i++) {
      const result = referenceSeason(campaign);
      if (result.ok) campaign = result.campaign;
    }
    const text = serializeCampaign(campaign);
    const loaded = deserializeCampaign(text);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.campaign).toEqual(campaign);
    expect(JSON.parse(text).formatVersion).toBe(FORMAT_VERSION);
  });

  it('refuses text that is not a campaign, and formats it does not know', () => {
    expect(deserializeCampaign('not json')).toEqual({ ok: false, reason: 'invalid', field: null });
    expect(deserializeCampaign('[]')).toEqual({ ok: false, reason: 'invalid', field: null });
    expect(deserializeCampaign('{"formatVersion":1}')).toEqual({ ok: false, reason: 'invalid_state', field: 'restorePoints' });
    const text = serializeCampaign(newCampaign(1));
    expect(deserializeCampaign(text.replace(`"formatVersion":${FORMAT_VERSION}`, '"formatVersion":99'))).toEqual({ ok: false, reason: 'unknown_version', field: null });
    expect(deserializeCampaign(text.replace(`"formatVersion":${FORMAT_VERSION}`, '"formatVersion":0'))).toEqual({ ok: false, reason: 'unknown_version', field: null });
  });

  it('format 2 (section 22): a format-1 save loads, every state with the tools in full condition; the save itself is not changed', () => {
    let campaign = newCampaign(5);
    for (let i = 0; i < 5; i++) {
      const result = referenceSeason(campaign);
      if (result.ok) campaign = result.campaign;
    }
    expect(FORMAT_VERSION).toBe(5);
    const old = JSON.parse(serializeCampaign(campaign)) as Record<string, unknown> & { current: Record<string, unknown>; seasonStart: Record<string, unknown>; restorePoints: Record<string, unknown>[] };
    old.formatVersion = 1;
    for (const s of [old.current, old.seasonStart, ...old.restorePoints]) {
      delete s.tools;
      delete s.smithOfferTold;
    }
    const v1 = JSON.stringify(old);
    const migrated = MIGRATIONS[1]!(JSON.parse(v1) as Record<string, unknown>);
    const loaded = deserializeCampaign(v1);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    expect(loaded.campaign.formatVersion).toBe(FORMAT_VERSION);
    for (const s of [loaded.campaign.current, loaded.campaign.seasonStart, ...loaded.campaign.restorePoints]) {
      expect(s.tools).toEqual({ felling: 100, shaping: 100 });
      expect(s.smithOfferTold).toBe(false);
    }
    expect(JSON.stringify(old)).toBe(v1);
    expect((migrated.current as { tools: unknown }).tools).toEqual({ felling: 100, shaping: 100 });
    // A format-2 save without tools is broken, not old.
    const broken = JSON.parse(serializeCampaign(campaign)) as { current: Record<string, unknown> };
    delete broken.current.tools;
    expect(deserializeCampaign(JSON.stringify(broken))).toEqual({ ok: false, reason: 'invalid_state', field: 'current.tools' });
  });
});
