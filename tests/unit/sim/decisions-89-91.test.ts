import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { STAGE_DEFS } from '../../../src/sim/data/stages.ts';
import { commandedDesign, emptyDesign } from '../../../src/sim/design.ts';
import type { SectionId } from '../../../src/sim/ids.ts';
import type { GameState } from '../../../src/sim/types.ts';
import { atStage, exploreAll, learn, map, patch, plan, quietGame, quietSeed, resolveOk } from './helpers.ts';

/*
 * The maintainer's decisions of 2026-12-06:
 * - 89: a new season's plan starts with rest days kept; the worship evening still starts as none.
 * - 90: every stage amount times 1.2.
 * - 91: the entrance is planned second and built right after the hull's frame; the frame waits for
 *   the hull and the entrance.
 */

const join = { task: 'join', hex: map.ark } as const;
const hull = { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } as const;
const base = () => learn(exploreAll(quietGame()), 'carpentry');
const withDesign = (state: GameState, values: Partial<Record<string, string | number>>): GameState =>
  patch(state, { design: { ...state.design, ...values } });

describe('decision 89: a new season’s plan starts with rest days kept', () => {
  it('emptyPlan keeps rest and nothing else: no worship evening, no talk, no comfort, no focus, no orders', () => {
    expect(sim.emptyPlan()).toEqual({ worship: 'none', prepareTopic: null, rest: true, talk: false, comfort: false, focusSkill: null, orders: {} });
  });

  it('an untouched plan neglects the worship evening only: −3, and no loss for rest', () => {
    const state = quietGame();
    const r = resolveOk(state, sim.emptyPlan());
    expect(r.state.restNeglect).toBe(0);
    expect(r.state.worshipNeglect).toBe(1);
    expect(r.state.unity).toBe(state.unity - 3);
  });

  it('the reference strategy still sets rest itself', () => {
    const state = sim.fixtureState('early');
    expect(sim.referenceTurn(state).plan.rest).toBe(true);
    expect(sim.referenceTurn(state, { rest: false }).plan.rest).toBe(false);
  });
});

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

  it('tells which section the frame waits for: the hull, the entrance, or both; the first is the hull', () => {
    const cases: [GameState, SectionId[]][] = [
      [base(), ['hull', 'door']],
      [withDesign(base(), hull), ['door']],
      [withDesign(base(), { door_position: 'end' }), ['hull']],
      [withDesign(base(), { ...hull, door_position: 'side' }), []],
    ];
    for (const [state, missing] of cases) {
      expect(sim.currentStage(state)).toBe('frame');
      expect(sim.designMissing(state)).toEqual(missing);
      expect(sim.designNeeded(state)).toBe(missing[0] ?? null);
      const view = sim.playerView(state);
      expect(view.designMissing).toEqual(missing);
      expect(view.designNeeded).toBe(missing[0] ?? null);
      expect(view.stages.find((s) => s.stage === 'frame')!.designMissing).toEqual(missing);
      expect(sim.forecast(state, plan()).stage!.designMissing).toEqual(missing);
    }
  });

  it('the frame shows its amount once the hull is set, and still cannot be worked on until the entrance is set', () => {
    const state = patch(withDesign(base(), hull), { stock: { ...base().stock, beams: 50 } });
    expect(sim.stageStatus(state).find((s) => s.stage === 'frame')!.amount).toBe(720);
    expect(sim.checkOrder(state, 'shem', join)).toEqual({ ok: false, reason: 'design_not_set' });
    const r = resolveOk(state, plan({ shem: join }));
    expect(r.state.built.frame).toBe(0);
    expect(r.report).toContainEqual({ id: 'order_refused', params: { member: 'shem', task: 'join', reason: 'design_not_set' } });
    const ready = withDesign(state, { door_position: 'top' });
    expect(sim.checkOrder(ready, 'shem', join).ok).toBe(true);
    expect(resolveOk(ready, plan({ shem: join })).state.built.frame).toBeGreaterThan(0);
  });

  it('the hull’s check does not look at the entrance; the entrance’s check comes when its own stage is finished', () => {
    const frame = patch(withDesign(atStage(base(), 'frame'), { door_position: 'top' }), { stock: { ...base().stock, beams: 100 } });
    const nearly = patch(frame, { built: { ...frame.built, frame: 715 } });
    const passed = resolveOk(nearly, plan({ shem: join }));
    expect(passed.state.passed).toEqual(['hull']);
    expect(sim.currentStage(passed.state)).toBe('door');
    // The entrance needs joinery.
    expect(sim.checkOrder(passed.state, 'shem', join)).toEqual({ ok: false, reason: 'skill_missing' });
    const door = learn(patch(passed.state, { built: { ...passed.state.built, door: 55 } }), 'joinery');
    const failed = sim.resolveSeason(door, plan({ shem: join, ham: join }));
    expect(failed).toEqual({ ok: false, failure: { id: 'design_mismatch', params: { section: 'door' } } });
    const corrected = withDesign(door, { door_position: 'side' });
    const done = resolveOk(corrected, plan({ shem: join, ham: join }));
    expect(done.state.passed).toEqual(['hull', 'door']);
    expect(sim.currentStage(done.state)).toBe('deck_1');
  });

  it('the entrance’s place changed while the frame is built: the frame keeps all it has, the entrance’s amount does not change', () => {
    const frame = patch(atStage(base(), 'frame'), { built: { ...atStage(base(), 'frame').built, frame: 400 } });
    const moved = sim.setDesign(frame, 'door', { door_position: 'end' });
    if (!moved.ok) throw new Error('refused');
    expect(moved.state.built.frame).toBe(400);
    expect(sim.stageAmount(moved.state.design, 'door')).toBe(60);
    expect(sim.designMissing(moved.state)).toEqual([]);
  });

  it('the hull changed while the frame is built: the entrance, not yet begun, follows the new size and loses nothing', () => {
    const frame = patch(atStage(base(), 'frame'), { built: { ...atStage(base(), 'frame').built, frame: 700 } });
    const smaller = sim.setDesign(frame, 'hull', { hull_length: 250 });
    if (!smaller.ok) throw new Error('refused');
    expect(smaller.state.built.frame).toBe(680);
    expect(smaller.state.built.door).toBe(0);
    expect(sim.stageAmount(smaller.state.design, 'door')).toBe(57);
    // Finishing that frame fails the hull's check; the season changes nothing, the entrance included.
    const failed = sim.resolveSeason(patch(smaller.state, { built: { ...smaller.state.built, frame: 679 }, stock: { ...frame.stock, beams: 20 } }), plan({ shem: join }));
    expect(failed).toEqual({ ok: false, failure: { id: 'design_mismatch', params: { section: 'hull' } } });
  });

  it('Lamech’s death is still told when the coating becomes the current stage', () => {
    const all = learn(exploreAll(sim.newGame(quietSeed(20))), 'carpentry', 'joinery', 'scaffolding');
    const state = patch(atStage(patch(all, { turn: 20 }), 'compartments'), { stock: { ...all.stock, beams: 50 } });
    expect(state.passed).toEqual(['hull', 'door', 'decks']);
    const r = resolveOk(patch(state, { built: { ...state.built, compartments: 427 } }), plan({ shem: join }));
    expect(sim.currentStage(r.state)).toBe('coating');
    expect(r.events).toContainEqual({ id: 'lamech_death', params: {} });
  });

  it('the reference strategy sets the hull and the entrance together, at the start', () => {
    const turn = sim.referenceTurn(sim.newGame(1));
    expect(turn.design.map((d) => d.section)).toEqual(['hull', 'door']);
    expect(turn.design[1]!.values).toEqual({ door_position: 'side' });
  });
});

