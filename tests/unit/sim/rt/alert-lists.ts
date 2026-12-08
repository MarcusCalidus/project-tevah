import { describe, expect, it } from 'vitest';
import type { RegionId } from '../../../../src/sim/ids.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import type { RtCampaign } from '../../../../src/sim/rt/campaign.ts';
import { inDangerFrom } from '../../../../src/sim/rt/danger.ts';
import type { RtEvent, RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { LONG_PLAY_MS } from './helpers.ts';
import { playRandom } from './random-play.ts';

/*
 * Step 21, the second review of step 21 (point 2): an alert's list is who would be in danger if nothing
 * were done, one and the same at every tick for the event's flag (at the tick the alert comes), the
 * state, the view and the recall by region. Played over long random campaigns in two files
 * (alert-lists-a and -b.test.ts) that run side by side.
 */

/** What one tick's state and events show of the alerts, checked against `inDangerFrom` and the recall by region; the number of alerts with somebody listed. */
function checkTick(state: RtState, events: readonly RtEvent[]): number {
  const shown = view(state).alerts;
  let listed = 0;
  expect(shown.map((a) => a.region)).toEqual(state.alerts.map((a) => a.region));
  for (const a of state.alerts) {
    const at = `tick ${state.tick}, ${a.region}`;
    const now = inDangerFrom(state, a.region);
    expect(a.members, at).toEqual(now);
    expect(shown.find((x) => x.region === a.region)?.members, at).toEqual(now);
    const told = events.find((e) => e.id === 'region_threatened' && e.params.region === a.region);
    if (told) expect(told.params.concerns, at).toBe(now.length > 0);
    // The recall by region: refused with nobody in danger; otherwise everybody listed is recalled from
    // the region, and nobody else's recall changes.
    const r = act(state, { type: 'recall', region: a.region });
    if (now.length === 0) {
      expect(r, at).toEqual({ ok: false, reason: 'no_alert' });
      continue;
    }
    listed++;
    expect(r.ok, at).toBe(true);
    if (!r.ok) continue;
    for (const [k, m] of r.state.members.entries()) {
      const was = state.members[k];
      if (now.includes(m.id)) expect(m.recall?.from, `${at}, ${m.id}`).toContain(a.region as RegionId);
      else expect(m.recall, `${at}, ${m.id}`).toEqual(was?.recall);
    }
  }
  return listed;
}

/** The test of some seeds, each played `years` years with the options given. */
export function describeAlertLists(name: string, runs: readonly { readonly seed: number; readonly years: number; readonly reckless?: boolean; readonly farEast?: boolean }[]): void {
  describe(`the second review of step 21: an alert's list is who is in danger now, alike for the event, the state, the view and the recall (${name})`, () => {
    it.each(runs)('seed $seed, $years years: one and the same set at every tick', ({ seed, years, reckless, farEast }) => {
      let ticks = 0;
      let listed = 0;
      playRandom(seed, years, {
        reckless: reckless === true,
        farEast: farEast === true,
        each: (c: RtCampaign, events) => {
          ticks++;
          listed += checkTick(c.current, events);
        },
      });
      expect(ticks).toBeGreaterThan(years * 1000);
      // The runs cover alerts with somebody in danger (a careful player recalls at once: 34 ticks of it in
      // the shortest run).
      expect(listed).toBeGreaterThan(20);
    }, LONG_PLAY_MS);
  });
}
