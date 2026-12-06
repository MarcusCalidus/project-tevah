import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { FORMAT4_STAGE_AMOUNTS } from '../../../src/sim/data/stages-format4.ts';
import { amountFrom, stageFinished } from '../../../src/sim/design.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { invalidStateField } from '../../../src/sim/validate.ts';

/*
 * Saves, format 4 to 5 (decisions 90 and 91): every stage amount times 1.2, and the entrance second.
 * The format-4 save below is real: the `complete` fixture as the published code wrote it (commit
 * 997f0ce, seed 7, the reference strategy, 142 seasons, 36 restore points). Each restore point is
 * the state at the start of a year; a campaign returned to year y is `{ current: restorePoints[y − 1],
 * seasonStart: the same, restorePoints: the first y }`, which is what the published game saves after a
 * return to that year. So the one file gives real format-4 saves at every year of a campaign.
 */

// A save as plain JSON, to be edited by hand.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const SAVE_4 = readFileSync(new URL('./saves/format4-seed7-complete.json', import.meta.url), 'utf8');
const old = (): Json => JSON.parse(SAVE_4) as Json;

/** The format-4 save of the same campaign returned to `year`. */
function atYear(year: number): string {
  const data = old();
  const state = data.restorePoints[year - 1];
  return JSON.stringify({ formatVersion: 4, current: state, seasonStart: state, restorePoints: data.restorePoints.slice(0, year) });
}

function load(text: string): sim.Campaign {
  const loaded = sim.deserializeCampaign(text);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded));
  return loaded.campaign;
}

function states(c: sim.Campaign | Json): (GameState | Json)[] {
  return [c.current, c.seasonStart, ...c.restorePoints];
}

/** Plays the reference strategy until `done` holds or `limit` seasons have passed; every state valid. */
function playUntil(start: sim.Campaign, done: (c: sim.Campaign) => boolean, limit: number): sim.Campaign {
  let campaign = start;
  for (let k = 0; k < limit && !done(campaign); k++) {
    const r = sim.referenceSeason(campaign);
    if (!r.ok) throw new Error(`season ${k}: ${JSON.stringify('failure' in r ? r.failure : r.refusal)}`);
    campaign = r.campaign;
    expect(invalidStateField(campaign.current), `season ${k}`).toBeNull();
  }
  return campaign;
}

describe('the real format-4 save, as recorded', () => {
  it('is the published code’s complete campaign: old amounts, the entrance last', () => {
    const data = old();
    expect(data.formatVersion).toBe(4);
    expect(data.restorePoints).toHaveLength(36);
    expect(data.current.complete).toBe(true);
    expect(data.current.built).toEqual({ frame: 600, deck_1: 230, deck_2: 230, deck_3: 230, deck_4: 0, compartments: 360, coating: 400, window: 30, door: 50 });
    expect(data.current.passed).toEqual(['hull', 'decks', 'compartments', 'coating', 'window', 'door']);
    // Year 10: the frame done, deck 1 current; the entrance not set.
    expect(data.restorePoints[9].built.frame).toBe(600);
    expect(data.restorePoints[9].design.door_position).toBeNull();
    // Year 30: the coating under way, Lamech's death told, the entrance not set.
    expect(data.restorePoints[29].built.coating).toBeGreaterThan(0);
    expect(data.restorePoints[29].lamechDeathTurn).toBeGreaterThan(0);
    expect(data.restorePoints[29].design.door_position).toBeNull();
  });
});

