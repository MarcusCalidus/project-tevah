import { describe, expect, it } from 'vitest';
import { SEASON_TICKS, THREAT_WINDOW_SEASONS } from '../../../../src/sim/data/rt.ts';
import { loadRtCampaign, serializeRtCampaign } from '../../../../src/sim/rt/saves.ts';
import { fnv1a, LONG_PLAY_MS } from './helpers.ts';
import { playRandom } from './random-play.ts';
import type { RandomPlay } from './random-play.ts';

/*
 * Step 21: long campaigns played at random (random-play.ts), with every alert answered at once by a
 * recall of everybody it concerns (rules sections 11 and 13). Food is filled up at every season's
 * start: whether a household feeds itself is step 22's balance.
 */

const YEARS = 40;
const YEAR_TICKS = 4 * SEASON_TICKS;
const END = YEARS * YEAR_TICKS;

const dangers = (p: RandomPlay) => p.failures.filter((f) => f.failure.id === 'member_in_danger');

describe('step 21: forty years at random, every alert answered', () => {
  const careful = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => ({ seed, play: playRandom(seed, YEARS) }));

  it.each(careful.map((c) => [c.seed, c.play] as const))('seed %i: no member is ever in danger, nobody steps into a region not open to them, and the campaign runs forty years', (_seed, play) => {
    expect(dangers(play)).toEqual([]);
    expect(play.trespasses).toEqual([]);
    expect(play.campaign.current.tick).toBe(END);
  });

  it('has alerts that concern members, recalls, and regions that turn unsafe and safe again, in these campaigns together', () => {
    const plays = careful.map((c) => c.play);
    expect(plays.reduce((n, p) => n + p.alerts.filter((a) => a.concerns).length, 0)).toBeGreaterThan(40);
    expect(plays.every((p) => p.recalledTicks > 0)).toBe(true);
    expect(plays.every((p) => p.turnedUnsafe > 30 && p.turnedSafe > 30)).toBe(true);
  });
});

describe('step 21: a reckless player, who sends members into threatened regions with the yes and leaves them there', () => {
  const reckless = [3, 4, 5, 6].map((seed) => ({ seed, play: playRandom(seed, YEARS, { reckless: true }) }));

  it.each(reckless.map((c) => [c.seed, c.play] as const))(
    'seed %i: a member in danger returns the campaign to the start of the season that began with the alert, and it goes on from every one to the fortieth year',
    (_seed, play) => {
      expect(dangers(play).length).toBeGreaterThan(0);
      for (const f of dangers(play)) {
        expect(f.back).toBe(f.at + 1 - THREAT_WINDOW_SEASONS * SEASON_TICKS);
        // The start of the year returned into and of the year before are offered too (the review of step 21).
        const year = Math.floor(f.back / YEAR_TICKS) + 1;
        const offered = [year, year - 1].filter((y) => y >= 1 && (y - 1) * YEAR_TICKS !== f.back);
        expect(f.offers).toEqual(offered.map((y) => ({ kind: 'year', year: y })));
      }
      // The only failure is the danger the player chose: nobody steps into a region without the yes.
      expect(play.failures.length).toBe(dangers(play).length);
      expect(play.trespasses).toEqual([]);
      expect(play.campaign.current.tick).toBe(END);
    },
  );

  // The lead's decision of 2026-12-08: the members sent in with the yes are on the alert's list, and
  // the region's recall brings them home too. The same reckless player, answering every alert with it
  // at once, is never in danger on the seeds that failed above.
  it.each([3, 4, 5, 6])('seed %i: sending members in with the yes and answering every alert at once with the region’s recall, no member is ever in danger in forty years', (seed) => {
    const play = playRandom(seed, YEARS, { reckless: true, atOnce: true });
    expect(play.failures).toEqual([]);
    expect(play.trespasses).toEqual([]);
    expect(play.recalledTicks).toBeGreaterThan(0);
    expect(play.campaign.current.tick).toBe(END);
  }, LONG_PLAY_MS);
});

describe('step 21: a campaign at random is the same every time, and survives being saved', () => {
  it('gives the same campaign for the same seed and the same play, and reads back from a save as it was', () => {
    const a = playRandom(12, 8, { reckless: true });
    const b = playRandom(12, 8, { reckless: true });
    expect(JSON.stringify(b.campaign)).toBe(JSON.stringify(a.campaign));
    expect(b.failures).toEqual(a.failures);
    expect(JSON.parse(JSON.stringify(a.campaign))).toEqual(a.campaign);
    const read = loadRtCampaign(serializeRtCampaign(a.campaign));
    expect(read).toMatchObject({ ok: true, carriedOver: false });
    if (read.ok) expect(read.campaign).toEqual(a.campaign);
  }, LONG_PLAY_MS);

  it('pins the campaign of seed 13 over eight years, reckless: an alert concerning members, a yes, recalls, a member in danger, a region’s whole course with a member beside it', () => {
    // Seed 12 until decision 192: with a season of 600 ticks its run has no yes and no member in danger;
    // seed 20 until decision 193, whose run since has no member beside a region as it turns unsafe.
    const p = playRandom(13, 8, { reckless: true });
    // What the run covers: if a change of the engine leaves one of these out, pick another run.
    expect(p.alerts.filter((a) => a.concerns).length).toBeGreaterThan(0);
    expect(p.consentTicks).toBeGreaterThan(0);
    expect(p.recalledTicks).toBeGreaterThan(0);
    expect(dangers(p).length).toBeGreaterThan(0);
    expect(p.turnedUnsafe).toBeGreaterThan(0);
    expect(p.turnedSafe).toBeGreaterThan(0);
    expect(p.nearAtUnsafe).toBeGreaterThan(0);
    // 79af26f8 at a16d4f9; the lead's decisions of 2026-12-08 changed the engine (the alerts' lists, a
    // farmer's season, a role taking effect on a way, the yes of an order belonging to it, the years
    // offered after a member in danger) and the reckless player (it recalls only the members it did not
    // send in); c1e35fab at 5bcc027, before the second review made the alert's list who is in danger
    // now, from the tick it comes. 269efd18 before step 22, whose farmer begins no walk in `sowing` or
    // `growing` that could not be back at the fields when the next season begins. 7e5e935b (seed 12)
    // before decision 192 made a season 600 ticks; 50f8bfda (seed 20) before the balance of step 22b
    // and decision 193. Decision 194 (the regions' course) leaves it as it is. 267d7913 before balance
    // pass 4 (farming at tier 1's rate, 1.5 for the tar's tasks and storing); the run still covers all
    // of the above.
    expect(fnv1a(JSON.stringify({ campaign: p.campaign, failures: p.failures }))).toBe('727a8304');
  }, LONG_PLAY_MS);
});
