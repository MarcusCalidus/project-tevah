import { describe, expect, it } from 'vitest';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { LOAD_CARGOS, ROLES } from '../../../../src/sim/ids.ts';
import type { RoleId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { working } from '../../../../src/sim/rt/draft.ts';
import type { WorkingMember } from '../../../../src/sim/rt/draft.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { nextStep } from '../../../../src/sim/rt/priority.ts';
import { allExplored, at, fedGame, LONG_PLAY_MS, patchRt, withMembers } from './helpers.ts';
import { playRandom } from './random-play.ts';

/*
 * Decision 193 and the bound of escape-line.test.ts: nobody carries on a line. The walks that may be
 * lines are the role's walks to work and to a pile (members.ts, `carryOut`); a member with a load brings
 * it in first, on the ways (loops.ts, `decide`: `carry`); and a load is taken up only on arrival at a
 * place (members.ts, `arrive`). So the bound for a recalled member on a line is the unloaded pace's, and
 * a save with a loaded member on a line is refused (straight.test.ts).
 */

const map = getMap();
const LAND = map.hexes.filter((h) => h.terrain !== 'water').map((h) => h.index);
const base = allExplored(fedGame(1, 1e6));

describe('decision 193: nobody carries on a line', () => {
  it('never begins a walk to work or to a pile with a load: every role and none, every cargo, at every piece of land, in every season', () => {
    let steps = 0;
    const carries = new Set<string>();
    for (let season = 0; season < 4; season++) {
      const s0 = patchRt(base, { tick: season * SEASON_TICKS + 100 });
      for (const role of [null, ...ROLES] as (RoleId | null)[]) {
        for (const cargo of LOAD_CARGOS) {
          for (const h of LAND) {
            const s = withMembers(s0, { shem: { where: at(h), route: [], role, zone: role === null ? null : centreOf(h), load: { cargo, amount: 10 }, doing: 'idle', why: null } });
            const w = working(s);
            const step = nextStep(w, w.members.find((m) => m.id === 'shem') as WorkingMember);
            steps++;
            if (step.kind === 'go') {
              expect(['walk_to_work', 'walk_to_pile'], `${role}/${cargo}/${h}`).not.toContain(step.doing);
              carries.add(step.doing);
            }
          }
        }
      }
    }
    // Every case is a walk to bring the load in (or home), never a line's walk.
    expect(steps).toBe(4 * (ROLES.length + 1) * LOAD_CARGOS.length * LAND.length);
    expect([...carries].sort()).toEqual(['carry']);
  });

  it(
    'has no tick, in two campaigns of ten years at random, at which a member on a line carries anything; lines are walked in them',
    () => {
      let lineTicks = 0;
      for (const seed of [1, 2]) {
        playRandom(seed, 10, {
          each: (c) => {
            for (const m of c.current.members) {
              if (m.where.kind !== 'line') continue;
              lineTicks++;
              expect(m.load, `seed ${seed}, tick ${c.current.tick}, ${m.id}`).toBeNull();
            }
          },
        });
      }
      // Measured: 8,183 member-ticks on lines in the two campaigns (9,220 before balance pass 4).
      expect(lineTicks).toBe(8183);
    },
    LONG_PLAY_MS,
  );
});
