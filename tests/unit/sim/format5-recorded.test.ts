import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deserializeCampaign, FORMAT_VERSION, serializeCampaign } from '../../../src/sim/campaign.ts';
import type { Campaign } from '../../../src/sim/campaign.ts';
import { SEASON_TICKS } from '../../../src/sim/data/rt.ts';
import { checkRole } from '../../../src/sim/rt/act.ts';
import { returnYears, tickCampaign } from '../../../src/sim/rt/campaign.ts';
import { loadRtCampaign, serializeRtCampaign } from '../../../src/sim/rt/saves.ts';
import type { RtState } from '../../../src/sim/rt/types.ts';
import { invalidRtStateField } from '../../../src/sim/rt/validate.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { invalidStateField } from '../../../src/sim/validate.ts';

/*
 * Step 32a: a real format-5 save of the published turn-based game (tag v1-turn-based), with the plan
 * record its controller keeps beside the campaign. How it was made: tests/unit/sim/saves/README.md.
 * Today's code loads it through the migrations, as it is, and the real-time engine carries it over
 * (rules section 18, decision 175). The plan record is loaded by the shared slot and used by nothing in real time; it is never written: it is only held here, byte for
 * byte (tests/unit/app/rt/format5-plan-record.test.ts holds the controller in real time to leaving it alone).
 */

const SAVE_5 = readFileSync(new URL('./saves/format5-seed11-turn17.json', import.meta.url), 'utf8');
const PLAN_5 = readFileSync(new URL('./saves/format5-seed11-turn17.plan.json', import.meta.url), 'utf8');

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

function load(text: string): Campaign {
  const r = deserializeCampaign(text);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.campaign;
}

const statesOf = (c: Campaign): GameState[] => [c.current, c.seasonStart, ...c.restorePoints];

describe('the real format-5 save of the published turn-based game, as recorded', () => {
  it('is the two records byte for byte as tag v1-turn-based wrote them', () => {
    // Pinned when recorded (step 32a): a change of either file fails here.
    expect(sha256(SAVE_5)).toBe('aff1bdf1e15543613fb8b4af9dd78cb67679f8b845a8308b7fabe008c812356f');
    expect(sha256(PLAN_5)).toBe('82a652e4e09d011d059048a03cb4e3bc5ab1060b7ee805dede208328f7557225');
  });

  it('holds what the README says: seed 11, turn 17, years 1 to 5, the hull and the entrance set, the frame under way, a region unsafe, worn tools', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = JSON.parse(SAVE_5) as Record<string, any>;
    expect(data.formatVersion).toBe(5);
    expect(Object.keys(data)).toEqual(['formatVersion', 'current', 'seasonStart', 'restorePoints']);
    expect(data.current.seed).toBe(11);
    expect(data.current.turn).toBe(17);
    expect(data.seasonStart.turn).toBe(17);
    expect(data.restorePoints.map((r: GameState) => r.turn)).toEqual([0, 4, 8, 12, 16]);
    expect(data.current.design).toMatchObject({ hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30, door_position: 'side', deck_count: null });
    expect(data.current.built.frame).toBeGreaterThan(0);
    expect(data.current.passed).toEqual([]);
    expect(data.current.regions.find((r: { id: string }) => r.id === 'river_bend')).toMatchObject({ status: 'unsafe' });
    expect(data.current.tools.felling).toBeLessThan(100);
    expect(data.current.learned).toEqual(['felling_craft', 'carpentry', 'joinery', 'scaffolding']);
    // The plan record names the campaign's seed and turn, with a whole plan of that season.
    const plan = JSON.parse(PLAN_5) as { seed: number; turn: number; plan: { worship: string; focusSkill: string | null; orders: Record<string, unknown> } };
    expect(Object.keys(plan)).toEqual(['seed', 'turn', 'plan']);
    expect([plan.seed, plan.turn]).toEqual([11, 17]);
    expect(plan.plan.worship).not.toBe('none');
    expect(plan.plan.focusSkill).not.toBeNull();
    expect(Object.keys(plan.plan.orders)).toHaveLength(8);
  });

  it('loads with today’s deserializeCampaign: format 5 as it is, every state valid, and written again to the same bytes', () => {
    expect(FORMAT_VERSION).toBe(5);
    const campaign = load(SAVE_5);
    expect(campaign.formatVersion).toBe(5);
    expect(Object.isFrozen(campaign)).toBe(true);
    expect(campaign.restorePoints).toHaveLength(5);
    for (const [k, s] of statesOf(campaign).entries()) expect(invalidStateField(s), `state ${k}`).toBeNull();
    expect(serializeCampaign(campaign)).toBe(SAVE_5);
    expect(load(serializeCampaign(campaign))).toEqual(campaign);
    expect(JSON.parse(JSON.stringify(campaign))).toEqual(campaign);
  });

  it('is carried over by the engine in real time: at the start of its season, every year to return to, valid, and it plays on', () => {
    const r = loadRtCampaign(SAVE_5);
    if (!r.ok) throw new Error(JSON.stringify(r));
    const old = load(SAVE_5);
    expect(r.carriedOver).toBe(true);
    const c = r.campaign;
    expect(c.formatVersion).toBe(6);
    expect(c.current.tick).toBe(17 * SEASON_TICKS);
    expect(c.seasonStarts).toHaveLength(1);
    expect(c.yearStarts.map((s) => s.tick)).toEqual(old.restorePoints.map((g) => g.turn * SEASON_TICKS));
    expect(returnYears(c)).toEqual([1, 2, 3, 4, 5]);
    for (const s of [c.current, ...c.seasonStarts, ...c.yearStarts] as RtState[]) expect(invalidRtStateField(s)).toBeNull();
    // Carried as they are (rules section 18).
    for (const key of ['seed', 'stock', 'tools', 'design', 'built', 'passed', 'learned', 'skillPoints', 'unity', 'violence', 'explored', 'timber', 'piles'] as const) {
      expect(c.current[key], key).toEqual(old.current[key]);
    }
    expect(c.current.regions.find((x) => x.id === 'river_bend')?.status).toBe('unsafe');
    // Every role suggested could be given as it is.
    expect(c.suggested.length).toBeGreaterThan(0);
    for (const x of c.suggested) expect(checkRole(c.current, x.member, x.role, x.zone)).toMatchObject({ ok: true, notes: [] });
    // Written in format 6 it reads back to the same campaign and the same text.
    const text = serializeRtCampaign(c);
    const again = loadRtCampaign(text);
    expect(again.ok && again.campaign).toEqual(c);
    expect(again.ok && again.carriedOver).toBe(false);
    expect(again.ok && serializeRtCampaign(again.campaign)).toBe(text);
    // It plays on.
    expect(tickCampaign(c).ok).toBe(true);
    // Loading changed neither record.
    expect(readFileSync(new URL('./saves/format5-seed11-turn17.json', import.meta.url), 'utf8')).toBe(SAVE_5);
    expect(readFileSync(new URL('./saves/format5-seed11-turn17.plan.json', import.meta.url), 'utf8')).toBe(PLAN_5);
  });
});
