import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { STAGE_DEFS } from '../../../src/sim/data/stages.ts';
import { commandedDesign, emptyDesign } from '../../../src/sim/design.ts';
import { atStage, exploreAll, learn, patch, quietGame, quietSeed } from './helpers.ts';
import { fedGame, patchRt } from './rt/helpers.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/*
 * The maintainer's decisions of 2026-12-06:
 * - 89: a new season's plan starts with rest days kept; the worship evening still starts as none.
 * - 90: every stage amount times 1.2.
 * - 91: the entrance is planned second and built right after the hull's frame; the frame waits for
 *   the hull and the entrance.
 */

const base = () => learn(exploreAll(quietGame()), 'carpentry');

describe('decision 90: every stage amount times 1.2', () => {
  it('frame 720, entrance 60, each deck 276, compartments 432, coating 480, window 36', () => {
    const amounts = Object.fromEntries(sim.STAGES.map((s) => [s, STAGE_DEFS[s].amount]));
    expect(amounts).toEqual({ frame: 720, door: 60, deck_1: 276, deck_2: 276, deck_3: 276, deck_4: 276, compartments: 432, coating: 480, window: 36 });
    const design = commandedDesign();
    const beams = sim.stageList(design).filter((s) => STAGE_DEFS[s].material === 'beams');
    expect(beams.reduce((sum, s) => sum + sim.stageAmount(design, s)!, 0)).toBe(2076);
    expect(sim.stageAmount(design, 'coating')).toBe(480);
  });

  it('what a smaller or larger design costs follows', () => {
    const cheapest = { ...commandedDesign(), hull_material: 'any_wood', hull_length: 200, hull_width: 40, hull_height: 20, deck_count: 1, compartments_layout: 'open_holds', coating_sides: 'inside' };
    const dearest = { ...commandedDesign(), hull_length: 350, hull_width: 60, hull_height: 40, deck_count: 4 };
    const total = (d: sim.DesignValues) => sim.stageList(d).filter((s) => STAGE_DEFS[s].material === 'beams').reduce((sum, s) => sum + sim.stageAmount(d, s)!, 0);
    expect(total(cheapest)).toBe(764);
    expect(total(dearest)).toBe(2899);
  });
});

describe('decision 91: the entrance second, and the frame waits for the hull and the entrance', () => {
  it('the stages and the design sections in order: hull, entrance, decks, compartments, coating, window', () => {
    expect(sim.STAGES).toEqual(['frame', 'door', 'deck_1', 'deck_2', 'deck_3', 'deck_4', 'compartments', 'coating', 'window']);
    expect(sim.DESIGN_SECTIONS).toEqual(['hull', 'door', 'decks', 'compartments', 'coating', 'window']);
    expect(sim.DESIGN_PARAMETERS.map((p) => p.section)).toEqual(['hull', 'hull', 'hull', 'hull', 'door', 'decks', 'compartments', 'coating', 'window']);
    expect(sim.stageList(emptyDesign())).toEqual(['frame', 'door', 'deck_1', 'compartments', 'coating', 'window']);
  });

  it('the entrance’s place changed while the frame is built: the frame keeps all it has, the entrance’s amount does not change', () => {
    const frame = patch(atStage(base(), 'frame'), { built: { ...atStage(base(), 'frame').built, frame: 400 } });
    const moved = sim.setDesign(frame, 'door', { door_position: 'end' });
    if (!moved.ok) throw new Error('refused');
    expect(moved.state.built.frame).toBe(400);
    expect(sim.stageAmount(moved.state.design, 'door')).toBe(60);
    expect(sim.designMissing(moved.state)).toEqual([]);
  });

  // Step 32d's review: the season engine's half of this test (the season that finishes the frame fails) is asked of the engine in real
  // time here, through its own action and tick.
  it('the hull changed while the frame is built: the entrance, not yet begun, follows the new size and loses nothing', () => {
    const frame = patch(atStage(base(), 'frame'), { built: { ...atStage(base(), 'frame').built, frame: 700 } });
    const smaller = sim.setDesign(frame, 'hull', { hull_length: 250 });
    if (!smaller.ok) throw new Error('refused');
    expect(smaller.state.built.frame).toBe(680);
    expect(smaller.state.built.door).toBe(0);
    expect(sim.stageAmount(smaller.state.design, 'door')).toBe(57);
    // In real time: the same change by the player's action; the frame it finishes fails the hull's check at the next tick, and nothing
    // of that tick is kept.
    const rtFrame = patchRt(fedGame(quietSeed()), { design: frame.design, built: frame.built, passed: frame.passed, learned: ['carpentry'] });
    const changed = sim.rtEngine.act(rtFrame, { type: 'set_design', section: 'hull', values: { hull_length: 250 } });
    if (!changed.ok) throw new Error(changed.reason);
    expect(changed.state.built.frame).toBe(680);
    expect(changed.state.built.door).toBe(0);
    expect(sim.stageAmount(changed.state.design, 'door')).toBe(57);
    expect(sim.rtEngine.tick(changed.state)).toEqual({ ok: false, failure: { id: 'design_mismatch', params: { section: 'hull' } } });
  });
});

describe('the fixtures under decisions 90 and 91', () => {
  it('start: nothing set; the frame waits for the hull and the entrance', () => {
    const s = fixtureState('start');
    expect(s.turn).toBe(0);
    expect(sim.designMissing(s)).toEqual(['hull', 'door']);
  });

  it('early: year 3, the frame under way with the hull and the entrance set', () => {
    const s = fixtureState('early');
    expect(sim.yearOf(s.turn)).toBe(3);
    expect(sim.currentStage(s)).toBe('frame');
    expect(s.built.frame).toBeGreaterThan(0);
    expect(s.design.door_position).toBe('side');
    expect(sim.designMissing(s)).toEqual([]);
  });

  it('midgame: the walls whole and the entrance built, the decks under way', () => {
    const s = fixtureState('midgame');
    expect(s.passed).toEqual(['hull', 'door']);
    expect(s.built.frame).toBe(720);
    expect(s.built.door).toBe(60);
    expect(sim.currentStage(s)).toMatch(/^deck_/);
    expect(s.built[sim.currentStage(s)!]).toBeGreaterThan(0);
  });

  it('design: after the entrance, the decks wait for their design', () => {
    const s = fixtureState('design');
    expect(s.passed).toEqual(['hull', 'door']);
    expect(sim.currentStage(s)).toBe('deck_1');
    expect(sim.designMissing(s)).toEqual(['decks']);
  });

  it('late: the coating under way; complete: every section passed, the window last', () => {
    const late = fixtureState('late');
    expect(sim.currentStage(late)).toBe('coating');
    expect(late.built.coating).toBeGreaterThan(0);
    const done = fixtureState('complete');
    expect(done.complete).toBe(true);
    expect(done.passed).toEqual(['hull', 'door', 'decks', 'compartments', 'coating', 'window']);
  });
});
