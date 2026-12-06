import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { learn, patch, plan, quietGame } from './helpers.ts';

/*
 * Decision 123: the skill in focus stays from season to season until it is learned or the player
 * changes it. A new season's plan is otherwise emptyPlan(): rest kept (decision 89), no worship
 * evening, no orders.
 */

describe('decision 123: seasonPlan keeps the skill in focus until it is learned', () => {
  it('keeps last season’s focus and nothing else of last season’s plan', () => {
    const state = quietGame();
    const previous = plan({ shem: { task: 'hew', hex: sim.getMap().ark } }, { worship: 'prepare', prepareTopic: 'ridicule', rest: false, focusSkill: 'carpentry' });
    expect(sim.seasonPlan(state, previous)).toEqual({ ...sim.emptyPlan(), focusSkill: 'carpentry' });
  });

  it('no previous plan, or no focus in it: no focus', () => {
    const state = quietGame();
    expect(sim.seasonPlan(state, null)).toEqual(sim.emptyPlan());
    expect(sim.seasonPlan(state, plan({}, { focusSkill: null }))).toEqual(sim.emptyPlan());
  });

  it('a focus learned in the season just ended is dropped, and no other skill is chosen in its place', () => {
    const state = learn(quietGame(), 'carpentry');
    expect(sim.skillStatus(state).find((s) => s.skill === 'joinery')!.canFocus).toBe(true);
    expect(sim.seasonPlan(state, plan({}, { focusSkill: 'carpentry' })).focusSkill).toBeNull();
  });

  it('learned in a real season: the season that learns it ends with no focus in the next plan', () => {
    const state = patch(learn(quietGame(), 'carpentry'), { skillPoints: { ...quietGame().skillPoints, joinery: 13 }, stock: { ...quietGame().stock, logs: 40 } });
    const p = plan({ shem: { task: 'hew', hex: sim.getMap().ark } }, { focusSkill: 'joinery' });
    const r = sim.resolveSeason(state, p);
    if (!r.ok) throw new Error('failed');
    expect(r.state.learned).toContain('joinery');
    expect(sim.seasonPlan(r.state, p).focusSkill).toBeNull();
    // One point short: the focus stays.
    const short = sim.resolveSeason(patch(state, { skillPoints: { ...state.skillPoints, joinery: 5 } }), p);
    if (!short.ok) throw new Error('failed');
    expect(sim.seasonPlan(short.state, p).focusSkill).toBe('joinery');
  });

  it('a skill that cannot be the focus in this state (its earlier skill not learned) is not kept', () => {
    expect(sim.seasonPlan(quietGame(), plan({}, { focusSkill: 'joinery' })).focusSkill).toBeNull();
  });

  it('is pure plain data and asks nothing hidden', () => {
    const state = quietGame();
    const previous = plan({}, { focusSkill: 'felling_craft' });
    const a = sim.seasonPlan(state, previous);
    expect(sim.seasonPlan(patch(state, { seed: 99, violence: 70, unity: 30 }), previous)).toEqual(a);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(Object.isFrozen(a)).toBe(true);
  });
});
