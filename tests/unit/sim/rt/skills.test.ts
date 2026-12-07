import { describe, expect, it } from 'vitest';
import { FELLING_CRAFT_FACTOR, SKILL_DEFS } from '../../../../src/sim/data/skills.ts';
import { SEASON_TICKS } from '../../../../src/sim/data/rt.ts';
import { TOOL_LEVELS } from '../../../../src/sim/data/tools.ts';
import type { MemberId } from '../../../../src/sim/ids.ts';
import { getMap } from '../../../../src/sim/mapgen.ts';
import { act } from '../../../../src/sim/rt/act.ts';
import { tick } from '../../../../src/sim/rt/tick.ts';
import type { RtEvent, RtState } from '../../../../src/sim/rt/types.ts';
import { view } from '../../../../src/sim/rt/view.ts';
import { acting, allExplored, at, fedGame, member, patchRt, run } from './helpers.ts';
import { pileOf, standing, ZERO } from './tier1.ts';

const map = getMap();
const woods = map.forests.filter((h) => (map.hexes[h]?.fullTimber ?? 0) >= 70).slice(0, 4);

/** Plays `count` ticks and collects the events. */
function play(state: RtState, count: number): { state: RtState; events: { tick: number; event: RtEvent }[] } {
  let s = state;
  const events: { tick: number; event: RtEvent }[] = [];
  for (let i = 0; i < count; i++) {
    const r = tick(s);
    if (!r.ok) throw new Error(JSON.stringify(r.failure));
    for (const event of r.events) events.push({ tick: s.tick, event });
    s = r.state;
  }
  return { state: s, events };
}

/** Four fellers, each on a wood of its own (no team), at practice 5 (level 1 throughout). */
function fourFellers(): RtState {
  let s = allExplored(fedGame(4, 2000));
  const ids: MemberId[] = ['noah', 'shem', 'ham', 'japheth'];
  ids.forEach((id, k) => {
    s = standing(s, woods[k] as number, 'feller', [id]);
  });
  return patchRt(s, { members: s.members.map((m) => (ids.includes(m.id) ? { ...m, practice: { ...ZERO, fell: 5 } } : m)) });
}

describe('rules sections 7 and 9: the skill in focus is learned by time at work', () => {
  it('is set and refused as canFocus says, and points stay with a skill when the focus changes', () => {
    const s = fedGame(1);
    expect(act(s, { type: 'set_focus', skill: 'warcraft' as never })).toEqual({ ok: false, reason: 'invalid_value' });
    expect(act(s, { type: 'set_focus', skill: 'joinery' })).toEqual({ ok: false, reason: 'earlier_skill_missing' });
    expect(act(patchRt(s, { learned: ['carpentry'] }), { type: 'set_focus', skill: 'carpentry' })).toEqual({ ok: false, reason: 'already_learned' });
    const focused = acting(s, { type: 'set_focus', skill: 'felling_craft' });
    expect(focused.focus).toBe('felling_craft');
    expect(focused.tick).toBe(s.tick);
    expect(view(focused).focus).toBe('felling_craft');
    // A season of one feller: one point; the focus moves, the point stays.
    const worked = run(standing(acting(allExplored(fedGame(1)), { type: 'set_focus', skill: 'felling_craft' }), woods[0] as number, 'feller', ['noah']), SEASON_TICKS);
    expect(worked.skillPoints.felling_craft).toBe(1);
    const moved = acting(worked, { type: 'set_focus', skill: 'tar_boiling' });
    expect(run(moved, SEASON_TICKS).skillPoints.felling_craft).toBe(1);
    expect(acting(moved, { type: 'set_focus', skill: null }).focus).toBeNull();
  });

  it('is learned after its cost in member-seasons, told once, the focus empty after, its factor from the next tick', () => {
    const cost = SKILL_DEFS.felling_craft.cost;
    expect(cost).toBe(8);
    const start = acting(fourFellers(), { type: 'set_focus', skill: 'felling_craft' });
    // Four fellers: eight member-seasons in two seasons.
    const { state, events } = play(start, 2 * SEASON_TICKS);
    const learned = events.filter((e) => e.event.id === 'skill_learned');
    expect(learned).toEqual([{ tick: 2 * SEASON_TICKS - 1, event: { id: 'skill_learned', params: { skill: 'felling_craft' } } }]);
    expect(state.learned).toContain('felling_craft');
    expect(state.focus).toBeNull();
    expect(state.skillPoints.felling_craft).toBe(cost);
    expect(view(state).focus).toBeNull();
    // One tick before, the last tick and the next: the factor applies from the next tick on.
    const wood = woods[0] as number;
    const before = play(start, 2 * SEASON_TICKS - 1).state;
    const last = play(before, 1).state;
    const next = play(last, 1).state;
    const lastTick = pileOf(last, wood).logs - pileOf(before, wood).logs;
    const nextTick = pileOf(next, wood).logs - pileOf(last, wood).logs;
    expect(nextTick / lastTick).toBeCloseTo(FELLING_CRAFT_FACTOR, 9);
  });
});

describe('rules section 9 and tier 1 section 22: the tools wear by time at work', () => {
  it('lose exactly 1 for a season of felling and 0.8 for a season of hewing', () => {
    const felled = run(fourFellers(), SEASON_TICKS);
    expect(felled.tools.felling).toBe(100 - 4);
    expect(felled.tools.shaping).toBe(100);
    const hewing = patchRt(fedGame(1), { stock: { ...fedGame(1).stock, logs: 500 } });
    const hewn = run(standing(hewing, map.ark, 'hewer', ['noah'], false), SEASON_TICKS);
    expect(hewn.tools.shaping).toBe(99.2);
    expect(hewn.tools.felling).toBe(100);
  });

  it('tells a set’s new word once when it becomes worn or blunt', () => {
    const worn = TOOL_LEVELS.find((l) => l.word === 'worn')?.min as number;
    const sharp = TOOL_LEVELS.find((l) => l.word === 'sharp')?.min as number;
    const start = patchRt(fourFellers(), { tools: { felling: sharp + 0.5, shaping: 100 } });
    const { state, events } = play(start, SEASON_TICKS);
    const told = events.filter((e) => e.event.id === 'tools_worn');
    expect(told.map((e) => e.event.params)).toEqual([{ set: 'felling', condition: 'worn' }]);
    expect(state.tools.felling).toBeCloseTo(sharp + 0.5 - 4, 9);
    const blunting = play(patchRt(fourFellers(), { tools: { felling: worn + 0.01, shaping: 100 } }), 10);
    expect(blunting.events.filter((e) => e.event.id === 'tools_worn').map((e) => e.event.params)).toEqual([{ set: 'felling', condition: 'blunt' }]);
  });

  it('works on blunt, slowly, and never below 0', () => {
    const wood = woods[0] as number;
    const one = (felling: number) => run(standing(patchRt(allExplored(fedGame(1)), { tools: { felling, shaping: 100 } }), wood, 'feller', ['noah']), SEASON_TICKS);
    const sharp = pileOf(one(100), wood).logs;
    const blunt = one(10);
    expect(pileOf(blunt, wood).logs).toBeCloseTo(sharp * 0.75, 9);
    expect(blunt.tools.felling).toBe(9);
    const spent = one(0.5);
    expect(spent.tools.felling).toBe(0);
    expect(member(spent, 'noah')).toMatchObject({ where: at(wood), doing: 'fell' });
  });
});
