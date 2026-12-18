import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { actCampaign, returnTo, returnYears, tickCampaign } from '../../../../src/sim/rt/campaign.ts';
import type { RtCampaign, RtRestorePoint } from '../../../../src/sim/rt/campaign.ts';
import { checkOrder } from '../../../../src/sim/rt/errands.ts';
import { loadRtCampaign, serializeRtCampaign } from '../../../../src/sim/rt/saves.ts';
import { currentOf } from '../../../../src/sim/rt/stages.ts';
import { yearOfTick } from '../../../../src/sim/rt/time.ts';
import type { RtEvent } from '../../../../src/sim/rt/types.ts';
import { invalidRtStateField } from '../../../../src/sim/rt/validate.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import type { Failure } from '../../../../src/sim/types.ts';
import { CAREFUL } from '../../../../tools/campaign/rt-policy.ts';
import type { Trigger } from '../../../../tools/campaign/rt-policy.ts';
import { earlierYear } from '../../../../tools/campaign/tick-driver.ts';

/*
 * Step 32d's review (item 4.6): the season engine's tests played carried-over saves on with its reference strategy
 * (format4.test.ts and format5.test.ts at cf51d0b8: formats 1, 2 and 3 for 12 seasons; the recorded format-4 save
 * returned to years 3, 10 and 30). With the season engine gone, the same saves are carried over into real time
 * (rules section 18) and played on by the harness's careful player (tools/campaign/rt-policy.ts), asked as the tick
 * driver asks it; a failure goes back as the tick driver goes back (the earliest point the panel offers that was not
 * tried for that tick). The counterpart of the reference strategy, not the same player: where the season engine's
 * test played on without a failure and real time fails, the failure is measured and held here, with the return the
 * panel offers, as rt/saves.test.ts does for the format-3 save.
 */

// A save as plain JSON, to be edited by hand.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const SAVE_3 = readFileSync(new URL('../saves/format3-seed5-turn22.json', import.meta.url), 'utf8');
const SAVE_4 = readFileSync(new URL('../saves/format4-seed7-complete.json', import.meta.url), 'utf8');

function eachState(data: Json, change: (s: Json) => Json): Json {
  return { ...data, current: change(data.current), seasonStart: change(data.seasonStart), restorePoints: data.restorePoints.map(change) };
}

/** Format 3 to 2: `warn_response` events lose the member (the reverse of MIGRATIONS[2]; as format4.test.ts). */
function toFormat2(data: Json): Json {
  const state = (s: Json) => ({
    ...s,
    lastEvents: s.lastEvents.map((e: Json) => {
      if (e.id !== 'warn_response') return e;
      const params = { ...e.params };
      delete params.member;
      return { ...e, params };
    }),
  });
  return eachState({ ...data, formatVersion: 2 }, state);
}

/** Format 2 to 1: the states lose the tools and the smith's flag (the reverse of MIGRATIONS[1]; as format4.test.ts). */
function toFormat1(data: Json): Json {
  const state = (s: Json) => {
    const copy = { ...s };
    delete copy.tools;
    delete copy.smithOfferTold;
    return copy;
  };
  return eachState({ ...toFormat2(data), formatVersion: 1 }, state);
}

/** The format-4 save of the same campaign returned to `year` (as format5.test.ts). */
function atYear(year: number): string {
  const data = JSON.parse(SAVE_4) as Json;
  const state = data.restorePoints[year - 1];
  return JSON.stringify({ formatVersion: 4, current: state, seasonStart: state, restorePoints: data.restorePoints.slice(0, year) });
}

function carried(text: string): RtCampaign {
  const r = loadRtCampaign(text);
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(r.carriedOver).toBe(true);
  return r.campaign;
}

interface Played {
  readonly campaign: RtCampaign;
  /** Each failure with the tick it came at and the tick the campaign went back to. */
  readonly failures: readonly { readonly at: number; readonly failure: Failure; readonly back: number }[];
  readonly refused: number;
}

const pointKey = (p: RtRestorePoint): string => (p.kind === 'year' ? `year:${p.year}` : 'season');

/**
 * Plays a campaign on with the careful player until `done` holds or the tick `limit` is reached, asking it as the tick
 * driver does (at the start, at each season's start, after events, a member become idle and an errand ended; again
 * while its actions change something, three rounds at most). `each` sees every tick played. Every season start is a
 * valid state that is saved and loaded unchanged.
 */
