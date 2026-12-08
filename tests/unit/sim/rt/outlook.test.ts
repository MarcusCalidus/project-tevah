import { describe, expect, it } from 'vitest';
import { STORES_TARGET } from '../../../../src/sim/data/food.ts';
import { SEASON_TICKS, STORE_RESERVE } from '../../../../src/sim/data/rt.ts';
import { stageAmount } from '../../../../src/sim/design.ts';
import { ROLES } from '../../../../src/sim/ids.ts';
import type { MemberId, RoleId, StageId } from '../../../../src/sim/ids.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act, checkRole } from '../../../../src/sim/rt/act.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { rtEngine } from '../../../../src/sim/rt/index.ts';
import { outlook } from '../../../../src/sim/rt/outlook.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { atStage } from '../helpers.ts';
import { acting, allExplored, fedGame, patchRt, run, withRegions } from './helpers.ts';

/*
 * Step 22c (rules section 17): what a member's role brings in a season at the present pace
 * (`RtViewMember.brings`), and the same asked for a role not given yet (`rtEngine.outlook`). How close
 * it comes to what the engine then does is held on the bench (tests/unit/campaign/rt-outlook.test.ts).
 */

const map = getMap();
const nearWood = map.forests.find((h) => map.hexes[h]?.region === 'home_valley') as number;

/** A state some way into play: roles given, members at work and on the ways, piles and fields in use. */
function busy(seed = 3): RtState {
  const s = acting(
    patchRt(allExplored(fedGame(seed, 1e6)), { learned: ['carpentry', 'tar_boiling', 'field_care'], stock: { ...fedGame(seed).stock, larder: 1e6, logs: 40, beams: 20, rawTar: 10 } }),
    { type: 'set_role', member: 'noah', role: 'feller', zone: centreOf(nearWood) },
    { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(nearWood) },
    { type: 'set_role', member: 'ham', role: 'hauler' },
    { type: 'set_role', member: 'japheth', role: 'hewer' },
    { type: 'set_role', member: 'noah_wife', role: 'farmer' },
    { type: 'set_role', member: 'shem_wife', role: 'joiner' },
    { type: 'set_role', member: 'ham_wife', role: 'pitch_worker' },
  );
  return run(s, 700);
}

/** Zones to ask about: none, and points on woods, a pit and the household's fields, near and far. */
const zones = [null, ...[nearWood, map.forests[map.forests.length - 1] as number, map.tarpits[0] as number, map.householdFields[0] as number, map.forests[5] as number].map(centreOf)];

