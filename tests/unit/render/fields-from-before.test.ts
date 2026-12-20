import { describe, expect, it } from 'vitest';
import { getMap, playerView, rtEngine } from '../../../src/sim/index.ts';
import type { GroundView } from '../../../src/art/ground-view.ts';
import { riverCourse } from '../../../src/art/placement.ts';
import { groundFieldsWork } from '../../../src/render/fields.ts';
import type { FieldsWork } from '../../../src/render/fields.ts';
import { shownHex, stateOf } from '../../../src/render/explored.ts';
import { RtSync } from '../../../src/render/rt-view.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';
import { policyOf } from './rt-harness.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/**
 * Step 25b, round 2: when land opens while the clock runs, the mist and the washes are worked out
 * again only where the hexes that changed reach (fields.ts `groundFieldsWork` from the picture
 * before). The picture must be byte for byte the one made afresh: on three seeds of the careful
 * player at every change of the shown land or a region's state, and going through the season
 * engine's fixtures forwards and back (land hidden again on a return to an earlier year).
 */

const map = getMap();
const rivers = riverCourse(map).rivers;

const inputOf = (view: GroundView) => ({ shown: (h: number) => shownHex(map, view, h), state: stateOf(map, view), rivers });

/** The picture made from the one before, against the picture made afresh. */
function step(before: FieldsWork | null, view: GroundView, label: string): FieldsWork {
  const next = groundFieldsWork(map, inputOf(view), before);
  const fresh = groundFieldsWork(map, inputOf(view), null);
  expect(next.flags, label).toBe(fresh.flags);
  expect(Buffer.compare(Buffer.from(next.fields.data), Buffer.from(fresh.fields.data)), `${label}: the picture differs`).toBe(0);
  expect(Buffer.compare(Buffer.from(next.fields.hidden), Buffer.from(fresh.fields.hidden)), label).toBe(0);
  return next;
}

describe('the mist and the washes made from the picture before (fields.ts)', () => {
  for (const seed of [1, 3, 5]) {
    it(`seed ${seed}, 12 seasons: at every change of the land, the same bytes as made afresh`, () => {
      const sync = new RtSync(map);
      let work: FieldsWork | null = null;
      let changes = 0;
      let fromBefore = 0;
      const session = tickRunDriver(policyOf('reference'), () => ({
        tick: (_b, after) => {
          const view = rtEngine.view(after);
          const due = sync.next(view);
          const ground = sync.ground;
          if (!ground || !(due.mist || due.washes)) return;
          changes++;
          work = step(work, ground, `seed ${seed}, tick ${view.tick}`);
          if (work.fromBefore) fromBefore++;
        },
      })).open(seed, 12);
      for (let i = 0; i < 12; i++) if (session.advance().status !== 'playing') break;
      expect(changes).toBeGreaterThan(10);
      expect(fromBefore).toBeGreaterThan(changes / 2);
    }, 300_000);
  }

  it('through the fixtures forwards and back', () => {
    const names = ['start', 'early', 'midgame', 'design', 'late', 'complete', 'stage_end', 'lamech'] as const;
    let work: FieldsWork | null = null;
    for (const f of [...names, ...[...names].reverse()]) work = step(work, playerView(fixtureState(f)), f);
  }, 120_000);
});