function playOn(start: RtCampaign, done: (c: RtCampaign) => boolean, limit: number, each?: (c: RtCampaign, events: readonly RtEvent[]) => void): Played {
  const policy = CAREFUL.make();
  const failures: { at: number; failure: Failure; back: number }[] = [];
  const tried = new Map<number, Set<string>>();
  let c = start;
  let pending: Trigger[] = ['start'];
  let events: RtEvent[] = [];
  let failure: Failure | null = null;
  let refused = 0;
  while (!done(c) && c.current.tick < limit) {
    if (c.current.tick % SEASON_TICKS === 0) {
      expect(invalidRtStateField(c.current), `tick ${c.current.tick}`).toBeNull();
      const saved = loadRtCampaign(serializeRtCampaign(c));
      expect(saved.ok && saved.campaign, `tick ${c.current.tick}`).toEqual(c);
      if (!pending.includes('start') && !pending.includes('failure')) pending.push('season');
    }
    if (pending.length > 0) {
      for (let round = 0; round < 3; round++) {
        const s = c.current;
        const actions = policy({ view: view(s), events, triggers: pending, checkOrder: (m, o) => checkOrder(s, m, o), failure });
        let changed = false;
        for (const a of actions) {
          const r = actCampaign(c, a);
          if (!r.ok) refused++;
          else if (r.campaign.current !== c.current) {
            changed = true;
            c = r.campaign;
          }
        }
        events = [];
        failure = null;
        if (!changed) break;
      }
      pending = [];
    }
    const before = c.current;
    const r = tickCampaign(c);
    if (!r.ok) {
      if (!('failure' in r)) throw new Error('a tick refused');
      const at = before.tick;
      c = r.campaign;
      const seen = tried.get(at) ?? new Set<string>();
      tried.set(at, seen);
      const earliest = [...r.offers].reverse().find((p) => !seen.has(pointKey(p))) ?? earlierYear(r.offers, seen, returnYears(c), yearOfTick(c.current.tick));
      const back = earliest && returnTo(c, earliest);
      if (earliest && back) {
        c = back;
        seen.add(pointKey(earliest));
      }
      failures.push({ at, failure: r.failure, back: c.current.tick });
      if (failures.length > 4) break;
      pending = ['failure'];
      failure = r.failure;
      events = [];
      continue;
    }
    c = r.campaign;
    each?.(c, r.events);
    if (r.events.length > 0) {
      events.push(...r.events);
      if (!pending.includes('event')) pending.push('event');
    }
    c.current.members.forEach((m, k) => {
      const was = before.members[k];
      if (!was) return;
      if (m.doing === 'idle' && (was.doing !== 'idle' || was.why !== m.why) && !pending.includes('idle')) pending.push('idle');
      if (was.order !== null && m.order === null && !pending.includes('errand_done')) pending.push('errand_done');
    });
  }
  return { campaign: c, failures, refused };
}

