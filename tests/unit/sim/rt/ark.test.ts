import { describe, expect, it } from 'vitest';
import { STORES_TARGET } from '../../../../src/sim/data/food.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { commandedDesign, stageAmount, stageList } from '../../../../src/sim/design.ts';
import { DESIGN_SECTIONS } from '../../../../src/sim/ids.ts';
import type { SectionId, SkillId, StageId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtEvent, RtState } from '../../../../src/sim/rt/types.ts';
import type { DesignValues } from '../../../../src/sim/types.ts';
import { atStage } from '../helpers.ts';
import { acting, at, fedGame, patchRt, run, withMembers } from './helpers.ts';

const map = getMap();
const ALL_SKILLS: SkillId[] = ['carpentry', 'joinery', 'scaffolding', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying'];

/** A campaign whose current stage is `stage`, `left` of it still to build, with a joiner and a pitch worker at the site. */
function building(stage: StageId, left: number, design: DesignValues = commandedDesign()): RtState {
  const g = atStage(newGame(1), stage);
  const built = { ...g.built, [stage]: (stageAmount(design, stage) ?? 0) - left };
  const s = patchRt(fedGame(1), { design, built, passed: g.passed, learned: ALL_SKILLS, stock: { ...fedGame(1).stock, beams: 100, pitch: 100 } });
  return withMembers(s, { noah: { where: at(map.ark), role: 'joiner' }, shem: { where: at(map.ark), role: 'pitch_worker' } });
}

const ids = (events: readonly RtEvent[]) => events.map((e) => [e.id, e.params.stage ?? e.params.section ?? null]);

describe('rules section 10: the ark’s progress and its checks at once', () => {
  it('finishes a stage and passes its section in the tick the last of it is built', () => {
    const r = tick(building('frame', 0.01));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.built.frame).toBe(720);
    expect(r.state.passed).toContain('hull');
    expect(ids(r.events)).toEqual([
      ['stage_finished', 'frame'],
      ['section_passed', 'hull'],
    ]);
  });

  it('fails a section that differs from the commission in that tick, and leaves the input as it was', () => {
    const smaller: DesignValues = { ...commandedDesign(), hull_length: 250 };
    const input = JSON.parse(JSON.stringify(building('frame', 0.01, smaller))) as RtState;
    const before = JSON.stringify(input);
    expect(tick(input)).toEqual({ ok: false, failure: { id: 'design_mismatch', params: { section: 'hull' } } });
    expect(JSON.stringify(input)).toBe(before);
  });

  it('checks a section whose stage fell away with a design change: four decks set back to three pass, to two fail', () => {
    const four: DesignValues = { ...commandedDesign(), deck_count: 4 };
    // Decks one to three built, the fourth current.
    const s = building('deck_4', stageAmount(four, 'deck_4') ?? 0, four);
    expect(stageList(s.design)).toContain('deck_4');
    const next = run(s, 1);
    expect(next.passed).not.toContain('decks');
    const three = acting(next, { type: 'set_design', section: 'decks', values: { deck_count: 3 } });
    const r = tick(three);
    expect(r.ok && r.state.passed).toContain('decks');
    expect(r.ok && ids(r.events)).toContainEqual(['section_passed', 'decks']);
    const two = acting(next, { type: 'set_design', section: 'decks', values: { deck_count: 2 } });
    expect(tick(two)).toEqual({ ok: false, failure: { id: 'design_mismatch', params: { section: 'decks' } } });
  });

  it('tells design_needed once when the current stage begins to wait, and at a campaign’s first tick', () => {
    const first = tick(fedGame(1));
    expect(first.ok && first.events).toEqual([{ id: 'design_needed', params: { stage: 'frame', section: 'hull' } }]);
    if (!first.ok) return;
    // Setting the hull leaves the frame waiting for the entrance: nothing new is told.
    const hull = acting(first.state, { type: 'set_design', section: 'hull', values: { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } });
    const waitsOn = tick(hull);
    expect(waitsOn.ok && waitsOn.events).toEqual([]);
    // The entrance finished with the decks not set: the decks are needed, once.
    const design: DesignValues = { ...commandedDesign(), deck_count: null, compartments_layout: null, coating_sides: null, window_gap: null };
    const door = building('door', 0.01, design);
    const r = tick(door);
    expect(r.ok && ids(r.events)).toEqual([
      ['stage_finished', 'door'],
      ['section_passed', 'door'],
      ['design_needed', 'deck_1'],
    ]);
    expect(r.ok && r.events.at(-1)).toEqual({ id: 'design_needed', params: { stage: 'deck_1', section: 'decks' } });
    if (!r.ok) return;
    const after = run(r.state, 5);
    expect(after.lastEvents).toEqual([]);
  });

  it('completes in the tick the stores reach their target with every section passed, and no tick follows', () => {
    const design = commandedDesign();
    const built = Object.fromEntries(stageList(design).map((st) => [st, stageAmount(design, st) ?? 0])) as RtState['built'];
    const g = newGame(1);
    const done = patchRt(fedGame(1), { design, built: { ...g.built, ...built }, passed: [...DESIGN_SECTIONS] as SectionId[], learned: ALL_SKILLS, stock: { ...fedGame(1).stock, larder: 100, stores: STORES_TARGET - 0.01 } });
    // Decision 203: the storekeeper at the ark with the last of a load in hand.
    const keeper = withMembers(done, { japheth: { where: at(map.ark), role: 'storekeeper', load: { cargo: 'food', amount: 0.01 } } });
    const r = tick(keeper);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.complete).toBe(true);
    expect(r.events).toEqual([{ id: 'complete', params: {} }]);
    expect(() => tick(r.state)).toThrow('campaign_complete');
  });

  it('keeps what was built in each of the last four seasons, as tier 1 does', () => {
    const s = patchRt(building('frame', 700), { tick: 0 });
    const one = run(s, SEASON_TICKS);
    expect(one.recentBuilt).toHaveLength(1);
    expect(one.recentBuilt[0]).toBeCloseTo(one.built.frame - 20, 9);
    expect(one.seasonBuilt).toBe(0);
    const five = run(one, 4 * SEASON_TICKS);
    expect(five.recentBuilt).toHaveLength(4);
  });
});

describe('rules section 10: a stage that a design change finishes', () => {
  it('is told at the next tick, before its section passes, and once', () => {
    const longer: DesignValues = { ...commandedDesign(), hull_length: 350 };
    const amount350 = stageAmount(longer, 'frame') ?? 0;
    expect(amount350).toBeGreaterThan(740);
    // The frame built past the commanded amount (720) but short of the longer hull's.
    const s = patchRt(fedGame(1), { design: longer, built: { ...newGame(1).built, frame: 740 }, learned: ALL_SKILLS });
    const quiet = run(s, 1);
    expect(quiet.lastEvents).toEqual([]);
    const back = acting(quiet, { type: 'set_design', section: 'hull', values: { hull_length: 300 } });
    expect(back.built.frame).toBe(720);
    expect(back.finishedUntold).toEqual(['frame']);
    const r = tick(back);
    expect(r.ok && ids(r.events)).toEqual([
      ['stage_finished', 'frame'],
      ['section_passed', 'hull'],
    ]);
    if (!r.ok) return;
    expect(r.state.finishedUntold).toEqual([]);
    expect(run(r.state, 3).lastEvents).toEqual([]);
  });
});
