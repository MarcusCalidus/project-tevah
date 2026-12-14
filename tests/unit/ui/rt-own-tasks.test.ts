import { describe, expect, it } from 'vitest';
import type { RtRoleOutlook } from '../../../src/app/rt-interface.ts';
import { setLanguage } from '../../../src/i18n/index.ts';
import { rtBringsTaskKey, rtRoleOwnTasks } from '../../../src/i18n/rt-keys.ts';
import { FIXTURES, fixtureCampaign, rt, serializeCampaign } from '../../../src/sim/index.ts';
import type { RtRoleId, TaskId } from '../../../src/sim/index.ts';
import { bringsModel } from '../../../src/ui/rt/brings.ts';
import { keysOf } from '../../../src/ui/rt/keys.ts';
import { zonePlaces } from '../../../src/ui/rt/places.ts';
import { harness, started, stepThrough } from '../app/rt/helpers.ts';

/*
 * `ROLE_OWN_TASKS` (src/i18n/rt-keys.ts) is a table of the interface's: the work each role is named for, so that a season's work is named on a
 * role's lines only where it is more. The simulation does not tell it, so this test holds the table against the simulation: over the real
 * outlooks of every role, for every member, at every place the lists offer, in each prepared game of the tests and three stretches of play
 * on, every task the table calls a role's own does occur as that role's work, and any other task a role is given is named on its lines.
 */
setLanguage('en');

const seen = new Map<RtRoleId, { tasks: Set<TaskId>; outlooks: RtRoleOutlook[] }>();

async function collect(): Promise<void> {
  for (const role of rt.ROLES) seen.set(role, { tasks: new Set(), outlooks: [] });
  for (const name of FIXTURES) {
    const h = harness({ campaignText: serializeCampaign(fixtureCampaign(name)) });
    const controller = await started(h, 1);
    for (let round = 0; round < 3; round++) {
      const view = controller.view();
      if (view) {
        for (const member of view.members) {
          for (const role of rt.ROLES) {
            for (const zone of [null, ...zonePlaces(view, role).map((place) => place.point)]) {
              const result = controller.outlook(member.id, role, zone);
              if (!result?.ok || result.outlook === null) continue;
              const found = seen.get(role);
              found?.outlooks.push(result.outlook);
              for (const task of result.outlook.tasks) found?.tasks.add(task);
            }
          }
        }
      }
      await controller.dispatch({ type: 'resume' }).catch(() => undefined);
      await stepThrough(controller, 400);
    }
    controller.dispose();
  }
}

describe('the table of the roles\' own tasks, held against the simulation', async () => {
  await collect();

  it('every task the table calls a role\'s own occurs as that role\'s work, in the outlooks of real games', () => {
    for (const role of rt.ROLES) {
      const found = seen.get(role);
      expect(found?.outlooks.length, role).toBeGreaterThan(0);
      for (const task of rtRoleOwnTasks(role)) expect(found?.tasks.has(task), `${role} ${task}`).toBe(true);
    }
  });

  it('a task outside the table is named on the role\'s lines, never hidden; work that is all its own is not named', () => {
    let extra = 0;
    for (const role of rt.ROLES) {
      const own = rtRoleOwnTasks(role);
      for (const outlook of seen.get(role)?.outlooks ?? []) {
        const model = bringsModel(outlook, own);
        if (outlook.tasks.length === 0 || (model?.line ?? null) !== null) continue;
        const named = (model?.tasks ?? []).flatMap((line) => keysOf(line));
        const more = outlook.tasks.filter((task) => !own.includes(task));
        if (more.length === 0) {
          expect(named, role).toEqual([]);
          continue;
        }
        extra++;
        // The season's work is named whole: its own tasks too, beside the one that is more.
        for (const task of outlook.tasks) expect(named, `${role} ${task}`).toContain(rtBringsTaskKey(task));
      }
    }
    // Not vacuous: the games of the tests do give a role work that is not its own (a joiner who hews, a farmer who stores).
    expect(extra).toBeGreaterThan(0);
    expect(seen.get('joiner')?.tasks.has('hew')).toBe(true);
    expect(seen.get('farmer')?.tasks.has('store')).toBe(true);
  });
});