describe('the fixtures under decisions 90 and 91', () => {
  it('start: nothing set; the frame waits for the hull and the entrance', () => {
    const s = sim.fixtureState('start');
    expect(s.turn).toBe(0);
    expect(sim.designMissing(s)).toEqual(['hull', 'door']);
  });

  it('early: year 3, the frame under way with the hull and the entrance set', () => {
    const s = sim.fixtureState('early');
    expect(sim.yearOf(s.turn)).toBe(3);
    expect(sim.currentStage(s)).toBe('frame');
    expect(s.built.frame).toBeGreaterThan(0);
    expect(s.design.door_position).toBe('side');
    expect(sim.designMissing(s)).toEqual([]);
  });

  it('midgame: the walls whole and the entrance built, the decks under way', () => {
    const s = sim.fixtureState('midgame');
    expect(s.passed).toEqual(['hull', 'door']);
    expect(s.built.frame).toBe(720);
    expect(s.built.door).toBe(60);
    expect(sim.currentStage(s)).toMatch(/^deck_/);
    expect(s.built[sim.currentStage(s)!]).toBeGreaterThan(0);
  });

  it('design: after the entrance, the decks wait for their design', () => {
    const s = sim.fixtureState('design');
    expect(s.passed).toEqual(['hull', 'door']);
    expect(sim.currentStage(s)).toBe('deck_1');
    expect(sim.designMissing(s)).toEqual(['decks']);
  });

  it('late: the coating under way; complete: every section passed, the window last', () => {
    const late = sim.fixtureState('late');
    expect(sim.currentStage(late)).toBe('coating');
    expect(late.built.coating).toBeGreaterThan(0);
    const done = sim.fixtureState('complete');
    expect(done.complete).toBe(true);
    expect(done.passed).toEqual(['hull', 'door', 'decks', 'compartments', 'coating', 'window']);
  });
});