describe('carried-over saves of formats 1, 2 and 3 played on in real time', () => {
  it('formats 1 and 2 play on as format 3 does: the same failure at the same tick, the same return, then on to season 34', { timeout: 60_000 }, () => {
    // The season engine's test played all three on for 12 seasons (turn 22 to 34) without a failure. In real time the
    // harness's careful player fails once: its farmers' zones do not reach the carried field with its standing crop
    // (the crop is carried as the save holds it; rt/saves.test.ts holds that, and plays the same save with the
    // suggested roles without the larder running out), so the larder runs out at the end of season 23 (5 of the 8
    // meals; measured), and the player goes back to the start of year 5 and plays on from there. The failure is the
    // player's, not the carry-over's: what this test holds of the carry-over is that formats 1 and 2 are carried
    // exactly as format 3 is (`rest`, the fields with their crop among it) and play on exactly as it does.
    const saves = { 3: SAVE_3, 2: JSON.stringify(toFormat2(JSON.parse(SAVE_3) as Json)), 1: JSON.stringify(toFormat1(JSON.parse(SAVE_3) as Json)) };
    const from3 = carried(SAVE_3);
    for (const [version, text] of Object.entries(saves)) {
      expect(JSON.parse(text).formatVersion).toBe(Number(version));
      const start = carried(text);
      // Formats 1 and 2 lose who warned, format 1 the tools and the smith's flag too; everything else is carried the same.
      const rest = (c: RtCampaign) => [c.current, ...c.seasonStarts, ...c.yearStarts].map((s) => ({ ...s, tools: null, smithOfferTold: null, lastEvents: null }));
      expect(rest(start)).toEqual(rest(from3));
      expect(start.current.tick).toBe(22 * SEASON_TICKS);
      if (version === '1') {
        expect(start.current.tools).toEqual({ felling: 100, shaping: 100 });
        expect(start.current.smithOfferTold).toBe(false);
      } else {
        expect(start.current.tools).toEqual(from3.current.tools);
        expect(start.current.smithOfferTold).toBe(true);
      }
      const played = playOn(start, () => false, 34 * SEASON_TICKS);
      expect(played.failures, `format ${version}`).toEqual([{ at: 24 * SEASON_TICKS - 1, failure: { id: 'food_out', params: { needed: 8, available: 5 } }, back: 16 * SEASON_TICKS }]);
      expect(played.refused).toBe(0);
      expect(played.campaign.current.tick).toBe(34 * SEASON_TICKS);
      expect(returnYears(played.campaign)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      // Returning to a carried year works too.
      const back = returnTo(played.campaign, { kind: 'year', year: 2 });
      expect(back && invalidRtStateField(back.current)).toBeNull();
      expect(back?.current.tick).toBe(4 * SEASON_TICKS);
    }
  });
});

describe('the recorded format-4 save, carried over at years 3, 10 and 30 and played on in real time', () => {
  const STAGE_KEYS = ['frame', 'door', 'deck_1', 'deck_2', 'deck_3', 'deck_4', 'compartments', 'coating', 'window'] as const;
  const built = (c: RtCampaign) => STAGE_KEYS.reduce((sum, s) => sum + c.current.built[s], 0);

  it('year 3, the frame under way and the entrance not set: the frame waits for the entrance, then goes on', () => {
    const campaign = carried(atYear(3));
    expect(currentOf(campaign.current)).toBe('frame');
    expect(view(campaign.current).designMissing).toEqual(['door']);
    expect(view(campaign.current).designNeeded).toBe('door');
    const frame = campaign.current.built.frame;
    const played = playOn(campaign, () => false, campaign.current.tick + 8 * SEASON_TICKS);
    expect(played.failures).toEqual([]);
    expect(played.refused).toBe(0);
    expect(played.campaign.current.design.door_position).toBe('side');
    expect(played.campaign.current.built.frame).toBeGreaterThan(frame);
  });

  it('year 10, past the frame without an entrance: the entrance is the next to set and build; then the decks go on with what they hold', { timeout: 60_000 }, () => {
    const campaign = carried(atYear(10));
    expect(campaign.current.passed).toEqual(['hull']);
    expect(currentOf(campaign.current)).toBe('door');
    expect(view(campaign.current).designMissing).toEqual(['door']);
    expect(campaign.current.built.frame).toBe(720);
    // The season engine's test reached the entrance without a failure. In real time the harness's careful player sows
    // too little in year 10 (the larder is carried as the save holds it) and the larder runs out at the end of the
    // second season of year 11 (7.5 of the 8 meals; measured); it goes back to the start of year 10, with the crop
    // planned with more margin (rt-policy.ts, after `food_out`). The failure is the player's, not the carry-over's.
    let deckBefore = campaign.current.built.deck_1;
    const played = playOn(campaign, (c) => c.current.passed.includes('door'), campaign.current.tick + 40 * SEASON_TICKS, (c) => {
      if (c.current.tick % SEASON_TICKS === 0 && !c.current.passed.includes('door')) deckBefore = Math.min(deckBefore, c.current.built.deck_1);
    });
    expect(played.failures).toEqual([{ at: 42 * SEASON_TICKS - 1, failure: { id: 'food_out', params: { needed: 8, available: 7.5 } }, back: 36 * SEASON_TICKS }]);
    expect(played.refused).toBe(0);
    const doorDone = played.campaign;
    expect(doorDone.current.passed).toEqual(['hull', 'door']);
    expect(doorDone.current.built.door).toBe(60);
    expect(deckBefore).toBe(campaign.current.built.deck_1);
    expect(doorDone.current.built.deck_1).toBeGreaterThanOrEqual(campaign.current.built.deck_1);
    expect(currentOf(doorDone.current)).toBe('deck_1');
    expect(built(doorDone)).toBeGreaterThan(built(campaign));
  });

  it('year 30, the coating under way and the entrance not set: the entrance first, then the coating; Lamech’s death is not told again', { timeout: 60_000 }, () => {
    const campaign = carried(atYear(30));
    expect(currentOf(campaign.current)).toBe('door');
    expect(campaign.current.passed).toEqual(['hull', 'decks', 'compartments']);
    // The season of Lamech's death is carried as the save holds it (format5.test.ts at cf51d0b8 held the same of the loader), and lies behind.
    const was = (JSON.parse(SAVE_4) as Json).restorePoints[29];
    expect(was.lamechDeathTurn).toBeGreaterThanOrEqual(0);
    expect(campaign.current.lamechDeathSeason).toBe(was.lamechDeathTurn);
    expect(campaign.current.lamechDeathSeason).toBeLessThan(campaign.current.tick / SEASON_TICKS);
    const coating = campaign.current.built.coating;
    let told = 0;
    const played = playOn(campaign, (c) => c.current.complete, campaign.current.tick + 200 * SEASON_TICKS, (c, events) => {
      told += events.filter((e) => e.id === 'lamech_death').length;
      if (c.current.passed.includes('door')) expect(c.current.built.coating).toBeGreaterThanOrEqual(coating);
    });
    expect(played.failures).toEqual([]);
    expect(played.refused).toBe(0);
    expect(told).toBe(0);
    expect(played.campaign.current.complete).toBe(true);
    expect(played.campaign.current.passed).toEqual(['hull', 'decks', 'compartments', 'door', 'coating', 'window']);
  });
});
