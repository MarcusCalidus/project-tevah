import { describe, expect, it } from 'vitest';
import { campaignFromState } from '../../../src/sim/campaign.ts';
import { endSeason, newCampaign, changeDesign } from '../../../src/sim/season-campaign.ts';
import { DESIGN_PARAMETERS } from '../../../src/sim/data/design.ts';
import {
  commandedDesign,
  currentStage,
  emptyDesign,
  sectionStages,
  setDesign,
  sizeFactor,
  stageAmount,
  stageList,
} from '../../../src/sim/design.ts';
import { DESIGN_SECTIONS } from '../../../src/sim/ids.ts';
import type { SectionId, StageId } from '../../../src/sim/ids.ts';
import { resolveSeason } from '../../../src/sim/resolve.ts';
import { stageStatus } from '../../../src/sim/queries.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietGame, resolveOk } from './helpers.ts';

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

  it('finishes a stage when the material built in reaches its amount; the next becomes current', () => {
    const state = patch(atStage(all, 'frame'), { stock: { ...all.stock, beams: 100 } });
    const nearly = patch(state, { built: { ...state.built, frame: 715 } });
    const result = resolveOk(nearly, plan({ shem: { task: 'join', hex: map.ark } }));
    expect(result.report).toContainEqual({ id: 'stage_finished', params: { stage: 'frame' } });
    expect(result.report).toContainEqual({ id: 'section_passed', params: { section: 'hull' } });
    expect(currentStage(result.state)).toBe('door');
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

  /** A state where the last stage of `section` is one season from finished, with a wrong value in that section. */
  function wrongSection(section: SectionId): { state: GameState; wrong: Record<string, string | number>; last: StageId } {
    const param = DESIGN_PARAMETERS.find((p) => p.section === section)!;
    const wrongValue = param.options.find((o) => o !== param.commanded)!;
    const last = sectionStages(commandedDesign(), section).at(-1)!;
    let state = atStage(all, last);
    state = patch(state, { design: { ...state.design, [param.id]: wrongValue } });
    const amount = stageAmount(state.design, last)!;
    const stages = stageList(state.design);
    const built = { ...state.built };
    // Earlier stages of the section (if any) must stay finished under the wrong value.
    for (const s of sectionStages(state.design, section)) built[s] = stageAmount(state.design, s)!;
    built[last] = amount - 1;
    // With fewer decks, the last deck stage of the wrong design is the one to finish.
    const lastWrong = sectionStages(state.design, section).at(-1)!;
    built[lastWrong] = stageAmount(state.design, lastWrong)! - 1;
    for (const s of stages.slice(stages.indexOf(lastWrong) + 1)) built[s] = 0;
    state = patch(state, {
      built,
      passed: state.passed.filter((s) => s !== section),
      stock: { ...state.stock, beams: 100, pitch: 100 },
    });
    return { state, wrong: { [param.id]: wrongValue }, last: lastWrong };
  }

  for (const section of DESIGN_SECTIONS) {
    it(`fails with design_mismatch when the ${section} section is finished with a wrong value; correcting it continues`, () => {
      const { state, last } = wrongSection(section);
      const task = last === 'coating' ? 'coat' : 'join';
      const p = plan({ shem: { task, hex: map.ark } });
      const first = resolveSeason(state, p);
      expect(first).toEqual({ ok: false, failure: { id: 'design_mismatch', params: { section } } });
      // The campaign is unchanged, the same plan fails again, and after correcting the section it passes.
      const campaign = campaignFromState(state);
      const failed = endSeason(campaign, p);
      expect(failed.ok).toBe(false);
      expect(failed.campaign).toBe(campaign);
      const values = Object.fromEntries(DESIGN_PARAMETERS.filter((d) => d.section === section).map((d) => [d.id, d.commanded]));
      const corrected = changeDesign(campaign, section, values);
      expect(corrected.ok).toBe(true);
      if (!corrected.ok) return;
      const next = endSeason(corrected.campaign, p);
      expect(next.ok).toBe(true);
    });
  }

  it('passes the check for a section set as commanded and continues', () => {
    const state = patch(atStage(all, 'frame'), { built: { ...all.built, frame: 719 }, stock: { ...all.stock, beams: 10 } });
    const result = resolveOk(state, plan({ shem: { task: 'join', hex: map.ark } }));
    expect(result.state.passed).toContain('hull');
    expect(newCampaign(1).current.passed).toEqual([]);
  });
});
