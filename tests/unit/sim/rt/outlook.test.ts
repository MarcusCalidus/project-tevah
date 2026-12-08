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
import { fittingLand } from '../../../../src/sim/rt/zones.ts';
import { acting, allExplored, at, fedGame, member, patchRt, run, withMembers, withRegions } from './helpers.ts';

const sumOf = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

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

describe('step 22c, the review: one logic with the loop, and shares of what several draw on', () => {
  const bySite = [...map.forests].sort((a, b) => {
    const s = centreOf(map.ark);
    return Math.hypot(centreOf(a).x - s.x, centreOf(a).y - s.y) - Math.hypot(centreOf(b).x - s.x, centreOf(b).y - s.y);
  });
  const [near, second] = bySite as [number, number];
  const far = bySite[bySite.length - 8] as number;
  const brings = (s: RtState, id: MemberId) => view(s).members.find((m) => m.id === id)?.brings;
  /** The pile the loop's hauler first sets out for from the building ground, and the one the outlook names. */
  function choices(piles: RtState['piles'], feller: boolean): { engine: number | undefined; outlook: number | null | undefined } {
    let s = patchRt(allExplored(fedGame(1, 1e6)), { piles });
    // Shem fells at the near pile: it is being added to.
    if (feller) s = withMembers(acting(s, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(near) }), { shem: { where: at(near), doing: 'fell', route: [] } });
    s = withMembers(s, { ham: { where: at(map.ark), route: [] } });
    const given = acting(s, { type: 'set_role', member: 'ham', role: 'hauler' });
    return { engine: member(given, 'ham').job.claim?.hex, outlook: brings(given, 'ham')?.takes[0]?.hex };
  }

  it('N3: the hauler’s pile is the loop’s (haulStep): two and three piles, part-filled, one being added to', () => {
    // A full pile far away; a part-filled one near, being added to, which gives more for the walk but is passed over until it holds a load.
    const two = choices([{ hex: near, logs: 10, rawTar: 0 }, { hex: far, logs: 200, rawTar: 0 }], true);
    expect(two).toEqual({ engine: far, outlook: far });
    // The same part-filled pile with nobody adding to it: its last part is fetched first.
    expect(choices([{ hex: near, logs: 10, rawTar: 0 }, { hex: far, logs: 200, rawTar: 0 }], false)).toEqual({ engine: near, outlook: near });
    // Three piles: the part-filled one being added to passed over, of the others the one that gives most for the walk.
    const three = choices([{ hex: near, logs: 10, rawTar: 0 }, { hex: second, logs: 20, rawTar: 0 }, { hex: far, logs: 200, rawTar: 0 }], true);
    expect(three.engine).toBe(three.outlook);
    expect(three.engine).not.toBe(near);
  });

  it('F3: a farmer who hews in fallow is told the same with a hewer beside the team as with a third farmer: the team at the second line is the tick’s', () => {
    const hews = (third: 'farmer' | 'hewer'): number => {
      let s = acting(
        patchRt(allExplored(fedGame(2, 1e5)), { stock: { ...fedGame(2).stock, larder: 1e5, logs: 5000 } }),
        { type: 'set_role', member: 'shem', role: 'farmer' },
        { type: 'set_role', member: 'ham', role: 'farmer' },
        { type: 'set_role', member: 'noah', role: third },
      );
      while (view(s).season !== 'fallow') s = run(s, SEASON_TICKS - (s.tick % SEASON_TICKS));
      return brings(s, 'shem')?.gives.find((a) => a.resource === 'beams')?.amount ?? 0;
    };
    const withHewer = hews('hewer');
    expect(withHewer).toBeGreaterThan(0);
    expect(withHewer).toBeCloseTo(hews('farmer'), 9);
  });

  it('a hauler and a pile nobody adds to: told what the pile holds, not a season of loads, and the engine brings that much', () => {
    const s = acting(patchRt(allExplored(fedGame(1, 1e6)), { piles: [{ hex: near, logs: 20, rawTar: 0 }] }), { type: 'set_role', member: 'ham', role: 'hauler' });
    const said = brings(s, 'ham');
    expect(said?.tasks).toEqual(['haul']);
    expect(said?.gives[0]).toMatchObject({ resource: 'logs', amount: 20, low: 20, high: 20 });
    expect(run(s, SEASON_TICKS).stock.logs - s.stock.logs).toBeCloseTo(20, 9);
    // With no pile at all and nobody adding to one, the loop finds no work.
    expect(brings(acting(allExplored(fedGame(1, 1e6)), { type: 'set_role', member: 'ham', role: 'hauler' }), 'ham')).toMatchObject({ tasks: [], gives: [], takes: [] });
  });

  it('a feller whose wood is bare hauls from its piles, as the loop does', () => {
    const s0 = allExplored(fedGame(1, 1e6));
    const land = fittingLand(s0, 'wood', centreOf(near));
    const bare = patchRt(s0, { timber: s0.timber.map((t, h) => (land.includes(h) ? 0 : t)), piles: [{ hex: near, logs: 60, rawTar: 0 }] });
    const s = acting(bare, { type: 'set_role', member: 'shem', role: 'feller', zone: centreOf(near) });
    expect(member(s, 'shem').doing).toBe('walk_to_pile');
    const said = brings(s, 'shem');
    expect(said?.tasks).toEqual(['haul']);
    expect(said?.gives[0]?.resource).toBe('logs');
    expect(said?.gives[0]?.amount).toBeGreaterThan(0);
    expect(said?.gives[0]?.amount).toBeLessThanOrEqual(60);
    expect(run(s, SEASON_TICKS).stock.logs - s.stock.logs).toBeGreaterThan(0);
  });

  it('F2: a storekeeper and a farmer who stores share the larder beyond its reserve: 10 in all, as the engine stores', () => {
    const late = atStage(newGame(1), 'coating');
    const s0 = patchRt(allExplored(fedGame(1, STORE_RESERVE + 10)), {
      tick: 3 * SEASON_TICKS,
      design: late.design,
      built: late.built,
      passed: late.passed,
      learned: ['carpentry', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying'],
    });
    const s = acting(s0, { type: 'set_role', member: 'noah', role: 'storekeeper' }, { type: 'set_role', member: 'shem', role: 'farmer' });
    const [noah, shem] = (['noah', 'shem'] as const).map((id) => brings(s, id)?.gives.find((a) => a.resource === 'stores')?.amount ?? 0) as [number, number];
    expect(noah).toBeGreaterThan(0);
    expect(shem).toBeGreaterThan(0);
    expect(noah + shem).toBeCloseTo(10, 9);
    expect(run(s, SEASON_TICKS - 1).stock.stores - s.stock.stores).toBeCloseTo(10, 6);
  });

  it('F2: two fellers whose zones lie 1 m apart share the same pieces: together never more than the engine fells', () => {
    const wood = [...map.forests].sort((a, b) => Math.hypot(centreOf(a).x - centreOf(map.home).x, centreOf(a).y - centreOf(map.home).y) - Math.hypot(centreOf(b).x - centreOf(map.home).x, centreOf(b).y - centreOf(map.home).y))[3] as number;
    const c = centreOf(wood);
    let s = acting(allExplored(fedGame(3, 1e5)), { type: 'set_role', member: 'shem', role: 'feller', zone: c }, { type: 'set_role', member: 'ham', role: 'feller', zone: { x: c.x + 1000, y: c.y } });
    s = run(s, 2 * SEASON_TICKS);
    s = patchRt(s, { timber: s.timber.map((t) => (t > 0 ? Math.min(t, 3) : t)) });
    const told = sumOf(['shem', 'ham'].map((id) => brings(s, id as MemberId)?.gives.find((a) => a.resource === 'pile_logs')?.amount ?? 0));
    // Up to the season's end, where the woods grow again.
    const after = run(s, SEASON_TICKS - 1);
    const felled = sumOf(s.timber.map((t, h) => t - (after.timber[h] ?? 0)));
    expect(told).toBeGreaterThan(0);
    expect(told).toBeLessThanOrEqual(felled + 1e-9);
  });

  it.each([
    [2, ''],
    [3, ''],
    [2, ' and a hewer, who hew together when the fields need nothing'],
  ] as const)('F3: a team of %i farmers%s, in every season, within 1 % of the engine', (n, hewer) => {
    const farmers = (['shem', 'ham', 'japheth'] as const).slice(0, n);
    const ids: readonly MemberId[] = hewer ? [...farmers, 'noah'] : farmers;
    for (const seed of [2, 5]) {
      let s = acting(patchRt(allExplored(fedGame(seed, 1e5)), { stock: { ...fedGame(seed).stock, larder: 1e5, logs: 5000 } }), ...farmers.map((member) => ({ type: 'set_role', member, role: 'farmer' }) as const));
      if (hewer) s = acting(s, { type: 'set_role', member: 'noah', role: 'hewer' });
      // From the first season's end on: the farmers are at the fields when a season begins.
      s = run(s, SEASON_TICKS - (s.tick % SEASON_TICKS));
      for (let k = 0; k < 4; k++) {
        const said = new Map<string, number>();
        for (const id of ids) for (const a of brings(s, id)?.gives ?? []) said.set(a.resource, (said.get(a.resource) ?? 0) + a.amount);
        const after = run(s, SEASON_TICKS - 1);
        const field = (key: 'sown' | 'tended') => sumOf(after.fields.map((f, i) => Math.max(0, f[key] - (s.fields[i]?.[key] ?? 0))));
        const done: Record<string, number> = { sown: field('sown'), tended: field('tended'), beams: after.stock.beams - s.stock.beams, larder: after.stock.larder - s.stock.larder };
        for (const [resource, amount] of said) {
          if (resource === 'crop') continue;
          const why = `seed ${seed}, ${view(s).season}: ${resource} told ${amount}, done ${done[resource]}`;
          const tolerance = Math.max(0.01 * amount, 0.1);
          // The hewer's own outlook counts as the team only those who hew all season, not farmers who
          // join him for part of it: for beams it may say too little there, never too much.
          if (hewer && resource === 'beams') expect(amount, why).toBeLessThanOrEqual((done[resource] ?? 0) + tolerance);
          else expect(Math.abs((done[resource] ?? 0) - amount), why).toBeLessThanOrEqual(tolerance);
        }
        s = run(after, 1);
      }
    }
  });
});