describe('step 22c: what a member’s role brings in a season', () => {
  const s = busy();
  const v = view(s);

  it('is null without a role, and otherwise names the role, its tasks and what it gives and takes, as plain data', () => {
    for (const m of v.members) {
      if (m.role === null) expect(m.brings, m.id).toBeNull();
      else expect(m.brings?.role, m.id).toBe(m.role);
    }
    expect(v.members.find((m) => m.id === 'japheth')?.brings).toMatchObject({ role: 'hewer', tasks: ['hew'], gives: [{ resource: 'beams' }], takes: [{ resource: 'logs' }] });
    expect(v.members.find((m) => m.id === 'noah')?.brings).toMatchObject({ role: 'feller', tasks: ['fell'], gives: [{ resource: 'pile_logs' }], takes: [{ resource: 'timber' }] });
    for (const m of v.members) {
      for (const a of [...(m.brings?.gives ?? []), ...(m.brings?.takes ?? [])]) {
        expect(a.low, m.id).toBeLessThanOrEqual(a.amount + 1e-9);
        expect(a.high, m.id).toBeGreaterThanOrEqual(a.amount - 1e-9);
        expect(a.amount, m.id).toBeGreaterThanOrEqual(0);
        if (a.hex !== null) expect(s.explored[a.hex], m.id).toBe(1);
      }
    }
    expect(JSON.parse(JSON.stringify(v.members.map((m) => m.brings)))).toEqual(v.members.map((m) => m.brings));
  });

  it('asked for a role not given yet, gives the answer the view gives once the role is given, and refuses as checkRole refuses', () => {
    let asked = 0;
    for (const m of s.members) {
      for (const role of [null, ...(ROLES as readonly RoleId[])]) {
        for (const zone of zones) {
          const got = outlook(s, m.id, role, zone);
          const check = checkRole(s, m.id, role, zone);
          if (!check.ok) {
            expect(got, `${m.id} ${role}`).toEqual({ ok: false, reason: check.reason });
            continue;
          }
          const given = act(s, { type: 'set_role', member: m.id, role, zone, confirmed: true });
          expect(given.ok).toBe(true);
          if (!given.ok) continue;
          asked++;
          const shown = view(given.state).members.find((x) => x.id === m.id)?.brings;
          expect(got, `${m.id} ${role} ${JSON.stringify(zone)}`).toEqual({ ok: true, outlook: shown });
        }
      }
    }
    expect(asked).toBeGreaterThan(100);
  });

  it('asked with the yes a threatened zone needs, gives what the role would bring with that yes', () => {
    const threatened = withRegions(s, { river_bend: 'threatened' });
    const wood = map.forests.find((h) => map.hexes[h]?.region === 'river_bend') as number;
    expect(checkRole(threatened, 'japheth', 'feller', centreOf(wood))).toMatchObject({ ok: true, notes: ['region_threatened'] });
    const got = outlook(threatened, 'japheth', 'feller', centreOf(wood));
    expect(got.ok && got.outlook?.gives.length).toBeGreaterThan(0);
    const given = acting(threatened, { type: 'set_role', member: 'japheth', role: 'feller', zone: centreOf(wood), confirmed: true });
    expect(got).toEqual({ ok: true, outlook: view(given).members.find((x) => x.id === 'japheth')?.brings });
  });

  it('is the same for two states equal in everything the view shows: unity, the tools and practice anywhere in their words and levels, the seed, the violence', () => {
    // `a` with each value at the bottom of its word or level, `b` with each near the top of the same one.
    const bottom = (v: number, mins: readonly number[]) => mins.filter((m) => m <= v).reduce((x, y) => Math.max(x, y), 0);
    const top = (v: number, mins: readonly number[], max: number) => (mins.filter((m) => m > v).reduce((x, y) => Math.min(x, y), max + 1) - 1);
    const unityMins = [0, 25, 50, 65, 80, 95];
    const toolMins = [0, 30, 60];
    const practiceMins = [0, 4, 12, 28];
    const a = patchRt(s, {
      unity: bottom(s.unity, unityMins),
      tools: { ...s.tools, felling: bottom(s.tools.felling, toolMins), shaping: bottom(s.tools.shaping, toolMins) },
      members: s.members.map((m) => ({ ...m, practice: { ...m.practice, fell: bottom(m.practice.fell, practiceMins), hew: bottom(m.practice.hew, practiceMins) } })),
    });
    const b = patchRt(s, {
      unity: top(s.unity, unityMins, 100),
      seed: s.seed + 7,
      violence: s.violence + 9,
      tools: { ...s.tools, felling: top(s.tools.felling, toolMins, 100), shaping: top(s.tools.shaping, toolMins, 100) },
      members: s.members.map((m) => ({ ...m, practice: { ...m.practice, fell: top(m.practice.fell, practiceMins, 40) - 0.5, hew: top(m.practice.hew, practiceMins, 40) - 0.5 } })),
    });
    expect(a.unity).not.toBe(b.unity);
    expect(view(a).unity).toBe(view(b).unity);
    expect(view(b).members.map((m) => m.brings)).toEqual(view(a).members.map((m) => m.brings));
    expect(view(b).food).toEqual(view(a).food);
    for (const m of s.members) {
      for (const role of ROLES as readonly RoleId[]) expect(outlook(b, m.id, role, zones[1] ?? null)).toEqual(outlook(a, m.id, role, zones[1] ?? null));
    }
  });

  it('shows unity only as its effect on the amounts: another word of unity, other amounts', () => {
    const close = view(patchRt(s, { unity: 100 })).members.find((m) => m.id === 'japheth')?.brings;
    const divided = view(patchRt(s, { unity: 30 })).members.find((m) => m.id === 'japheth')?.brings;
    expect(divided?.gives[0]?.amount).toBeLessThan(close?.gives[0]?.amount ?? 0);
    expect(JSON.stringify(divided)).not.toContain('unity');
  });

  it('counts the team: a second hewer makes each one’s season bring more than one alone', () => {
    const alone = view(s).members.find((m) => m.id === 'japheth')?.brings?.gives[0]?.amount ?? 0;
    const two = view(acting(s, { type: 'set_role', member: 'ham_wife', role: 'hewer' })).members.find((m) => m.id === 'japheth')?.brings?.gives[0]?.amount ?? 0;
    expect(two).toBeGreaterThan(alone);
  });

  it('is pure: the state is left as it was, the answer is frozen, and the same state gives the same answer', () => {
    const text = JSON.stringify(s);
    const ids: MemberId[] = ['noah', 'ham_wife'];
    const first = ids.map((id) => outlook(s, id, 'feller', centreOf(nearWood)));
    expect(JSON.stringify(s)).toBe(text);
    expect(Object.isFrozen(first[0])).toBe(true);
    expect(ids.map((id) => outlook(JSON.parse(text) as RtState, id, 'feller', centreOf(nearWood)))).toEqual(first);
    expect(rtEngine.outlook(s, 'noah', 'feller', centreOf(nearWood))).toEqual(first[0]);
  });
});

