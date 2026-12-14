import { describe, expect, it } from 'vitest';
import { STORES_TARGET } from '../../../../src/sim/data/food.ts';
import { CROP_LOAD, SEASON_TICKS, STORE_RESERVE } from '../../../../src/sim/data/rt.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { commandedDesign } from '../../../../src/sim/design.ts';
import type { SkillId, StageId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import type { RtAction, RtState } from '../../../../src/sim/rt/types.ts';
import { atStage } from '../helpers.ts';
import { allExplored, at, fedGame, member, patchRt, run, withMembers } from './helpers.ts';
import { membersOnly, pair, SETTINGS, standing, tier1 } from './tier1.ts';

const map = getMap();
const field = map.householdFields[0] as number;

/** The design, the built stages and the passed sections of a campaign whose current stage is `stage` (every earlier one finished and passed). */
function upTo(stage: StageId): Pick<RtState, 'design' | 'built' | 'passed'> {
  const g = atStage(newGame(1), stage);
  return { design: g.design, built: g.built, passed: g.passed };
}

const withSkills = (learned: readonly SkillId[], more: readonly SkillId[]): SkillId[] => [...new Set([...learned, ...more])];

describe('rules section 9: a whole season of each task gives what tier 1’s doWork gives one member', () => {
  it.each(SETTINGS)('join: %o', (setting) => {
    const learned = withSkills(setting.learned, ['carpentry', 'joinery', 'scaffolding']);
    const { rt, game } = pair(setting, { ...upTo('frame'), learned, stock: { ...fedGame(1).stock, beams: 500 } });
    const s = membersOnly(standing(rt, map.ark, 'joiner', ['noah'], false), SEASON_TICKS);
    expect(s.built.frame).toBeCloseTo(tier1(game, { noah: { task: 'join', hex: map.ark } }), 9);
    expect(s.built.frame + s.stock.beams).toBeCloseTo(500, 9);
    expect(s.seasonBuilt).toBeCloseTo(s.built.frame, 9);
  });

  it.each(SETTINGS)('coat: %o', (setting) => {
    const learned = withSkills(setting.learned, ['tar_boiling', 'hull_coating']);
    const { rt, game } = pair(setting, { ...upTo('coating'), learned, stock: { ...fedGame(1).stock, pitch: 500 } });
    const s = membersOnly(standing(rt, map.ark, 'pitch_worker', ['shem'], false), SEASON_TICKS);
    expect(s.built.coating).toBeCloseTo(tier1(game, { shem: { task: 'coat', hex: map.ark } }), 9);
  });

  it.each(SETTINGS)('boil_tar: %o', (setting) => {
    const learned = withSkills(setting.learned, ['tar_boiling']);
    const { rt, game } = pair(setting, { learned });
    const s = membersOnly(standing(rt, map.ark, 'pitch_worker', ['shem'], false), SEASON_TICKS);
    expect(member(s, 'shem')).toMatchObject({ doing: 'boil_tar', why: 'not_coating_stage' });
    expect(s.stock.pitch).toBeCloseTo(tier1(game, { shem: { task: 'boil_tar', hex: map.ark } }), 9);
  });

  it.each(SETTINGS)('sow, tend and reap: %o', (setting) => {
    const fields = (sown: number, tended: number) => fedGame(1).fields.map((f) => (f.hex === field ? { ...f, sown, tended } : f));
    for (const [season, doing, sown, tended] of [[0, 'sow', 0, 0], [1, 'tend', 20, 0], [2, 'reap', 20, 20]] as const) {
      const { rt, game } = pair(setting, { tick: season * SEASON_TICKS + 0, fields: fields(sown, tended) }, { turn: season });
      const start = standing(rt, field, 'farmer', ['ham']);
      // With the tick engine's factor of 1.5 on `farm` (the lead's balance of step 22b) a farmer reaps
      // the whole of a full field in less than a season: the reaping is held against half a season.
      const ticks = doing === 'reap' ? SEASON_TICKS / 2 : SEASON_TICKS;
      const s = membersOnly(start, ticks);
      expect(member(s, 'ham').doing, doing).toBe(doing);
      const f = s.fields.find((x) => x.hex === field);
      const got = doing === 'sow' ? f?.sown : doing === 'tend' ? f?.tended : f?.reaped;
      expect(got, doing).toBeCloseTo((tier1(game, { ham: { task: 'farm', hex: field } }) * ticks) / SEASON_TICKS, 9);
      if (doing === 'reap') expect(f?.bundled).toBe(f?.reaped);
    }
  });

  it.each(SETTINGS)('store: %o', (setting) => {
    // Decision 203: storing is done at the ark, from a load carried there; a season of it with a load
    // that lasts the season gives what tier 1 stores in a season.
    const learned = withSkills(setting.learned, ['field_care', 'food_drying']);
    const { rt, game } = pair(setting, { ...upTo('coating'), learned, stock: { ...fedGame(1).stock, larder: 500 } });
    const start = withMembers(standing(rt, map.ark, 'storekeeper', ['japheth'], false), { japheth: { load: { cargo: 'food', amount: CROP_LOAD } } });
    const s = membersOnly(start, SEASON_TICKS);
    const want = tier1(game, { japheth: { task: 'store', hex: map.home } });
    expect(want).toBeLessThan(CROP_LOAD);
    expect(member(s, 'japheth').doing).toBe('store');
    expect(s.stock.stores).toBeCloseTo(want, 9);
    expect(s.stock.stores + (member(s, 'japheth').load?.amount ?? 0)).toBeCloseTo(CROP_LOAD, 9);
    expect(s.stock.larder).toBe(500);
  });
});

describe('rules section 5: the joiner', () => {
  const joiner = (state: Partial<RtState>, learned: SkillId[] = ['carpentry']) =>
    withMembers(patchRt(fedGame(1), { learned, ...state, stock: { ...fedGame(1).stock, logs: 50, beams: 50, ...(state.stock ?? {}) } }), { noah: { where: at(map.ark), role: 'joiner' } });

  it('hews when nothing can be joined, and says why', () => {
    const hull = { ...commandedDesign(), door_position: null };
    const cases: [Partial<RtState>, SkillId[], string][] = [
      [{ design: hull }, ['carpentry'], 'design_not_set'],
      [upTo('door'), ['carpentry'], 'skill_missing'],
      [upTo('coating'), ['carpentry', 'joinery'], 'not_timber_stage'],
      [{ ...upTo('frame'), stock: { ...fedGame(1).stock, logs: 50, beams: 0 } }, ['carpentry'], 'no_beams'],
    ];
    for (const [state, learned, why] of cases) {
      const s = run(joiner(state, learned), 1);
      expect(member(s, 'noah'), why).toMatchObject({ doing: 'hew', why });
      expect(s.stock.beams).toBeGreaterThan(state.stock?.beams ?? 50);
    }
    // Neither: it waits at the site.
    const idle = run(joiner({ ...upTo('coating'), stock: { ...fedGame(1).stock, logs: 0, beams: 0 } }), 3);
    expect(member(idle, 'noah')).toMatchObject({ where: at(map.ark), doing: 'idle', why: 'no_logs' });
  });

  it('never builds a stage past its amount or its stock, and the next stage only from the next tick', () => {
    // Less than a tick's joining is left of the frame.
    const base = joiner({ ...upTo('frame'), built: { ...upTo('frame').built, frame: 719.99 } }, ['carpentry', 'joinery']);
    const one = run(base, 1);
    expect(one.built.frame).toBe(720);
    expect(one.built.door).toBe(0);
    expect(one.lastEvents.map((e) => e.id)).toEqual(['stage_finished', 'section_passed']);
    const two = run(one, 1);
    expect(two.built.frame).toBe(720);
    expect(two.built.door).toBeGreaterThan(0);
    const short = run(joiner({ ...upTo('frame'), stock: { ...fedGame(1).stock, logs: 0, beams: 0.01 } }), 5);
    expect(short.built.frame).toBeCloseTo(0.01, 12);
    expect(short.stock.beams).toBe(0);
  });
});

describe('rules section 5: the pitch worker', () => {
  const worker = (state: Partial<RtState>, stock: Partial<RtState['stock']>) =>
    withMembers(patchRt(fedGame(1), { learned: ['tar_boiling', 'hull_coating'], ...state, stock: { ...fedGame(1).stock, ...stock } }), { shem: { where: at(map.ark), role: 'pitch_worker' } });

  it('coats while the coating is current, boils otherwise, and waits with no raw tar', () => {
    expect(member(run(worker(upTo('coating'), { pitch: 10, rawTar: 10 }), 2), 'shem')).toMatchObject({ doing: 'coat', why: null });
    // One tick of boiling puts pitch at hand, and the next tick coats.
    const boiled = run(worker(upTo('coating'), { pitch: 0, rawTar: 10 }), 1);
    expect(member(boiled, 'shem')).toMatchObject({ doing: 'boil_tar', why: 'no_pitch' });
    expect(member(run(boiled, 1), 'shem')).toMatchObject({ doing: 'coat', why: null });
    expect(member(run(worker(upTo('frame'), { pitch: 10, rawTar: 10 }), 2), 'shem')).toMatchObject({ doing: 'boil_tar', why: 'not_coating_stage' });
    expect(member(run(worker(upTo('frame'), { rawTar: 0 }), 2), 'shem')).toMatchObject({ where: at(map.ark), doing: 'idle', why: 'no_raw_tar' });
  });
});

describe('rules section 5 and decision 203: the storekeeper carries', () => {
  const keeper = (stock: Partial<RtState['stock']>, tick = 0, where = map.home) =>
    withMembers(patchRt(fedGame(1), { ...upTo('coating'), tick, learned: ['field_care', 'food_drying'], stock: { ...fedGame(1).stock, ...stock } }), { japheth: { where: at(where), role: 'storekeeper' } });

  it('takes a load from the larder at home, carries it to the ark, stores it there and walks back for the next', () => {
    const start = keeper({ larder: 200, stores: 0 });
    const one = run(start, 1);
    expect(member(one, 'japheth')).toMatchObject({ doing: 'carry', load: { cargo: 'food', amount: CROP_LOAD } });
    expect(one.stock.larder).toBe(200 - CROP_LOAD);
    expect(one.stock.stores).toBe(0);
    // Loaded, at a hauler's pace: longer than the walk without a load.
    let s = one;
    let walked = 1;
    while (member(s, 'japheth').doing === 'carry') {
      s = run(s, 1);
      walked++;
    }
    expect(member(s, 'japheth')).toMatchObject({ where: at(map.ark), doing: 'store' });
    // Stores while the load lasts: the stores grow only by what is laid in, the larder not at all.
    // Only the members' part of the ticks (no season's end, no spoilage), so that the sums are exact.
    let stored = s;
    while (member(stored, 'japheth').load !== null) stored = membersOnly(stored, 1);
    expect(stored.stock.stores).toBeCloseTo(CROP_LOAD, 9);
    expect(stored.stock.larder).toBe(200 - CROP_LOAD);
    stored = membersOnly(stored, 1);
    expect(member(stored, 'japheth').doing).toBe('walk_to_work');
    // Home again, the next load.
    let back = stored;
    let home = 0;
    while (member(back, 'japheth').doing === 'walk_to_work') {
      back = membersOnly(back, 1);
      home++;
    }
    // Loaded, at a hauler's pace: the way there took longer than the way back without a load.
    expect(walked).toBeGreaterThan(home);
    expect(member(back, 'japheth')).toMatchObject({ doing: 'carry', load: { cargo: 'food', amount: CROP_LOAD } });
    expect(back.stock.larder).toBeCloseTo(200 - 2 * CROP_LOAD, 9);
  });

  it('takes no more than the stores lack, less what is already on its way to them, and stops at the target', () => {
    const s = run(keeper({ larder: 100, stores: STORES_TARGET - 5 }), 1);
    expect(member(s, 'japheth').load).toEqual({ cargo: 'food', amount: 5 });
    const done = run(s, 300);
    expect(done.stock.stores).toBeCloseTo(STORES_TARGET, 9);
    expect(done.stock.stores).toBeLessThanOrEqual(STORES_TARGET + 1e-9);
    expect(done.stock.larder).toBe(95);
    expect(member(done, 'japheth')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'stores_full', load: null });
    // Two storekeepers: the second takes only what the first does not already carry.
    const two = run(withMembers(keeper({ larder: 100, stores: STORES_TARGET - 40 }), { shem: { where: at(map.home), role: 'storekeeper' } }), 1);
    expect(member(two, 'shem').load?.amount).toBe(CROP_LOAD);
    expect(member(two, 'japheth').load?.amount).toBe(10);
  });

  it('leaves the reserve in the larder', () => {
    const s = run(keeper({ larder: STORE_RESERVE + 0.5, stores: 0 }), 1);
    expect(member(s, 'japheth').load?.amount).toBeCloseTo(0.5, 12);
    expect(s.stock.larder).toBeCloseTo(STORE_RESERVE, 12);
    const low = run(keeper({ larder: STORE_RESERVE, stores: 0 }), 3);
    expect(member(low, 'japheth')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'larder_low', load: null });
    expect(low.stock.larder).toBe(STORE_RESERVE);
  });

  it('fills the stores up again after spoilage', () => {
    const full = run(keeper({ larder: 200, stores: STORES_TARGET }, SEASON_TICKS - 3), 2);
    expect(member(full, 'japheth').why).toBe('stores_full');
    const spoiled = run(full, 2);
    expect(spoiled.stock.stores).toBeLessThan(STORES_TARGET);
    expect(member(spoiled, 'japheth')).toMatchObject({ doing: 'carry', load: { cargo: 'food' } });
  });

  it('a storekeeper at the ark without a load walks home for one', () => {
    const s = run(keeper({ larder: 200, stores: 0 }, 0, map.ark), 1);
    expect(member(s, 'japheth')).toMatchObject({ doing: 'walk_to_work', load: null });
    expect(s.stock.larder).toBe(200);
  });

  it('with the coating not yet begun (storing not allowed) waits at home and takes nothing', () => {
    const early = withMembers(patchRt(fedGame(1), { ...upTo('frame'), learned: ['field_care', 'food_drying'], stock: { ...fedGame(1).stock, larder: 200 } }), { japheth: { where: at(map.home), role: 'storekeeper' } });
    const s = run(early, 2);
    expect(member(s, 'japheth')).toMatchObject({ where: at(map.home), doing: 'idle', why: 'skill_missing', load: null });
    expect(s.stock.larder).toBe(200);
  });

  it.each([
    ['a new role', { type: 'set_role', member: 'japheth', role: 'hewer' }],
    ['a call home', { type: 'recall', members: ['japheth'] }],
    ['an errand', { type: 'order', member: 'japheth', order: { kind: 'warn', settlement: map.settlements[0] as number } }],
  ] as const)('a load on its way to the stores goes back into the larder at home after %s, never onto a pile', (_name, action) => {
    const carrying = run(patchRt(allExplored(keeper({ larder: 200, stores: 0 })), {}), 10);
    expect(member(carrying, 'japheth').load?.amount).toBe(CROP_LOAD);
    const told = act(carrying, action as RtAction);
    if (!told.ok) throw new Error(told.reason);
    const s = membersOnly(told.state, 300);
    expect(s.stock.larder + s.stock.stores).toBeCloseTo(200, 9);
    expect(s.stock.stores).toBe(0);
    expect(member(s, 'japheth').load).toBeNull();
    expect(s.piles.every((p) => p.hex !== map.home && p.hex !== map.ark)).toBe(true);
  });
});