describe('save format 4 to 5 (decisions 90 and 91)', () => {
  it('loads as format 5, every state valid; the save itself is not changed', () => {
    expect(sim.FORMAT_VERSION).toBe(5);
    expect(Object.keys(sim.MIGRATIONS).sort()).toEqual(['1', '2', '3', '4']);
    const text = SAVE_4;
    const campaign = load(text);
    expect(campaign.formatVersion).toBe(5);
    expect(campaign.restorePoints).toHaveLength(36);
    for (const s of states(campaign)) expect(invalidStateField(s)).toBeNull();
    expect(SAVE_4).toBe(text);
    const input = old();
    const copy = JSON.stringify(input);
    sim.MIGRATIONS[4]!(input);
    expect(JSON.stringify(input)).toBe(copy);
  });

  it('keeps each stage’s built share in every state, the restore points included; checked stays checked; nothing else changes', () => {
    const before = old();
    const after = load(SAVE_4);
    const pairs = states(before).map((was, k) => [was, states(after)[k]!] as [Json, GameState]);
    for (const [was, now] of pairs) {
      for (const stage of sim.STAGES) {
        const oldAmount = amountFrom(was.design, stage, FORMAT4_STAGE_AMOUNTS[stage]);
        if (oldAmount === null) {
          expect(now.built[stage]).toBe(was.built[stage]);
          continue;
        }
        expect(now.built[stage], stage).toBeCloseTo((was.built[stage] / oldAmount) * sim.stageAmount(now.design, stage)!, 9);
        // A finished stage stays finished, an unfinished one stays unfinished.
        expect(stageFinished(now, stage), stage).toBe(was.built[stage] >= oldAmount);
      }
      expect({ ...now, built: null }).toEqual({ ...was, built: null });
    }
    // A frame built to 300 of 600 is built to 360 of 720.
    const half = old();
    half.current.built.frame = 300;
    expect(load(JSON.stringify(half)).current.built.frame).toBe(360);
  });

  it('year 3, the frame under way and the entrance not set: the frame waits for the entrance, then goes on', () => {
    const campaign = load(atYear(3));
    expect(sim.currentStage(campaign)).toBe('frame');
    expect(sim.designMissing(campaign)).toEqual(['door']);
    expect(sim.playerView(campaign).designNeeded).toBe('door');
    const frame = campaign.current.built.frame;
    expect(frame).toBeCloseTo(old().restorePoints[2].built.frame * 1.2, 9);
    const played = playUntil(campaign, () => false, 8);
    expect(played.current.design.door_position).toBe('side');
    expect(played.current.built.frame).toBeGreaterThan(frame);
  });

  it('year 10, past the frame without an entrance: the entrance is the next to set and build; then the decks go on with what they hold', () => {
    const campaign = load(atYear(10));
    const was = old().restorePoints[9];
    expect(campaign.current.passed).toEqual(['hull']);
    expect(sim.currentStage(campaign)).toBe('door');
    expect(sim.designMissing(campaign)).toEqual(['door']);
    expect(campaign.current.built.frame).toBe(720);
    expect(campaign.current.built.deck_1).toBeCloseTo(was.built.deck_1 * 1.2, 9);
    const built = (c: sim.Campaign) => sim.STAGES.reduce((sum, s) => sum + c.current.built[s], 0);
    const doorDone = playUntil(campaign, (c) => c.current.passed.includes('door'), 40);
    expect(doorDone.current.built.door).toBe(60);
    expect(doorDone.current.built.deck_1).toBeGreaterThanOrEqual(campaign.current.built.deck_1);
    expect(sim.currentStage(doorDone)).toBe('deck_1');
    expect(built(doorDone)).toBeGreaterThan(built(campaign));
  });

  it('year 30, the coating under way and the entrance not set: the entrance first, then the coating; Lamech’s death is not told again', () => {
    const campaign = load(atYear(30));
    const was = old().restorePoints[29];
    // What the new rules never make, and an old campaign cannot avoid: material in stages after the
    // current one, and sections checked after the one that is not.
    expect(sim.currentStage(campaign)).toBe('door');
    expect(campaign.current.passed).toEqual(['hull', 'decks', 'compartments']);
    expect(campaign.current.built.coating).toBeCloseTo(was.built.coating * 1.2, 9);
    expect(campaign.current.lamechDeathTurn).toBe(was.lamechDeathTurn);
    let told = 0;
    let c = campaign;
    while (!c.current.complete && c.current.turn < was.turn + 200) {
      const r = sim.referenceSeason(c);
      if (!r.ok) throw new Error(JSON.stringify(r));
      told += r.events.filter((e) => e.id === 'lamech_death').length;
      c = r.campaign;
      if (c.current.passed.includes('door')) expect(c.current.built.coating).toBeGreaterThanOrEqual(campaign.current.built.coating);
    }
    expect(told).toBe(0);
    expect(c.current.complete).toBe(true);
    expect(c.current.passed).toEqual(['hull', 'decks', 'compartments', 'door', 'coating', 'window']);
  });

  it('the complete campaign stays complete: every stage finished at its new amount, every section checked', () => {
    const campaign = load(SAVE_4);
    expect(campaign.current.complete).toBe(true);
    expect(campaign.current.built).toEqual({ frame: 720, door: 60, deck_1: 276, deck_2: 276, deck_3: 276, deck_4: 0, compartments: 432, coating: 480, window: 36 });
    expect(sim.currentStage(campaign)).toBeNull();
    const refused = sim.endSeason(campaign, sim.emptyPlan());
    expect(refused).toMatchObject({ ok: false, refusal: 'campaign_complete' });
  });

  it('the entrance under way at the end of an old campaign keeps its share and stays current', () => {
    const data = old();
    const s = data.current;
    s.complete = false;
    s.passed = ['hull', 'decks', 'compartments', 'coating', 'window'];
    s.built.door = 20;
    const campaign = load(JSON.stringify(data));
    expect(campaign.current.built.door).toBeCloseTo(24, 9);
    expect(sim.currentStage(campaign)).toBe('door');
    expect(sim.designMissing(campaign)).toEqual([]);
  });

  it('a design other than the commanded one keeps its share by its own amounts, finished stays finished across the rounding', () => {
    // any_wood, 250 × 50 × 30: the old frame needs 482, the new 578 (not 482 × 1.2 = 578.4).
    const design = { ...old().current.design, hull_material: 'any_wood', hull_length: 250 };
    expect(amountFrom(design, 'frame', 600)).toBe(482);
    expect(sim.stageAmount(design, 'frame')).toBe(578);
    const withFrame = (frame: number) => {
      const data = JSON.parse(atYear(9)) as Json;
      for (const s of states(data) as Json[]) {
        s.design = { ...s.design, hull_material: 'any_wood', hull_length: 250 };
        s.built.frame = Math.min(s.built.frame, frame);
      }
      data.current.built.frame = frame;
      return load(JSON.stringify(data)).current;
    };
    const finished = withFrame(482);
    expect(finished.built.frame).toBe(578);
    expect(stageFinished(finished, 'frame')).toBe(true);
    const nearly = withFrame(481);
    expect(nearly.built.frame).toBeCloseTo((481 * 578) / 482, 9);
    expect(stageFinished(nearly, 'frame')).toBe(false);
  });

  it('restore points migrate the same way: returning to a year gives the migrated state of that year', () => {
    const campaign = load(SAVE_4);
    for (const year of [1, 3, 10, 22, 30]) {
      const back = sim.returnToYear(campaign, year)!;
      expect(back.current).toEqual(load(atYear(year)).current);
      expect(invalidStateField(back.current)).toBeNull();
    }
  });

  it('a stage whose amount is not known keeps what it holds; a broken state is left for the checks', () => {
    const migrate = (state: unknown) => (sim.MIGRATIONS[4]!({ formatVersion: 4, current: state, seasonStart: state, restorePoints: [state] }) as Json).current;
    const start = old().restorePoints[0];
    expect(migrate(start)).toEqual(start);
    expect(migrate(null)).toBeNull();
    expect(migrate('x')).toBe('x');
    const broken = { ...start, built: { ...start.built, frame: 'x' as unknown as number } };
    expect(migrate(broken)).toEqual(broken);
  });
});

describe('a new campaign plays the same after a save and a load (format 5)', () => {
  it('the same seed and plans give the same states, saved and loaded at every season', () => {
    let a = sim.newCampaign(11);
    let b = sim.newCampaign(11);
    for (let k = 0; k < 60; k++) {
      const ra = sim.referenceSeason(a);
      const rb = sim.referenceSeason(load(sim.serializeCampaign(b)));
      if (!ra.ok || !rb.ok) throw new Error('failed');
      a = ra.campaign;
      b = rb.campaign;
      expect(JSON.parse(JSON.stringify(b))).toEqual(a);
    }
    // Past the frame and the entrance.
    expect(a.current.passed).toEqual(['hull', 'door']);
  });
});
