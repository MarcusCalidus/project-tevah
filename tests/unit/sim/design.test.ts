import { describe, expect, it } from 'vitest';
import { DESIGN_PARAMETERS } from '../../../src/sim/data/design.ts';
import { commandedDesign, emptyDesign, setDesign, sizeFactor, stageAmount, stageList } from '../../../src/sim/design.ts';
import { stageStatus } from '../../../src/sim/queries.ts';
import { atStage, exploreAll, learn, patch, quietGame } from './helpers.ts';

const all = learn(exploreAll(quietGame()), 'carpentry', 'joinery', 'scaffolding', 'tar_boiling', 'hull_coating');

describe('section 7: build stages', () => {
  it('builds in the fixed order with the commanded amounts', () => {
    const design = commandedDesign();
    // Decision 91: the entrance right after the frame. Decision 90: every amount times 1.2.
    expect(stageList(design)).toEqual(['frame', 'door', 'deck_1', 'deck_2', 'deck_3', 'compartments', 'coating', 'window']);
    expect(stageList(design).map((s) => stageAmount(design, s))).toEqual([720, 60, 276, 276, 276, 432, 480, 36]);
  });

  it('has one deck stage per deck; every deck above the second needs scaffolding', () => {
    const two = { ...commandedDesign(), deck_count: 2 };
    const four = { ...commandedDesign(), deck_count: 4 };
    expect(stageList(two).filter((s) => s.startsWith('deck_'))).toEqual(['deck_1', 'deck_2']);
    expect(stageList(four).filter((s) => s.startsWith('deck_'))).toEqual(['deck_1', 'deck_2', 'deck_3', 'deck_4']);
    const status = stageStatus(patch(all, { design: four }));
    expect(status.filter((s) => s.stage.startsWith('deck_')).map((s) => s.skill)).toEqual(['joinery', 'joinery', 'scaffolding', 'scaffolding']);
  });

});

describe('section 8: the design step', () => {
  it('lists every parameter with its options and commanded value', () => {
    expect(DESIGN_PARAMETERS.map((p) => [p.id, p.commanded])).toEqual([
      ['hull_material', 'resinous'],
      ['hull_length', 300],
      ['hull_width', 50],
      ['hull_height', 30],
      ['door_position', 'side'],
      ['deck_count', 3],
      ['compartments_layout', 'compartments'],
      ['coating_sides', 'both'],
      ['window_gap', 1],
    ]);
    for (const p of DESIGN_PARAMETERS) expect(p.options).toContain(p.commanded);
  });

  it('starts with nothing set: no stage can be worked on before its section is set', () => {
    const state = quietGame();
    expect(state.design).toEqual(emptyDesign());
    expect(stageAmount(state.design, 'frame')).toBeNull();
  });

  it('size factor is the mean of length ÷ 300, width ÷ 50 and height ÷ 30, on every timber and the pitch amount', () => {
    const design = { ...commandedDesign(), hull_length: 200, hull_width: 40, hull_height: 20 };
    const size = (200 / 300 + 40 / 50 + 20 / 30) / 3;
    expect(sizeFactor(design)).toBeCloseTo(size, 12);
    expect(stageAmount(design, 'frame')).toBe(Math.round(720 * size));
    expect(stageAmount(design, 'coating')).toBe(Math.round(480 * size));
    expect(stageAmount(design, 'door')).toBe(Math.round(60 * size));
  });

  it('any_wood: timber × 0.85; open_holds: compartments × 0.4; one coated side: coating × 0.5; window and door: no effect', () => {
    const c = commandedDesign();
    expect(stageAmount({ ...c, hull_material: 'any_wood' }, 'frame')).toBe(612);
    expect(stageAmount({ ...c, hull_material: 'any_wood' }, 'coating')).toBe(480);
    expect(stageAmount({ ...c, compartments_layout: 'open_holds' }, 'compartments')).toBe(173);
    expect(stageAmount({ ...c, coating_sides: 'inside' }, 'coating')).toBe(240);
    expect(stageAmount({ ...c, coating_sides: 'outside' }, 'coating')).toBe(240);
    expect(stageAmount({ ...c, window_gap: 3 }, 'window')).toBe(36);
    expect(stageAmount({ ...c, door_position: 'top' }, 'door')).toBe(60);
  });

  it('takes effect at once; refuses values that are not options of the section', () => {
    const result = setDesign(quietGame(), 'hull', { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 });
    expect(result.ok && stageAmount(result.state.design, 'frame')).toBe(720);
    expect(setDesign(quietGame(), 'hull', { hull_length: 310 })).toEqual({ ok: false, reason: 'invalid_value' });
    expect(setDesign(quietGame(), 'hull', { deck_count: 3 })).toEqual({ ok: false, reason: 'invalid_value' });
  });

  it('recalculates a stage under way: material built in is kept up to the new amount, the excess is lost', () => {
    const state = patch(atStage(all, 'compartments'), { built: { ...atStage(all, 'compartments').built, compartments: 200 } });
    const smaller = setDesign(state, 'compartments', { compartments_layout: 'open_holds' });
    expect(smaller.ok && smaller.state.built.compartments).toBe(173);
    const deck = patch(atStage(all, 'deck_3'), { built: { ...atStage(all, 'deck_3').built, deck_3: 100 } });
    const fewer = setDesign(patch(deck, { passed: deck.passed.filter((s) => s !== 'decks') }), 'decks', { deck_count: 2 });
    expect(fewer.ok && fewer.state.built.deck_3).toBe(0);
    expect(fewer.ok && stageList(fewer.state.design)).not.toContain('deck_3');
  });

  it('locks a section once its check has passed', () => {
    const state = atStage(all, 'deck_1');
    expect(state.passed).toContain('hull');
    expect(setDesign(state, 'hull', { hull_length: 250 })).toEqual({ ok: false, reason: 'section_locked' });
    expect(setDesign(state, 'decks', { deck_count: 4 }).ok).toBe(true);
  });

});
