import { describe, expect, it } from 'vitest';
import { fixtureState } from '../../../src/sim/fixtures.ts';
import { FIXTURES } from '../../../src/sim/ids.ts';
import { carryState } from '../../../src/sim/rt/saves.ts';
import type { RtState } from '../../../src/sim/rt/types.ts';
import { openFor } from '../../../src/sim/rt/walk.ts';
import { knownZoneLand, regionStatuses, zoneKindOf, zoneLand } from '../../../src/sim/rt/zones.ts';
import { CAREFUL, CARELESS } from '../../../tools/campaign/rt-policy.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';

/*
 * Step 22c, the review's F1: the answers about a role are now worked out from explored land alone
 * (zones.ts `knownZoneLand`). That never makes a zone a game holds invalid: for every zone a member
 * holds in seeded campaigns (every 50 ticks; the fixtures carried over hold none), the land the player can
 * know is the land the engine works, and the zone takes in land under the one exactly when it does
 * under the other. Only the reason a zone without land gives may differ (`unexplored` where land in
 * its reach is not explored, whatever it is).
 */

/** Every held zone of a state against both readings, counted by role in `roles`; the number of zones looked at. */
function compare(s: RtState, at: string, roles: Set<string> = new Set()): number {
  const status = regionStatuses(s.regions);
  let n = 0;
  for (const m of s.members) {
    if (m.role === null || m.zone === null) continue;
    const kind = zoneKindOf(m.role);
    if (kind === null) continue;
    const open = openFor({ status }, m);
    const engine = zoneLand(s, kind, m.zone, open);
    const known = knownZoneLand(s, kind, m.zone, open);
    expect(known.land, `${at}: ${m.id} ${m.role}`).toEqual(engine.land);
    expect(known.shortfall === null, `${at}: ${m.id} ${m.role}`).toBe(engine.shortfall === null);
    if (engine.shortfall !== null && engine.shortfall !== 'zone_empty' && engine.shortfall !== 'unexplored') expect(known.shortfall).toBe(engine.shortfall);
    roles.add(m.role);
    n++;
  }
  return n;
}

describe('step 22c: no zone a game holds becomes invalid by the answers from explored land (F1)', () => {
  it('the fixtures carried over hold no zone (tier 1 has none), so none can become invalid there', () => {
    let n = 0;
    for (const name of FIXTURES) n += compare(carryState(fixtureState(name)), name);
    expect(n).toBe(0);
  });

  it.each([
    ['careful', 1],
    ['careful', 2],
    ['careful', 3],
    ['few_farmers', 1],
  ] as const)('holds in a campaign of the %s player, seed %i, over six years', { timeout: 120_000 }, (name, seed) => {
    const policy = name === 'careful' ? CAREFUL : CARELESS.find((p) => p.name === name);
    if (!policy) throw new Error(name);
    let zones = 0;
    const roles = new Set<string>();
    playRun(
      tickRunDriver(policy, () => ({
        tick(before) {
          if (before.tick % 50 === 0) zones += compare(before, `tick ${before.tick}`, roles);
        },
      })),
      seed,
      24,
    );
    expect(zones).toBeGreaterThan(1000);
    // The careful player gives haulers no zone; a hauler's zone is held against the land in role-unseen.test.ts.
    expect([...roles].sort()).toEqual(name === 'careful' ? ['farmer', 'feller', 'tar_gatherer'] : expect.arrayContaining(['farmer', 'feller']));
  });
});