describe('step 22c: an outlook never promises more than is left to do', () => {
  /** A state at `stage` with `left` of it still to build, every skill of it learned, beams, pitch and food at hand. */
  function near(stage: StageId, left: number, larder = 1e6, stores = 0): RtState {
    const late = atStage(newGame(1), stage);
    const s0 = fedGame(1, larder);
    const amount = stageAmount(late.design, stage) ?? 0;
    return patchRt(allExplored(s0), {
      design: late.design,
      built: { ...late.built, [stage]: amount - left },
      passed: late.passed,
      learned: ['carpentry', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying'],
      stock: { ...s0.stock, larder, stores, beams: 500, pitch: 500, logs: 500 },
    });
  }
  const brings = (s: RtState, id: MemberId) => view(s).members.find((m) => m.id === id)?.brings;

  it.each([
    ['frame', 'joiner', 'beams'],
    ['coating', 'pitch_worker', 'pitch'],
  ] as const)('a %s stage nearly built: the %s brings what is left of it, shared in a team, and the engine builds that much', (stage, role, material) => {
    const s = acting(near(stage, 3), { type: 'set_role', member: 'japheth', role });
    expect(brings(s, 'japheth')).toMatchObject({ gives: [{ resource: 'stage', stage, amount: 3 }], takes: [{ resource: material, amount: 3 }] });
    const two = acting(s, { type: 'set_role', member: 'ham', role });
    expect(brings(two, 'japheth')?.gives[0]?.amount).toBeCloseTo(1.5, 9);
    // With far more left, a season's work at the present pace.
    const open = brings(acting(near(stage, 400), { type: 'set_role', member: 'japheth', role }), 'japheth')?.gives[0]?.amount ?? 0;
    expect(open).toBeGreaterThan(3);
    expect(open).toBeLessThan(400);
    // The engine, a season on: the stage built to its end, no more.
    const after = run(s, SEASON_TICKS);
    expect(after.built[stage] - s.built[stage]).toBeCloseTo(3, 9);
  });

  it('a storekeeper stores no more than the larder holds beyond its reserve, nor than the stores lack', () => {
    const at = (larder: number, stores: number) => brings(acting(near('coating', 400, larder, stores), { type: 'set_role', member: 'noah', role: 'storekeeper' }), 'noah');
    // The compartments come before the coating: storing is allowed.
    expect(at(1e6, 0)?.gives[0]?.amount).toBeGreaterThan(5);
    expect(at(STORE_RESERVE + 5, 0)).toMatchObject({ gives: [{ resource: 'stores', amount: 5 }], takes: [{ resource: 'larder', amount: 5 }] });
    expect(at(STORE_RESERVE - 1, 0)?.gives[0]?.amount).toBe(0);
    expect(at(1e6, STORES_TARGET - 4)?.gives[0]?.amount).toBeCloseTo(4, 9);
    // The engine, a season on: the larder down to its reserve, no further.
    const s = acting(near('coating', 400, STORE_RESERVE + 5, 0), { type: 'set_role', member: 'noah', role: 'storekeeper' });
    const after = run(s, SEASON_TICKS - 1);
    expect(after.stock.stores - s.stock.stores).toBeCloseTo(5, 6);
  });
});
